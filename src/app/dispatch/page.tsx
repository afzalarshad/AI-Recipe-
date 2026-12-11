import { requireArea } from "@/lib/auth";
import { manifestRows } from "@/lib/manifest";
import ActionForm from "@/components/action-form";
import { closeManifest } from "../actions";
import HandoverScanner from "./scanner";

export const dynamic = "force-dynamic";

export default async function DispatchPage() {
  await requireArea("dispatch");
  const { manifest, rows, day } = await manifestRows();
  const waiting = rows.filter((r) => !r.scannedAt);
  const scanned = rows.filter((r) => r.scannedAt);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Leopards handover · {day}</h1>
        <div className="flex gap-2">
          <a className="btn-ghost" href="/dispatch/sheet" target="_blank">Print load sheet</a>
          <a className="btn-ghost" href={`/api/manifest?day=${day}`}>Download CSV</a>
        </div>
      </div>

      {manifest?.closedAt ? (
        <div className="card bg-green-50 text-green-800">
          Closed at {manifest.closedAt.toLocaleTimeString("en-PK", { timeZone: "Asia/Karachi" })}, rider {manifest.riderName}. {manifest.closeNote}
        </div>
      ) : (
        <HandoverScanner />
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <div className="card p-0">
          <h2 className="px-4 pt-4 font-semibold text-red-700">Not scanned yet ({waiting.length})</h2>
          <table className="w-full"><tbody>
            {waiting.map((r) => (
              <tr key={r.cn} className="bg-red-50"><td className="td font-mono">{r.cn}</td><td className="td">{r.number}</td><td className="td">{r.city}</td></tr>
            ))}
            {waiting.length === 0 && <tr><td className="td text-stone-500">All packed parcels are scanned.</td></tr>}
          </tbody></table>
        </div>
        <div className="card p-0">
          <h2 className="px-4 pt-4 font-semibold text-green-700">Handed over today ({scanned.length})</h2>
          <table className="w-full"><tbody>
            {scanned.map((r) => (
              <tr key={r.cn}><td className="td font-mono">{r.cn}</td><td className="td">{r.number}</td><td className="td">{r.city}</td>
                <td className="td text-stone-500">{r.scannedAt && new Date(r.scannedAt).toLocaleTimeString("en-PK", { timeZone: "Asia/Karachi" })}</td></tr>
            ))}
          </tbody></table>
        </div>
      </div>

      {!manifest?.closedAt && (
        <div className="card">
          <h2 className="mb-3 font-semibold">Close today&rsquo;s manifest</h2>
          <ActionForm action={closeManifest} className="grid gap-2 md:grid-cols-3" okText="Manifest closed">
            <input name="rider" className="input" placeholder="Rider name" />
            <input name="note" className="input" placeholder="Note (required if parcels are left)" />
            <button className="btn">Close manifest</button>
          </ActionForm>
        </div>
      )}
    </div>
  );
}
