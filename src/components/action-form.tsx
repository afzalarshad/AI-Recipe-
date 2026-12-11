"use client";

import { useActionState, useEffect, useRef } from "react";

type R = { ok: true } | { ok: false; error: string } | null;

/** A form bound to a server action that shows the error, and clears itself on success. */
export default function ActionForm({
  action,
  children,
  className,
  okText,
}: {
  action: (prev: unknown, form: FormData) => Promise<R>;
  children: React.ReactNode;
  className?: string;
  okText?: string;
}) {
  const [state, run, pending] = useActionState(action, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={run} className={className}>
      <fieldset disabled={pending} className="contents">{children}</fieldset>
      {state && !state.ok && <p className="text-sm font-medium text-red-600">{state.error}</p>}
      {state?.ok && okText && <p className="text-sm font-medium text-green-700">{okText}</p>}
    </form>
  );
}
