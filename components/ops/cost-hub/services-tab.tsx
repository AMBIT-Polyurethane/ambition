"use client";

import { useState } from "react";
import { Pencil, Plus, Trash2, X } from "lucide-react";
import { USES_LABEL, fillDescription, type CostBook, type ServiceTemplate, type ServiceUses } from "@/lib/ops/cost-hub";
import type { WorkArea } from "@/lib/ops/defaults";
import { loadPrebuiltServices, removeService, saveService, saveWorkAreas, type ServiceInput } from "@/app/(app)/ops/cost-hub/actions";
import { ItemsTab } from "./items-tab";
import { Note, useSave } from "./shared";

const SAMPLE = { depth: 2, product: "AMBI-TITE 204 2lb Closed Cell Foam", area: "Exterior walls", code: "EW", r: 13, facing: "unfaced", pkg: "8' Net & Blow FG 2x4 R-15" };

/** Services: what goes on quotes (named for what's installed, with descriptions), work areas, and labor services. */
export function ServicesTab({ book, canEdit, services, areas }: { book: CostBook; canEdit: boolean; services: ServiceTemplate[]; areas: WorkArea[] }) {
  const [edit, setEdit] = useState<ServiceTemplate | "new" | null>(null);
  const save = useSave();
  return (
    <div className="col" style={{ gap: 14 }}>
      <section className="card col" style={{ gap: 10 }}>
        <div className="row between wrap" style={{ gap: 8 }}>
          <div className="col tight">
            <b>Quote services</b>
            <span className="tiny faint">Named for what you install. On a quote you pick the work area and the depth or R-value, and the description fills in. Change a description on any quote just for that quote.</span>
          </div>
          {canEdit ? (
            <span className="row wrap" style={{ gap: 8 }}>
              <button type="button" className="btn sm dark" disabled={save.pending} onClick={() => save.run(() => loadPrebuiltServices())}>Load AMBIT&apos;s prebuilt services</button>
              <button type="button" className="btn sm" onClick={() => setEdit("new")}><Plus size={15} /> New service</button>
            </span>
          ) : null}
        </div>
        <Note msg={save.msg} />
        {services.length ? (
          <div className="list">
            {services.map((s) => (
              <div key={s.id} className="item">
                <div className="grow col tight" style={{ minWidth: 0 }}>
                  <div className="t">{s.name}</div>
                  <div className="s">{USES_LABEL[s.uses]}{s.product_id ? ` · ${book.products.find((p) => p.id === s.product_id)?.name ?? ""}` : ""} · {s.descriptions.length} description{s.descriptions.length === 1 ? "" : "s"}{s.areas.length ? ` · ${s.areas.join(", ")}` : ""}</div>
                  <div className="tiny faint" style={{ marginTop: 4 }}>{fillDescription(s.descriptions[0]?.text ?? "", SAMPLE)}</div>
                </div>
                {canEdit ? <button type="button" className="iconbtn" aria-label={`Edit ${s.name}`} onClick={() => setEdit(s)}><Pencil size={15} /></button> : null}
              </div>
            ))}
          </div>
        ) : (
          <span className="small muted">No quote services yet. Load AMBIT&apos;s prebuilt ones (Closed Cell Foam Insulation, Open Cell Foam Insulation, batts, blown-in, net &amp; blow, removal) or make your own.</span>
        )}
      </section>

      <WorkAreas areas={areas} canEdit={canEdit} />

      <div className="col tight">
        <b>Labor services</b>
        <span className="tiny faint">Labor plus overhead, per unit: removals, prep, trip charges. They price the quote services above that use them.</span>
      </div>
      <ItemsTab book={book} canEdit={canEdit} services areas={areas} />

      {edit ? <ServiceDialog svc={edit === "new" ? null : edit} book={book} areas={areas} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}

function WorkAreas({ areas, canEdit }: { areas: WorkArea[]; canEdit: boolean }) {
  const [rows, setRows] = useState<WorkArea[]>(areas);
  const save = useSave();
  const changed = JSON.stringify(rows) !== JSON.stringify(areas);
  return (
    <section className="card col" style={{ gap: 10 }}>
      <div className="col tight">
        <b>Work areas</b>
        <span className="tiny faint">Where the work goes, each with its code (Exterior walls is EW). Quotes, takeoffs and job costing group by them. Add your own for special jobs.</span>
      </div>
      <div className="col" style={{ gap: 6 }}>
        {rows.map((a, i) => (
          <div key={i} className="row" style={{ gap: 6, alignItems: "center" }}>
            <input className="input sm" style={{ width: 80 }} value={a.code} maxLength={6} disabled={!canEdit} onChange={(e) => setRows((r) => r.map((x, j) => (j === i ? { ...x, code: e.target.value.toUpperCase() } : x)))} aria-label="Code" />
            <input className="input sm grow" value={a.name} maxLength={60} disabled={!canEdit} onChange={(e) => setRows((r) => r.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} aria-label="Work area" />
            {canEdit ? <button type="button" className="iconbtn" aria-label={`Remove ${a.name}`} onClick={() => setRows((r) => r.filter((_, j) => j !== i))}><Trash2 size={15} /></button> : null}
          </div>
        ))}
      </div>
      {canEdit ? (
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn sm dark" onClick={() => setRows((r) => [...r, { code: "", name: "" }])}><Plus size={15} /> Add a work area</button>
          <button type="button" className="btn sm" disabled={!changed || save.pending} onClick={() => save.run(() => saveWorkAreas(rows))}>Save work areas</button>
        </div>
      ) : null}
      <Note msg={save.msg} />
    </section>
  );
}

function ServiceDialog({ svc, book, areas, onClose }: { svc: ServiceTemplate | null; book: CostBook; areas: WorkArea[]; onClose: () => void }) {
  const [f, setF] = useState<ServiceInput>(() => ({
    id: svc?.id ?? null,
    name: svc?.name ?? "",
    uses: svc?.uses ?? "foam_cc",
    product_id: svc?.product_id ?? null,
    descriptions: svc?.descriptions.length ? svc.descriptions : [{ label: "Standard", text: 'All Material, Labor, Prep, & Cleanup for a {depth}" application of {product} at {area} as noted on plans or based on walk through & site measure.' }],
    areas: svc?.areas ?? [],
  }));
  const { pending, msg, run } = useSave();
  const uses = f.uses as ServiceUses;
  const products = book.products.filter((p) =>
    p.active &&
    (uses === "foam_oc" || uses === "foam_cc" ? p.kind === uses : uses === "loose_fg" || uses === "loose_cell" ? p.family === uses : uses === "service" ? p.item_type === "service" : uses === "product" ? p.item_type === "product" : false),
  );
  const setD = (i: number, patch: Partial<{ label: string; text: string }>) => setF((x) => ({ ...x, descriptions: x.descriptions.map((d, j) => (j === i ? { ...d, ...patch } : d)) }));
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label={svc ? `Edit ${svc.name}` : "New service"} onClick={onClose}>
      <div className="ops-modal-card col ch-dialog" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <b>{svc ? `Edit ${svc.name}` : "New quote service"}</b>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="grid2">
          <label className="field"><span className="label">Name on the quote</span><input className="input" value={f.name} maxLength={120} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Closed Cell Foam Insulation" /></label>
          <label className="field">
            <span className="label">What it uses</span>
            <select className="select" value={f.uses} onChange={(e) => setF({ ...f, uses: e.target.value, product_id: null })}>
              {(Object.keys(USES_LABEL) as ServiceUses[]).map((k) => <option key={k} value={k}>{USES_LABEL[k]}</option>)}
            </select>
          </label>
        </div>
        {products.length ? (
          <label className="field">
            <span className="label">Product it starts with</span>
            <select className="select" value={f.product_id ?? ""} onChange={(e) => setF({ ...f, product_id: e.target.value || null })}>
              <option value="">{uses === "product" ? "Pick one" : "The first one (pick on each quote)"}</option>
              {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
        ) : null}
        <div className="field">
          <span className="label">Work areas it&apos;s offered for (none picked = all)</span>
          <div className="chips wrap">
            {areas.map((a) => {
              const on = f.areas.includes(a.code);
              return <button key={a.code} type="button" className={`chip sm${on ? " on" : ""}`} onClick={() => setF({ ...f, areas: on ? f.areas.filter((x) => x !== a.code) : [...f.areas, a.code] })}>{a.name} ({a.code})</button>;
            })}
          </div>
        </div>
        <div className="col" style={{ gap: 10 }}>
          <span className="label">Descriptions (the first is the default; add others for special circumstances)</span>
          {f.descriptions.map((d, i) => (
            <div key={i} className="col" style={{ gap: 6, padding: 10, borderRadius: 10, border: "1px solid var(--line)" }}>
              <div className="row" style={{ gap: 6 }}>
                <input className="input sm grow" value={d.label} maxLength={60} onChange={(e) => setD(i, { label: e.target.value })} aria-label="Description name" placeholder="Standard" />
                {f.descriptions.length > 1 ? <button type="button" className="iconbtn" aria-label="Remove description" onClick={() => setF((x) => ({ ...x, descriptions: x.descriptions.filter((_, j) => j !== i) }))}><Trash2 size={15} /></button> : null}
              </div>
              <textarea className="textarea" rows={3} maxLength={2000} value={d.text} onChange={(e) => setD(i, { text: e.target.value })} />
              <span className="tiny faint">Reads like: {fillDescription(d.text, SAMPLE)}</span>
            </div>
          ))}
          <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} onClick={() => setF((x) => ({ ...x, descriptions: [...x.descriptions, { label: "Special", text: x.descriptions[0]?.text ?? "" }] }))}><Plus size={15} /> Add a description</button>
          <span className="tiny faint">Fill-ins: {"{depth}"} inches, {"{product}"}, {"{area}"} (Exterior Walls), {"{code}"} (EW), {"{r}"} (R-13), {"{facing}"} (kraft-faced), {"{package}"}.</span>
        </div>
        <Note msg={msg} />
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn" disabled={pending} onClick={() => run(() => saveService(f), "Service saved.", (r) => r.ok && onClose())}>{pending ? "Saving…" : "Save service"}</button>
          {svc ? <button type="button" className="btn dark" disabled={pending} onClick={() => run(() => removeService(svc.id), "Removed.", (r) => r.ok && onClose())}><Trash2 size={15} /> Remove</button> : null}
        </div>
      </div>
    </div>
  );
}
