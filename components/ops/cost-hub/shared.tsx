"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";

// Cost HUB screens: a save button that shows what happened, and the small number helpers they share.

export type Res = { ok: true; id?: string; note?: string } | { ok: false; error: string };

export function useSave() {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const run = (fn: () => Promise<Res>, okText = "Saved.", after?: (r: Res) => void) =>
    start(async () => {
      setMsg(null);
      const r = await fn();
      setMsg(r.ok ? { ok: true, text: r.note ?? okText } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
      after?.(r);
    });
  return { pending, msg, run, setMsg };
}

export function Note({ msg }: { msg: { ok: boolean; text: string } | null }) {
  if (!msg) return null;
  return (
    <div className={`alert ${msg.ok ? "ok" : "err"} small`} role={msg.ok ? "status" : "alert"}>
      {msg.ok ? <CircleCheck size={16} style={{ flex: "none" }} /> : <CircleAlert size={16} style={{ flex: "none" }} />}
      <span>{msg.text}</span>
    </div>
  );
}

export const s = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
export const num = (v: string): number | null => {
  const t = v.replace(/[$,%\s]/g, "");
  if (!t) return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};
export const m2 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const m3 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;
export const int = (n: number) => Math.round(n).toLocaleString("en-US");
export const inch = (d: number) => `${d.toFixed(2)}"`;

/** A money / number box with a $ or % beside it. */
export function NumIn({ value, onChange, label, pre, post, width = 96, placeholder, disabled }: { value: string; onChange: (v: string) => void; label: string; pre?: string; post?: string; width?: number; placeholder?: string; disabled?: boolean }) {
  return (
    <span className="price-in ch-num">
      {pre ? <span aria-hidden="true">{pre}</span> : null}
      <input className="input sm" inputMode="decimal" value={value} onChange={(e) => onChange(e.target.value)} aria-label={label} placeholder={placeholder} style={{ width }} disabled={disabled} />
      {post ? <span aria-hidden="true">{post}</span> : null}
    </span>
  );
}
