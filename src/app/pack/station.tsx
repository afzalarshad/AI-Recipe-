"use client";

import { useEffect, useRef, useState } from "react";
import { loadOrderForPack, logPackError, completePack, assignCn, type PackOrder } from "../actions";

type Stage = "order" | "items" | "weight" | "cn" | "done";

function beep(ok: boolean) {
  try {
    const ctx = new AudioContext();
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.value = ok ? 880 : 180;
    o.type = ok ? "sine" : "square";
    g.gain.value = 0.15;
    o.connect(g).connect(ctx.destination);
    o.start();
    o.stop(ctx.currentTime + (ok ? 0.08 : 0.4));
  } catch {}
}

export default function PackStation({ packer, station }: { packer: string; station: string }) {
  const [stage, setStage] = useState<Stage>("order");
  const [order, setOrder] = useState<PackOrder | null>(null);
  const [counts, setCounts] = useState<Record<number, number>>({});
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [weight, setWeight] = useState("");
  const [override, setOverride] = useState({ badge: "", pin: "", reason: "" });
  const [needOverride, setNeedOverride] = useState(false);
  const [doneInfo, setDoneInfo] = useState<{ cn: string; shopify: string } | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
  }, [stage, busy, msg]);

  const say = (ok: boolean, text: string) => {
    beep(ok);
    setMsg({ ok, text });
  };

  const reset = () => {
    setStage("order");
    setOrder(null);
    setCounts({});
    setWeight("");
    setNeedOverride(false);
    setOverride({ badge: "", pin: "", reason: "" });
    setDoneInfo(null);
  };

  const totalNeeded = order?.lines.reduce((s, l) => s + l.qty, 0) ?? 0;
  const totalScanned = Object.values(counts).reduce((s, n) => s + n, 0);

  async function onScan(raw: string) {
    const code = raw.trim();
    if (!code || busy) return;
    setBusy(true);
    try {
      if (stage === "order" || stage === "done") {
        reset();
        const r = await loadOrderForPack(code);
        if (!r.ok) return say(false, r.error);
        setOrder(r.order);
        if (r.order.status === "packed") {
          setStage("cn");
          return say(true, `${r.order.number} is packed. Scan the Leopards sticker.`);
        }
        setStage("items");
        return say(true, `${r.order.number} loaded. Scan every item.`);
      }

      if (stage === "items" && order) {
        const line = order.lines.find((l) => l.barcode && l.barcode.toUpperCase() === code.toUpperCase());
        if (!line) {
          void logPackError(order.id, "not_in_order", code);
          return say(false, `WRONG ITEM: ${code} is not in this order. Take it out.`);
        }
        const have = counts[line.id] ?? 0;
        if (have >= line.qty) {
          void logPackError(order.id, "extra_unit", code);
          return say(false, `TOO MANY: ${line.title} needs only ${line.qty}. Take one out.`);
        }
        const next = { ...counts, [line.id]: have + 1 };
        setCounts(next);
        const done = order.lines.every((l) => (next[l.id] ?? 0) === l.qty);
        if (done) {
          setStage("weight");
          return say(true, "All items scanned. Put the box on the scale.");
        }
        return say(true, `${line.title}: ${have + 1} of ${line.qty}`);
      }

      if (stage === "cn" && order) {
        const r = await assignCn(order.id, code);
        if (!r.ok) return say(false, r.error);
        setDoneInfo({ cn: r.cn, shopify: r.shopify });
        setStage("done");
        window.open(`/label/${order.id}`, "_blank", "width=480,height=720");
        return say(true, `Done: ${order.number} → ${r.cn}. Scan the next order.`);
      }
    } finally {
      setBusy(false);
    }
  }

  async function submitWeight() {
    if (!order) return;
    const g = Math.round(Number(weight));
    if (!g) return say(false, "Enter the weight in grams");
    setBusy(true);
    const r = await completePack({
      orderId: order.id,
      counts,
      actualWeightG: g,
      override: needOverride ? override : undefined,
    });
    setBusy(false);
    if (!r.ok) {
      if (r.error.startsWith("Weight")) setNeedOverride(true);
      return say(false, r.error);
    }
    setStage("cn");
    say(true, "Packed. Stick the next Leopards sticker on the box and scan it.");
  }

  const prompt =
    stage === "order" || stage === "done" ? "Scan order slip" : stage === "items" ? "Scan item" : stage === "cn" ? "Scan Leopards sticker" : "";

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-sm text-stone-500">
        <span>Pack station {station} · {packer}</span>
        {order && stage !== "done" && <button className="btn-ghost text-sm" onClick={reset}>Cancel this order</button>}
      </div>

      {stage !== "weight" && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const v = input.current!.value;
            input.current!.value = "";
            void onScan(v);
          }}
        >
          <label className="label text-lg">{prompt}</label>
          <input ref={input} className="input py-4 font-mono text-2xl" autoComplete="off" disabled={busy} />
        </form>
      )}

      {msg && (
        <div className={`rounded-xl p-5 text-xl font-semibold ${msg.ok ? "bg-green-50 text-green-800" : "bg-red-600 text-white"}`}>{msg.text}</div>
      )}

      {order && (
        <div className="card">
          <div className="mb-4 flex items-baseline justify-between">
            <div>
              <div className="text-3xl font-bold">{order.number}</div>
              <div className="text-stone-500">{order.customerName} · {order.city}</div>
            </div>
            <div className="text-right text-2xl font-bold">
              {totalScanned} / {totalNeeded}
              <div className="text-sm font-normal text-stone-500">items scanned</div>
            </div>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {order.lines.map((l) => {
              const n = counts[l.id] ?? 0;
              const full = n === l.qty || stage === "cn" || stage === "done";
              return (
                <div key={l.id} className={`flex items-center gap-4 rounded-lg border-2 p-3 ${full ? "border-green-500 bg-green-50" : "border-stone-200"}`}>
                  {l.imageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={l.imageUrl} alt="" className="h-20 w-20 rounded object-cover" />
                  ) : (
                    <div className="flex h-20 w-20 items-center justify-center rounded bg-cream text-xs text-stone-400">no photo</div>
                  )}
                  <div className="flex-1">
                    <div className="text-lg font-semibold">{l.title}</div>
                    {l.variantTitle && <div className="text-stone-500">{l.variantTitle}</div>}
                    <div className="font-mono text-xs text-stone-400">{l.barcode ?? "NO BARCODE"}</div>
                  </div>
                  <div className="text-3xl font-bold">{full ? l.qty : n}<span className="text-lg text-stone-400">/{l.qty}</span></div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {stage === "weight" && order && (
        <div className="card space-y-3">
          <div className="text-lg">
            Expected weight: <b>{order.expectedWeightG} g</b> (±10%: {Math.round(order.expectedWeightG * 0.9)}–{Math.round(order.expectedWeightG * 1.1)} g)
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submitWeight();
            }}
            className="space-y-3"
          >
            <label className="label">Scale reading (grams)</label>
            <input autoFocus value={weight} onChange={(e) => setWeight(e.target.value)} inputMode="numeric" className="input py-3 font-mono text-2xl" />
            {needOverride && (
              <div className="grid gap-2 rounded-lg bg-amber-50 p-3 md:grid-cols-3">
                <div className="md:col-span-3 text-sm font-medium text-amber-800">Recount first. If the box is right, a supervisor can approve:</div>
                <input className="input" placeholder="Supervisor badge" value={override.badge} onChange={(e) => setOverride({ ...override, badge: e.target.value })} />
                <input className="input" type="password" placeholder="PIN" value={override.pin} onChange={(e) => setOverride({ ...override, pin: e.target.value })} />
                <input className="input" placeholder="Reason" value={override.reason} onChange={(e) => setOverride({ ...override, reason: e.target.value })} />
              </div>
            )}
            <button className="btn text-lg" disabled={busy}>Confirm weight</button>
          </form>
        </div>
      )}

      {stage === "done" && doneInfo && order && (
        <div className="card">
          <div className="text-lg">CN <b className="font-mono">{doneInfo.cn}</b> · {doneInfo.shopify}</div>
          <a className="btn-ghost mt-3" href={`/label/${order.id}`} target="_blank">Reprint label</a>
        </div>
      )}
    </div>
  );
}
