"use client";

import { useState } from "react";
import { ClipboardPaste, Plus, Trash2, X } from "lucide-react";
import { ccR, ocR, priceAt } from "@/lib/ops/cost-hub";
import { m2, m3, num } from "./shared";

export type ChartIn = { depth: string; r: string; labor: string; coverage: string };

const LOOSE_RS = [19, 30, 38, 49, 60];
const fmt = (n: number, d = 2) => String(Math.round(n * 10 ** d) / 10 ** d);

/** The rows a new chart starts with: spray foam at its common depths, loose fill at the usual attic R-values. */
export function startRows(kind: string, category: string): ChartIn[] {
  if (kind === "foam_oc") return [3.5, 5.5, 7.5, 9.5].map((d) => ({ depth: String(d), r: fmt(ocR(d), 1), labor: "", coverage: "" }));
  if (kind === "foam_cc" || kind === "foam_roof") return [1, 2, 3, 4].map((d) => ({ depth: String(d), r: fmt(ccR(d), 1), labor: "", coverage: "" }));
  if (["cellulose", "fiberglass", "rock_wool"].includes(category)) return LOOSE_RS.map((r) => ({ depth: "", r: String(r), labor: "", coverage: "" }));
  return [{ depth: "", r: "", labor: "", coverage: "" }];
}

/**
 * A product's coverage chart: for each depth, its R-value, the labor per sq ft and how many sq ft one stocked unit
 * covers (a bag of cellulose at R-38, a set of foam at 5.5"). Quotes price a line from the row it picks.
 */
export function ChartDialog({
  name,
  unit,
  foam,
  yieldBf,
  laborSet,
  unitCost,
  wastePct,
  marginPct,
  rows: start,
  onSave,
  onClose,
}: {
  name: string;
  unit: string;
  /** The spray foam kind (foam_oc, foam_cc, foam_roof), or null for anything else. */
  foam: string | null;
  yieldBf: number | null;
  laborSet: number | null;
  unitCost: number | null;
  wastePct: number;
  marginPct: number;
  rows: ChartIn[];
  onSave: (rows: ChartIn[]) => void;
  onClose: () => void;
}) {
  const [rows, setRows] = useState<ChartIn[]>(start.length ? start : [{ depth: "", r: "", labor: "", coverage: "" }]);
  const [paste, setPaste] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const u = unit || "unit";
  const set = (i: number, k: keyof ChartIn, v: string) => setRows((rs) => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  // What a row works out to per sq ft (foam: empty boxes come from the yield and the labor per set).
  const math = (r: ChartIn) => {
    const d = num(r.depth);
    const cov = num(r.coverage) ?? (foam && d && yieldBf ? yieldBf / d : null);
    const lab = num(r.labor) ?? (foam && d && yieldBf ? ((laborSet ?? 475) * d) / yieldBf : null);
    const mat = cov && unitCost !== null ? (unitCost / cov) * (1 + wastePct / 100) : null;
    const cost = mat !== null ? mat + (lab ?? 0) : null;
    return { cov, lab, mat, cost, price: cost !== null ? priceAt(cost, marginPct) : null };
  };

  const fromPaste = () => {
    // Rows of numbers in the order Depth, R-value, Labor, Coverage (from a spreadsheet or a bag label chart).
    const got = (paste ?? "")
      .split(/\r?\n/)
      .map((line) => line.replace(/R-?\s*/gi, "").replace(/["$]/g, "").split(/[\t,;]+|\s{2,}|\s+/).map((x) => x.trim()).filter(Boolean))
      .filter((c) => c.length && c.every((x) => /^\d*\.?\d+$/.test(x)))
      .map((c) => ({ depth: c[0] ?? "", r: c[1] ?? "", labor: c[2] ?? "", coverage: c[3] ?? "" }));
    if (!got.length) return setErr("No rows of numbers found. Put one row per line: depth, R-value, labor, coverage.");
    setErr(null);
    setRows((rs) => [...rs.filter((r) => r.depth || r.r || r.labor || r.coverage), ...got]);
    setPaste(null);
  };

  const save = () => {
    const kept = rows.filter((r) => r.depth || r.r || r.labor || r.coverage);
    const noDepth = kept.find((r) => !num(r.depth));
    if (noDepth) return setErr(`Type the depth in inches on every row${noDepth.r ? ` (R-${noDepth.r} has none)` : ""}.`);
    if (!foam) {
      const noCov = kept.find((r) => !num(r.coverage));
      if (noCov) return setErr(`Type the sq ft one ${u} covers at ${noCov.depth}".`);
    }
    const ds = kept.map((r) => num(r.depth));
    if (new Set(ds).size !== ds.length) return setErr("Two rows have the same depth: keep one.");
    onSave(kept);
  };

  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label="Coverage chart" onClick={onClose}>
      <div className="ops-modal-card col ch-chart" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <b>Coverage chart{name ? `: ${name}` : ""}</b>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <span className="tiny faint">
          One row for each depth you install. A quote line picks a row (by its depth or R-value): material comes from the coverage, labor from the labor.
          {foam ? " Spray foam: leave coverage or labor empty to use the yield and the labor per set." : ` Coverage is the sq ft one ${u} covers at that depth (from the bag's coverage chart).`}
        </span>
        <div className="ch-chart-grid" role="table" aria-label="Coverage chart rows">
          <div className="ch-chart-row head" role="row">
            <span role="columnheader">Depth (in)</span>
            <span role="columnheader">R-value</span>
            <span role="columnheader">Labor $/sq ft</span>
            <span role="columnheader">Sq ft per {u}</span>
            <span role="columnheader" className="r">Cost / price per sq ft</span>
            <span aria-hidden="true" />
          </div>
          {rows.map((r, i) => {
            const m = math(r);
            const d = num(r.depth);
            return (
              <div key={i} className="ch-chart-row" role="row">
                <input className="input sm" inputMode="decimal" value={r.depth} onChange={(e) => set(i, "depth", e.target.value)} placeholder="10.25" aria-label={`Row ${i + 1} depth in inches`} />
                <input className="input sm" inputMode="decimal" value={r.r} onChange={(e) => set(i, "r", e.target.value)} placeholder={foam && d ? fmt(foam === "foam_oc" ? ocR(d) : ccR(d), 1) : "38"} aria-label={`Row ${i + 1} R-value`} />
                <input className="input sm" inputMode="decimal" value={r.labor} onChange={(e) => set(i, "labor", e.target.value)} placeholder={foam && m.lab !== null ? fmt(m.lab, 3) : "0.12"} aria-label={`Row ${i + 1} labor per sq ft`} />
                <input className="input sm" inputMode="decimal" value={r.coverage} onChange={(e) => set(i, "coverage", e.target.value)} placeholder={foam && m.cov !== null ? fmt(m.cov, 0) : "32"} aria-label={`Row ${i + 1} sq ft per ${u}`} />
                <span className="tiny r ch-chart-math">{m.cost !== null ? <>{m3(m.cost)} · <b>{m2(m.price ?? 0)}</b></> : <span className="faint">–</span>}</span>
                <button type="button" className="iconbtn" onClick={() => setRows((rs) => rs.filter((_, j) => j !== i))} aria-label={`Remove row ${i + 1}`}><Trash2 size={15} /></button>
              </div>
            );
          })}
        </div>
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn sm dark" onClick={() => setRows((rs) => [...rs, { depth: "", r: "", labor: "", coverage: "" }])}><Plus size={15} /> Add a row</button>
          <button type="button" className="btn sm dark" onClick={() => setPaste(paste === null ? "" : null)}><ClipboardPaste size={15} /> Paste rows</button>
          <span className="tiny faint" style={{ alignSelf: "center" }}>{unitCost !== null ? `Price at ${marginPct}% margin, with ${wastePct}% waste.` : "Type the cost per unit to see the price per sq ft."}</span>
        </div>
        {paste !== null ? (
          <div className="col" style={{ gap: 6 }}>
            <textarea className="textarea" rows={4} value={paste} onChange={(e) => setPaste(e.target.value)} placeholder={"One row per line, in this order: depth, R-value, labor, coverage\n10.25  38  0.12  31.5\n13  49  0.15  24.8"} aria-label="Rows to paste" />
            <div className="row" style={{ gap: 8 }}>
              <button type="button" className="btn sm" onClick={fromPaste}>Add these rows</button>
              <button type="button" className="btn sm ghost" onClick={() => setPaste(null)}>Cancel</button>
            </div>
          </div>
        ) : null}
        {err ? <div className="alert err small"><span>{err}</span></div> : null}
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn" onClick={save}>Use this chart</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
          <span className="tiny faint" style={{ alignSelf: "center" }}>It saves with the item.</span>
        </div>
      </div>
    </div>
  );
}
