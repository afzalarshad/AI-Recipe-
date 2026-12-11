import { and, desc, eq, isNotNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireArea } from "@/lib/auth";

export const dynamic = "force-dynamic";

const STAGES = [
  { key: "on_hold", label: "On hold", href: "/verify", tone: "text-amber-700" },
  { key: "released", label: "Ready to pack", href: "/pack", tone: "text-stone-900" },
  { key: "packed", label: "Packed, no sticker", href: "/pack", tone: "text-amber-700" },
  { key: "cn_assigned", label: "Waiting for rider", href: "/dispatch", tone: "text-stone-900" },
  { key: "handed_over", label: "Handed over", href: "/dispatch", tone: "text-green-700" },
] as const;

function age(d: Date | null) {
  if (!d) return "—";
  const h = (Date.now() - d.getTime()) / 3600000;
  return h < 1 ? `${Math.round(h * 60)} min` : `${h.toFixed(1)} h`;
}

export default async function Dashboard({ searchParams }: { searchParams: Promise<{ q?: string; denied?: string }> }) {
  await requireArea("dashboard");
  const { q, denied } = await searchParams;
  const { orders } = schema;

  const counts = await db.select({ status: orders.status, n: sql<number>`count(*)::int` }).from(orders).groupBy(orders.status);
  const count = (k: string) => counts.find((c) => c.status === k)?.n ?? 0;

  const [oldest] = await db
    .select({ number: orders.number, createdAt: orders.shopifyCreatedAt })
    .from(orders)
    .where(sql`${orders.status} in ('new','verifying','on_hold','released','packed')`)
    .orderBy(orders.shopifyCreatedAt)
    .limit(1);

  const books = await db.select().from(schema.cnBooks).where(eq(schema.cnBooks.status, "open"));
  const [{ used }] = await db
    .select({ used: sql<number>`count(*)::int` })
    .from(schema.cnNumbers)
    .innerJoin(schema.cnBooks, eq(schema.cnBooks.id, schema.cnNumbers.bookId))
    .where(eq(schema.cnBooks.status, "open"));
  const cnLeft = books.reduce((s, b) => s + (b.lastNo - b.firstNo + 1), 0) - used;

  const errors = await db
    .select({ id: orders.id, number: orders.number, err: orders.fulfilmentError })
    .from(orders)
    .where(and(eq(orders.fulfilledInShopify, false), isNotNull(orders.fulfilmentError)))
    .limit(20);

  const results = q
    ? await db
        .select()
        .from(orders)
        .where(
          sql`${orders.number} ilike ${"%" + q.replace(/^#/, "") + "%"} or ${orders.phone} ilike ${"%" + q + "%"} or ${orders.customerName} ilike ${"%" + q + "%"} or ${orders.id} in (select order_id from packages where cn ilike ${"%" + q + "%"})`,
        )
        .orderBy(desc(orders.createdAt))
        .limit(25)
    : [];

  return (
    <div className="space-y-6">
      {denied && <p className="rounded-lg bg-amber-50 p-3 text-amber-800">Your role cannot open {denied}.</p>}
      <form className="flex gap-2">
        <input name="q" defaultValue={q} className="input text-lg" placeholder="Search order number, phone, name or CN" />
        <button className="btn">Search</button>
      </form>

      {q && (
        <div className="card overflow-x-auto p-0">
          <table className="w-full">
            <thead><tr><th className="th">Order</th><th className="th">Customer</th><th className="th">City</th><th className="th">Status</th></tr></thead>
            <tbody>
              {results.map((o) => (
                <tr key={o.id}>
                  <td className="td"><a className="font-semibold text-kun" href={`/orders/${o.id}`}>{o.number}</a></td>
                  <td className="td">{o.customerName} · {o.phone}</td>
                  <td className="td">{o.city}</td>
                  <td className="td">{o.status.replace("_", " ")}</td>
                </tr>
              ))}
              {results.length === 0 && <tr><td className="td text-stone-500" colSpan={4}>Nothing found</td></tr>}
            </tbody>
          </table>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
        {STAGES.map((s) => (
          <a key={s.key} href={s.href} className="card hover:border-kun">
            <div className="text-sm text-stone-500">{s.label}</div>
            <div className={`text-4xl font-bold ${s.tone}`}>{count(s.key)}</div>
          </a>
        ))}
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <div className="card">
          <div className="text-sm text-stone-500">Oldest order not yet shipped</div>
          <div className="text-2xl font-bold">{oldest ? `${oldest.number} · ${age(oldest.createdAt)}` : "None"}</div>
        </div>
        <div className="card">
          <div className="text-sm text-stone-500">Leopards stickers in stock</div>
          <div className={`text-2xl font-bold ${cnLeft < 50 ? "text-red-600" : ""}`}>{cnLeft}</div>
          {cnLeft < 50 && <div className="text-sm text-red-600">Ask Leopards for a new book</div>}
        </div>
        <div className="card">
          <div className="text-sm text-stone-500">Cancelled orders (all time)</div>
          <div className="text-2xl font-bold">{count("cancelled")}</div>
        </div>
      </div>

      {errors.length > 0 && (
        <div className="card border-red-200">
          <h2 className="mb-2 font-semibold text-red-700">Shopify not updated ({errors.length})</h2>
          <p className="mb-2 text-sm text-stone-500">Retried automatically by the daily sync.</p>
          <ul className="space-y-1 text-sm">
            {errors.map((e) => (
              <li key={e.id}><a className="font-medium text-kun" href={`/orders/${e.id}`}>{e.number}</a> — {e.err}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
