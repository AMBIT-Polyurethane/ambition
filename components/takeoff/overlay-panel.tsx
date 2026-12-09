"use client";

import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ClipboardPaste, Copy, Layers, RotateCcw, Trash2, X } from "lucide-react";
import { num } from "@/lib/takeoff/calc";

// Overlay (0135, redone Dec 2026): trace the 2nd floor's perimeter, Copy it, open the 1st floor plan, Paste it and
// drag it into place. Then it shows which parts of the 2nd floor sit over unconditioned space (garage, porch,
// outdoors). It can be deleted at every step (the Delete button, or the Delete key).

export type OvlStep = "outline" | "copy" | "paste" | "place" | "lower" | "result";
export type OvlRegion = { key: string; sqft: number; added: string | null };

export function OverlayPanel(p: {
  step: OvlStep;
  /** The sheet on screen now. */
  sheetName: string;
  /** Is the sheet on screen the 2nd floor plan the perimeter was traced on? (It can't be pasted there.) */
  onUpper: boolean;
  /** The traced perimeter's area (null: that plan has no scale yet). */
  sqft: number | null;
  regions: OvlRegion[];
  lowerFrom: "traced" | "slab" | "walls" | null;
  traced: { garage: number; ambient: number };
  show: boolean;
  onShow: (v: boolean) => void;
  onCopy: () => void;
  onPaste: () => void;
  onRetrace: () => void;
  onNudge: (x: number, y: number, fine: boolean) => void;
  onDone: () => void;
  onTraceLower: () => void;
  onMoveAgain: () => void;
  onAdd: (key: string, as: "floor_over_garage" | "floor_over_ambient") => void;
  onHover: (key: string | null) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const total = p.regions.reduce((a, r) => a + r.sqft, 0);
  const steps: Partial<Record<OvlStep, string>> = { outline: "1 of 3", copy: "2 of 3", paste: "2 of 3", place: "3 of 3" };
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const mod = mac ? "⌘" : "Ctrl+";
  return (
    <div className="to-ovl-panel" role="dialog" aria-label="2nd floor overlay" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <div className="row between" style={{ gap: 8 }}>
        <span className="col" style={{ gap: 0, minWidth: 0 }}>
          <b className="small" style={{ whiteSpace: "nowrap" }}><Layers size={15} style={{ verticalAlign: -3, color: "#7c3aed" }} /> 2nd floor overlay</b>
          {steps[p.step] ? <span className="tiny faint">Step {steps[p.step]}</span> : null}
        </span>
        <span className="row" style={{ gap: 4 }}>
          <button type="button" className="btn sm dark" onClick={p.onDelete} title="Delete the overlay (Delete key)">
            <Trash2 size={13} /> {p.step === "outline" ? "Cancel" : "Delete"}
          </button>
          <button type="button" className="to-x" onClick={p.onClose} aria-label="Close (the overlay stays)"><X size={15} /></button>
        </span>
      </div>

      {p.step === "outline" ? (
        <>
          <span className="small">
            Open the <b>2nd floor plan</b> (on screen now: {p.sheetName}) and click each <b>outside corner</b> of the 2nd floor, all the way around. Click the first
            corner again or press Enter to close it. Hold Shift for straight lines.
          </span>
          <span className="tiny faint">A wrong corner? Backspace takes the last one back.</span>
        </>
      ) : null}

      {p.step === "copy" ? (
        <>
          <span className="small">
            2nd floor perimeter traced{p.sqft ? <>: <b>{num(p.sqft)} sq ft</b></> : null}. Now copy it.
          </span>
          <button type="button" className="btn" onClick={p.onCopy}><Copy size={15} /> Copy <kbd>{mod}C</kbd></button>
          <button type="button" className="btn sm dark" onClick={p.onRetrace} style={{ alignSelf: "flex-start" }}><RotateCcw size={13} /> Trace it again</button>
        </>
      ) : null}

      {p.step === "paste" ? (
        <>
          <span className="small">Copied. Open the <b>1st floor plan</b> in the sheet list, then paste it there.</span>
          <button type="button" className="btn" onClick={p.onPaste} disabled={p.onUpper}>
            <ClipboardPaste size={15} /> {p.onUpper ? "Paste" : `Paste on ${p.sheetName}`} <kbd>{mod}V</kbd>
          </button>
          {p.onUpper ? <span className="tiny faint">You&apos;re on the 2nd floor plan. Open the 1st floor plan first.</span> : null}
        </>
      ) : null}

      {p.step === "place" ? (
        <>
          <span className="small">
            <b>Drag the purple 2nd floor</b> until it sits right over the 1st floor: line up the stairs and an outside corner. The arrows (or arrow keys) nudge it
            a foot; hold Shift for an inch.
          </span>
          <div className="row" style={{ gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <div className="to-ovl-nudge" role="group" aria-label="Nudge">
              <button type="button" onClick={(e) => p.onNudge(0, -1, e.shiftKey)} aria-label="Up"><ArrowUp size={15} /></button>
              <button type="button" onClick={(e) => p.onNudge(-1, 0, e.shiftKey)} aria-label="Left"><ArrowLeft size={15} /></button>
              <button type="button" onClick={(e) => p.onNudge(1, 0, e.shiftKey)} aria-label="Right"><ArrowRight size={15} /></button>
              <button type="button" onClick={(e) => p.onNudge(0, 1, e.shiftKey)} aria-label="Down"><ArrowDown size={15} /></button>
            </div>
            <span className="grow" />
            <button type="button" className="btn sm" onClick={p.onDone}><Check size={14} /> Done</button>
          </div>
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
            {p.lowerFrom && p.lowerFrom !== "traced" ? <button type="button" className="btn sm dark" onClick={p.onTraceLower}>Trace 1st floor</button> : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
