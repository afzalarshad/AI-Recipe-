import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { pkDay } from "./rules";

export type ManifestRow = {
  cn: string;
  number: string;
  orderId: number;
  consignee: string | null;
  phone: string | null;
  address: string;
  city: string | null;
  pieces: number;
  weightKg: number;
  scannedAt: Date | null;
};

/** Today's manifest: parcels scanned today, plus every packed parcel still waiting. */
export async function manifestRows(day = pkDay()) {
  const m = await db.query.manifests.findFirst({
    where: and(eq(schema.manifests.day, day), eq(schema.manifests.courier, "Leopards")),
  });
  const rows = (await db.execute(sql`
    select p.cn, o.number, o.id as "orderId", o.customer_name as consignee, o.phone,
      concat_ws(', ', o.address1, o.address2) as address, o.city,
      (select coalesce(sum(qty_ordered),0)::int from order_lines l where l.order_id = o.id) as pieces,
      round(coalesce(p.actual_weight_g,0) / 1000.0, 2)::float as "weightKg",
      mi.scanned_at as "scannedAt"
    from packages p
    join orders o on o.id = p.order_id
    left join manifest_items mi on mi.package_id = p.id
    where p.cn is not null and (
      o.status = 'cn_assigned' or mi.manifest_id = ${m?.id ?? -1}
    )
    order by mi.scanned_at nulls first, o.city, o.number
  `)) as unknown as ManifestRow[];
  return { manifest: m ?? null, rows, day };
}

export function toCsv(rows: ManifestRow[]) {
  const head = ["CN", "Order", "Consignee", "Phone", "Address", "City", "Pieces", "Weight (kg)", "COD amount"];
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return [head, ...rows.map((r) => [r.cn, r.number, r.consignee, r.phone, r.address, r.city, r.pieces, r.weightKg, 0])]
    .map((line) => line.map(esc).join(","))
    .join("\r\n");
}
