"use client";

import { useMemo, useState } from "react";
import { AirVent, ArrowBigUpDash, Caravan, Cog, Cylinder, Fan, Forklift, Gauge, Pipette, ScanLine, Search, SprayCan, Truck, Wind, X, Zap } from "lucide-react";
import { EQUIP_KINDS, MAINT_PRESETS, kindLabel, type EquipKind, type Equipment } from "@/lib/ops/equipment";
import { entryText, modelText, searchLibrary, type LibEntry } from "@/lib/ops/equipment-library";
import { saveEquipment, type EquipInput } from "@/app/(app)/ops/equipment/actions";
import { Note, useSave } from "@/components/ops/cost-hub/shared";

// Add or edit a piece of equipment: pick the make and model from AMBIT's equipment library (or type your own,
// and keep it on your list for next time).

export const ICON: Record<EquipKind, typeof Truck> = {
  rig: Truck,
  proportioner: Gauge,
  spray_gun: Pipette,
  pump: Cylinder,
  blower: Fan,
  removal_vac: Wind,
  generator: Zap,
  compressor: AirVent,
  forklift: Forklift,
  lift: ArrowBigUpDash,
  trailer: Caravan,
  truck: Truck,
  sprayer: SprayCan,
  tester: ScanLine,
  other: Cog,
};

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="ops-modal-card col eq-dialog" style={{ gap: 12 }} onClick={(ev) => ev.stopPropagation()}>
        <div className="row between">
          <b>{title}</b>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, wide }: { label: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <label className={`col eq-field${wide ? " wide" : ""}`} style={{ gap: 4 }}>
      <span className="tiny muted">{label}</span>
      {children}
    </label>
  );
}

const s = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

/** Make and model from the library, with a box to type one that isn't there. */
function ModelPicker({ kind, custom, make, model, onPick }: { kind: EquipKind; custom: LibEntry[]; make: string; model: string; onPick: (e: LibEntry | null) => void }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(!make);
  const hits = useMemo(() => searchLibrary(kind, q, custom, 60), [kind, q, custom]);
  if (!open) {
    return (
      <div className="eq-picked">
        <span className="grow"><b>{[make, model].filter(Boolean).join(" ") || "No make or model yet"}</b></span>
        <button type="button" className="btn sm dark" onClick={() => setOpen(true)}>Change</button>
      </div>
    );
  }
  return (
    <div className="eq-picker">
      <label className="eq-search">
        <Search size={16} aria-hidden="true" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${kindLabel(kind).toLowerCase()} makes and models`} aria-label="Search makes and models" autoFocus />
      </label>
      <div className="eq-hits" role="listbox" aria-label="Makes and models">
        {hits.map((e, i) => (
          <button
            key={`${e.make}|${e.series}|${e.model}|${i}`}
            type="button"
            role="option"
            aria-selected={false}
            className="eq-hit"
            onClick={() => {
              onPick(e);
              setOpen(false);
            }}
          >
            <span className="grow"><b>{e.make}</b> {modelText(e)}</span>
            {e.own ? <span className="pill info">Yours</span> : e.spec ? <span className="tiny faint">{e.spec}</span> : null}
          </button>
        ))}
        {!hits.length ? <span className="small muted" style={{ padding: 8 }}>Nothing matches. Type it below.</span> : null}
      </div>
      <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} onClick={() => { onPick(null); setOpen(false); }}>
        Not in the list? Type the make and model
      </button>
    </div>
  );
}

export function EquipDialog({ e, rigs, custom = [], onClose, presetKind, presetRig }: { e: Equipment | null; rigs: { id: string; name: string }[]; custom?: LibEntry[]; onClose: () => void; presetKind?: EquipKind; presetRig?: string | null }) {
  const [f, setF] = useState<EquipInput>(() => ({
    id: e?.id ?? null,
    kind: e?.kind ?? presetKind ?? "proportioner",
    name: e?.name ?? "",
    make: e?.make ?? "",
    model: e?.model ?? "",
    serial: e?.serial ?? "",
    year: s(e?.year),
    hours: s(e?.hours),
    miles: s(e?.miles),
    on_rig_id: e?.on_rig_id ?? presetRig ?? null,
    status: e?.status ?? "active",
    notes: e?.notes ?? "",
    save_to_list: false,
  }));
  const [typed, setTyped] = useState(false);
  const [nameEdited, setNameEdited] = useState(!!e?.name);
  const { pending, msg, run } = useSave();
  const set = (k: keyof EquipInput) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: ev.target.value }));
  const rig = f.kind === "rig";
  const kinds = EQUIP_KINDS.filter((k) => k.key !== "rig");
  const kind = f.kind as EquipKind;
  const rigName = rigs.find((r) => r.id === f.on_rig_id)?.name ?? null;
  const suggest = (make: string, model: string) => [rigName, [make, model].filter(Boolean).join(" ") || kindLabel(kind)].filter(Boolean).join(" ");
  return (
    <Modal title={e ? `Edit ${e.name}` : rigName ? `Add equipment to ${rigName}` : "Add equipment"} onClose={onClose}>
      {!e ? (
        <div className="row wrap" style={{ gap: 6 }} role="radiogroup" aria-label="What is it?">
          {kinds.map((k) => {
            const Icon = ICON[k.key];
            return (
              <button key={k.key} type="button" role="radio" aria-checked={f.kind === k.key} className={`chip sm${f.kind === k.key ? " on" : ""}`} onClick={() => { setF((x) => ({ ...x, kind: k.key, make: "", model: "" })); setTyped(false); }}>
                <Icon size={14} /> {k.label}
              </button>
            );
          })}
        </div>
      ) : null}
      {rig ? <span className="small muted">The rig&apos;s name comes from Schedule › Rigs and crews. Pick who built it, and add its hours and miles here.</span> : null}

      <span className="small"><b>{rig ? "Rig builder" : "Make and model"}</b></span>
      {!typed ? (
        <ModelPicker
          key={kind}
          kind={kind}
          custom={custom}
          make={f.make}
          model={f.model}
          onPick={(x) => {
            if (!x) return setTyped(true);
            const model = modelText(x);
            setF((v) => ({ ...v, make: x.make, model, name: nameEdited || rig ? v.name : suggest(x.make, model) }));
          }}
        />
      ) : (
        <div className="eq-form">
          <Field label="Make"><input className="input sm" value={f.make} onChange={(ev) => setF((x) => ({ ...x, make: ev.target.value, name: nameEdited || rig ? x.name : suggest(ev.target.value, x.model) }))} maxLength={60} placeholder="Graco, Krendl, Honda…" autoFocus /></Field>
          <Field label="Model"><input className="input sm" value={f.model} onChange={(ev) => setF((x) => ({ ...x, model: ev.target.value, name: nameEdited || rig ? x.name : suggest(x.make, ev.target.value) }))} maxLength={60} /></Field>
          <label className="row wide small" style={{ gap: 8, alignItems: "center" }}>
            <input type="checkbox" checked={!!f.save_to_list} onChange={(ev) => setF((x) => ({ ...x, save_to_list: ev.target.checked }))} />
            Save it to our equipment list for next time
          </label>
          <button type="button" className="btn sm dark wide" style={{ justifySelf: "start" }} onClick={() => setTyped(false)}>Back to the list</button>
        </div>
      )}

      <div className="eq-form">
        {!rig ? (
          <Field label="Name (what your crew calls it)" wide>
            <input className="input sm" value={f.name} onChange={(ev) => { setNameEdited(true); set("name")(ev); }} maxLength={80} placeholder={`For example ${kindLabel(kind)} 1`} />
          </Field>
        ) : null}
        {!rig && rigs.length ? (
          <Field label="On rig">
            <select className="input sm" value={f.on_rig_id ?? ""} onChange={(ev) => setF((x) => ({ ...x, on_rig_id: ev.target.value || null }))}>
              <option value="">Not on a rig</option>
              {rigs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </Field>
        ) : null}
        <Field label="Year"><input className="input sm" value={f.year} onChange={set("year")} inputMode="numeric" maxLength={4} /></Field>
        <Field label="Serial number"><input className="input sm" value={f.serial} onChange={set("serial")} maxLength={60} /></Field>
        <Field label="Hours on the meter"><input className="input sm" value={f.hours} onChange={set("hours")} inputMode="decimal" /></Field>
        {["truck", "trailer", "rig"].includes(kind) ? <Field label="Miles"><input className="input sm" value={f.miles} onChange={set("miles")} inputMode="numeric" /></Field> : null}
        {e ? (
          <Field label="Status">
            <select className="input sm" value={f.status} onChange={set("status")} disabled={rig}>
              <option value="active">Working</option>
              <option value="down">Down for repair</option>
              <option value="retired">Retired (sold or scrapped)</option>
            </select>
          </Field>
        ) : null}
        <Field label="Notes" wide><textarea className="input sm" rows={2} value={f.notes} onChange={set("notes")} maxLength={500} /></Field>
      </div>
      {!e && (MAINT_PRESETS[kind] ?? []).length ? (
        <span className="tiny faint">Starts with the usual {kindLabel(kind).toLowerCase()} maintenance: {(MAINT_PRESETS[kind] ?? []).map((p) => p.name).join(", ")}. Change any of it after.</span>
      ) : null}
      <Note msg={msg} />
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn" disabled={pending} onClick={() => run(() => saveEquipment({ ...f, name: f.name || suggest(f.make, f.model) }), "Saved.", (r) => r.ok && onClose())}>{pending ? "Saving…" : e ? "Save" : "Add it"}</button>
        <button type="button" className="btn dark" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}

export { entryText };
