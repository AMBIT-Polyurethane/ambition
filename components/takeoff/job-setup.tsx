"use client";

import { useState } from "react";
import { ClipboardList, X } from "lucide-react";
import { FOUNDATIONS, INSULATION, type InsulationPick, type TakeoffSetup } from "@/lib/takeoff/setup";

// The job setup questionnaire (0133): asked after the plans are uploaded and before the takeoff starts. The AI
// follows these answers on every sheet, and new items get the insulation picked here.

type Draft = Partial<Omit<TakeoffSetup, "walls" | "floors" | "ceilings" | "sound">> & {
  walls?: InsulationPick;
  floors?: InsulationPick;
  ceilings?: InsulationPick;
  sound?: { on?: boolean; where?: string };
};

function Choice<T extends string | boolean | null>({ label, value, options, onPick }: { label: string; value: T | undefined; options: { v: T; l: string; d?: string }[]; onPick: (v: T) => void }) {
  return (
    <fieldset className="js-q">
      <legend>{label}</legend>
      <div className="js-opts">
        {options.map((o) => (
          <button key={String(o.v)} type="button" className={`js-opt${value === o.v ? " on" : ""}`} aria-pressed={value === o.v} onClick={() => onPick(o.v)}>
            <b>{o.l}</b>
            {o.d ? <span>{o.d}</span> : null}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function Insulation({ label, value, onPick }: { label: string; value: InsulationPick | undefined; onPick: (v: InsulationPick) => void }) {
  return (
    <fieldset className="js-q">
      <legend>{label}</legend>
      <div className="js-opts tight">
        {INSULATION.map((o) => (
          <button key={o.id} type="button" className={`js-opt${value?.type === o.id ? " on" : ""}`} aria-pressed={value?.type === o.id} onClick={() => onPick({ type: o.id, other: o.id === "other" ? value?.other ?? "" : undefined })}>
            <b>{o.label}</b>
          </button>
        ))}
      </div>
      {value?.type === "other" ? (
        <input className="input sm" value={value.other ?? ""} onChange={(e) => onPick({ type: "other", other: e.target.value })} placeholder="What insulation?" maxLength={80} autoFocus aria-label={`${label}: other`} />
      ) : null}
    </fieldset>
  );
}

export function JobSetupDialog({ initial, onSave, onClose, saving, roofHint }: { initial: TakeoffSetup | null; onSave: (s: TakeoffSetup) => void; onClose: () => void; saving?: boolean; roofHint?: boolean | null }) {
  const [d, setD] = useState<Draft>(() => ({ ...(initial ?? {}), roof_plan: initial?.roof_plan ?? roofHint ?? undefined }));
  const [pitchText, setPitchText] = useState(initial?.pitch ? String(initial.pitch) : "");
  const set = (p: Draft) => setD((x) => ({ ...x, ...p }));
  const below = d.foundation === "basement" || d.foundation === "crawlspace";
  const foam = d.attic === "roof_deck";
  const missing: string[] = [];
  const slab = d.foundation === "slab";
  const pitchN = Number(pitchText);
  const pitchOk = Number.isFinite(pitchN) && pitchN > 0 && pitchN <= 24;
  if (!d.foundation) missing.push("foundation type");
  if (slab && d.slab?.insulated === undefined) missing.push("whether the slab is insulated");
  if (slab && d.slab?.insulated && d.slab.foam === undefined) missing.push("spray foam under the slab");
  if (slab && d.slab?.foam && !(Number(d.slab.inches) > 0)) missing.push("inches of closed cell under the slab");
  if (d.roof_plan === undefined || d.roof_plan === null) missing.push("whether there's a roof plan");
  if (d.roof_plan === false && !pitchOk) missing.push("the roof pitch");
  if (below && !d.below) missing.push(`whether the ${d.foundation} is in the envelope`);
  if (!d.attic) missing.push("ceilings or roof deck");
  if (!d.walls) missing.push("wall insulation");
  if (!d.floors) missing.push("floor insulation");
  if (!d.ceilings) missing.push("ceiling/roof insulation");
  if (foam && !d.garage_attic) missing.push("the garage attic");
  if (foam && !d.porch_attic) missing.push("porch attics");
  if (d.garage_walls === undefined) missing.push("garage walls");
  if (d.sound?.on === undefined) missing.push("sound insulation");
  if (d.sound?.on && !d.sound.where?.trim()) missing.push("where the sound insulation goes");
  for (const k of ["walls", "floors", "ceilings"] as const) if (d[k]?.type === "other" && !d[k]?.other?.trim()) missing.push(`the other ${k === "ceilings" ? "ceiling/roof" : k.slice(0, -1)} insulation`);

  const save = () => {
    if (missing.length) return;
    onSave({
      v: 1,
      foundation: d.foundation!,
      attic: d.attic!,
      below: below ? d.below! : null,
      walls: d.walls!,
      floors: d.floors!,
      ceilings: d.ceilings!,
      garage_attic: foam ? d.garage_attic! : null,
      porch_attic: foam ? d.porch_attic! : null,
      garage_walls: d.garage_walls ?? null,
      slab: slab ? { insulated: Boolean(d.slab?.insulated), foam: Boolean(d.slab?.insulated && d.slab?.foam), inches: d.slab?.insulated && d.slab?.foam ? Number(d.slab.inches) : null } : null,
      roof_plan: d.roof_plan ?? null,
      pitch: d.roof_plan === false && pitchOk ? Math.round(pitchN * 100) / 100 : null,
      sound: { on: Boolean(d.sound?.on), where: d.sound?.on ? (d.sound.where ?? "").trim() : "" },
    });
  };

  return (
    <div className="to-modal" role="dialog" aria-modal="true" aria-label="Job setup">
      <div className="to-modal-panel js-panel">
        <div className="row between">
          <b style={{ fontSize: 18 }}><ClipboardList size={18} style={{ verticalAlign: -3, color: "var(--red)" }} /> Job setup</b>
          <button type="button" className="to-x" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        <p className="small muted" style={{ margin: 0 }}>
          A few answers before the takeoff starts. The AI follows them on every sheet (what to trace and what to skip), and new items get the insulation you pick here.
        </p>

        <Choice label="Foundation type" value={d.foundation} onPick={(v) => set({ foundation: v, below: v === "basement" || v === "crawlspace" ? d.below : undefined, slab: v === "slab" ? d.slab : null })}
          options={FOUNDATIONS.map((f) => ({ v: f.id, l: f.label }))} />
        {slab ? (
          <Choice
            label="Will the slab be insulated?"
            value={d.slab?.insulated}
            onPick={(v) => set({ slab: { insulated: v, foam: v ? (d.slab?.foam as boolean) : false, inches: d.slab?.inches ?? null } })}
            options={[
              { v: true, l: "Yes" },
              { v: false, l: "No", d: "No slab takeoff" },
            ]}
          />
        ) : null}
        {slab && d.slab?.insulated ? (
          <Choice
            label="Will spray foam be applied under it?"
            value={d.slab.foam}
            onPick={(v) => set({ slab: { insulated: true, foam: v, inches: v ? d.slab?.inches ?? null : null } })}
            options={[
              { v: true, l: "Yes", d: "Closed cell under the slab" },
              { v: false, l: "No", d: "No slab takeoff" },
            ]}
          />
        ) : null}
        {slab && d.slab?.insulated && d.slab.foam ? (
          <fieldset className="js-q">
            <legend>How many inches of closed cell foam under the slab?</legend>
            <div className="js-opts tight">
              {[1, 1.5, 2, 3, 4].map((n) => (
                <button key={n} type="button" className={`js-opt${Number(d.slab?.inches) === n ? " on" : ""}`} aria-pressed={Number(d.slab?.inches) === n} onClick={() => set({ slab: { insulated: true, foam: true, inches: n } })}>
                  <b>{n}&quot;</b>
                </button>
              ))}
            </div>
            <input className="input sm" inputMode="decimal" style={{ maxWidth: 160 }} value={d.slab.inches ?? ""} onChange={(e) => set({ slab: { insulated: true, foam: true, inches: (e.target.value.replace(/[^\d.]/g, "") || null) as unknown as number } })} placeholder="Other: inches" aria-label="Inches of closed cell" />
          </fieldset>
        ) : null}
        {below ? (
          <Choice
            label={`Is the ${d.foundation} part of the envelope?`}
            value={d.below}
            onPick={(v) => set({ below: v })}
            options={[
              { v: "envelope", l: `Yes, ${d.foundation} inside the envelope`, d: d.foundation === "basement" ? "Insulate the basement walls and rim joist" : "Encapsulated crawl: insulate its walls and rim joist" },
              { v: "floor", l: "No, insulate the floor above it", d: `The floor between the main level and the ${d.foundation}` },
            ]}
          />
        ) : null}
        <Choice
          label="Insulation at the ceilings or at the roof deck?"
          value={d.attic}
          onPick={(v) => set({ attic: v, garage_attic: v === "roof_deck" ? d.garage_attic : undefined, porch_attic: v === "roof_deck" ? d.porch_attic : undefined })}
          options={[
            { v: "ceiling", l: "Ceilings (vented attic)", d: "Insulate the attic floor / ceilings" },
            { v: "roof_deck", l: "Roof deck (encapsulated)", d: "Foam the underside of the roof" },
          ]}
        />
        <Choice
          label="Is there a roof plan in this plan set?"
          value={d.roof_plan ?? undefined}
          onPick={(v) => set({ roof_plan: v })}
          options={[
            { v: true, l: "Yes", d: "Attic demising walls are taken off on the roof plan" },
            { v: false, l: "No", d: "Demising walls go on the floor plan; tell us the pitch" },
          ]}
        />
        {d.roof_plan === false ? (
          <fieldset className="js-q">
            <legend>Roof pitch (rise per 12)</legend>
            <div className="js-opts tight">
              {[4, 6, 8, 10, 12].map((n) => (
                <button key={n} type="button" className={`js-opt${pitchN === n ? " on" : ""}`} aria-pressed={pitchN === n} onClick={() => setPitchText(String(n))}>
                  <b>{n}/12</b>
                </button>
              ))}
            </div>
            <input className="input sm" inputMode="decimal" style={{ maxWidth: 160 }} value={pitchText} onChange={(e) => setPitchText(e.target.value.replace(/[^\d.]/g, ""))} placeholder="Other: rise per 12" aria-label="Roof pitch, rise per 12" />
          </fieldset>
        ) : null}
        <Insulation label="Walls" value={d.walls} onPick={(v) => set({ walls: v })} />
        <Insulation label="Floors" value={d.floors} onPick={(v) => set({ floors: v })} />
        <Insulation label="Ceilings / roof" value={d.ceilings} onPick={(v) => set({ ceilings: v })} />
        {foam ? (
          <>
            <Choice
              label="Is the garage attic included in the encapsulation?"
              value={d.garage_attic}
              onPick={(v) => set({ garage_attic: v })}
              options={[
                { v: "included", l: "Included", d: "Spray the garage roof deck and down to the garage ceiling" },
                { v: "separate", l: "Not included", d: "Spray a vertical demising wall between the attic and the garage" },
                { v: "none", l: "No garage attic" },
              ]}
            />
            <Choice
              label="Are the porch attics included in the encapsulation?"
              value={d.porch_attic}
              onPick={(v) => set({ porch_attic: v })}
              options={[
                { v: "included", l: "Included", d: "Spray the porch roof decks with the house" },
                { v: "separate", l: "Not included", d: "Spray a demising wall between the attic and each porch" },
                { v: "none", l: "No porch attics" },
              ]}
            />
          </>
        ) : null}
        <Choice
          label="Will the garage exterior walls be insulated?"
          value={d.garage_walls}
          onPick={(v) => set({ garage_walls: v })}
          options={[
            { v: true, l: "Yes" },
            { v: false, l: "No" },
            { v: null, l: "No attached garage" },
          ]}
        />
        <Choice
          label="Any sound insulation at interior partitions (between floors, interior walls)?"
          value={d.sound?.on}
          onPick={(v) => set({ sound: { on: v ?? false, where: d.sound?.where ?? "" } })}
          options={[
            { v: true, l: "Yes" },
            { v: false, l: "No" },
          ]}
        />
        {d.sound?.on ? (
          <label className="field">
            <span className="label">Where? Describe it for the AI</span>
            <textarea className="input" rows={3} value={d.sound.where ?? ""} onChange={(e) => set({ sound: { on: true, where: e.target.value } })} maxLength={600}
              placeholder="Around all bathroom walls, between the master bedroom and the living room, between floors…" />
          </label>
        ) : null}

        <div className="row" style={{ gap: 10, alignItems: "center", flexWrap: "wrap" }}>
          <button type="button" className="btn" onClick={save} disabled={Boolean(missing.length) || saving}>
            {saving ? "Saving…" : initial ? "Save answers" : "Save and start the takeoff"}
          </button>
          <button type="button" className="btn dark" onClick={onClose}>{initial ? "Cancel" : "Not now"}</button>
          {missing.length ? <span className="tiny faint">Still to answer: {missing.slice(0, 3).join(", ")}{missing.length > 3 ? ` and ${missing.length - 3} more` : ""}.</span> : null}
        </div>
      </div>
    </div>
  );
}
