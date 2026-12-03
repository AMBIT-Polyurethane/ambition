"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { ArrowRight, CircleAlert, CircleCheck, Pencil, Plus, Trash2, Truck, X } from "lucide-react";
import { BLOWERS, PROPORTIONERS, RIG_BODIES, RIG_TYPES, machineLabel, type Machine, type MachineKind } from "@/lib/ops/machines";
import { removeRigSetup, saveRigSetup, type RigInput } from "@/app/(app)/ops/setup/actions";

export type SavedRig = {
  id: string;
  name: string;
  truck_number: string | null;
  rig_type: string;
  body: string | null;
  body_note: string | null;
  machines: Machine[];
  oc_sets_day: number;
  cc_sets_day: number;
  bags_day: number | null;
  sqft_day: number;
  notes: string | null;
};

const BLANK: RigInput = { id: null, truck_number: "", rig_type: "foam", body: null, body_note: "", machines: [], sets_day: "", cc_sets_day: "", bags_day: "", sqft_day: "", notes: "" };
const NOT_LISTED = "__other__";

function fromSaved(r: SavedRig): RigInput {
  return {
    id: r.id,
    truck_number: r.truck_number ?? r.name.replace(/^Truck\s+/i, ""),
    rig_type: r.rig_type,
    body: r.body,
    body_note: r.body_note ?? "",
    machines: r.machines,
    sets_day: r.rig_type === "foam" ? String(r.oc_sets_day) : "",
    cc_sets_day: r.rig_type === "foam" && r.cc_sets_day !== r.oc_sets_day ? String(r.cc_sets_day) : "",
    bags_day: r.bags_day ? String(r.bags_day) : "",
    sqft_day: r.rig_type === "fiber" && r.sqft_day ? String(r.sqft_day) : "",
    notes: r.notes ?? "",
  };
}

const summary = (r: SavedRig) =>
  [
    RIG_TYPES.find((x) => x.key === r.rig_type)?.label,
    r.body === "other" ? r.body_note : RIG_BODIES.find((x) => x.key === r.body)?.label,
    r.machines.length ? r.machines.map(machineLabel).join(" + ") : null,
    r.rig_type === "foam" ? `${r.oc_sets_day} sets a day${r.cc_sets_day !== r.oc_sets_day ? ` (closed cell ${r.cc_sets_day})` : ""}` : null,
    r.rig_type === "fiber" ? [r.bags_day ? `${r.bags_day} bags a day` : null, r.sqft_day ? `${r.sqft_day.toLocaleString("en-US")} sq ft of batts a day` : null].filter(Boolean).join(" · ") : null,
  ].filter(Boolean).join(" · ");

/** One machine: brand, then model (or "Not on the list" and typed). */
function MachineRow({ m, kind, onChange, onRemove, n }: { m: Machine; kind: MachineKind; onChange: (m: Machine) => void; onRemove: () => void; n: number }) {
  const lists = kind === "proportioner" ? PROPORTIONERS : kind === "blower" ? BLOWERS : [...PROPORTIONERS, ...BLOWERS];
  const brand = lists.find((b) => b.brand === m.brand);
  const customBrand = !!m.brand && !brand;
  const customModel = m.custom || !brand || !brand.models.length || (!!m.model && !brand.models.includes(m.model));
  const what = kind === "proportioner" ? "Proportioner" : kind === "blower" ? "Blowing machine" : "Machine";
  return (
    <div className="setup-machine">
      <span className="setup-machine-n">{what} {n}</span>
      <div className="grid2">
        <label className="field">
          <span className="label">Brand</span>
          <select className="select sm" value={customBrand ? NOT_LISTED : m.brand} onChange={(e) => onChange({ ...m, kind, brand: e.target.value === NOT_LISTED ? " " : e.target.value, model: "", custom: e.target.value === NOT_LISTED })}>
            <option value="">Pick the brand</option>
            {lists.map((b) => <option key={b.brand} value={b.brand}>{b.brand}</option>)}
            <option value={NOT_LISTED}>Brand not on the list</option>
          </select>
        </label>
        {brand && brand.models.length ? (
          <label className="field">
            <span className="label">Model</span>
            <select className="select sm" value={customModel ? NOT_LISTED : m.model} onChange={(e) => onChange({ ...m, kind, model: e.target.value === NOT_LISTED ? "" : e.target.value, custom: e.target.value === NOT_LISTED })}>
              <option value="">Pick the model</option>
              {brand.models.map((x) => <option key={x} value={x}>{x}</option>)}
              <option value={NOT_LISTED}>Add a model not on the list</option>
            </select>
          </label>
        ) : null}
      </div>
      {customBrand ? (
        <input className="input sm" value={m.brand.trim()} onChange={(e) => onChange({ ...m, kind, brand: e.target.value, custom: true })} placeholder="Brand" maxLength={40} aria-label="Brand" />
      ) : null}
      {m.brand && (customModel || !brand) ? (
        <input className="input sm" value={m.model} onChange={(e) => onChange({ ...m, kind, model: e.target.value, custom: true })} placeholder={kind === "blower" ? "Model, e.g. Insulmatic 5" : "Model, e.g. Reactor 2 E-30"} maxLength={60} aria-label="Model" />
      ) : null}
      <button type="button" className="linkbtn tiny" onClick={onRemove}><X size={12} /> Remove</button>
    </div>
  );
}

export function RigSetup({ rigs, next }: { rigs: SavedRig[]; next: string }) {
  const router = useRouter();
  const [f, setF] = useState<RigInput>(rigs.length ? BLANK : { ...BLANK, machines: [{ kind: "proportioner", brand: "", model: "" }] });
  const [open, setOpen] = useState(!rigs.length);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [cc, setCc] = useState(false);
  const [busy, start] = useTransition();
  const set = (p: Partial<RigInput>) => setF((x) => ({ ...x, ...p }));
  const kind: MachineKind = f.rig_type === "foam" ? "proportioner" : f.rig_type === "fiber" ? "blower" : "other";

  const save = () =>
    start(async () => {
      setErr(null);
      const r = await saveRigSetup({ ...f, cc_sets_day: cc ? f.cc_sets_day : "" });
      if (!r.ok) {
        setErr(r.error);
        return;
      }
      setOk(`${f.id ? "Saved" : "Added"} Truck ${f.truck_number}. Add another rig, or go on to your installers.`);
      setF(BLANK);
      setCc(false);
      setOpen(false);
      router.refresh();
    });

  return (
    <div className="col" style={{ gap: 14 }}>
      {ok ? <div className="alert ok small" role="status"><CircleCheck size={17} style={{ flex: "none" }} /><span>{ok}</span></div> : null}
      {rigs.length ? (
        <div className="list">
          {rigs.map((r) => (
            <div key={r.id} className="item">
              <span className="ic"><Truck size={17} /></span>
              <span className="grow col tight" style={{ minWidth: 0 }}>
                <b>{r.name}</b>
                <span className="tiny faint">{summary(r)}</span>
              </span>
              <button type="button" className="btn sm dark" onClick={() => { setF(fromSaved(r)); setCc(r.rig_type === "foam" && r.cc_sets_day !== r.oc_sets_day); setOpen(true); setOk(null); window.scrollTo({ top: 0, behavior: "smooth" }); }} aria-label={`Edit ${r.name}`}><Pencil size={14} /></button>
              <button type="button" className="btn sm dark" disabled={busy} onClick={() => start(async () => { const x = await removeRigSetup(r.id); if (!x.ok) setErr(x.error); router.refresh(); })} aria-label={`Remove ${r.name}`}><Trash2 size={14} /></button>
            </div>
          ))}
        </div>
      ) : null}

      {open ? (
        <section className="card col setup-form" style={{ gap: 14 }}>
          <b style={{ fontSize: 17 }}>{f.id ? `Edit Truck ${f.truck_number}` : rigs.length ? "Add another rig" : "Add your first rig"}</b>
          <label className="field">
            <span className="label">Truck number</span>
            <input className="input" value={f.truck_number} onChange={(e) => set({ truck_number: e.target.value })} placeholder="4821" maxLength={20} autoFocus />
            <span className="tiny faint">We recommend the last 4 of the VIN. You can also number them 1, 2, 3 and so on.</span>
          </label>
          <div className="field">
            <span className="label">What kind of rig</span>
            <div className="js-opts">
              {RIG_TYPES.map((x) => (
                <button key={x.key} type="button" className={`js-opt${f.rig_type === x.key ? " on" : ""}`} aria-pressed={f.rig_type === x.key}
                  onClick={() => set({ rig_type: x.key, machines: f.machines.length ? f.machines.map((m) => ({ ...m, kind: x.key === "foam" ? "proportioner" : x.key === "fiber" ? "blower" : "other" })) : [{ kind: x.key === "foam" ? "proportioner" : x.key === "fiber" ? "blower" : "other", brand: "", model: "" }] })}>
                  <b>{x.label}</b>
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <span className="label">The rig</span>
            <div className="js-opts">
              {RIG_BODIES.map((x) => (
                <button key={x.key} type="button" className={`js-opt${f.body === x.key ? " on" : ""}`} aria-pressed={f.body === x.key} onClick={() => set({ body: x.key })}><b>{x.label}</b></button>
              ))}
            </div>
            {f.body === "other" ? <input className="input sm" value={f.body_note} onChange={(e) => set({ body_note: e.target.value })} placeholder="Describe the rig (flatbed with skid unit, trailer only…)" maxLength={80} /> : null}
          </div>
          <div className="field">
            <span className="label">{kind === "proportioner" ? "Proportioner(s)" : kind === "blower" ? "Blowing machine(s)" : "Machine(s)"}</span>
            <div className="col" style={{ gap: 10 }}>
              {f.machines.map((m, i) => (
                <MachineRow key={i} n={i + 1} m={m} kind={kind} onChange={(x) => set({ machines: f.machines.map((y, j) => (j === i ? x : y)) })} onRemove={() => set({ machines: f.machines.filter((_, j) => j !== i) })} />
              ))}
              <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} onClick={() => set({ machines: [...f.machines, { kind, brand: "", model: "" }] })}>
                <Plus size={14} /> {f.machines.length ? (kind === "proportioner" ? "Add another proportioner (double pumper)" : "Add another machine") : "Add a machine"}
              </button>
            </div>
          </div>
          {f.rig_type === "foam" ? (
            <div className="field">
              <span className="label">Estimated daily output (sets)</span>
              <input className="input" inputMode="decimal" value={f.sets_day} onChange={(e) => set({ sets_day: e.target.value })} placeholder="2.25" style={{ maxWidth: 200 }} />
              <label className="check small"><input type="checkbox" checked={cc} onChange={(e) => setCc(e.target.checked)} /> Closed cell is different</label>
              {cc ? <input className="input" inputMode="decimal" value={f.cc_sets_day} onChange={(e) => set({ cc_sets_day: e.target.value })} placeholder="Closed cell sets a day" style={{ maxWidth: 200 }} /> : null}
              <span className="tiny faint">The schedule uses this until your crews&apos; real numbers from work orders take over.</span>
            </div>
          ) : f.rig_type === "fiber" ? (
            <div className="grid2">
              <label className="field"><span className="label">Blow-in: bags a day</span><input className="input" inputMode="decimal" value={f.bags_day} onChange={(e) => set({ bags_day: e.target.value })} placeholder="120" /></label>
              <label className="field"><span className="label">Batts: sq ft a day</span><input className="input" inputMode="decimal" value={f.sqft_day} onChange={(e) => set({ sqft_day: e.target.value })} placeholder="4,000" /></label>
            </div>
          ) : (
            <label className="field"><span className="label">Daily output (sq ft, optional)</span><input className="input" inputMode="decimal" value={f.sqft_day} onChange={(e) => set({ sqft_day: e.target.value })} style={{ maxWidth: 200 }} /></label>
          )}
          {err ? <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none" }} /><span>{err}</span></div> : null}
          <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn" onClick={save} disabled={busy}>{busy ? "Saving…" : f.id ? "Save rig" : "Save this rig"}</button>
            {rigs.length ? <button type="button" className="btn dark" onClick={() => { setOpen(false); setF(BLANK); setErr(null); }}>Cancel</button> : null}
          </div>
        </section>
      ) : (
        <button type="button" className="btn dark" style={{ alignSelf: "flex-start" }} onClick={() => { setF({ ...BLANK, machines: [{ kind: "proportioner", brand: "", model: "" }] }); setOpen(true); setOk(null); }}>
          <Plus size={16} /> Add {rigs.length ? "another" : "a"} rig
        </button>
      )}

      <div className="row between setup-foot">
        <span className="tiny faint">{rigs.length ? `${rigs.length} rig${rigs.length === 1 ? "" : "s"} set up. Large fleet? Keep adding: there's no limit.` : "Add each truck you send out on jobs."}</span>
        <Link href={next} className={`btn${rigs.length ? "" : " dark"}`}>Next: installers <ArrowRight size={16} /></Link>
      </div>
    </div>
  );
}
