import { NextRequest, NextResponse } from "next/server";
import { db, schema } from "@/db";
import { verifyWebhookHmac, type ShopifyOrder } from "@/lib/shopify";
import { ingestOrder } from "@/lib/orders";

export const runtime = "nodejs";

const ORDER_TOPICS = new Set(["orders/create", "orders/updated", "orders/cancelled", "orders/paid", "orders/edited"]);

export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!verifyWebhookHmac(raw, req.headers.get("x-shopify-hmac-sha256")))
    return NextResponse.json({ error: "invalid hmac" }, { status: 401 });

  const topic = req.headers.get("x-shopify-topic") || "";
  const webhookId = req.headers.get("x-shopify-webhook-id") || req.headers.get("x-shopify-event-id") || "";

  // Each delivery is processed once, even if Shopify retries it.
  if (webhookId) {
    const inserted = await db
      .insert(schema.webhookEvents)
      .values({ webhookId, topic })
      .onConflictDoNothing()
      .returning({ id: schema.webhookEvents.id });
    if (inserted.length === 0) return NextResponse.json({ ok: true, duplicate: true });
  }

  if (!ORDER_TOPICS.has(topic)) return NextResponse.json({ ok: true, ignored: topic });

  const payload = JSON.parse(raw) as ShopifyOrder & { order?: ShopifyOrder };
  // orders/edited sends { order_edit: ... }; the 15-minute pull picks those up.
  if (!payload.line_items) return NextResponse.json({ ok: true, deferred: topic });

  const result = await ingestOrder(payload, `webhook:${topic}`);
  return NextResponse.json({ ok: true, result });
}
