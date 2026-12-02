"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, CircleAlert, Plus } from "lucide-react";
import { saveCommissionRates, saveCommissionRep } from "@/app/(app)/commissions/actions";
import { BATT_RS, type CommRates as Rates } from "@/lib/commissions";

type Msg = { ok: boolean; text: string } | null;
const Note = ({ msg }: { msg: Msg }) =>
  msg ? (
    <span className="tiny" style={{ color: msg.ok ? "var(--ok-text)" : "var(--err-text)", display: "inline-flex", gap: 4, alignItems: "center" }}>
      {msg.ok ? <Check size={12} /> : <CircleAlert size={12} />} {msg.text}
    </span>
  ) : null;

/** Admins: who's on commission and their foam rate per set. */
export function CommReps({ reps, staff }: { reps: { user_id: string; name: string; foam_per_set: number; active: boolean }[]; staff: { id: string; name: string; rep: boolean }[] }) {
  const router = useRouter();
  const [rates, setRates] = useState<Record<string, string>>(Object.fromEntries(reps.map((r) => [r.user_id, String(r.foam_per_set)])));
  const [add, setAdd] = useState("");
  const [addFoam, setAddFoam] = useState("10");
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, go] = useTransition();
  const save = (user: string, foam: string, active: boolean, done: string) =>
    go(async () => {
      setMsg(null);
      const r = await saveCommissionRep({ user, foam, active });
      setMsg(r.ok ? { ok: true, text: done } : { ok: false, text: r.error });
      if (r.ok) router.refresh();
    });
  const on = new Set(reps.map((r) => r.user_id));
  const choices = staff.filter((p) => !on.has(p.id)).sort((a, b) => Number(b.rep) - Number(a.rep) || a.name.localeCompare(b.name));

  return (
    <div className="col" style={{ gap: 10 }}>
      {reps.map((r) => (
        <div key={r.user_id} className="row wrap comm-rep" style={{ gap: 8, alignItems: "center" }}>
          <b className="grow" style={{ minWidth: 140 }}>{r.name}</b>
          <span className="cp-money"><span>$</span><input className="input sm" inputMode="decimal" style={{ width: 80 }} value={rates[r.user_id] ?? ""} aria-label={`${r.name} foam per set`}
            onChange={(e) => setRates({ ...rates, [r.user_id]: e.target.value.replace(/[^\d.]/g, "") })} /></span>
          <span className="tiny faint">per set</span>
          <button type="button" className="btn sm" disabled={pending} onClick={() => save(r.user_id, rates[r.user_id] ?? "0", r.active, `${r.name} saved.`)}>Save</button>
          <button type="button" className="b2 quiet sm" disabled={pending} onClick={() => save(r.user_id, rates[r.user_id] ?? "0", !r.active, r.active ? `${r.name} is off commissions.` : `${r.name} is back on.`)}>
            {r.active ? "Take off" : "Put back on"}
          </button>
        </div>
      ))}
      <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
        <select className="select sm" value={add} onChange={(e) => setAdd(e.target.value)} aria-label="Add a rep" style={{ minWidth: 200 }}>
          <option value="">Add a rep…</option>
          {choices.map((p) => <option key={p.id} value={p.id}>{p.name}{p.rep ? " (sales rep)" : ""}</option>)}
        </select>
        <span className="cp-money"><span>$</span><input className="input sm" inputMode="decimal" style={{ width: 80 }} value={addFoam} aria-label="Foam per set" onChange={(e) => setAddFoam(e.target.value.replace(/[^\d.]/g, ""))} /></span>
        <span className="tiny faint">per set</span>
        <button type="button" className="btn sm" disabled={pending || !add} onClick={() => { save(add, addFoam, true, "Added."); setAdd(""); }}><Plus size={15} /> Add</button>
      </div>
      <Note msg={msg} />
    </div>
  );
}

/** Admins: the rates every rep shares, and when commissions (and blow-in) start. */
export function CommRates({ rates }: { rates: Rates }) {
  const router = useRouter();
  const [v, setV] = useState<Record<string, string>>({
    start: rates.start,
    blowin_start: rates.blowin_start,
    blowin_per_bag: String(rates.blowin_per_bag),
    other_pct: String(rates.other_pct),
    late_days: String(rates.late_days),
    warn_days: String(rates.warn_days),
    ...Object.fromEntries(BATT_RS.map((r) => [`r${r}`, String(rates.batt_psf[r] ?? "")])),
  });
  const [msg, setMsg] = useState<Msg>(null);
  const [pending, go] = useTransition();
  const set = (k: string, x: string) => setV({ ...v, [k]: x });
  const num = (k: string, label: string, pre = "$", w = 90) => (
    <label className="field" style={{ minWidth: 0 }}>
      <span className="label">{label}</span>
      <span className="cp-money">{pre ? <span>{pre}</span> : null}<input className="input sm" inputMode="decimal" style={{ width: w }} value={v[k] ?? ""} onChange={(e) => set(k, e.target.value.replace(/[^\d.]/g, ""))} /></span>
    </label>
  );
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="row wrap" style={{ gap: 12 }}>
        {BATT_RS.map((r) => <span key={r}>{num(`r${r}`, `Batts R-${r} per sq ft`)}</span>)}
      </div>
      <div className="row wrap" style={{ gap: 12, alignItems: "flex-end" }}>
        {num("blowin_per_bag", "Blow-in per bag")}
        <label className="field"><span className="label">Blow-in starts</span><input className="input sm" type="date" value={v.blowin_start} onChange={(e) => set("blowin_start", e.target.value)} /></label>
        {num("other_pct", "Everything else, % of sale", "", 70)}
        {num("warn_days", "Red warning at this many days past due", "", 70)}
        {num("late_days", "No commission at this many days past due", "", 70)}
        <label className="field"><span className="label">Orders count from</span><input className="input sm" type="date" value={v.start} onChange={(e) => set("start", e.target.value)} /></label>
      </div>
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <button type="button" className="btn sm" disabled={pending} onClick={() => go(async () => {
          setMsg(null);
          const r = await saveCommissionRates(v);
          setMsg(r.ok ? { ok: true, text: "Rates saved. Every rep's numbers use them now." } : { ok: false, text: r.error });
          if (r.ok) router.refresh();
        })}>Save rates</button>
        <Note msg={msg} />
      </div>
    </div>
  );
}
