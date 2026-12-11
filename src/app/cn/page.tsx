import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireArea } from "@/lib/auth";
import { formatCn } from "@/lib/rules";
import ActionForm from "@/components/action-form";
import { registerBook, voidCn } from "../actions";
import ProductSync from "./product-sync";

export const dynamic = "force-dynamic";

export default async function CnPage() {
  await requireArea("cn");
  const books = await db.select().from(schema.cnBooks).orderBy(desc(schema.cnBooks.receivedAt));
  const usage = await db
    .select({ bookId: schema.cnNumbers.bookId, status: schema.cnNumbers.status, n: sql<number>`count(*)::int` })
    .from(schema.cnNumbers)
    .groupBy(schema.cnNumbers.bookId, schema.cnNumbers.status);
  const voids = await db.select().from(schema.cnNumbers).where(eq(schema.cnNumbers.status, "void")).orderBy(desc(schema.cnNumbers.at)).limit(20);

  // Average daily use over the last 14 days, for the "days left" estimate.
  const [{ perDay }] = await db
    .select({ perDay: sql<number>`coalesce(count(*)::float / 14, 0)` })
    .from(schema.cnNumbers)
    .where(sql`${schema.cnNumbers.at} > now() - interval '14 days'`);

  let totalLeft = 0;
  const rows = books.map((b) => {
    const used = usage.find((u) => u.bookId === b.id && u.status === "used")?.n ?? 0;
    const voided = usage.find((u) => u.bookId === b.id && u.status === "void")?.n ?? 0;
    const size = b.lastNo - b.firstNo + 1;
    const left = size - used - voided;
    if (b.status === "open") totalLeft += left;
    return { b, used, voided, size, left };
  });
  const daysLeft = perDay > 0 ? Math.floor(totalLeft / perDay) : null;

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold">Leopards CN sticker books</h1>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card"><div className="text-sm text-stone-500">Stickers in stock</div><div className="text-3xl font-bold">{totalLeft}</div></div>
        <div className="card"><div className="text-sm text-stone-500">Used per day (14-day average)</div><div className="text-3xl font-bold">{perDay.toFixed(1)}</div></div>
        <div className="card">
          <div className="text-sm text-stone-500">Days of stock left</div>
          <div className={`text-3xl font-bold ${daysLeft !== null && daysLeft < 7 ? "text-red-600" : ""}`}>{daysLeft ?? "—"}</div>
          {daysLeft !== null && daysLeft < 7 && <div className="text-sm text-red-600">Request a new book from Leopards now</div>}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card">
          <h2 className="mb-3 font-semibold">Register a new book</h2>
          <ActionForm action={registerBook} className="space-y-3" okText="Book registered">
            <div><label className="label">Book name</label><input name="label" className="input" placeholder="e.g. Book 12, Dec 2026" /></div>
            <div><label className="label">Scan the FIRST sticker</label><input name="first" className="input font-mono" autoComplete="off" /></div>
            <div><label className="label">Scan the LAST sticker</label><input name="last" className="input font-mono" autoComplete="off" /></div>
            <button className="btn">Register book</button>
          </ActionForm>
        </div>
        <div className="card">
          <h2 className="mb-3 font-semibold">Void a sticker</h2>
          <p className="mb-3 text-sm text-stone-500">Torn, misprinted or stuck on the wrong box. A voided sticker can never be used again. If it was on an order, that order goes back to &ldquo;packed&rdquo; for a new sticker.</p>
          <ActionForm action={voidCn} className="space-y-3" okText="Sticker voided">
            <div><label className="label">Scan the sticker</label><input name="cn" className="input font-mono" autoComplete="off" /></div>
            <div><label className="label">Reason</label><input name="reason" className="input" /></div>
            <button className="btn">Void sticker</button>
          </ActionForm>
        </div>
      </div>

      <div className="card overflow-x-auto p-0">
        <table className="w-full">
          <thead><tr><th className="th">Book</th><th className="th">Range</th><th className="th">Size</th><th className="th">Used</th><th className="th">Void</th><th className="th">Left</th><th className="th">Status</th></tr></thead>
          <tbody>
            {rows.map(({ b, used, voided, size, left }) => (
              <tr key={b.id}>
                <td className="td font-medium">{b.label}</td>
                <td className="td font-mono">{formatCn(b.prefix, b.firstNo, b.digits)} – {formatCn(b.prefix, b.lastNo, b.digits)}</td>
                <td className="td">{size}</td><td className="td">{used}</td><td className="td">{voided}</td>
                <td className="td font-semibold">{left}</td><td className="td">{b.status}</td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td className="td text-stone-500" colSpan={7}>No books yet. Register the first book from Leopards.</td></tr>}
          </tbody>
        </table>
      </div>

      {voids.length > 0 && (
        <div className="card">
          <h2 className="mb-2 font-semibold">Recently voided</h2>
          <ul className="space-y-1 text-sm">{voids.map((v) => <li key={v.id}><span className="font-mono">{v.cn}</span> — {v.voidReason}</li>)}</ul>
        </div>
      )}

      <ProductSync />
    </div>
  );
}
