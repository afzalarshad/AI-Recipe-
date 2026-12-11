import "server-only";
import crypto from "node:crypto";

const domain = () => process.env.SHOPIFY_STORE_DOMAIN || "";
const token = () => process.env.SHOPIFY_ADMIN_TOKEN || "";
const version = () => process.env.SHOPIFY_API_VERSION || "2025-10";

export const shopifyConfigured = () => Boolean(domain() && token());

/** Verifies the X-Shopify-Hmac-Sha256 header against the raw request body. */
export function verifyWebhookHmac(rawBody: string, hmacHeader: string | null) {
  const secret = process.env.SHOPIFY_API_SECRET;
  if (!secret || !hmacHeader) return false;
  const digest = crypto.createHmac("sha256", secret).update(rawBody, "utf8").digest("base64");
  const a = Buffer.from(digest);
  const b = Buffer.from(hmacHeader);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function shopifyFetch(path: string, init: RequestInit = {}, attempt = 0): Promise<Response> {
  const res = await fetch(`https://${domain()}/admin/api/${version()}${path}`, {
    ...init,
    headers: {
      "X-Shopify-Access-Token": token(),
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
    cache: "no-store",
  });
  // Back off on rate limit or a transient server error, up to 5 tries.
  if ((res.status === 429 || res.status >= 500) && attempt < 4) {
    const wait = Number(res.headers.get("Retry-After")) * 1000 || 500 * 2 ** attempt;
    await new Promise((r) => setTimeout(r, wait));
    return shopifyFetch(path, init, attempt + 1);
  }
  return res;
}

export async function graphql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await shopifyFetch("/graphql.json", {
    method: "POST",
    body: JSON.stringify({ query, variables }),
  });
  const json = await res.json();
  if (!res.ok || json.errors) throw new Error(`Shopify GraphQL error: ${JSON.stringify(json.errors ?? json)}`);
  return json.data as T;
}

/** Orders updated since the given time, in the same JSON shape as the order webhooks. */
export async function fetchOrdersUpdatedSince(since: Date): Promise<ShopifyOrder[]> {
  const out: ShopifyOrder[] = [];
  let path: string | null =
    `/orders.json?status=any&limit=250&updated_at_min=${encodeURIComponent(since.toISOString())}`;
  while (path) {
    const res = await shopifyFetch(path);
    if (!res.ok) throw new Error(`Shopify orders fetch failed: ${res.status} ${await res.text()}`);
    const json = (await res.json()) as { orders: ShopifyOrder[] };
    out.push(...json.orders);
    const link = res.headers.get("link") || "";
    const next = /<([^>]+)>;\s*rel="next"/.exec(link);
    path = next ? next[1].replace(/^https:\/\/[^/]+\/admin\/api\/[^/]+/, "") : null;
  }
  return out;
}

/**
 * Marks every open fulfilment order of a Shopify order as fulfilled with the
 * Leopards CN. Shopify then emails the customer the tracking link.
 */
export async function fulfilWithTracking(orderGid: string, cn: string) {
  const trackingUrl = (process.env.LEOPARDS_TRACKING_URL || "").replace("{cn}", encodeURIComponent(cn));
  const fo = await graphql<{
    order: { fulfillmentOrders: { nodes: { id: string; status: string }[] } } | null;
  }>(
    `query($id: ID!) { order(id: $id) { fulfillmentOrders(first: 10) { nodes { id status } } } }`,
    { id: orderGid },
  );
  const open = (fo.order?.fulfillmentOrders.nodes ?? []).filter((n) =>
    ["OPEN", "IN_PROGRESS", "SCHEDULED"].includes(n.status),
  );
  if (open.length === 0) throw new Error("No open fulfilment order in Shopify (already fulfilled or cancelled?)");

  const r = await graphql<{
    fulfillmentCreate: { fulfillment: { id: string } | null; userErrors: { message: string }[] };
  }>(
    `mutation($f: FulfillmentInput!) {
      fulfillmentCreate(fulfillment: $f) { fulfillment { id } userErrors { message } }
    }`,
    {
      f: {
        notifyCustomer: true,
        trackingInfo: { company: "Leopards Courier", number: cn, url: trackingUrl },
        lineItemsByFulfillmentOrder: open.map((n) => ({ fulfillmentOrderId: n.id })),
      },
    },
  );
  const errs = r.fulfillmentCreate.userErrors;
  if (errs.length) throw new Error(errs.map((e) => e.message).join("; "));
  return r.fulfillmentCreate.fulfillment?.id;
}

/** Adds tags to the Shopify order so the admin shows the warehouse status. */
export async function addOrderTags(orderGid: string, tags: string[]) {
  await graphql(
    `mutation($id: ID!, $tags: [String!]!) { tagsAdd(id: $id, tags: $tags) { userErrors { message } } }`,
    { id: orderGid, tags },
  );
}

// Subset of the REST/webhook order payload that Kun OMS uses.
export type ShopifyOrder = {
  id: number;
  admin_graphql_api_id: string;
  name: string;
  financial_status: string | null;
  cancelled_at: string | null;
  created_at: string;
  updated_at: string;
  processed_at?: string;
  total_price: string;
  note: string | null;
  email: string | null;
  phone: string | null;
  fulfillment_status: string | null;
  customer?: { first_name?: string; last_name?: string; phone?: string | null } | null;
  shipping_address?: {
    name?: string;
    address1?: string | null;
    address2?: string | null;
    city?: string | null;
    province?: string | null;
    zip?: string | null;
    phone?: string | null;
  } | null;
  line_items: {
    id: number;
    variant_id: number | null;
    title: string;
    variant_title: string | null;
    sku: string | null;
    quantity: number;
    grams: number;
    requires_shipping?: boolean;
  }[];
};
