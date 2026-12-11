import { NextRequest, NextResponse } from "next/server";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { fetchOrdersUpdatedSince, shopifyConfigured } from "@/lib/shopify";
import { ingestOrder, pushFulfilment, syncProducts } from "@/lib/orders";

export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * Safety net, run every 15 minutes by Vercel Cron:
 * pulls orders updated in the last 48 hours and retries failed Shopify fulfilments.
 * Add ?products=1 to also refresh barcodes and weights from Shopify.
 */
export async function GET(req: NextRequest) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`)
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!shopifyConfigured()) return NextResponse.json({ ok: false, note: "Shopify not configured" });

  const out: Record<string, unknown> = {};
  if (req.nextUrl.searchParams.get("products")) out.products = await syncProducts();

  const since = new Date(Date.now() - 48 * 3600 * 1000);
  const list = await fetchOrdersUpdatedSince(since);
  let ingested = 0;
  for (const o of list) {
    await ingestOrder(o, "cron");
    ingested++;
  }
  out.orders = ingested;

  const pending = await db
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(and(eq(schema.orders.fulfilledInShopify, false), isNotNull(schema.orders.fulfilmentError)));
  let retried = 0;
  for (const p of pending) {
    if ((await pushFulfilment(p.id)).ok) retried++;
  }
  out.fulfilmentRetried = `${retried}/${pending.length}`;
  return NextResponse.json({ ok: true, ...out });
}
