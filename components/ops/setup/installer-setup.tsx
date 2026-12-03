"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CircleAlert, CircleCheck, KeyRound, Pencil, Plus, Trash2, UserRound, X } from "lucide-react";
import { PAY_ITEMS, PAY_TYPES, UNITS_FOR, payTypeLabel, unitLabel, type CrewPay, type PayItem, type PayRate, type PayUnit } from "@/lib/ops/pay";
import { removeInstaller, saveInstaller, type InstallerInput } from "@/app/(app)/ops/setup/actions";

export type SavedInstaller = {
  id: string;
  name: string;
  email: string | null;
  phone: string | null;
  title: string | null;
  profile_id: string | null;
  invited: boolean;
  oc_sets_day: number | null;
  cc_sets_day: number | null;
  bags_day: number | null;
  batt_sqft_day: number | null;
  pay: CrewPay | null;
};

const rid = () => Math.random().toString(36).slice(2, 10);
const BLANK_PAY: CrewPay = { pay_type: "hourly", hourly_rate: null, pay_note: null, rates: [] };
const BLANK: InstallerInput = { id: null, name: "", email: "", phone: "", title: "", login_role: "crew", invite: true, oc_sets_day: "", cc_sets_day: "", bags_day: "", batt_sqft_day: "", pay: BLANK_PAY };
const str = (v: number | null | undefined) => (v === null || v === undefined ? "" : String(v));

function fromSaved(c: SavedInstaller): InstallerInput {
  return {
    id: c.id,
    name: c.name,
    email: c.email ?? "",
    phone: c.phone ?? "",
    title: c.title ?? "",
    login_role: "crew",
    invite: false,
    oc_sets_day: str(c.oc_sets_day),
    cc_sets_day: str(c.cc_sets_day),
    bags_day: str(c.bags_day),
    batt_sqft_day: str(c.batt_sqft_day),
    pay: c.pay ?? BLANK_PAY,
  };
}

/** Quick rows: the usual ways contractors pay. */
const QUICK: { label: string; rows: () => PayRate[] }[] = [
  { label: "Closed cell 1\"–4\" per sq ft", rows: () => [1, 2, 3, 4].map((d) => ({ id: rid(), item: "closed_cell", unit: "sqft", depth: d, r: null, rate: 0 })) },
  { label: "Open cell 3.5\" and 5.5\" per sq ft", rows: () => [3.5, 5.5].map((d) => ({ id: rid(), item: "open_cell", unit: "sqft", depth: d, r: null, rate: 0 })) },
  { label: "Blow-in attic: one flat rate, all R-values", rows: () => [{ id: rid(), item: "blown_attic", unit: "sqft", depth: null, r: "all", rate: 0 }] },
  { label: "Net and blow walls 3.5\" (2x4) and 5.5\" (R-21)", rows: () => [3.5, 5.5].map((d) => ({ id: rid(), item: "blown_walls", unit: "sqft", depth: d, r: null, rate: 0 })) },
  { label: "Netting (its own piece rate)", rows: () => [{ id: rid(), item: "netting", unit: "sqft", depth: null, r: null, rate: 0 }] },
  { label: "Batts by R-value", rows: () => ["R-13", "R-15", "R-19", "R-21", "R-30", "R-38"].map((r) => ({ id: rid(), item: "batts", unit: "sqft", depth: null, r, rate: 0 })) },
  { label: "Removal", rows: () => [{ id: rid(), item: "removal", unit: "sqft", depth: null, r: null, rate: 0 }] },
];

/** The pay table: one row per product (and depth or R-value), its unit, and the rate. */
function PayTable({ pay, onChange }: { pay: CrewPay; onChange: (p: CrewPay) => void }) {
  const rows = pay.rates;
  const set = (i: number, p: Partial<PayRate>) => onChange({ ...pay, rates: rows.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const add = (more: PayRate[]) => onChange({ ...pay, rates: [...rows, ...more] });
  return (
    <div className="col" style={{ gap: 10 }}>
      <div className="chips wrap">
        {QUICK.map((q) => <button key={q.label} type="button" className="chip sm" onClick={() => add(q.rows())}><Plus size={12} /> {q.label}</button>)}
      </div>
      {rows.length ? (
        <div className="pay-rows">
          <div className="pay-row head"><span>Product</span><span>Pay by</span><span>Depth / R-value</span><span>Rate</span><span /></div>
          {rows.map((r, i) => {
            const by = PAY_ITEMS.find((x) => x.key === r.item)!.by;
            return (
              <div key={r.id} className="pay-row">
                <span className="col" style={{ gap: 4 }}>
                  <select className="select sm" value={r.item} onChange={(e) => { const item = e.target.value as PayItem; set(i, { item, unit: UNITS_FOR[item][0], depth: null, r: null }); }} aria-label="Product">
                    {PAY_ITEMS.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                  </select>
                  {r.item === "other" ? <input className="input sm" value={r.label ?? ""} onChange={(e) => set(i, { label: e.target.value })} placeholder="What" maxLength={60} aria-label="What" /> : null}
                </span>
                <select className="select sm" value={r.unit} onChange={(e) => set(i, { unit: e.target.value as PayUnit })} aria-label="Pay by">
                  {UNITS_FOR[r.item].map((u) => <option key={u} value={u}>{unitLabel(u)}</option>)}
                </select>
                {by === "depth" ? (
                  <input className="input sm" inputMode="decimal" value={r.depth ?? ""} onChange={(e) => set(i, { depth: e.target.value === "" ? null : Number(e.target.value) || null })} placeholder='Depth in inches' aria-label="Depth" />
                ) : by === "r" ? (
                  <span className="row" style={{ gap: 6 }}>
                    <input className="input sm" value={r.r === "all" ? "" : r.r ?? ""} disabled={r.r === "all"} onChange={(e) => set(i, { r: e.target.value })} placeholder="R-38" aria-label="R-value" />
                    <label className="check tiny" title="One rate for every R-value"><input type="checkbox" checked={r.r === "all"} onChange={(e) => set(i, { r: e.target.checked ? "all" : null })} /> All</label>
                  </span>
                ) : <span className="tiny faint">–</span>}
                <span className="pay-rate"><i>$</i><input className="input sm" inputMode="decimal" value={r.rate || ""} onChange={(e) => set(i, { rate: Number(e.target.value.replace(/[$,]/g, "")) || 0 })} placeholder="0.00" aria-label="Rate" /></span>
                <button type="button" className="to-x" onClick={() => onChange({ ...pay, rates: rows.filter((_, j) => j !== i) })} aria-label="Remove row"><X size={14} /></button>
              </div>
            );
          })}
        </div>
      ) : null}
      <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} onClick={() => add([{ id: rid(), item: "closed_cell", unit: "sqft", depth: null, r: null, rate: 0 }])}>
        <Plus size={14} /> Add a row
      </button>
      <span className="tiny faint">Foam is usually paid per sq ft at each depth (1&quot; closed cell, 2&quot;, and so on). Blow-in walls are often a sq ft rate for 3.5&quot; (2x4) and another for 5.5&quot; (R-21), with netting as its own piece rate. Batts are usually per sq ft by R-value. Removal is a service with no inventory.</span>
    </div>
  );
}

const paySummary = (p: CrewPay | null) =>
  !p ? "Pay not set" : p.pay_type === "hourly" ? `Hourly${p.hourly_rate ? ` $${p.hourly_rate}/hr` : ""}` : `${payTypeLabel(p.pay_type)} · ${p.rates.filter((r) => r.rate > 0).length} rate${p.rates.length === 1 ? "" : "s"}`;

export function InstallerSetup({ installers, beta, next }: { installers: SavedInstaller[]; beta: boolean; next: string }) {
  const router = useRouter();
  const [f, setF] = useState<InstallerInput>(BLANK);
  const [open, setOpen] = useState(!installers.length);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [busy, start] = useTransition();
  const set = (p: Partial<InstallerInput>) => setF((x) => ({ ...x, ...p }));
  const setPay = (p: Partial<CrewPay>) => setF((x) => ({ ...x, pay: { ...x.pay, ...p } }));

  const save = () =>
    start(async () => {
      setErr(null);
      const r = await saveInstaller(f);
      if (!r.ok) {
        setErr(r.error);
        return;
      }
      setOk(`${f.id ? "Saved" : "Added"} ${f.name}.${r.note ? ` ${r.note}` : ""} Add another installer, or go on to your bidding yields.`);
      setF(BLANK);
      setOpen(false);
      router.refresh();
    });

  return (
    <div className="col" style={{ gap: 14 }}>
      {ok ? <div className="alert ok small" role="status"><CircleCheck size={17} style={{ flex: "none" }} /><span>{ok}</span></div> : null}
      {installers.length ? (
        <div className="list">
          {installers.map((c) => (
            <div key={c.id} className="item">
              <span className="ic"><UserRound size={17} /></span>
              <span className="grow col tight" style={{ minWidth: 0 }}>
                <b>{c.name}{c.title ? <span className="faint small"> · {c.title}</span> : null}</b>
                <span className="tiny faint">
                  {[paySummary(c.pay), c.oc_sets_day ? `OC ${c.oc_sets_day} sets/day` : null, c.cc_sets_day ? `CC ${c.cc_sets_day} sets/day` : null, c.bags_day ? `${c.bags_day} bags/day` : null, c.batt_sqft_day ? `${c.batt_sqft_day.toLocaleString("en-US")} sq ft batts/day` : null].filter(Boolean).join(" · ")}
                </span>
                <span className="tiny">{c.profile_id ? <span className="ok-text"><KeyRound size={11} /> Has a login</span> : c.invited ? <span className="faint">Login invite sent</span> : <span className="faint">No login yet</span>}</span>
              </span>
              <button type="button" className="btn sm dark" onClick={() => { setF(fromSaved(c)); setOpen(true); setOk(null); window.scrollTo({ top: 0, behavior: "smooth" }); }} aria-label={`Edit ${c.name}`}><Pencil size={14} /></button>
              <button type="button" className="btn sm dark" disabled={busy} onClick={() => start(async () => { const x = await removeInstaller(c.id); if (!x.ok) setErr(x.error); router.refresh(); })} aria-label={`Remove ${c.name}`}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      ) : null}

      {open ? (
        <section className="card col setup-form" style={{ gap: 14 }}>
          <b style={{ fontSize: 17 }}>{f.id ? `Edit ${f.name}` : installers.length ? "Add another installer" : "Add your first installer"}</b>
          <div className="grid2">
            <label className="field"><span className="label">Name</span><input className="input" value={f.name} onChange={(e) => set({ name: e.target.value })} maxLength={60} autoFocus /></label>
            <label className="field"><span className="label">Title</span><input className="input" value={f.title} onChange={(e) => set({ title: e.target.value })} placeholder="Lead sprayer, helper…" maxLength={60} /></label>
            <label className="field"><span className="label">Email</span><input className="input" type="email" value={f.email} onChange={(e) => set({ email: e.target.value })} maxLength={120} /></label>
            <label className="field"><span className="label">Cell</span><input className="input" inputMode="tel" value={f.phone} onChange={(e) => set({ phone: e.target.value })} maxLength={30} /></label>
          </div>
          {!f.id ? (
            <div className="setup-invite">
              <label className="check"><input type="checkbox" checked={f.invite} onChange={(e) => set({ invite: e.target.checked })} /> Send them their own login (time clock and daily work orders)</label>
              {f.invite ? (
                <span className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                  <select className="select sm" value={f.login_role} onChange={(e) => set({ login_role: e.target.value as InstallerInput["login_role"] })} aria-label="Login role" style={{ maxWidth: 220 }}>
                    <option value="crew">Crew member</option>
                    <option value="crew_lead">Crew lead</option>
                  </select>
                  <span className="tiny faint">{beta ? "They watch the welcome video and sign the NDA before their login is made." : "The invite goes to their email."}</span>
                </span>
              ) : null}
            </div>
          ) : null}

          <div className="field">
            <span className="label">Estimated output a day (what they do)</span>
            <div className="grid2">
              <label className="field"><span className="tiny faint">Open cell foam (sets)</span><input className="input sm" inputMode="decimal" value={f.oc_sets_day} onChange={(e) => set({ oc_sets_day: e.target.value })} placeholder="2" /></label>
              <label className="field"><span className="tiny faint">Closed cell foam (sets)</span><input className="input sm" inputMode="decimal" value={f.cc_sets_day} onChange={(e) => set({ cc_sets_day: e.target.value })} placeholder="2.5" /></label>
              <label className="field"><span className="tiny faint">Blow-in (bags)</span><input className="input sm" inputMode="decimal" value={f.bags_day} onChange={(e) => set({ bags_day: e.target.value })} placeholder="120" /></label>
              <label className="field"><span className="tiny faint">Batts (sq ft)</span><input className="input sm" inputMode="decimal" value={f.batt_sqft_day} onChange={(e) => set({ batt_sqft_day: e.target.value })} placeholder="3,500" /></label>
            </div>
            <span className="tiny faint">Leave blank what they don&apos;t do. Scheduling uses these until their real numbers from work orders take over.</span>
          </div>

          <div className="field">
            <span className="label">How they&apos;re paid</span>
            <div className="js-opts tight">
              {PAY_TYPES.map((x) => (
                <button key={x.key} type="button" className={`js-opt${f.pay.pay_type === x.key ? " on" : ""}`} aria-pressed={f.pay.pay_type === x.key} onClick={() => setPay({ pay_type: x.key })}><b>{x.label}</b></button>
              ))}
            </div>
          </div>
          {f.pay.pay_type === "hourly" ? (
            <label className="field">
              <span className="label">Hourly rate</span>
              <span className="pay-rate" style={{ maxWidth: 200 }}><i>$</i><input className="input" inputMode="decimal" value={f.pay.hourly_rate ?? ""} onChange={(e) => setPay({ hourly_rate: e.target.value === "" ? null : Number(e.target.value.replace(/[$,]/g, "")) || null })} placeholder="22.00" /></span>
              <span className="tiny faint">Most contractors pay hourly. Piece-rate pay only shows on work orders for piece-rate installers.</span>
            </label>
          ) : (
            <>
              {f.pay.pay_type === "other" ? (
                <label className="field"><span className="label">How (note)</span><input className="input sm" value={f.pay.pay_note ?? ""} onChange={(e) => setPay({ pay_note: e.target.value })} maxLength={300} placeholder="Day rate plus a bonus over 3 sets…" /></label>
              ) : null}
              <PayTable pay={f.pay} onChange={(p) => setF((x) => ({ ...x, pay: p }))} />
            </>
          )}

          {err ? <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none" }} /><span>{err}</span></div> : null}
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn" onClick={save} disabled={busy}>{busy ? "Saving…" : f.id ? "Save installer" : "Save this installer"}</button>
            {installers.length ? <button type="button" className="btn dark" onClick={() => { setOpen(false); setF(BLANK); setErr(null); }}>Cancel</button> : null}
          </div>
        </section>
      ) : (
        <button type="button" className="btn dark" style={{ alignSelf: "flex-start" }} onClick={() => { setF(BLANK); setOpen(true); setOk(null); }}>
          <Plus size={16} /> Add {installers.length ? "another" : "an"} installer
        </button>
      )}

      <div className="row between setup-foot">
        <span className="tiny faint">{installers.length ? `${installers.length} installer${installers.length === 1 ? "" : "s"} set up. Add as many as you have.` : "Add everyone who goes out on jobs."}</span>
        <Link href={next} className={`btn${installers.length ? "" : " dark"}`}>Next: bidding yields <ArrowRight size={16} /></Link>
      </div>
    </div>
  );
}

