import { eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { db, schema } from "@/db";
import { requireArea } from "@/lib/auth";
import Barcode from "@/components/barcode";
import PrintOnLoad from "@/components/print-on-load";

export default async function Label({ params }: { params: Promise<{ id: string }> }) {
  await requireArea("pack");
  const id = Number((await params).id);
  const o = await db.query.orders.findFirst({ where: eq(schema.orders.id, id) });
  const p = await db.query.packages.findFirst({ where: eq(schema.packages.orderId, id) });
  if (!o || !p?.cn) notFound();
  const lines = await db.select().from(schema.orderLines).where(eq(schema.orderLines.orderId, id));
  const pieces = lines.reduce((s, l) => s + l.qtyOrdered, 0);

  return (
    <div className="mx-auto bg-white p-4 text-black" style={{ width: "4in", minHeight: "6in" }}>
      <PrintOnLoad />
      <style>{`@page { size: 4in 6in; margin: 0 } header { display: none }`}</style>
      <div className="flex items-center justify-between border-b-2 border-black pb-2">
        <b className="text-xl">KUN FOODS</b>
        <span className="text-sm">Leopards Courier</span>
      </div>
      <div className="py-3 text-center"><Barcode value={p.cn} height={70} /></div>
      <div className="border-y-2 border-black py-2">
        <div className="text-xs uppercase">Deliver to</div>
        <div className="text-lg font-bold">{o.customerName}</div>
        <div>{o.address1}</div>
        {o.address2 && <div>{o.address2}</div>}
        <div className="text-xl font-bold uppercase">{o.city}</div>
        <div className="font-mono">{o.phone}</div>
      </div>
      <div className="grid grid-cols-3 gap-2 py-2 text-sm">
        <div><div className="text-xs">Order</div><b>{o.number}</b></div>
        <div><div className="text-xs">Pieces</div><b>{pieces}</b></div>
        <div><div className="text-xs">Weight</div><b>{((p.actualWeightG ?? 0) / 1000).toFixed(2)} kg</b></div>
        <div className="col-span-3"><div className="text-xs">Amount to collect</div><b>Rs 0 (prepaid)</b></div>
      </div>
      <div className="pt-2 text-center"><Barcode value={o.number.replace("#", "")} height={35} width={1.5} /></div>
      <div className="pt-1 text-center text-xs">Return to: Kun Foods · 0300 1580039</div>
    </div>
  );
}
