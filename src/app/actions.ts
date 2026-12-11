"use server";

import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import bcrypt from "bcryptjs";
import { db, schema } from "@/db";
import { requireArea, setSession, clearSession, getSession } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { findBookForCn, parseCn, rangesOverlap, weightCheck, DEFAULT_BOX_WEIGHT_G, pkDay } from "@/lib/rules";
import { pushFulfilment, verifyOrder, syncProducts } from "@/lib/orders";
import type { Role } from "@/lib/session";

const { orders, orderLines, packages, cnBooks, cnNumbers, manifests, manifestItems, users } = schema;

type Result<T = object> = ({ ok: true } & T) | { ok: false; error: string };

// ---------------- Login ----------------

export async function login(_: unknown, form: FormData): Promise<Result> {
  const badge = String(form.get("badge") || "").trim().toUpperCase();
  const pin = String(form.get("pin") || "");
  const station = String(form.get("station") || "").trim() || undefined;
  const u = await db.query.users.findFirst({ where: eq(users.badgeCode, badge) });
  if (!u || !u.active || !(await bcrypt.compare(pin, u.pinHash))) {
    await audit(u?.id ?? null, "login_failed", "user", badge);
    return { ok: false, error: "Badge or PIN is wrong" };
  }
  await setSession({ uid: u.id, name: u.name, role: u.role, station });
  await audit(u.id, "login", "user", u.id, { station });
  redirect(u.role === "packer" ? "/pack" : u.role === "dispatch" ? "/dispatch" : "/");
}

export async function logout() {
  await clearSession();
  redirect("/login");
}

/** Checks a supervisor badge + PIN for an override. Returns the supervisor's id. */
async function supervisorId(badge: string, pin: string): Promise<number | null> {
  const u = await db.query.users.findFirst({ where: eq(users.badgeCode, badge.trim().toUpperCase()) });
  if (!u || !u.active || !["admin", "manager"].includes(u.role)) return null;
  return (await bcrypt.compare(pin, u.pinHash)) ? u.id : null;
}

// ---------------- Pack station ----------------

export type PackOrder = {
  id: number;
  number: string;
  customerName: string | null;
  city: string | null;
  status: string;
  expectedWeightG: number;
  lines: { id: number; title: string; variantTitle: string | null; barcode: string | null; qty: number; unitWeightG: number; imageUrl: string | null }[];
};

export async function loadOrderForPack(scan: string): Promise<Result<{ order: PackOrder }>> {
  await requireArea("pack");
  const n = scan.trim().replace(/^#/, "");
  const o = await db.query.orders.findFirst({
    where: sql`${orders.number} = ${"#" + n} or ${orders.number} = ${n} or ${orders.shopifyOrderId}::text = ${n}`,
  });
  if (!o) return { ok: false, error: `Order ${scan} not found` };
  if (o.status === "cancelled") return { ok: false, error: `Order ${o.number} is CANCELLED. Do not ship.` };
  if (o.status === "on_hold") return { ok: false, error: `Order ${o.number} is ON HOLD: ${o.holdReasons.join("; ")}` };
  if (o.status === "new" || o.status === "verifying") return { ok: false, error: `Order ${o.number} is not verified yet` };
  if (o.status !== "released" && o.status !== "packed")
    return { ok: false, error: `Order ${o.number} is already ${o.status.replace("_", " ")}` };

  const lines = await db
    .select({
      id: orderLines.id,
      title: orderLines.title,
      variantTitle: orderLines.variantTitle,
      barcode: orderLines.barcode,
      qty: orderLines.qtyOrdered,
      unitWeightG: orderLines.unitWeightG,
      imageUrl: schema.skus.imageUrl,
    })
    .from(orderLines)
    .leftJoin(schema.skus, eq(schema.skus.id, orderLines.skuId))
    .where(eq(orderLines.orderId, o.id))
    .orderBy(asc(orderLines.id));
  const expected = lines.reduce((s, l) => s + l.unitWeightG * l.qty, 0) + DEFAULT_BOX_WEIGHT_G;
  return {
    ok: true,
    order: { id: o.id, number: o.number, customerName: o.customerName, city: o.city, status: o.status, expectedWeightG: expected, lines },
  };
}

/** Logged for the packer error score; never blocks. */
export async function logPackError(orderId: number, kind: string, scanned: string) {
  const s = await requireArea("pack");
  await audit(s.uid, "pack_scan_error", "order", orderId, { kind, scanned, station: s.station });
}

export async function completePack(input: {
  orderId: number;
  counts: Record<number, number>;
  actualWeightG: number;
  override?: { badge: string; pin: string; reason: string };
}): Promise<Result> {
  const s = await requireArea("pack");
  const o = await db.query.orders.findFirst({ where: eq(orders.id, input.orderId) });
  if (!o || o.status !== "released") return { ok: false, error: "Order is no longer ready to pack (cancelled or changed?)" };

  const lines = await db.select().from(orderLines).where(eq(orderLines.orderId, o.id));
  for (const l of lines) {
    if ((input.counts[l.id] ?? 0) !== l.qtyOrdered)
      return { ok: false, error: `${l.title}: scanned ${input.counts[l.id] ?? 0} of ${l.qtyOrdered}` };
  }

  const expected = lines.reduce((a, l) => a + l.unitWeightG * l.qtyOrdered, 0) + DEFAULT_BOX_WEIGHT_G;
  const w = weightCheck(expected, input.actualWeightG);
  let overrideBy: number | null = null;
  if (!w.ok) {
    if (!input.override) return { ok: false, error: `Weight ${input.actualWeightG} g is outside ${w.min}–${w.max} g. Recount the box.` };
    overrideBy = await supervisorId(input.override.badge, input.override.pin);
    if (!overrideBy) return { ok: false, error: "Supervisor badge or PIN is wrong" };
  }

  await db.transaction(async (tx) => {
    for (const l of lines) await tx.update(orderLines).set({ qtyPacked: l.qtyOrdered }).where(eq(orderLines.id, l.id));
    await tx
      .insert(packages)
      .values({ orderId: o.id, expectedWeightG: expected, actualWeightG: input.actualWeightG, packedBy: s.uid, packedAt: new Date() })
      .onConflictDoUpdate({
        target: packages.orderId,
        set: { expectedWeightG: expected, actualWeightG: input.actualWeightG, packedBy: s.uid, packedAt: new Date() },
      });
    await tx.update(orders).set({ status: "packed", updatedAt: new Date() }).where(eq(orders.id, o.id));
  });
  await audit(s.uid, "packed", "order", o.id, {
    weight: input.actualWeightG,
    expected,
    station: s.station,
    ...(overrideBy ? { weightOverrideBy: overrideBy, reason: input.override?.reason } : {}),
  });
  return { ok: true };
}

export async function assignCn(orderId: number, scanned: string): Promise<Result<{ cn: string; shopify: string }>> {
  const s = await requireArea("pack");
  const o = await db.query.orders.findFirst({ where: eq(orders.id, orderId) });
  if (!o || o.status !== "packed") return { ok: false, error: "Pack the order before scanning the sticker" };

  const books = await db.select().from(cnBooks);
  const found = findBookForCn(scanned, books);
  if (!found.ok) {
    await audit(s.uid, "cn_rejected", "order", orderId, { scanned, error: found.error });
    return { ok: false, error: found.error };
  }
  const { cn, book } = found;

  const existing = await db.query.cnNumbers.findFirst({ where: eq(cnNumbers.cn, cn) });
  if (existing) {
    if (existing.status === "void") return { ok: false, error: `${cn} was voided. Use the next sticker.` };
    const other = existing.orderId ? await db.query.orders.findFirst({ where: eq(orders.id, existing.orderId) }) : null;
    return { ok: false, error: `${cn} is already on order ${other?.number ?? existing.orderId}` };
  }

  try {
    await db.transaction(async (tx) => {
      await tx.insert(cnNumbers).values({ cn, bookId: book.id, status: "used", orderId, actorId: s.uid });
      await tx.update(packages).set({ cn }).where(and(eq(packages.orderId, orderId), isNull(packages.cn)));
      await tx.update(orders).set({ status: "cn_assigned", updatedAt: new Date() }).where(eq(orders.id, orderId));
    });
  } catch {
    return { ok: false, error: `${cn} could not be saved (already used, or the order already has a CN)` };
  }
  await audit(s.uid, "cn_assigned", "order", orderId, { cn, book: book.label, station: s.station });
  await closeBookIfFull(book.id);

  const r = await pushFulfilment(orderId);
  revalidatePath("/");
  return { ok: true, cn, shopify: r.ok ? "Shopify updated, customer notified" : `Shopify not updated yet: ${r.error}` };
}

async function closeBookIfFull(bookId: number) {
  const b = await db.query.cnBooks.findFirst({ where: eq(cnBooks.id, bookId) });
  if (!b) return;
  const [{ n }] = await db.select({ n: sql<number>`count(*)::int` }).from(cnNumbers).where(eq(cnNumbers.bookId, bookId));
  if (n >= b.lastNo - b.firstNo + 1) await db.update(cnBooks).set({ status: "closed" }).where(eq(cnBooks.id, bookId));
}

// ---------------- CN books ----------------

export async function registerBook(_: unknown, form: FormData): Promise<Result> {
  const s = await requireArea("cn");
  const first = parseCn(String(form.get("first") || ""));
  const last = parseCn(String(form.get("last") || ""));
  const label = String(form.get("label") || "").trim();
  if (!first || !last) return { ok: false, error: "Scan the first and the last sticker of the book" };
  if (first.prefix !== last.prefix || first.digits !== last.digits)
    return { ok: false, error: "First and last sticker have different formats" };
  if (last.num < first.num) return { ok: false, error: "Last sticker is lower than the first" };
  if (last.num - first.num > 5000) return { ok: false, error: "Range is over 5,000 stickers; check the scans" };

  const candidate = { prefix: first.prefix, firstNo: first.num, lastNo: last.num, digits: first.digits };
  const books = await db.select().from(cnBooks);
  const clash = books.find((b) => rangesOverlap(candidate, b));
  if (clash) return { ok: false, error: `Range overlaps book "${clash.label}"` };

  const [b] = await db
    .insert(cnBooks)
    .values({ ...candidate, label: label || `Book ${books.length + 1}`, receivedBy: s.uid })
    .returning();
  await audit(s.uid, "cn_book_registered", "cn_book", b.id, candidate);
  revalidatePath("/cn");
  return { ok: true };
}

export async function voidCn(_: unknown, form: FormData): Promise<Result> {
  const s = await requireArea("cn");
  const reason = String(form.get("reason") || "").trim();
  if (!reason) return { ok: false, error: "Give a reason" };
  const books = await db.select().from(cnBooks);
  const found = findBookForCn(String(form.get("cn") || ""), books.map((b) => ({ ...b, status: "open" as const })));
  if (!found.ok) return found;
  const existing = await db.query.cnNumbers.findFirst({ where: eq(cnNumbers.cn, found.cn) });
  if (existing?.status === "void") return { ok: false, error: "Already void" };
  if (existing?.status === "used") {
    const o = existing.orderId ? await db.query.orders.findFirst({ where: eq(orders.id, existing.orderId) }) : null;
    if (o && ["handed_over", "in_transit", "delivered"].includes(o.status))
      return { ok: false, error: `${found.cn} already left with order ${o.number}` };
    // Releasing a used sticker sends its order back to "packed" for a new sticker.
    await db.transaction(async (tx) => {
      await tx.update(cnNumbers).set({ status: "void", voidReason: reason, actorId: s.uid, at: new Date() }).where(eq(cnNumbers.cn, found.cn));
      if (o) {
        await tx.update(packages).set({ cn: null }).where(eq(packages.orderId, o.id));
        await tx.update(orders).set({ status: "packed" }).where(eq(orders.id, o.id));
      }
    });
  } else {
    await db.insert(cnNumbers).values({ cn: found.cn, bookId: found.book.id, status: "void", voidReason: reason, actorId: s.uid });
  }
  await audit(s.uid, "cn_voided", "cn", found.cn, { reason });
  await closeBookIfFull(found.book.id);
  revalidatePath("/cn");
  return { ok: true };
}

// ---------------- Verification ----------------

export async function updateAddress(_: unknown, form: FormData): Promise<Result> {
  const s = await requireArea("verify");
  const id = Number(form.get("orderId"));
  const values = {
    address1: String(form.get("address1") || "").trim(),
    address2: String(form.get("address2") || "").trim() || null,
    city: String(form.get("city") || "").trim(),
    phone: String(form.get("phone") || "").trim(),
  };
  await db.update(orders).set({ ...values, updatedAt: new Date() }).where(eq(orders.id, id));
  await audit(s.uid, "address_edited", "order", id, values);
  await verifyOrder(id);
  revalidatePath("/verify");
  return { ok: true };
}

export async function releaseHold(_: unknown, form: FormData): Promise<Result> {
  const s = await requireArea("verify");
  const id = Number(form.get("orderId"));
  const note = String(form.get("note") || "").trim();
  if (!note) return { ok: false, error: "Write why it is safe to release" };
  let approver = s.role === "admin" || s.role === "manager" ? s.uid : null;
  if (!approver) approver = await supervisorId(String(form.get("badge") || ""), String(form.get("pin") || ""));
  if (!approver) return { ok: false, error: "A manager must approve (badge + PIN)" };
  await db
    .update(orders)
    .set({ status: "released", releasedManually: true, updatedAt: new Date() })
    .where(and(eq(orders.id, id), eq(orders.status, "on_hold")));
  await audit(s.uid, "hold_released", "order", id, { note, approvedBy: approver });
  revalidatePath("/verify");
  return { ok: true };
}

export async function recheckOrder(id: number) {
  await requireArea("verify");
  await verifyOrder(id);
  revalidatePath("/verify");
}

export async function runProductSync(): Promise<Result<{ synced: number }>> {
  await requireArea("cn");
  try {
    const r = await syncProducts();
    // Orders held only for missing barcodes can now pass.
    const held = await db.select({ id: orders.id }).from(orders).where(eq(orders.status, "on_hold"));
    for (const h of held) await verifyOrder(h.id);
    return { ok: true, synced: r.synced };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

// ---------------- Dispatch ----------------

async function todaysManifest() {
  const day = pkDay();
  const existing = await db.query.manifests.findFirst({ where: and(eq(manifests.day, day), eq(manifests.courier, "Leopards")) });
  if (existing) return existing;
  const [m] = await db.insert(manifests).values({ day }).onConflictDoNothing().returning();
  return m ?? (await db.query.manifests.findFirst({ where: and(eq(manifests.day, day), eq(manifests.courier, "Leopards")) }))!;
}

export async function scanHandover(scanned: string): Promise<Result<{ cn: string; number: string }>> {
  const s = await requireArea("dispatch");
  const m = await todaysManifest();
  if (m.closedAt) return { ok: false, error: "Today's manifest is closed" };
  const p = parseCn(scanned);
  if (!p) return { ok: false, error: "Not a Leopards sticker" };
  const books = await db.select().from(cnBooks);
  const found = findBookForCn(scanned, books.map((b) => ({ ...b, status: "open" as const })));
  const cn = found.ok ? found.cn : scanned.trim().toUpperCase();
  const pkg = await db.query.packages.findFirst({ where: eq(packages.cn, cn) });
  if (!pkg) return { ok: false, error: `${cn} is not on any packed order` };
  const o = (await db.query.orders.findFirst({ where: eq(orders.id, pkg.orderId) }))!;
  if (o.status === "cancelled") return { ok: false, error: `Order ${o.number} was CANCELLED. Keep this parcel.` };
  if (o.status !== "cn_assigned") return { ok: false, error: `${cn} (${o.number}) is already ${o.status.replace("_", " ")}` };

  await db.transaction(async (tx) => {
    await tx
      .insert(manifestItems)
      .values({ manifestId: m.id, packageId: pkg.id, scannedAt: new Date(), scannedBy: s.uid })
      .onConflictDoUpdate({ target: manifestItems.packageId, set: { manifestId: m.id, scannedAt: new Date(), scannedBy: s.uid } });
    await tx.update(orders).set({ status: "handed_over", updatedAt: new Date() }).where(eq(orders.id, o.id));
  });
  await audit(s.uid, "handed_over", "order", o.id, { cn, manifest: m.id });
  revalidatePath("/dispatch");
  return { ok: true, cn, number: o.number };
}

export async function closeManifest(_: unknown, form: FormData): Promise<Result> {
  const s = await requireArea("dispatch");
  const m = await todaysManifest();
  const rider = String(form.get("rider") || "").trim();
  const note = String(form.get("note") || "").trim();
  if (!rider) return { ok: false, error: "Write the rider's name" };
  const waiting = await db.select({ id: orders.id }).from(orders).where(eq(orders.status, "cn_assigned"));
  if (waiting.length > 0 && !note)
    return { ok: false, error: `${waiting.length} packed parcel(s) not scanned. Scan them, or write a note why they stay.` };
  if (waiting.length > 0 && !["admin", "manager"].includes(s.role))
    return { ok: false, error: "Closing with unscanned parcels needs a manager" };
  await db.update(manifests).set({ riderName: rider, closeNote: note || null, closedAt: new Date(), closedBy: s.uid }).where(eq(manifests.id, m.id));
  await audit(s.uid, "manifest_closed", "manifest", m.id, { rider, note, unscanned: waiting.length });
  revalidatePath("/dispatch");
  return { ok: true };
}

// ---------------- Users ----------------

export async function createUser(_: unknown, form: FormData): Promise<Result> {
  const s = await requireArea("users");
  const name = String(form.get("name") || "").trim();
  const badge = String(form.get("badge") || "").trim().toUpperCase();
  const pin = String(form.get("pin") || "");
  const role = String(form.get("role") || "") as Role;
  if (!name || !badge) return { ok: false, error: "Name and badge are required" };
  if (!/^\d{4,8}$/.test(pin)) return { ok: false, error: "PIN must be 4 to 8 digits" };
  try {
    const [u] = await db.insert(users).values({ name, badgeCode: badge, pinHash: await bcrypt.hash(pin, 10), role }).returning();
    await audit(s.uid, "user_created", "user", u.id, { name, badge, role });
  } catch {
    return { ok: false, error: "That badge code is already used" };
  }
  revalidatePath("/users");
  return { ok: true };
}

export async function setUserActive(id: number, active: boolean) {
  const s = await requireArea("users");
  await db.update(users).set({ active }).where(eq(users.id, id));
  await audit(s.uid, active ? "user_enabled" : "user_disabled", "user", id);
  revalidatePath("/users");
}

export async function whoAmI() {
  return getSession();
}
