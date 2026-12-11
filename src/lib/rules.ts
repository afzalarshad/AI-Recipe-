// Pure business rules. No database access here, so they are easy to test.

/** Normalise a Pakistani mobile number to 03XXXXXXXXX, or null if it is not one. */
export function normalisePkMobile(raw: string | null | undefined): string | null {
  if (!raw) return null;
  let d = raw.replace(/\D/g, "");
  if (d.startsWith("0092")) d = d.slice(4);
  else if (d.startsWith("92")) d = d.slice(2);
  else if (d.startsWith("0")) d = d.slice(1);
  if (/^3\d{9}$/.test(d)) return "0" + d;
  return null;
}

const VAGUE_ADDRESS = [
  /^near\b/i,
  /^nearby\b/i,
  /^same\b/i,
  /^n\/?a$/i,
  /^test\b/i,
  /^xyz/i,
  /^abc/i,
  /^\.+$/,
  /^-+$/,
];

export type AddressInput = {
  address1?: string | null;
  address2?: string | null;
  city?: string | null;
};

/** Returns a list of problems with a shipping address (empty = looks deliverable). */
export function addressProblems(a: AddressInput, knownCities?: Set<string>): string[] {
  const problems: string[] = [];
  const line = `${a.address1 ?? ""} ${a.address2 ?? ""}`.trim();
  const words = line.split(/\s+/).filter(Boolean);

  if (!line) problems.push("Address is empty");
  else {
    if (line.length < 15 || words.length < 3) problems.push("Address too short");
    if (VAGUE_ADDRESS.some((r) => r.test(line))) problems.push("Address looks vague");
    if (!/\d/.test(line) && !/(house|street|st\.|road|rd|block|sector|phase|mohalla|gali|plot|flat|apartment|colony|town|village|chak)/i.test(line))
      problems.push("No house/street/block reference");
  }

  const city = (a.city ?? "").trim();
  if (!city) problems.push("City is empty");
  else if (knownCities && knownCities.size > 0 && !knownCities.has(city.toLowerCase()))
    problems.push(`City "${city}" not in Leopards city list`);

  return problems;
}

export type VerifyInput = AddressInput & {
  phone?: string | null;
  financialStatus?: string | null;
  riskLevel?: string | null;
  duplicateOpenOrders?: number;
};

/** Runs every automatic check. Empty result = release straight to packing. */
export function holdReasons(o: VerifyInput, knownCities?: Set<string>): string[] {
  const reasons: string[] = [];
  if (o.financialStatus && !["paid", "partially_refunded"].includes(o.financialStatus))
    reasons.push(`Payment status is "${o.financialStatus}"`);
  if (!normalisePkMobile(o.phone)) reasons.push("Phone is not a valid Pakistani mobile");
  reasons.push(...addressProblems(o, knownCities));
  if (o.riskLevel && o.riskLevel.toUpperCase() === "HIGH") reasons.push("Shopify fraud risk is high");
  if ((o.duplicateOpenOrders ?? 0) > 0)
    reasons.push(`Same phone has ${o.duplicateOpenOrders} other open order(s) in 24h`);
  return reasons;
}

// ---------- Leopards CN stickers ----------

export type CnBook = {
  id: number;
  prefix: string;
  firstNo: number;
  lastNo: number;
  digits: number;
  status: "open" | "closed";
};

/** Split a scanned CN like "LE0012345" into prefix and number. */
export function parseCn(raw: string): { prefix: string; num: number; digits: number } | null {
  const s = raw.trim().toUpperCase();
  const m = /^([A-Z]*)(\d{4,20})$/.exec(s);
  if (!m) return null;
  const num = Number(m[2]);
  if (!Number.isSafeInteger(num)) return null;
  return { prefix: m[1], num, digits: m[2].length };
}

export function formatCn(prefix: string, num: number, digits: number) {
  return prefix + String(num).padStart(digits, "0");
}

/** Which open book a scanned CN belongs to, or why it is rejected. */
export function findBookForCn<B extends CnBook>(
  raw: string,
  books: B[],
): { ok: true; book: B; cn: string } | { ok: false; error: string } {
  const p = parseCn(raw);
  if (!p) return { ok: false, error: "Not a Leopards sticker (format not recognised)" };
  const book = books.find(
    (b) => b.prefix === p.prefix && b.digits === p.digits && p.num >= b.firstNo && p.num <= b.lastNo,
  );
  if (!book) return { ok: false, error: "Sticker is not in any registered book" };
  if (book.status !== "open") return { ok: false, error: "Sticker belongs to a closed book" };
  return { ok: true, book, cn: formatCn(p.prefix, p.num, p.digits) };
}

/** True if two inclusive ranges with the same prefix and width overlap. */
export function rangesOverlap(a: Omit<CnBook, "id" | "status">, b: Omit<CnBook, "id" | "status">) {
  if (a.prefix !== b.prefix || a.digits !== b.digits) return false;
  return a.firstNo <= b.lastNo && b.firstNo <= a.lastNo;
}

// ---------- Packing ----------

export const WEIGHT_TOLERANCE = 0.1; // ±10%, agreed in the design plan
export const DEFAULT_BOX_WEIGHT_G = 60;

export function weightCheck(expectedG: number, actualG: number, tolerance = WEIGHT_TOLERANCE) {
  const min = Math.round(expectedG * (1 - tolerance));
  const max = Math.round(expectedG * (1 + tolerance));
  return { ok: actualG >= min && actualG <= max, min, max };
}

/** Pakistan business day (Asia/Karachi) as YYYY-MM-DD. */
export function pkDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(d);
}
