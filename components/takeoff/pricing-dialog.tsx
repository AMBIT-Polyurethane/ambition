"use client";

import { useState } from "react";
import { Calculator, X } from "lucide-react";
import { YIELD_START, type TakeoffPricing } from "@/lib/takeoff/pricing";

// The numbers behind the live estimate on the takeoff screen (0135): yield, material and labor per set for open
// and closed cell, and a rate per sq ft for everything else. Saved on this takeoff only.

type Field = { k: "oc" | "cc"; f: "yield_bf" | "material" | "labor" };
const txt = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
const clean = (v: string) => v.replace(/[^\d.]/g, "");
const toNum = (v: string): number | null => (v.trim() === "" || !Number.isFinite(Number(v)) ? null : Math.round(Number(v) * 100) / 100);

export function PricingDialog({ initial, ops, onSave, onClose, saving }: { initial: TakeoffPricing; ops: boolean; onSave: (p: TakeoffPricing) => void; onClose: () => void; saving?: boolean }) {
  const [v, setV] = useState<Record<string, string>>(() => ({
    "oc.yield_bf": txt(initial.oc.yield_bf),
    "oc.material": txt(initial.oc.material),
    "oc.labor": txt(initial.oc.labor),
    "cc.yield_bf": txt(initial.cc.yield_bf),
    "cc.material": txt(initial.cc.material),
    "cc.labor": txt(initial.cc.labor),
    other: txt(initial.other_sqft),
  }));
  const box = ({ k, f }: Field, label: string, prefix: string, ph: string) => (
    <label className="field">
      <span className="label">{label}</span>
      <span className="pr-in">
        {prefix ? <i>{prefix}</i> : null}
        <input className="input sm" inputMode="decimal" value={v[`${k}.${f}`]} onChange={(e) => setV((x) => ({ ...x, [`${k}.${f}`]: clean(e.target.value) }))} placeholder={ph} style={prefix ? { paddingLeft: 22 } : undefined} />
      </span>
    </label>
  );
  const save = () =>
    onSave({
      v: 1,
      oc: { yield_bf: toNum(v["oc.yield_bf"]), material: toNum(v["oc.material"]), labor: toNum(v["oc.labor"]) },
      cc: { yield_bf: toNum(v["cc.yield_bf"]), material: toNum(v["cc.material"]), labor: toNum(v["cc.labor"]) },
      other_sqft: toNum(v.other),
      from: "typed",
    });

  return (
    <div className="to-modal" role="dialog" aria-modal="true" aria-label="Estimate numbers">
      <div className="to-modal-panel" style={{ maxWidth: 560 }}>
        <div className="row between">
          <b style={{ fontSize: 18 }}><Calculator size={18} style={{ verticalAlign: -3, color: "var(--red)" }} /> Estimate numbers</b>
          <button type="button" className="to-x" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          The sets and the labor + material estimate at the bottom of the takeoff update as you trace. {initial.from === "workspace" ? "These started from your AMBIT-OPS products and labor rates; changes here" : ops ? "Changes here" : "These numbers"} are for this takeoff only.
        </p>
        <b className="small">Open cell</b>
        <div className="pr-grid">
          {box({ k: "oc", f: "yield_bf" }, "Yield (board ft per set)", "", String(YIELD_START.oc))}
          {box({ k: "oc", f: "material" }, "Material per set", "$", "0.00")}
          {box({ k: "oc", f: "labor" }, "Labor per set", "$", "0.00")}
        </div>
        <b className="small">Closed cell</b>
        <div className="pr-grid">
          {box({ k: "cc", f: "yield_bf" }, "Yield (board ft per set)", "", String(YIELD_START.cc))}
          {box({ k: "cc", f: "material" }, "Material per set", "$", "0.00")}
          {box({ k: "cc", f: "labor" }, "Labor per set", "$", "0.00")}
        </div>
        <label className="field" style={{ maxWidth: 260 }}>
          <span className="label">Everything else (batts, blown-in): labor + material per sq ft</span>
          <span className="pr-in"><i>$</i><input className="input sm" inputMode="decimal" value={v.other} onChange={(e) => setV((x) => ({ ...x, other: clean(e.target.value) }))} placeholder="0.00" style={{ paddingLeft: 22 }} /></span>
        </label>
        <div className="row" style={{ gap: 10 }}>
          <button type="button" className="btn" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save"}</button>
          <button type="button" className="btn dark" onClick={onClose}>Cancel</button>
        </div>
      </div>
    </div>
  );
}
