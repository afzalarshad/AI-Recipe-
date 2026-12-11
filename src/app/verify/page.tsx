import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireArea } from "@/lib/auth";
import ActionForm from "@/components/action-form";
import { updateAddress, releaseHold, recheckOrder } from "../actions";

export const dynamic = "force-dynamic";

export default async function VerifyPage() {
  const s = await requireArea("verify");
  const held = await db.select().from(schema.orders).where(eq(schema.orders.status, "on_hold")).orderBy(desc(schema.orders.shopifyCreatedAt));
  const isManager = s.role === "admin" || s.role === "manager";

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Orders on hold ({held.length})</h1>
      <p className="text-stone-500">Fix the address and re-check, or release with a reason. Call the customer if anything is unclear.</p>
      {held.length === 0 && <div className="card text-stone-500">Nothing on hold. Every order passed the checks.</div>}
      {held.map((o) => (
        <div key={o.id} className="card space-y-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <a href={`/orders/${o.id}`} className="text-xl font-bold text-kun">{o.number}</a>
            <span className="text-sm text-stone-500">{o.customerName} · Rs {o.totalPkr} · {o.shopifyCreatedAt?.toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</span>
          </div>
          <ul className="list-inside list-disc text-amber-800">
            {o.holdReasons.map((r) => <li key={r}>{r}</li>)}
          </ul>
          <ActionForm action={updateAddress} className="grid gap-2 md:grid-cols-5" okText="Saved and re-checked">
            <input type="hidden" name="orderId" value={o.id} />
            <input name="address1" defaultValue={o.address1 ?? ""} className="input md:col-span-2" placeholder="Address" />
            <input name="address2" defaultValue={o.address2 ?? ""} className="input" placeholder="Area / landmark" />
            <input name="city" defaultValue={o.city ?? ""} className="input" placeholder="City" />
            <input name="phone" defaultValue={o.phone ?? ""} className="input" placeholder="Phone" />
            <button className="btn-ghost md:col-span-5 md:justify-self-start">Save and re-check</button>
          </ActionForm>
          <div className="flex flex-wrap items-start gap-3">
            <form action={recheckOrder.bind(null, o.id)}><button className="btn-ghost">Re-check</button></form>
            <ActionForm action={releaseHold} className="flex flex-1 flex-wrap gap-2">
              <input type="hidden" name="orderId" value={o.id} />
              <input name="note" className="input flex-1" placeholder="Why it is safe to release (e.g. called customer, address confirmed)" />
              {!isManager && (
                <>
                  <input name="badge" className="input w-36" placeholder="Manager badge" />
                  <input name="pin" type="password" className="input w-24" placeholder="PIN" />
                </>
              )}
              <button className="btn">Release</button>
            </ActionForm>
          </div>
        </div>
      ))}
    </div>
  );
}
