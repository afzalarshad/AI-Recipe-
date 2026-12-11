"use client";
import { useState } from "react";
import { runProductSync } from "../actions";

export default function ProductSync() {
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="card">
      <h2 className="mb-2 font-semibold">Product barcodes from Shopify</h2>
      <p className="mb-3 text-sm text-stone-500">Pulls every variant&rsquo;s barcode, weight and photo. Run after adding products or changing barcodes.</p>
      <button
        className="btn-ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          const r = await runProductSync();
          setBusy(false);
          setMsg(r.ok ? `Synced ${r.synced} variants` : r.error);
        }}
      >
        {busy ? "Syncing…" : "Sync products now"}
      </button>
      {msg && <p className="mt-2 text-sm">{msg}</p>}
    </div>
  );
}
