"use client";

import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, Layers, Lock, RotateCcw, X } from "lucide-react";
import { num } from "@/lib/takeoff/calc";

// Overlay (0135): trace the 2nd floor's perimeter and its stairwell, lay it over the 1st floor matched at the
// stairwell, and see which parts of the 2nd floor sit over unconditioned space (garage, porch, outdoors).

export type OvlStep = "outline" | "stair" | "pick" | "place" | "lower" | "result";
export type OvlRegion = { key: string; sqft: number; added: string | null };

export function OverlayPanel(p: {
  step: OvlStep;
  sheetName: string;
  sheets: { id: string; name: string }[];
  lowerGuess: string | null;
  regions: OvlRegion[];
  lowerFrom: "traced" | "slab" | "walls" | null;
  traced: { garage: number; ambient: number };
  show: boolean;
  onShow: (v: boolean) => void;
  onPickLower: (id: string) => void;
  onNudge: (x: number, y: number, fine: boolean) => void;
  onLock: () => void;
  onTraceLower: () => void;
  onMoveAgain: () => void;
  onAdd: (key: string, as: "floor_over_garage" | "floor_over_ambient") => void;
  onHover: (key: string | null) => void;
  onRestart: () => void;
  onClose: () => void;
}) {
  const [lower, setLower] = useState(p.lowerGuess ?? p.sheets[0]?.id ?? "");
  const total = p.regions.reduce((a, r) => a + r.sqft, 0);
  const steps: Partial<Record<OvlStep, string>> = { outline: "1 of 3", stair: "2 of 3", pick: "3 of 3", place: "3 of 3" };
  return (
    <div className="to-ovl-panel" role="dialog" aria-label="Floor overlay" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <div className="row between" style={{ gap: 8 }}>
        <b className="small"><Layers size={15} style={{ verticalAlign: -3, color: "#7c3aed" }} /> Overlay{steps[p.step] ? <span className="faint"> · step {steps[p.step]}</span> : null}</b>
        <button type="button" className="to-x" onClick={p.onClose} aria-label="Close the overlay"><X size={15} /></button>
      </div>

      {p.step === "outline" ? (
        <>
          <span className="small">Trace the <b>2nd floor&apos;s whole outside perimeter</b> on this sheet ({p.sheetName}): the outside face of the walls, a corner at every jog. Click the first corner again or press Enter to close it.</span>
          <span className="tiny faint">Not on the 2nd floor plan? Pick it in the sheet list first.</span>
        </>
      ) : null}
      {p.step === "stair" ? (
        <span className="small">Now trace <b>all the way around the stairwell</b>. The same opening is on the 1st floor: that&apos;s how the two floors line up.</span>
      ) : null}
      {p.step === "pick" ? (
        <>
          <span className="small">Which sheet is the <b>1st floor</b>?</span>
          <select className="select sm" value={lower} onChange={(e) => setLower(e.target.value)} aria-label="1st floor sheet">
            {p.sheets.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
          <button type="button" className="btn sm" disabled={!lower} onClick={() => p.onPickLower(lower)}>Lay it over the 1st floor</button>
        </>
      ) : null}
      {p.step === "place" ? (
        <>
          <span className="small"><b>Drag the purple 2nd floor</b> until its stairwell sits right on the 1st floor&apos;s stairwell. The arrows nudge it a foot (with Shift held, an inch).</span>
          <div className="to-ovl-nudge" role="group" aria-label="Nudge">
            <button type="button" onClick={(e) => p.onNudge(0, -1, e.shiftKey)} aria-label="Up"><ArrowUp size={15} /></button>
            <button type="button" onClick={(e) => p.onNudge(-1, 0, e.shiftKey)} aria-label="Left"><ArrowLeft size={15} /></button>
            <button type="button" onClick={(e) => p.onNudge(1, 0, e.shiftKey)} aria-label="Right"><ArrowRight size={15} /></button>
            <button type="button" onClick={(e) => p.onNudge(0, 1, e.shiftKey)} aria-label="Down"><ArrowDown size={15} /></button>
          </div>
          <button type="button" className="btn sm" onClick={p.onLock}><Lock size={14} /> Lock it in place</button>
        </>
      ) : null}
      {p.step === "lower" ? (
        <span className="small">Trace the <b>1st floor&apos;s conditioned outline</b> (the living space only: garage and porches left out). Click the first corner again or press Enter to close it.</span>
      ) : null}
      {p.step === "result" ? (
        <>
          {p.lowerFrom === null ? (
            <>
              <span className="small">The 1st floor&apos;s walls don&apos;t close into one outline yet, so the overlay can&apos;t tell what&apos;s under the 2nd floor.</span>
              <button type="button" className="btn sm" onClick={p.onTraceLower}>Trace the 1st floor outline</button>
            </>
          ) : p.regions.length ? (
            <>
              <span className="small"><b>{num(total)} sq ft</b> of the 2nd floor isn&apos;t over the 1st floor&apos;s living space. Say what&apos;s under each part (red on the plan) and it&apos;s added to the 2nd floor:</span>
              <div className="to-ovl-regions">
                {p.regions.map((r, i) => (
                  <div key={r.key} className="to-ovl-region" onMouseEnter={() => p.onHover(r.key)} onMouseLeave={() => p.onHover(null)}>
                    <span className="grow"><b>Part {i + 1}</b> · {num(r.sqft)} sq ft</span>
                    {r.added ? (
                      <span className="tiny ok-text"><Check size={12} style={{ verticalAlign: -2 }} /> {r.added}</span>
                    ) : (
                      <>
                        <button type="button" className="btn sm dark" onClick={() => p.onAdd(r.key, "floor_over_garage")}>Over garage</button>
                        <button type="button" className="btn sm dark" onClick={() => p.onAdd(r.key, "floor_over_ambient")}>Over porch / outdoors</button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <span className="small ok-text"><Check size={14} style={{ verticalAlign: -2 }} /> The whole 2nd floor sits over the 1st floor&apos;s living space: no floors over unconditioned space.</span>
          )}
          {p.traced.garage || p.traced.ambient ? (
            <span className="tiny faint">Already on the 2nd floor: {[p.traced.garage ? `${num(p.traced.garage)} sq ft floor over garage` : "", p.traced.ambient ? `${num(p.traced.ambient)} sq ft floor over ambient` : ""].filter(Boolean).join(" · ")}. Don&apos;t add a part twice.</span>
          ) : null}
          {p.lowerFrom ? <span className="tiny faint">1st floor outline from {p.lowerFrom === "traced" ? "your trace" : p.lowerFrom === "slab" ? "the slab" : "the exterior and garage walls"}.</span> : null}
          <div className="row" style={{ gap: 6, flexWrap: "wrap" }}>
            <label className="check tiny"><input type="checkbox" checked={p.show} onChange={(e) => p.onShow(e.target.checked)} /> Show on the plan</label>
            <span className="grow" />
            <button type="button" className="btn sm dark" onClick={p.onMoveAgain}>Move it</button>
            {p.lowerFrom !== "traced" ? <button type="button" className="btn sm dark" onClick={p.onTraceLower}>Trace 1st floor</button> : null}
            <button type="button" className="btn sm dark" onClick={p.onRestart}><RotateCcw size={13} /> Start over</button>
          </div>
        </>
      ) : null}
    </div>
  );
}
