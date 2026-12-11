import "server-only";
import { and, eq, gte, inArray, ne, notInArray, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { holdReasons, normalisePkMobile } from "./rules";
import { audit } from "./audit";
import { graphql, fulfilWithTracking, addOrderTags, shopifyConfigured, type ShopifyOrder } from "./shopify";

const { orders, orderLines, skus } = schema;

/** Statuses where the order has not been packed yet, so Shopify edits still apply. */
const PRE_PACK = ["new", "verifying", "on_hold", "released"] as const;
const AFTER_HANDOVER = ["handed_over", "in_transit", "delivered", "exception", "returned"] as const;

/**
 * Creates or updates an order from a Shopify order payload (webhook or pull),
 * then runs the verification rules. Safe to call many times with the same payload.
 */
export async function ingestOrder(p: ShopifyOrder, source: string) {
  const ship = p.shipping_address ?? {};
  const phone = normalisePkMobile(ship.phone || p.phone || p.customer?.phone || null) ?? (ship.phone || p.phone || null);
  const existing = await db.query.orders.findFirst({ where: eq(orders.shopifyOrderId, p.id) });

  // Orders already shipped outside Kun OMS (before go-live) are not brought in.
  if (!existing && p.fulfillment_status === "fulfilled") return { skipped: "already fulfilled in Shopify" };
  const shippable = p.line_items.filter((l) => l.requires_shipping !== false);
  if (!existing && shippable.length === 0) return { skipped: "nothing to ship" };

  const base = {
    shopifyGid: p.admin_graphql_api_id,
    number: p.name,
    financialStatus: p.financial_status,
    customerName: ship.name || [p.customer?.first_name, p.customer?.last_name].filter(Boolean).join(" ") || null,
    phone,
    email: p.email,
    address1: ship.address1 ?? null,
    address2: ship.address2 ?? null,
    city: ship.city ?? null,
    province: ship.province ?? null,
    zip: ship.zip ?? null,
    totalPkr: p.total_price,
    note: p.note,
    shopifyCreatedAt: new Date(p.created_at),
    shopifyUpdatedAt: new Date(p.updated_at),
    paidAt: p.financial_status === "paid" ? new Date(p.processed_at || p.created_at) : null,
    updatedAt: new Date(),
  };

  // Ignore a payload older than what is stored (webhooks can arrive out of order).
  if (existing?.shopifyUpdatedAt && existing.shopifyUpdatedAt > new Date(p.updated_at)) return { skipped: "stale payload" };

  let orderId: number;
  if (existing) {
    orderId = existing.id;
    const prePack = (PRE_PACK as readonly string[]).includes(existing.status);
    if (prePack) await db.update(orders).set(base).where(eq(orders.id, orderId));
    else {
      // After packing only payment/timestamps change; address edits need a person.
      await db
        .update(orders)
        .set({ financialStatus: base.financialStatus, shopifyUpdatedAt: base.shopifyUpdatedAt, updatedAt: base.updatedAt })
        .where(eq(orders.id, orderId));
      if (existing.address1 !== base.address1 || existing.city !== base.city)
        await audit(null, "shopify_edit_after_pack", "order", orderId, { source, address1: base.address1, city: base.city });
    }
  } else {
    const [row] = await db
      .insert(orders)
      .values({ shopifyOrderId: p.id, ...base, status: "new" })
      .onConflictDoNothing()
      .returning({ id: orders.id });
    if (!row) return ingestOrder(p, source); // created by a parallel webhook; run again as an update
    orderId = row.id;
    await audit(null, "order_synced", "order", orderId, { source, number: p.name });
  }

  const current = (await db.query.orders.findFirst({ where: eq(orders.id, orderId) }))!;

  // Cancellation wins at any stage before handover.
  if (p.cancelled_at) {
    if ((AFTER_HANDOVER as readonly string[]).includes(current.status)) {
      await audit(null, "cancelled_after_handover", "order", orderId, { source });
    } else if (current.status !== "cancelled") {
      await db.update(orders).set({ status: "cancelled", updatedAt: new Date() }).where(eq(orders.id, orderId));
      await audit(null, "order_cancelled", "order", orderId, { source, previous: current.status });
    }
    return { orderId, status: "cancelled" };
  }

  if (!(PRE_PACK as readonly string[]).includes(current.status)) return { orderId, status: current.status };

  // Refresh lines (nothing is packed yet, so this is safe).
  await db.delete(orderLines).where(eq(orderLines.orderId, orderId));
  const variantIds = shippable.map((l) => l.variant_id).filter((v): v is number => v != null);
  const skuRows = variantIds.length
    ? await db.select().from(skus).where(inArray(skus.shopifyVariantId, variantIds))
    : [];
  if (shippable.length)
    await db.insert(orderLines).values(
      shippable.map((l) => {
        const s = skuRows.find((r) => r.shopifyVariantId === l.variant_id);
        return {
          orderId,
          shopifyLineId: l.id,
          skuId: s?.id ?? null,
          title: s?.title || l.title,
          variantTitle: l.variant_title,
          barcode: s?.barcode || l.sku || null,
          qtyOrdered: l.quantity,
          unitWeightG: s?.unitWeightG || l.grams || 0,
        };
      }),
    );

  await verifyOrder(orderId);
  const after = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  return { orderId, status: after?.status };
}

/** Runs the automatic checks and moves the order to released or on_hold. */
export async function verifyOrder(orderId: number) {
  const o = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!o || !(PRE_PACK as readonly string[]).includes(o.status)) return;

  const since = new Date(Date.now() - 24 * 3600 * 1000);
  const dupes = o.phone
    ? await db
        .select({ n: sql<number>`count(*)::int` })
        .from(orders)
        .where(
          and(
            eq(orders.phone, o.phone),
            ne(orders.id, o.id),
            gte(orders.createdAt, since),
            notInArray(orders.status, ["cancelled", "delivered", "returned"]),
          ),
        )
    : [{ n: 0 }];

  const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, orderId));
  const reasons = holdReasons({ ...o, duplicateOpenOrders: dupes[0].n });
  if (lines.some((l) => !l.barcode)) reasons.push("A product has no barcode in Kun OMS (run product sync)");

  const status = reasons.length === 0 || o.releasedManually ? "released" : "on_hold";
  await db.update(orders).set({ status, holdReasons: reasons, updatedAt: new Date() }).where(eq(orders.id, orderId));
  if (status !== o.status) await audit(null, status === "released" ? "auto_released" : "auto_held", "order", orderId, { reasons });
}

/** Pulls variant barcodes and weights from Shopify into the SKU master. */
export async function syncProducts() {
  if (!shopifyConfigured()) return { synced: 0, note: "Shopify not configured" };
  let cursor: string | null = null;
  let synced = 0;
  type Page = {
    productVariants: {
      pageInfo: { hasNextPage: boolean; endCursor: string };
      nodes: {
        legacyResourceId: string;
        sku: string | null;
        barcode: string | null;
        title: string;
        image: { url: string } | null;
        product: { title: string; featuredMedia: { preview: { image: { url: string } | null } | null } | null };
        inventoryItem: { measurement: { weight: { unit: string; value: number } | null } | null };
      }[];
    };
  };
  do {
    const page: Page = await graphql<Page>(
      `query($after: String) { productVariants(first: 200, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes { legacyResourceId sku barcode title image { url }
          product { title featuredMedia { preview { image { url } } } }
          inventoryItem { measurement { weight { unit value } } } } } }`,
      { after: cursor },
    );
    for (const v of page.productVariants.nodes) {
      const w = v.inventoryItem.measurement?.weight;
      const grams = !w ? 0 : w.unit === "KILOGRAMS" ? w.value * 1000 : w.unit === "POUNDS" ? w.value * 453.6 : w.unit === "OUNCES" ? w.value * 28.35 : w.value;
      const title = v.title === "Default Title" ? v.product.title : `${v.product.title} - ${v.title}`;
      const values = {
        shopifyVariantId: Number(v.legacyResourceId),
        sku: v.sku,
        barcode: v.barcode?.trim() || v.sku?.trim() || null,
        title,
        imageUrl: v.image?.url || v.product.featuredMedia?.preview?.image?.url || null,
        unitWeightG: Math.round(grams),
        updatedAt: new Date(),
      };
      await db.insert(skus).values(values).onConflictDoUpdate({ target: skus.shopifyVariantId, set: values });
      synced++;
    }
    cursor = page.productVariants.pageInfo.hasNextPage ? page.productVariants.pageInfo.endCursor : null;
  } while (cursor);
  return { synced };
}

/** Pushes the CN to Shopify as a fulfilment. Records the error instead of throwing. */
export async function pushFulfilment(orderId: number) {
  const o = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  const pkg = await db.query.packages.findFirst({ where: eq(schema.packages.orderId, orderId) });
  if (!o || !pkg?.cn || o.fulfilledInShopify) return { ok: true };
  if (!shopifyConfigured() || !o.shopifyGid) {
    await db.update(orders).set({ fulfilmentError: "Shopify not configured (demo mode)" }).where(eq(orders.id, orderId));
    return { ok: false, error: "Shopify not configured" };
  }
  try {
    await fulfilWithTracking(o.shopifyGid, pkg.cn);
    await addOrderTags(o.shopifyGid, ["kun-packed", "kun-shipped"]).catch(() => {});
    await db.update(orders).set({ fulfilledInShopify: true, fulfilmentError: null }).where(eq(orders.id, orderId));
    await audit(null, "shopify_fulfilled", "order", orderId, { cn: pkg.cn });
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.update(orders).set({ fulfilmentError: msg }).where(eq(orders.id, orderId));
    await audit(null, "shopify_fulfil_failed", "order", orderId, { error: msg });
    return { ok: false, error: msg };
  }
}
