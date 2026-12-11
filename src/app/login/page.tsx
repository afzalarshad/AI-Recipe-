"use client";

import { useActionState } from "react";
import { login } from "../actions";

export default function LoginPage() {
  const [state, action, pending] = useActionState(login, null);
  return (
    <div className="mx-auto mt-16 max-w-sm">
      <h1 className="mb-1 text-3xl font-bold text-kun">Kun OMS</h1>
      <p className="mb-6 text-stone-500">Scan your badge, then enter your PIN.</p>
      <form action={action} className="card space-y-4">
        <div>
          <label className="label">Badge</label>
          <input name="badge" className="input text-lg" autoFocus autoComplete="off" required />
        </div>
        <div>
          <label className="label">PIN</label>
          <input name="pin" type="password" inputMode="numeric" className="input text-lg" required />
        </div>
        <div>
          <label className="label">Station (optional)</label>
          <input name="station" className="input" placeholder="PACK-1" />
        </div>
        {state && !state.ok && <p className="text-sm font-medium text-red-600">{state.error}</p>}
        <button className="btn w-full" disabled={pending}>{pending ? "Checking…" : "Log in"}</button>
      </form>
    </div>
  );
}
