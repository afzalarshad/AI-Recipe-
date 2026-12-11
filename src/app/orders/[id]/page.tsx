import { and, desc, eq, inArray } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { requireArea } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  await requireArea("dashboard");
  const id = Number((await params).id);
  const o = await db.query.orders.findFirst({ where: eq(schema.orders.id, id) });
  if (!o) notFound();
  const lines = await db.select().from(schema.orderLines).where(eq(schema.orderLines.orderId, id));
  const pkg = await db.query.packages.findFirst({ where: eq(schema.packages.orderId, id) });
  const events = await db
    .select({ a: schema.auditLog, who: schema.users.name })
    .from(schema.auditLog)
    .leftJoin(schema.users, eq(schema.users.id, schema.auditLog.actorId))
    .where(and(eq(schema.auditLog.entity, "order"), eq(schema.auditLog.entityId, String(id))))
    .orderBy(desc(schema.auditLog.at));
  const packer = pkg?.packedBy ? await db.query.users.findFirst({ where: eq(schema.users.id, pkg.packedBy) }) : null;
  const cnHistory = await db.select().from(schema.cnNumbers).where(inArray(schema.cnNumbers.orderId, [id]));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h1 className="text-3xl font-bold">{o.number}</h1>
        <span className="rounded-full bg-cream px-3 py-1 font-medium text-kun">{o.status.replace("_", " ")}</span>
      </div>
      <div className="grid gap-4 md:grid-cols-3">
        <div className="card">
          <h2 className="mb-2 font-semibold">Customer</h2>
          <div>{o.customerName}</div><div className="font-mono">{o.phone}</div>
          <div>{o.address1}</div>{o.address2 && <div>{o.address2}</div>}<div className="font-semibold">{o.city}</div>
          <div className="mt-2 text-sm text-stone-500">Rs {o.totalPkr} · {o.financialStatus}</div>
        </div>
        <div className="card">
          <h2 className="mb-2 font-semibold">Parcel</h2>
          {pkg ? (
            <>
              <div>CN: <b className="font-mono">{pkg.cn ?? "not yet"}</b></div>
              <div>Weight: {pkg.actualWeightG} g (expected {pkg.expectedWeightG} g)</div>
              <div>Packed by: {packer?.name ?? "—"}</div>
              <div>Packed at: {pkg.packedAt?.toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</div>
              <div>Shopify: {o.fulfilledInShopify ? "fulfilled" : o.fulfilmentError ?? "pending"}</div>
              {cnHistory.filter((c) => c.status === "void").map((c) => <div key={c.id} className="text-sm text-stone-500">Voided {c.cn}: {c.voidReason}</div>)}
            </>
          ) : <div className="text-stone-500">Not packed</div>}
        </div>
        <div className="card">
          <h2 className="mb-2 font-semibold">Items</h2>
          <ul className="space-y-1">{lines.map((l) => <li key={l.id}>{l.qtyOrdered} × {l.title}{l.variantTitle ? ` (${l.variantTitle})` : ""} <span className="font-mono text-xs text-stone-400">{l.barcode}</span></li>)}</ul>
          {o.holdReasons.length > 0 && <div className="mt-2 text-sm text-amber-700">Checks: {o.holdReasons.join("; ")}</div>}
        </div>
      </div>
      <div className="card p-0">
        <h2 className="px-4 pt-4 font-semibold">Timeline</h2>
        <table className="w-full"><tbody>
          {events.map(({ a, who }) => (
            <tr key={a.id}>
              <td className="td whitespace-nowrap text-stone-500">{a.at.toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</td>
              <td className="td font-medium">{a.action.replaceAll("_", " ")}</td>
              <td className="td">{who ?? "system"}</td>
              <td className="td font-mono text-xs text-stone-500">{a.data ? JSON.stringify(a.data) : ""}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
    </div>
  );
}
