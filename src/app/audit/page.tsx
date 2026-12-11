import { desc, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireArea } from "@/lib/auth";

export const dynamic = "force-dynamic";

export default async function AuditPage() {
  await requireArea("audit");
  const rows = await db
    .select({ a: schema.auditLog, who: schema.users.name })
    .from(schema.auditLog)
    .leftJoin(schema.users, eq(schema.users.id, schema.auditLog.actorId))
    .orderBy(desc(schema.auditLog.at))
    .limit(300);
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold">Audit log</h1>
      <p className="text-stone-500">Every scan, override and change, newest first. Entries are never edited or deleted.</p>
      <div className="card overflow-x-auto p-0"><table className="w-full">
        <thead><tr><th className="th">Time</th><th className="th">Who</th><th className="th">Action</th><th className="th">On</th><th className="th">Details</th></tr></thead>
        <tbody>{rows.map(({ a, who }) => (
          <tr key={a.id} className={a.action.includes("error") || a.action.includes("rejected") || a.action.includes("failed") ? "bg-red-50" : ""}>
            <td className="td whitespace-nowrap text-stone-500">{a.at.toLocaleString("en-PK", { timeZone: "Asia/Karachi" })}</td>
            <td className="td">{who ?? "system"}</td>
            <td className="td font-medium">{a.action.replaceAll("_", " ")}</td>
            <td className="td">{a.entity === "order" ? <a className="text-kun" href={`/orders/${a.entityId}`}>order {a.entityId}</a> : `${a.entity} ${a.entityId ?? ""}`}</td>
            <td className="td max-w-md truncate font-mono text-xs text-stone-500">{a.data ? JSON.stringify(a.data) : ""}</td>
          </tr>
        ))}</tbody>
      </table></div>
    </div>
  );
}
