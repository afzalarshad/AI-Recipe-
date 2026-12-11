import { requireArea } from "@/lib/auth";
import { manifestRows } from "@/lib/manifest";
import PrintOnLoad from "@/components/print-on-load";

export const dynamic = "force-dynamic";

export default async function LoadSheet() {
  await requireArea("dispatch");
  const { rows, day, manifest } = await manifestRows();
  const scanned = rows.filter((r) => r.scannedAt);
  const pieces = scanned.reduce((s, r) => s + r.pieces, 0);
  const kg = scanned.reduce((s, r) => s + r.weightKg, 0);
  return (
    <div className="bg-white p-6 text-black">
      <PrintOnLoad />
      <style>{`header { display: none }`}</style>
      <h1 className="text-xl font-bold">Kun Foods · Leopards load sheet · {day}</h1>
      <p className="mb-4 text-sm">Parcels: {scanned.length} · Pieces: {pieces} · Weight: {kg.toFixed(2)} kg{manifest?.riderName ? ` · Rider: ${manifest.riderName}` : ""}</p>
      <table className="w-full border-collapse text-sm">
        <thead><tr>{["#", "CN", "Order", "Consignee", "Phone", "City", "Pcs", "Kg"].map((h) => <th key={h} className="border border-black px-2 py-1 text-left">{h}</th>)}</tr></thead>
        <tbody>
          {scanned.map((r, i) => (
            <tr key={r.cn}>
              <td className="border border-black px-2 py-1">{i + 1}</td>
              <td className="border border-black px-2 py-1 font-mono">{r.cn}</td>
              <td className="border border-black px-2 py-1">{r.number}</td>
              <td className="border border-black px-2 py-1">{r.consignee}</td>
              <td className="border border-black px-2 py-1">{r.phone}</td>
              <td className="border border-black px-2 py-1">{r.city}</td>
              <td className="border border-black px-2 py-1">{r.pieces}</td>
              <td className="border border-black px-2 py-1">{r.weightKg}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-12 grid grid-cols-2 gap-12 text-sm">
        <div className="border-t border-black pt-1">Handed over by (Kun Foods)</div>
        <div className="border-t border-black pt-1">Received by (Leopards rider): name, signature, time</div>
      </div>
    </div>
  );
}
