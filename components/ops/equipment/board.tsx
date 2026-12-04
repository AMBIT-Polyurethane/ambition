"use client";

import { useMemo, useState } from "react";
import { CircleAlert, Clock, Gauge, History, Plus, Wrench } from "lucide-react";
import { EQUIP_KINDS, KIND_SHORT, MAINT_PRESETS, dueOf, everyText, kindLabel, type Due, type EquipKind, type Equipment, type MaintLog, type MaintTask } from "@/lib/ops/equipment";
import type { LibEntry } from "@/lib/ops/equipment-library";
import { EquipDialog, Field, ICON, Modal } from "./equip-dialog";
import { addUsualMaintenance, logMaintenance, removeTask, saveTask, type LogInput, type TaskInput } from "@/app/(app)/ops/equipment/actions";
import { Note, useSave } from "@/components/ops/cost-hub/shared";

// The equipment screen: a card for each machine with what's due, and quick "it's done" logging.

const ORDER = EQUIP_KINDS.map((k) => k.key);
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
const s = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));
const fmt = (n: number) => Math.round(n).toLocaleString("en-US");
const plural = (k: EquipKind) => KIND_SHORT[k] ?? "Other";
const nice = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });

type Dialog =
  | { kind: "equip"; e: Equipment | null }
  | { kind: "task"; e: Equipment; t: MaintTask | null }
  | { kind: "log"; e: Equipment; t: MaintTask | null }
  | null;

export function EquipmentBoard({ equipment, tasks, log, rigs, custom = [] }: { equipment: Equipment[]; tasks: MaintTask[]; log: MaintLog[]; rigs: { id: string; name: string }[]; custom?: LibEntry[] }) {
  const [filter, setFilter] = useState<string>("all");
  const [retired, setRetired] = useState(false);
  const [dlg, setDlg] = useState<Dialog>(null);

  const byEq = useMemo(() => {
    const m = new Map<string, MaintTask[]>();
    for (const t of tasks) m.set(t.equipment_id, [...(m.get(t.equipment_id) ?? []), t]);
    return m;
  }, [tasks]);
  const logOf = useMemo(() => {
    const m = new Map<string, MaintLog[]>();
    for (const l of log) m.set(l.equipment_id, [...(m.get(l.equipment_id) ?? []), l]);
    return m;
  }, [log]);
  const dues = useMemo(() => {
    const m = new Map<string, Due>();
    const eqOf = new Map(equipment.map((e) => [e.id, e]));
    for (const t of tasks) {
      const e = eqOf.get(t.equipment_id);
      if (e) m.set(t.id, dueOf(t, e));
    }
    return m;
  }, [tasks, equipment]);

  const live = equipment.filter((e) => e.status !== "retired");
  const gone = equipment.filter((e) => e.status === "retired");
  const kinds = ORDER.filter((k) => live.some((e) => e.kind === k));
  const shown = (retired ? equipment : live)
    .filter((e) => filter === "all" || e.kind === filter)
    .sort((a, b) => ORDER.indexOf(a.kind) - ORDER.indexOf(b.kind));
  const overdue = tasks.filter((t) => dues.get(t.id)?.state === "overdue" && live.some((e) => e.id === t.equipment_id));
  const soon = tasks.filter((t) => dues.get(t.id)?.state === "soon" && live.some((e) => e.id === t.equipment_id));
  const nameOf = new Map(equipment.map((e) => [e.id, e.name]));
  const rigName = new Map(rigs.map((r) => [r.id, r.name]));

  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="eq-stats">
        <div className={`eq-stat${overdue.length ? " bad" : ""}`}><b>{overdue.length}</b><span>Overdue</span></div>
        <div className={`eq-stat${soon.length ? " warn" : ""}`}><b>{soon.length}</b><span>Due soon</span></div>
        <div className="eq-stat"><b>{live.length}</b><span>Pieces of equipment</span></div>
        <div className="eq-stat"><b>{live.filter((e) => e.status === "down").length}</b><span>Down for repair</span></div>
      </div>

      {overdue.length ? (
        <div className="alert err" role="alert">
          <CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} />
          <span>
            <b>Overdue: </b>
            {overdue.slice(0, 6).map((t, i) => (
              <span key={t.id}>{i ? " · " : ""}{nameOf.get(t.equipment_id)}: {t.name} ({dues.get(t.id)?.text.toLowerCase()})</span>
            ))}
            {overdue.length > 6 ? ` and ${overdue.length - 6} more` : ""}
          </span>
        </div>
      ) : null}

      <div className="row wrap between" style={{ gap: 8, alignItems: "center" }}>
        <nav className="row wrap" style={{ gap: 6 }} aria-label="Show">
          <button type="button" className={`chip sm${filter === "all" ? " on" : ""}`} onClick={() => setFilter("all")}>All ({live.length})</button>
          {kinds.map((k) => (
            <button key={k} type="button" className={`chip sm${filter === k ? " on" : ""}`} onClick={() => setFilter(k)}>
              {plural(k)} ({live.filter((e) => e.kind === k).length})
            </button>
          ))}
        </nav>
        <span className="row" style={{ gap: 8 }}>
          {gone.length ? <button type="button" className="btn sm dark" onClick={() => setRetired((v) => !v)}>{retired ? "Hide retired" : `Show retired (${gone.length})`}</button> : null}
          <button type="button" className="btn sm" onClick={() => setDlg({ kind: "equip", e: null })}><Plus size={15} /> Add equipment</button>
        </span>
      </div>

      {!live.length ? (
        <div className="card col" style={{ gap: 8 }}>
          <b>No equipment yet</b>
          <span className="small muted">Rigs show up here by themselves when you add them in Schedule › Rigs and crews. Add removal vacs, generators, air compressors, forklifts and trailers with Add equipment.</span>
        </div>
      ) : null}

      <div className="eq-grid">
        {shown.map((e) => (
          <EquipCard
            key={e.id}
            e={e}
            tasks={byEq.get(e.id) ?? []}
            log={logOf.get(e.id) ?? []}
            dues={dues}
            onRig={e.on_rig_id ? rigName.get(e.on_rig_id) ?? null : null}
            open={setDlg}
          />
        ))}
      </div>

      {dlg?.kind === "equip" ? <EquipDialog e={dlg.e} rigs={rigs} custom={custom} onClose={() => setDlg(null)} /> : null}
      {dlg?.kind === "task" ? <TaskDialog e={dlg.e} t={dlg.t} onClose={() => setDlg(null)} /> : null}
      {dlg?.kind === "log" ? <LogDialog e={dlg.e} t={dlg.t} tasks={byEq.get(dlg.e.id) ?? []} onClose={() => setDlg(null)} /> : null}
    </div>
  );
}

function EquipCard({ e, tasks, log, dues, onRig, open }: { e: Equipment; tasks: MaintTask[]; log: MaintLog[]; dues: Map<string, Due>; onRig: string | null; open: (d: Dialog) => void }) {
  const [hist, setHist] = useState(false);
  const usual = useSave();
  const Icon = ICON[e.kind] ?? Wrench;
  const bad = tasks.filter((t) => dues.get(t.id)?.state === "overdue").length;
  const presets = MAINT_PRESETS[e.kind] ?? [];
  const sorted = [...tasks].sort((a, b) => rank(dues.get(a.id)) - rank(dues.get(b.id)));
  const sub = [kindLabel(e.kind), [e.year, e.make, e.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ");
  return (
    <section className={`card eq-card${bad ? " bad" : ""}${e.status !== "active" ? ` ${e.status}` : ""}`}>
      <div className="row" style={{ gap: 10, alignItems: "flex-start" }}>
        <span className={`eq-ico k-${e.kind}`} aria-hidden="true"><Icon size={20} /></span>
        <span className="col grow" style={{ gap: 2, minWidth: 0 }}>
          <b className="eq-name">{e.name}</b>
          <span className="tiny muted">{sub}</span>
        </span>
        {e.status === "down" ? <span className="pill red">Down</span> : e.status === "retired" ? <span className="pill grey">Retired</span> : bad ? <span className="pill red">{bad} overdue</span> : null}
      </div>
      <div className="row wrap tiny muted" style={{ gap: 12 }}>
        {e.hours !== null ? <span><Clock size={13} style={{ verticalAlign: -2 }} /> {fmt(e.hours)} hrs</span> : null}
        {e.miles !== null ? <span><Gauge size={13} style={{ verticalAlign: -2 }} /> {fmt(e.miles)} mi</span> : null}
        {onRig ? <span>On {onRig}</span> : null}
        {e.serial ? <span>S/N {e.serial}</span> : null}
      </div>

      {sorted.length ? (
        <ul className="eq-tasks">
          {sorted.map((t) => {
            const d = dues.get(t.id) ?? { state: "never", text: "Not logged yet" };
            return (
              <li key={t.id}>
                <button type="button" className="eq-task" onClick={() => open({ kind: "task", e, t })} title="Change this item">
                  <span className="col" style={{ gap: 1, minWidth: 0 }}>
                    <span className="eq-tname">{t.name}</span>
                    <span className="tiny faint">Every {everyText(t)}</span>
                  </span>
                  <span className={`eq-due ${d.state}`}>{d.text}</span>
                </button>
                <button type="button" className="btn sm dark eq-done" onClick={() => open({ kind: "log", e, t })} aria-label={`Log ${t.name} as done`}>Done</button>
              </li>
            );
          })}
        </ul>
      ) : (
        <div className="col" style={{ gap: 6 }}>
          <span className="small muted">No maintenance items yet.</span>
          {presets.length ? (
            <button type="button" className="btn sm" disabled={usual.pending} onClick={() => usual.run(() => addUsualMaintenance(e.id))}>
              {usual.pending ? "Adding…" : `Add the usual ${kindLabel(e.kind).toLowerCase()} maintenance (${presets.length})`}
            </button>
          ) : null}
          <Note msg={usual.msg} />
        </div>
      )}

      <div className="row wrap" style={{ gap: 6, marginTop: "auto" }}>
        <button type="button" className="btn sm" onClick={() => open({ kind: "log", e, t: null })}><Wrench size={14} /> Log work</button>
        <button type="button" className="btn sm dark" onClick={() => open({ kind: "task", e, t: null })}><Plus size={14} /> Item</button>
        <button type="button" className="btn sm dark" onClick={() => open({ kind: "equip", e })}>Edit</button>
        {log.length ? (
          <button type="button" className="btn sm dark" aria-expanded={hist} onClick={() => setHist((v) => !v)}><History size={14} /> {log.length}</button>
        ) : null}
      </div>
      {hist ? (
        <ul className="eq-log">
          {log.slice(0, 12).map((l) => (
            <li key={l.id}>
              <span className="grow"><b>{l.what}</b>{l.notes ? <span className="muted"> · {l.notes}</span> : null}</span>
              <span className="tiny faint">
                {nice(l.done_on)}
                {l.hours !== null ? ` · ${fmt(l.hours)} hrs` : ""}
                {l.miles !== null ? ` · ${fmt(l.miles)} mi` : ""}
                {l.cost !== null ? ` · $${l.cost.toFixed(2)}` : ""}
                {l.by_name ? ` · ${l.by_name}` : ""}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
const rank = (d: Due | undefined) => (d?.state === "overdue" ? 0 : d?.state === "soon" ? 1 : d?.state === "never" ? 2 : 3);




function TaskDialog({ e, t, onClose }: { e: Equipment; t: MaintTask | null; onClose: () => void }) {
  const [f, setF] = useState<TaskInput>(() => ({
    id: t?.id ?? null,
    equipment_id: e.id,
    name: t?.name ?? "",
    every_days: s(t?.every_days),
    every_hours: s(t?.every_hours),
    every_miles: s(t?.every_miles),
    last_on: t?.last_on ?? "",
    last_hours: s(t?.last_hours),
    last_miles: s(t?.last_miles),
  }));
  const [sure, setSure] = useState(false);
  const { pending, msg, run } = useSave();
  const set = (k: keyof TaskInput) => (ev: React.ChangeEvent<HTMLInputElement>) => setF((x) => ({ ...x, [k]: ev.target.value }));
  return (
    <Modal title={t ? t.name : `Add a maintenance item to ${e.name}`} onClose={onClose}>
      <div className="eq-form">
        <Field label="What needs doing" wide><input className="input sm" value={f.name} onChange={set("name")} maxLength={80} placeholder="Oil change, pump seals, grease the fittings…" autoFocus={!t} /></Field>
      </div>
      <span className="small"><b>How often</b> <span className="muted">(fill any of them: whichever comes first)</span></span>
      <div className="eq-form three">
        <Field label="Every so many days"><input className="input sm" value={f.every_days} onChange={set("every_days")} inputMode="numeric" placeholder="90" /></Field>
        <Field label="Every so many hours"><input className="input sm" value={f.every_hours} onChange={set("every_hours")} inputMode="decimal" placeholder="100" /></Field>
        <Field label="Every so many miles"><input className="input sm" value={f.every_miles} onChange={set("every_miles")} inputMode="numeric" placeholder="5000" /></Field>
      </div>
      <span className="small"><b>Last done</b> <span className="muted">(so we know when it&apos;s due next)</span></span>
      <div className="eq-form three">
        <Field label="Date"><input className="input sm" type="date" value={f.last_on} onChange={set("last_on")} max={today()} /></Field>
        <Field label="At hours"><input className="input sm" value={f.last_hours} onChange={set("last_hours")} inputMode="decimal" placeholder={e.hours !== null ? fmt(e.hours) : ""} /></Field>
        <Field label="At miles"><input className="input sm" value={f.last_miles} onChange={set("last_miles")} inputMode="numeric" placeholder={e.miles !== null ? fmt(e.miles) : ""} /></Field>
      </div>
      <Note msg={msg} />
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn" disabled={pending} onClick={() => run(() => saveTask(f), "Saved.", (r) => r.ok && onClose())}>{pending ? "Saving…" : "Save"}</button>
        <button type="button" className="btn dark" onClick={onClose}>Cancel</button>
        {t && !sure ? <button type="button" className="btn sm dark" style={{ marginLeft: "auto" }} onClick={() => setSure(true)}>Remove this item</button> : null}
        {t && sure ? (
          <span className="row" style={{ gap: 6, marginLeft: "auto", alignItems: "center" }}>
            <span className="tiny faint">Its history stays.</span>
            <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => removeTask(t.id), "Removed.", (r) => r.ok && onClose())}>Yes, remove</button>
          </span>
        ) : null}
      </div>
    </Modal>
  );
}

function LogDialog({ e, t, tasks, onClose }: { e: Equipment; t: MaintTask | null; tasks: MaintTask[]; onClose: () => void }) {
  const [f, setF] = useState<LogInput>(() => ({
    equipment_id: e.id,
    task_id: t?.id ?? null,
    what: t?.name ?? "",
    done_on: today(),
    hours: s(e.hours),
    miles: s(e.miles),
    cost: "",
    notes: "",
  }));
  const { pending, msg, run } = useSave();
  const set = (k: keyof LogInput) => (ev: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF((x) => ({ ...x, [k]: ev.target.value }));
  return (
    <Modal title={`Log work on ${e.name}`} onClose={onClose}>
      {tasks.length ? (
        <div className="row wrap" style={{ gap: 6 }} role="radiogroup" aria-label="What was done">
          {tasks.map((x) => (
            <button key={x.id} type="button" role="radio" aria-checked={f.task_id === x.id} className={`chip sm${f.task_id === x.id ? " on" : ""}`} onClick={() => setF((y) => ({ ...y, task_id: x.id, what: x.name }))}>{x.name}</button>
          ))}
          <button type="button" role="radio" aria-checked={!f.task_id} className={`chip sm${!f.task_id ? " on" : ""}`} onClick={() => setF((y) => ({ ...y, task_id: null, what: y.task_id ? "" : y.what }))}>Something else (a repair)</button>
        </div>
      ) : null}
      <div className="eq-form">
        <Field label="What was done" wide><input className="input sm" value={f.what} onChange={set("what")} maxLength={120} placeholder="Replaced the A-side pump seals" /></Field>
        <Field label="Date"><input className="input sm" type="date" value={f.done_on} onChange={set("done_on")} max={today()} /></Field>
        <Field label="Cost (optional)"><input className="input sm" value={f.cost} onChange={set("cost")} inputMode="decimal" placeholder="$" /></Field>
        <Field label="Hours on the meter"><input className="input sm" value={f.hours} onChange={set("hours")} inputMode="decimal" /></Field>
        <Field label="Miles"><input className="input sm" value={f.miles} onChange={set("miles")} inputMode="numeric" /></Field>
        <Field label="Notes" wide><textarea className="input sm" rows={2} value={f.notes} onChange={set("notes")} maxLength={500} placeholder="Parts used, who did it, what to watch" /></Field>
      </div>
      <Note msg={msg} />
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn" disabled={pending} onClick={() => run(() => logMaintenance(f), "Logged.", (r) => r.ok && onClose())}>{pending ? "Saving…" : "Log it"}</button>
        <button type="button" className="btn dark" onClick={onClose}>Cancel</button>
      </div>
    </Modal>
  );
}
