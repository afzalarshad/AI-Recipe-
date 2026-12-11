"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { scanHandover } from "../actions";

export default function HandoverScanner() {
  const ref = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  return (
    <div className="space-y-3">
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          const v = ref.current!.value.trim();
          ref.current!.value = "";
          if (!v) return;
          const r = await scanHandover(v);
          setMsg(r.ok ? { ok: true, text: `${r.cn} · ${r.number} handed over` } : { ok: false, text: r.error });
          router.refresh();
          ref.current?.focus();
        }}
      >
        <label className="label text-lg">Scan each parcel in front of the rider</label>
        <input ref={ref} autoFocus className="input py-4 font-mono text-2xl" autoComplete="off" />
      </form>
      {msg && <div className={`rounded-xl p-4 text-lg font-semibold ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-600 text-white"}`}>{msg.text}</div>}
    </div>
  );
}
