"use client";

import { useState } from "react";
import { CircleHelp, Plus, Trash2 } from "lucide-react";
import { answered, formProgress, shown, type Answers, type Field, type Section, type SystemRow } from "@/lib/proserv/types";

// Pro Serv's data collection form, drawn from the partner's /form: each field by its kind, help under the label,
// "What's this?" pop-ups, "Not sure", and fields that only show when another answer calls for them.

const UNSURE = "unsure";

function Info({ info }: { info: NonNullable<Field["info"]> }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="linkbtn tiny pv-info-btn" onClick={() => setOpen(true)}>
        <CircleHelp size={13} style={{ verticalAlign: -2 }} /> What&apos;s this?
      </button>
      {open ? (
        <div className="pv-pop" role="dialog" aria-modal="true" aria-label={info.title ?? "What's this?"} onClick={() => setOpen(false)}>
          <div className="card col pv-pop-in" style={{ gap: 10 }} onClick={(e) => e.stopPropagation()}>
            <b>{info.title ?? "What's this?"}</b>
            <div className="small" style={{ whiteSpace: "pre-wrap", lineHeight: 1.5 }}>{info.body}</div>
            <button type="button" className="btn sm dark" style={{ alignSelf: "flex-end" }} onClick={() => setOpen(false)}>Got it</button>
          </div>
        </div>
      ) : null}
    </>
  );
}

function Systems({ f, value, onChange }: { f: Field; value: unknown; onChange: (v: unknown) => void }) {
  const unsure = value === UNSURE;
  const rows: SystemRow[] = Array.isArray(value) ? (value as SystemRow[]) : [];
  const set = (i: number, patch: Partial<SystemRow>) => onChange(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const places = f.suggestions ?? f.locations ?? ["Attic", "Closet", "Garage", "Crawlspace", "Basement", "Outdoors"];
  const listId = `pv-loc-${f.key}`;
  return (
    <div className="col" style={{ gap: 8 }}>
      {!unsure
        ? rows.map((r, i) => (
            <div key={i} className="pv-system">
              <b className="small">System {i + 1}</b>
              <label className="field"><span className="label">What it serves</span><input className="input" value={r.serves} placeholder="Downstairs" onChange={(e) => set(i, { serves: e.target.value })} /></label>
              <label className="field"><span className="label">Zones</span>
                <select className="select" value={r.zones} onChange={(e) => set(i, { zones: Number(e.target.value) })}>
                  {Array.from({ length: 8 }, (_, k) => k + 1).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </label>
              <label className="field"><span className="label">Zone names</span><input className="input" value={r.zoneNames} placeholder="Living, Beds" onChange={(e) => set(i, { zoneNames: e.target.value })} /></label>
              <label className="field"><span className="label">Unit location</span><input className="input" list={listId} value={r.location} placeholder="Attic" onChange={(e) => set(i, { location: e.target.value })} /></label>
              <button type="button" className="iconbtn" aria-label={`Remove system ${i + 1}`} onClick={() => onChange(rows.filter((_, j) => j !== i))}><Trash2 size={16} /></button>
            </div>
          ))
        : null}
      <datalist id={listId}>{places.map((p) => <option key={p} value={p} />)}</datalist>
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        {!unsure && rows.length < 6 ? (
          <button type="button" className="btn sm" onClick={() => onChange([...rows, { serves: "", zones: 1, zoneNames: "", location: "" }])}>
            <Plus size={15} /> Add a system
          </button>
        ) : null}
        {f.unsure ? (
          <label className="row small" style={{ gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={unsure} onChange={(e) => onChange(e.target.checked ? UNSURE : [])} /> {f.unsure.label || "Not sure"}
          </label>
        ) : null}
      </div>
    </div>
  );
}

/** One field's input, by its kind. */
export function FieldInput({ f, value, onChange, id }: { f: Field; value: unknown; onChange: (v: unknown) => void; id: string }) {
  const opts = f.options ?? [];
  if (f.kind === "choice") {
    const isOther = f.allowOther && typeof value === "string" && value !== "" && value !== UNSURE && !opts.some((o) => o.value === value);
    const buttons = opts.length + (f.unsure ? 1 : 0) <= 6;
    return (
      <div className="col" style={{ gap: 8 }}>
        {buttons ? (
          <div className="pv-choices" role="group" aria-label={f.label}>
            {opts.map((o) => (
              <button key={o.value} type="button" className={value === o.value ? "on" : ""} aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>
            ))}
            {f.unsure ? (
              <button type="button" className={`unsure${value === UNSURE ? " on" : ""}`} aria-pressed={value === UNSURE} onClick={() => onChange(UNSURE)}>{f.unsure.label}</button>
            ) : null}
          </div>
        ) : (
          <select id={id} className="select" value={isOther ? "__other" : typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value === "__other" ? " " : e.target.value)}>
            <option value="">Pick one</option>
            {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            {f.allowOther ? <option value="__other">Other (type it)</option> : null}
            {f.unsure ? <option value={UNSURE}>{f.unsure.label}</option> : null}
          </select>
        )}
        {f.allowOther && (isOther || buttons) ? (
          <input className="input" placeholder="Other (type it)" value={isOther ? String(value).trimStart() : ""} onChange={(e) => onChange(e.target.value)} aria-label={`${f.label}: other`} />
        ) : null}
      </div>
    );
  }
  if (f.kind === "multi") {
    const list = Array.isArray(value) ? (value as string[]) : [];
    const presets = f.presets ?? [];
    const isPreset = (v: string) => presets.some((p) => p.value === v);
    const toggle = (v: string) => {
      if (isPreset(v)) return onChange(list.includes(v) ? [] : [v]); // a preset stands alone
      const base = list.filter((x) => !isPreset(x));
      onChange(base.includes(v) ? base.filter((x) => x !== v) : [...base, v]);
    };
    const extras = list.filter((x) => !isPreset(x) && !opts.some((o) => o.value === x));
    return (
      <div className="col" style={{ gap: 8 }}>
        {presets.length ? (
          <div className="pv-choices">
            {presets.map((p) => <button key={p.value} type="button" className={list.includes(p.value) ? "on" : ""} aria-pressed={list.includes(p.value)} onClick={() => toggle(p.value)}>{p.label}</button>)}
          </div>
        ) : null}
        <div className="pv-checks">
          {opts.map((o) => (
            <label key={o.value} className="row small" style={{ gap: 8, alignItems: "center" }}>
              <input type="checkbox" checked={list.includes(o.value)} onChange={() => toggle(o.value)} /> {o.label}
            </label>
          ))}
        </div>
        {f.allowOther ? (
          <input className="input" placeholder="Others (separate with commas)" defaultValue={extras.join(", ")} aria-label={`${f.label}: others`}
            onBlur={(e) => {
              const typed = e.target.value.split(",").map((x) => x.trim()).filter(Boolean);
              onChange([...list.filter((x) => !extras.includes(x) && !isPreset(x)), ...typed]);
            }} />
        ) : null}
      </div>
    );
  }
  if (f.kind === "number") {
    const unsure = value === UNSURE;
    return (
      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <span className="fx-affix pv-num">
          <input id={id} className="input" type="number" inputMode="decimal" disabled={unsure} min={f.min} max={f.max} step={f.step ?? "any"}
            value={typeof value === "number" ? value : ""} placeholder={f.placeholder ?? ""}
            onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))} />
          {f.unit ? <span>{f.unit}</span> : null}
        </span>
        {f.unsure ? (
          <label className="row small" style={{ gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={unsure} onChange={(e) => onChange(e.target.checked ? UNSURE : undefined)} /> {f.unsure.label || "Not sure"}
          </label>
        ) : null}
      </div>
    );
  }
  if (f.kind === "systems") return <Systems f={f} value={value} onChange={onChange} />;
  return <input id={id} className="input" value={typeof value === "string" ? value : ""} placeholder={f.placeholder ?? ""} onChange={(e) => onChange(e.target.value)} />;
}

/** A field with its label, required mark, help line and "What's this?". */
export function FieldRow({ f, value, onChange, flag }: { f: Field; value: unknown; onChange: (v: unknown) => void; flag?: boolean }) {
  const id = `pv-f-${f.key}`;
  return (
    <div className={`pv-field${flag ? " flag" : ""}`} id={`pv-${f.key}`}>
      <div className="row between" style={{ gap: 8, alignItems: "baseline" }}>
        <label htmlFor={id} className="pv-q">
          {f.question || f.label}
          {f.required ? <span className="pv-req" aria-label="required"> *</span> : null}
        </label>
        {f.info?.body ? <Info info={f.info} /> : null}
      </div>
      {f.help ? <span className="tiny faint">{f.help}</span> : null}
      <FieldInput f={f} value={value} onChange={onChange} id={id} />
    </div>
  );
}

/** The whole form: its sections in order, with "12 of 20 answered". */
export function IntakeForm({ sections, answers, onChange, flagged }: { sections: Section[]; answers: Answers; onChange: (a: Answers) => void; flagged?: Set<string> }) {
  const prog = formProgress(sections, answers);
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="pv-progress" aria-label={`${prog.done} of ${prog.total} answered`}>
        <span style={{ width: `${prog.total ? (100 * prog.done) / prog.total : 0}%` }} />
      </div>
      <span className="tiny faint">{prog.done} of {prog.total} answered{prog.missing.length ? ` · ${prog.missing.length} required still open` : ""}</span>
      {sections.map((s) => {
        const fields = s.fields.filter((f) => shown(f, answers));
        if (!fields.length) return null;
        const done = fields.filter((f) => answered(f, answers[f.key])).length;
        return (
          <section key={s.key} className="card col" style={{ gap: 14 }}>
            <div className="row between" style={{ gap: 8, alignItems: "baseline" }}>
              <b>{s.title}</b>
              <span className="tiny faint">{s.equipment ? "Optional · " : ""}{done} of {fields.length}</span>
            </div>
            {fields.map((f) => (
              <FieldRow key={f.key} f={f} value={answers[f.key]} flag={flagged?.has(f.key)} onChange={(v) => onChange({ ...answers, [f.key]: v })} />
            ))}
          </section>
        );
      })}
    </div>
  );
}
