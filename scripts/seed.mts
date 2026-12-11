// Usage: npm run seed            -> first admin + default stations
//        npm run seed -- --demo  -> also demo products, orders and a sticker book
import bcrypt from "bcryptjs";
import { db, schema } from "../src/db";
import { ingestOrder } from "../src/lib/orders";
import type { ShopifyOrder } from "../src/lib/shopify";

const demo = process.argv.includes("--demo");
const adminBadge = (process.env.SEED_ADMIN_BADGE || "ADMIN").toUpperCase();
const adminPin = process.env.SEED_ADMIN_PIN || "1234";

await db
  .insert(schema.users)
  .values({ name: "Afzaal (admin)", badgeCode: adminBadge, pinHash: await bcrypt.hash(adminPin, 10), role: "admin" })
  .onConflictDoNothing();
await db.insert(schema.stations).values([{ code: "PACK-1", name: "Pack station 1" }, { code: "PACK-2", name: "Pack station 2" }]).onConflictDoNothing();
console.log(`Admin badge ${adminBadge}${process.env.SEED_ADMIN_PIN ? "" : " with PIN 1234 (change it)"}`);

if (demo) {
  await db.insert(schema.users).values([
    { name: "Bilal (packer)", badgeCode: "PK01", pinHash: await bcrypt.hash("1111", 10), role: "packer" },
    { name: "Sana (verifier)", badgeCode: "VF01", pinHash: await bcrypt.hash("2222", 10), role: "verifier" },
    { name: "Usman (dispatch)", badgeCode: "DS01", pinHash: await bcrypt.hash("3333", 10), role: "dispatch" },
    { name: "Hira (manager)", badgeCode: "MG01", pinHash: await bcrypt.hash("4444", 10), role: "manager" },
  ]).onConflictDoNothing();

  const products = [
    { shopifyVariantId: 9001, sku: "KUN-BRD-500", barcode: "8961000000011", title: "Crispy Breading Mix 500 g", unitWeightG: 520 },
    { shopifyVariantId: 9002, sku: "KUN-MAR-250", barcode: "8961000000028", title: "Tikka Marinade 250 g", unitWeightG: 270 },
    { shopifyVariantId: 9003, sku: "KUN-CHS-200", barcode: "8961000000035", title: "Cheese Sauce Mix 200 g", unitWeightG: 215 },
    { shopifyVariantId: 9004, sku: "KUN-HOT-100", barcode: "8961000000042", title: "Hot Wings Seasoning 100 g", unitWeightG: 110 },
  ];
  for (const p of products) await db.insert(schema.skus).values(p).onConflictDoNothing();

  const now = new Date();
  const mk = (n: number, name: string, phone: string, address1: string, city: string, items: [number, number][], extra: Partial<ShopifyOrder> = {}): ShopifyOrder => ({
    id: 5000 + n,
    admin_graphql_api_id: `gid://shopify/Order/${5000 + n}`,
    name: `#${1000 + n}`,
    financial_status: "paid",
    cancelled_at: null,
    created_at: new Date(now.getTime() - (10 - n) * 3600_000).toISOString(),
    updated_at: new Date(now.getTime() - (10 - n) * 3600_000).toISOString(),
    total_price: "2450.00",
    note: null,
    email: null,
    phone,
    fulfillment_status: null,
    shipping_address: { name, address1, city, phone },
    line_items: items.map(([variant, qty], i) => ({ id: 70000 + n * 10 + i, variant_id: variant, title: "", variant_title: null, sku: null, quantity: qty, grams: 0 })),
    ...extra,
  });

  const demoOrders = [
    mk(1, "Ayesha Khan", "0300 1234567", "House 14, Street 7, DHA Phase 5", "Lahore", [[9001, 2], [9002, 1]]),
    mk(2, "Hamza Ali", "+92 321 7654321", "Flat 3B, Block 13-D, Gulshan-e-Iqbal", "Karachi", [[9003, 1]]),
    mk(3, "Fatima Noor", "03331112222", "near masjid", "Multan", [[9004, 3]]),
    mk(4, "Imran Shah", "0345-9876543", "Plot 22, Sector F-10/2", "Islamabad", [[9001, 1], [9003, 2], [9004, 1]]),
    mk(5, "Zainab Raza", "042-35761234", "House 5, Street 2, Model Town", "Lahore", [[9002, 2]]),
  ];
  for (const o of demoOrders) console.log(o.name, (await ingestOrder(o, "seed")).status);

  await db.insert(schema.cnBooks).values({ label: "Demo book 1", prefix: "LE", firstNo: 1, lastNo: 100, digits: 7 }).onConflictDoNothing();
  console.log("Demo sticker book: LE0000001 to LE0000100");
}
process.exit(0);
