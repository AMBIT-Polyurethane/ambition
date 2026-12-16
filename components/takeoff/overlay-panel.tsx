"use client";

import { useState } from "react";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Check, ClipboardPaste, Copy, Layers, RotateCcw, RotateCw, Trash2, X } from "lucide-react";
import { num } from "@/lib/takeoff/calc";

// Overlay (0135, redone Dec 2026): trace a perimeter on ANY sheet, Copy it, open any other sheet, Paste it and drag
// it into place (the floor plan onto the roof plan, the 2nd floor onto the 1st...). It's a guide: nothing is measured
// from it. Laid over a lower floor, it can also show which parts sit over unconditioned space (garage, porch,
// outdoors), only when asked. It can be deleted at every step (the Delete button, or the Delete key).

export type OvlStep = "outline" | "copy" | "paste" | "place" | "lower" | "result";
export type OvlRegion = { key: string; sqft: number; added: string | null };

export function OverlayPanel(p: {
  step: OvlStep;
  /** The sheet on screen now. */
  sheetName: string;
  /** The sheet the copy was pasted on (once it's placed). */
  placedOn: string | null;
  /** Is the sheet on screen the one the perimeter was traced on? (It can't be pasted there.) */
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
  /** How far it's turned (degrees, clockwise), and turning it: by some degrees, or to an angle. */
  rot: number;
  onTurn: (by: number, to?: number) => void;
  onDone: () => void;
  onTraceLower: () => void;
  onMoveAgain: () => void;
  onAdd: (key: string, as: "floor_over_garage" | "floor_over_ambient") => void;
  onHover: (key: string | null) => void;
  onDelete: () => void;
  onClose: () => void;
}) {
  const total = p.regions.reduce((a, r) => a + r.sqft, 0);
  // Laid over a lower floor: what's under it (floors over a garage or porch), only when asked.
  const [under, setUnder] = useState(false);
  const steps: Partial<Record<OvlStep, string>> = { outline: "1 of 3", copy: "2 of 3", paste: "2 of 3", place: "3 of 3" };
  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  const mod = mac ? "⌘" : "Ctrl+";
  return (
    <div className="to-ovl-panel" role="dialog" aria-label="Copy a perimeter" onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}>
      <div className="row between" style={{ gap: 8 }}>
        <span className="col" style={{ gap: 0, minWidth: 0 }}>
          <b className="small" style={{ whiteSpace: "nowrap" }}><Layers size={15} style={{ verticalAlign: -3, color: "#7c3aed" }} /> Copy a perimeter</b>
          {steps[p.step] ? <span className="tiny faint">Step {steps[p.step]}</span> : null}
        </span>
        <span className="row" style={{ gap: 4 }}>
          <button type="button" className="btn sm dark" onClick={p.onDelete} title="Delete it (Delete key)">
            <Trash2 size={13} /> {p.step === "outline" ? "Cancel" : "Delete"}
          </button>
          <button type="button" className="to-x" onClick={p.onClose} aria-label="Close (the shape stays)"><X size={15} /></button>
        </span>
      </div>

      {p.step === "outline" ? (
        <>
          <span className="small">
            On this sheet ({p.sheetName}), click each <b>corner of the perimeter</b> you want to copy, all the way around. Click the first corner again or
            press Enter to close it. Hold Shift for straight lines.
          </span>
          <span className="tiny faint">Wrong sheet? Pick the right one in the sheet list first. A wrong corner? Backspace takes it back.</span>
        </>
      ) : null}

      {p.step === "copy" ? (
        <>
          <span className="small">
            Perimeter traced{p.sqft ? <>: <b>{num(p.sqft)} sq ft</b></> : null}. Now copy it.
          </span>
          <button type="button" className="btn" onClick={p.onCopy}><Copy size={15} /> Copy <kbd>{mod}C</kbd></button>
          <button type="button" className="btn sm dark" onClick={p.onRetrace} style={{ alignSelf: "flex-start" }}><RotateCcw size={13} /> Trace it again</button>
        </>
      ) : null}

      {p.step === "paste" ? (
        <>
          <span className="small">Copied. Open <b>the sheet to paste it on</b> in the sheet list (the roof plan, another floor...), then paste.</span>
          <button type="button" className="btn" onClick={p.onPaste} disabled={p.onUpper}>
            <ClipboardPaste size={15} /> {p.onUpper ? "Paste" : `Paste on ${p.sheetName}`} <kbd>{mod}V</kbd>
          </button>
          {p.onUpper ? <span className="tiny faint">This is the sheet you copied it from. Open the other sheet first.</span> : null}
        </>
      ) : null}

      {p.step === "place" ? (
        <>
          <span className="small">
            <b>Drag the purple shape</b> into place: line up an outside corner (and the stairs, between floors). The arrows (or arrow keys) nudge it a foot;
            hold Shift for an inch. Plans drawn turned? <b>Turn it</b> below (or the [ and ] keys), or type the angle.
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
          <div className="row" style={{ gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <span className="tiny faint">Turn it:</span>
            <div className="to-ovl-nudge to-ovl-turn" role="group" aria-label="Turn">
              <button type="button" onClick={() => p.onTurn(-90)} aria-label="Turn a quarter turn left" title="A quarter turn left ( { )"><RotateCcw size={15} /><i>90</i></button>
              <button type="button" onClick={(e) => p.onTurn(e.shiftKey ? -0.25 : -1)} aria-label="Turn 1 degree left" title="1° left ( [ ), Shift for ¼°"><RotateCcw size={13} /><i>1°</i></button>
              <button type="button" onClick={(e) => p.onTurn(e.shiftKey ? 0.25 : 1)} aria-label="Turn 1 degree right" title="1° right ( ] ), Shift for ¼°"><RotateCw size={13} /><i>1°</i></button>
              <button type="button" onClick={() => p.onTurn(90)} aria-label="Turn a quarter turn right" title="A quarter turn right ( } )"><RotateCw size={15} /><i>90</i></button>
            </div>
            <TurnBox rot={p.rot} onTurn={p.onTurn} />
          </div>
        </>
      ) : null}

      {p.step === "lower" ? (
        <span className="small">Trace <b>this floor&apos;s conditioned outline</b> (the living space only: garage and porches left out). Click the first corner again or press Enter to close it.</span>
      ) : null}

      {p.step === "result" ? (
        <>
          <span className="small ok-text"><Check size={14} style={{ verticalAlign: -2 }} /> Pasted on <b>{p.placedOn ?? "the other sheet"}</b>. Click the purple outline any time to move or delete it.</span>
          <div className="row" style={{ gap: 6, flexWrap: "wrap", alignItems: "center" }}>
            <label className="check tiny"><input type="checkbox" checked={p.show} onChange={(e) => p.onShow(e.target.checked)} /> Show on the plans</label>
            <span className="grow" />
            <button type="button" className="btn sm dark" onClick={p.onMoveAgain}>Move it</button>
          </div>
          <button type="button" className="linkbtn tiny" style={{ alignSelf: "flex-start" }} onClick={() => setUnder((v) => !v)}>
            {under ? "Hide the floor check" : "Upper floor over a lower one? Check for floors over a garage or porch"}
          </button>
          {under ? (
            <>
              {p.lowerFrom === null ? (
                <>
                  <span className="small">This sheet&apos;s walls don&apos;t close into one outline yet, so the check can&apos;t tell what&apos;s under the shape.</span>
                  <button type="button" className="btn sm" onClick={p.onTraceLower}>Trace this floor&apos;s outline</button>
                </>
              ) : p.regions.length ? (
                <>
                  <span className="small"><b>{num(total)} sq ft</b> of the upper floor isn&apos;t over this floor&apos;s living space. Say what&apos;s under each part (red on the plan) and it&apos;s added to the upper floor:</span>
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
                <span className="small ok-text"><Check size={14} style={{ verticalAlign: -2 }} /> The whole upper floor sits over this floor&apos;s living space: no floors over unconditioned space.</span>
              )}
              {p.traced.garage || p.traced.ambient ? (
                <span className="tiny faint">Already on the upper floor: {[p.traced.garage ? `${num(p.traced.garage)} sq ft floor over garage` : "", p.traced.ambient ? `${num(p.traced.ambient)} sq ft floor over ambient` : ""].filter(Boolean).join(" · ")}. Don&apos;t add a part twice.</span>
              ) : null}
              {p.lowerFrom ? <span className="tiny faint">This floor&apos;s outline from {p.lowerFrom === "traced" ? "your trace" : p.lowerFrom === "slab" ? "the slab" : "the exterior and garage walls"}.</span> : null}
              {p.lowerFrom && p.lowerFrom !== "traced" ? <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} onClick={p.onTraceLower}>Trace this floor&apos;s outline</button> : null}
            </>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

/** The overlay's angle: shows how far it's turned; type an exact angle (degrees, clockwise). */
function TurnBox({ rot, onTurn }: { rot: number; onTurn: (by: number, to?: number) => void }) {
  const [t, setT] = useState<string | null>(null);
  const shown = rot > 180 ? rot - 360 : rot;
  return (
    <label className="to-ovl-angle" title="Type an angle: positive turns it right (clockwise), negative left">
      <input
        className="input sm"
        inputMode="decimal"
        aria-label="Angle in degrees"
        value={t ?? String(Math.round(shown * 100) / 100)}
        onFocus={(e) => { setT(String(Math.round(shown * 100) / 100)); e.currentTarget.select(); }}
        onChange={(e) => {
          setT(e.target.value);
          const n = Number(e.target.value.replace(/[°\s]/g, ""));
          if (e.target.value.trim() !== "" && e.target.value.trim() !== "-" && Number.isFinite(n)) onTurn(0, n);
        }}
        onBlur={() => setT(null)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") e.currentTarget.blur(); }}
      />
      <i>°</i>
    </label>
  );
}
