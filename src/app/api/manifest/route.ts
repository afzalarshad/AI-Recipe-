import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth";
import { can } from "@/lib/session";
import { manifestRows, toCsv } from "@/lib/manifest";

export async function GET(req: NextRequest) {
  const s = await getSession();
  if (!s || !can(s.role, "dispatch")) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const day = req.nextUrl.searchParams.get("day") || undefined;
  const { rows, day: d } = await manifestRows(day);
  const scanned = rows.filter((r) => r.scannedAt);
  return new NextResponse("﻿" + toCsv(scanned), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="leopards-manifest-${d}.csv"`,
    },
  });
}
