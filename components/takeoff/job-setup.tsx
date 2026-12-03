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

export function JobSetupDialog({ initial, onSave, onClose, saving }: { initial: TakeoffSetup | null; onSave: (s: TakeoffSetup) => void; onClose: () => void; saving?: boolean }) {
  const [d, setD] = useState<Draft>(initial ?? {});
  const set = (p: Draft) => setD((x) => ({ ...x, ...p }));
  const below = d.foundation === "basement" || d.foundation === "crawlspace";
  const foam = d.attic === "roof_deck";
  const missing: string[] = [];
  if (!d.foundation) missing.push("foundation type");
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

        <Choice label="Foundation type" value={d.foundation} onPick={(v) => set({ foundation: v, below: v === "basement" || v === "crawlspace" ? d.below : undefined })}
          options={FOUNDATIONS.map((f) => ({ v: f.id, l: f.label }))} />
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
