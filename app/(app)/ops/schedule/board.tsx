"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CalendarCheck, CalendarPlus, ChevronLeft, ChevronRight, Clock, ExternalLink, GripVertical, Minus, PackageCheck, Plus, Truck, Users, X } from "lucide-react";
import { jobWork, planTrip, scheduleTrip, unscheduleTrip } from "./actions";
import { daysText, estimate, type RigRates } from "@/lib/ops/capacity";
import {
  addDays, dayParts, daySpan, lineText, rangeText, suggestDays, timeText, tripLabel, workText,
  type CrewPerson, type JobLine, type Rig, type Trip,
} from "@/lib/ops/schedule";

export type BoardTrip = Trip & {
  job_number: number;
  job_title: string | null;
  customer: string;
  place: string;
  lines: JobLine[];
  crew: { crew_id: string; lead: boolean }[];
};

const NO_RIG = "none";

/** Where a trip that needs a date fits soonest (lib/ops/fit.ts). */
export type BoardFit = { rig_id: string; rig: string; start: string; days: number; exact: number; why: string; best: boolean };

const CONFIRM: Record<string, string> = { asked: "Waiting on the customer", yes: "Customer confirmed", no: "Customer said no" };

/** "1 OC · 2 CC sets a day" or "4,000 sq ft a day", from what the rig does. */
function rigDay(r: Rig): string {
  const foam = r.does.some((d) => d.startsWith("foam"));
  const sq = r.does.some((d) => ["blown", "batt", "coating", "other"].includes(d));
  const parts: string[] = [];
  if (foam) parts.push(`${r.oc_sets_day} OC · ${r.cc_sets_day} CC sets`);
  if (sq || !foam) parts.push(`${Number(r.sqft_day).toLocaleString("en-US")} sq ft`);
  return `${parts.join(" · ")} a day`;
}

/** Which rig suits a trip best: the first one that does everything in it (else the first rig). */
function bestRig(t: BoardTrip, rigs: Rig[]): Rig | null {
  const kinds = new Set(t.lines.map((l) => (l.kind === "bibs_mesh" ? "blown" : l.kind === "intumescent" ? "coating" : l.kind === "foam_other" ? "foam_cc" : l.kind)));
  const need = [...kinds].filter((k) => ["foam_oc", "foam_cc", "foam_roof", "blown", "batt", "coating"].includes(k));
  return rigs.find((r) => need.every((k) => r.does.includes(k))) ?? rigs[0] ?? null;
}

/** Stacks a rig's trips into lanes so ones on the same days sit one above the other. */
function lanes(trips: BoardTrip[], from: string) {
  const out: { t: BoardTrip; c0: number; span: number; lane: number; before: boolean; after: boolean }[] = [];
  const ends: number[] = [];
  for (const t of [...trips].sort((a, b) => (a.start_date! < b.start_date! ? -1 : a.start_date! > b.start_date! ? 1 : 0))) {
    const s = daySpan(from, t.start_date!);
    const e = s + t.days - 1;
    const c0 = Math.max(0, s);
    const c1 = Math.min(6, e);
    if (c1 < 0 || c0 > 6) continue;
    let lane = ends.findIndex((x) => x < c0);
    if (lane < 0) { lane = ends.length; ends.push(c1); } else ends[lane] = c1;
    out.push({ t, c0, span: c1 - c0 + 1, lane, before: s < 0, after: e > 6 });
  }
  return { bars: out, count: Math.max(1, ends.length) };
}

export function RigBoard({
  from,
  today,
  rigs,
  crew,
  rigCrew,
  trips: initial,
  dispatch,
  openTrip,
  rates = {},
  rateText = {},
  fits = {},
  off = [],
  weather = null,
}: {
  from: string;
  today: string;
  rigs: Rig[];
  crew: CrewPerson[];
  rigCrew: Record<string, { crew_id: string; lead: boolean }[]>;
  trips: BoardTrip[];
  dispatch: boolean;
  openTrip: string | null;
  rates?: Record<string, RigRates>;
  rateText?: Record<string, string>;
  fits?: Record<string, BoardFit[]>;
  off?: { crew_id: string; from: string; to: string }[];
  weather?: { place: string; days: Record<string, { hi: number; lo: number; rain: number; sky: string }> } | null;
}) {
  const router = useRouter();
  const [trips, setTrips] = useState(initial);
  useEffect(() => setTrips(initial), [initial]);
  const [panel, setPanel] = useState<string | null>(openTrip);
  const [drag, setDrag] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [, start] = useTransition();
  const days = useMemo(() => Array.from({ length: 7 }, (_, i) => addDays(from, i)), [from]);
  const rigById = useMemo(() => new Map(rigs.map((r) => [r.id, r])), [rigs]);
  const crewName = useMemo(() => new Map(crew.map((c) => [c.id, c.name.split(/\s+/)[0]])), [crew]);
  /** Days on a rig: its crew's real rates (capacity.ts), else the rig's own numbers. */
  const daysOn = (t: BoardTrip, rigId: string | null) => (rigId && rates[rigId] ? estimate(t.lines, rates[rigId]).days : suggestDays(t.lines, rigId ? rigById.get(rigId) ?? null : null));
  /** Regular crew off on a day ("Kyle off"). */
  const offOn = (rigId: string | null, d: string) =>
    rigId ? (rigCrew[rigId] ?? []).filter((x) => off.some((o) => o.crew_id === x.crew_id && o.from <= d && o.to >= d)).map((x) => crewName.get(x.crew_id) ?? "Someone") : [];

  const waiting = trips.filter((t) => t.status === "unscheduled");
  const placed = trips.filter((t) => t.status !== "unscheduled" && t.start_date);
  const noRig = placed.filter((t) => !t.rig_id || !rigById.has(t.rig_id));

  const put = (id: string, rigId: string | null, day: string) => {
    const t = trips.find((x) => x.id === id);
    if (!t || !dispatch) return;
    const days = t.status === "unscheduled" ? daysOn(t, rigId) : t.days;
    const before = trips;
    setTrips((all) => all.map((x) => (x.id === id ? { ...x, status: x.status === "in_progress" ? x.status : "scheduled", rig_id: rigId, start_date: day, days, end_date: addDays(day, days - 1) } : x)));
    setErr(null);
    start(async () => {
      const r = await scheduleTrip({ trip: id, rig: rigId, start: day, days, time: t.start_time?.slice(0, 5) ?? null, crew: null });
      if (!r.ok) {
        setTrips(before);
        setErr(r.error);
      } else router.refresh();
    });
  };

  const dropProps = (rigId: string | null, day: string) => {
    const key = `${rigId ?? NO_RIG}|${day}`;
    return dispatch
      ? {
          onDragOver: (e: React.DragEvent) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; if (over !== key) setOver(key); },
          onDragLeave: () => setOver((o) => (o === key ? null : o)),
          onDrop: (e: React.DragEvent) => {
            e.preventDefault();
            const id = e.dataTransfer.getData("text/plain") || drag;
            setOver(null);
            setDrag(null);
            if (id) put(id, rigId, day);
          },
        }
      : {};
  };
  const dragProps = (id: string) =>
    dispatch
      ? {
          draggable: true,
          onDragStart: (e: React.DragEvent) => { e.dataTransfer.setData("text/plain", id); e.dataTransfer.effectAllowed = "move"; setDrag(id); },
          onDragEnd: () => { setDrag(null); setOver(null); },
        }
      : {};

  const row = (rig: Rig | null, list: BoardTrip[]) => {
    const { bars, count } = lanes(list, from);
    const covering = (i: number) => bars.filter((b) => i >= b.c0 && i < b.c0 + b.span).length;
    const rid = rig?.id ?? null;
    return (
      <div className="rb-row" key={rid ?? NO_RIG}>
        <div className="rb-rig">
          <span className="rig-dot" style={{ background: rig?.color ?? "#71717a" }} aria-hidden="true"><Truck size={14} /></span>
          <span className="col tight" style={{ minWidth: 0 }}>
            <b className="ellipsis">{rig ? rig.name : "No rig"}</b>
            {rig ? <span className="tiny faint ellipsis" title="What it does in a day (its crew's real rates once there are enough work orders)">{rateText[rig.id] ?? rigDay(rig)}</span> : <span className="tiny faint">Pick a rig for these</span>}
          </span>
        </div>
        <div className="rb-lane" style={{ gridTemplateRows: `repeat(${count}, minmax(58px, auto))` }}>
          {days.map((d, i) => {
            const key = `${rid ?? NO_RIG}|${d}`;
            const n = covering(i);
            return (
              <div
                key={d}
                className={`rb-cell${dayParts(d).weekend ? " wk" : ""}${d === today ? " today" : ""}${over === key ? " over" : ""}${n > 1 ? " busy" : ""}`}
                style={{ gridColumn: i + 1, gridRow: `1 / span ${count}` }}
                {...dropProps(rid, d)}
              >
                {n > 1 ? <span className="rb-busy" title={`${n} trips this day`}>{n}</span> : null}
                {offOn(rid, d).length ? <span className="rb-off">{offOn(rid, d).join(", ")} off</span> : null}
              </div>
            );
          })}
          {bars.map(({ t, c0, span, lane, before, after }) => (
            <button
              key={t.id}
              type="button"
              className={`rb-bar${t.status === "done" ? " done" : ""}${t.status === "in_progress" ? " live" : ""}${drag === t.id ? " dragging" : ""}${t.confirm_state && t.confirm_state !== "none" && t.status === "scheduled" ? ` c-${t.confirm_state}` : ""}`}
              style={{ gridColumn: `${c0 + 1} / span ${span}`, gridRow: lane + 1, ["--rig" as string]: rig?.color ?? "#71717a" }}
              onClick={() => setPanel(t.id)}
              title={`#${t.job_number} ${t.customer} · ${t.name} · ${rangeText(t.start_date, t.days)}${t.confirm_state && CONFIRM[t.confirm_state] ? ` · ${CONFIRM[t.confirm_state]}` : ""}`}
              {...dragProps(t.id)}
            >
              {before ? <ChevronLeft size={13} className="rb-more" /> : null}
              <span className="col tight" style={{ minWidth: 0 }}>
                <span className="rb-t ellipsis">#{t.job_number} {t.customer}</span>
                <span className="rb-s ellipsis">{t.status === "scheduled" && t.confirm_state === "yes" ? "✓ " : t.status === "scheduled" && (t.confirm_state === "asked" || t.confirm_state === "no") ? "? " : ""}{t.start_time ? `${timeText(t.start_time)} · ` : ""}{t.name}{t.place ? ` · ${t.place}` : ""}</span>
              </span>
              {after ? <ChevronRight size={13} className="rb-more" /> : null}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const opened = panel ? trips.find((t) => t.id === panel) ?? null : null;

  return (
    <>
      {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
      <div className={`rb${drag ? " dragging" : ""}`}>
        <aside className="rb-wait" aria-label="Sold work not on the schedule">
          <div className="row between">
            <b>Not scheduled</b>
            <span className="pill warn">{waiting.length}</span>
          </div>
          {dispatch && waiting.length ? <span className="tiny faint">Tap one to schedule it, or drag it onto a rig and day.</span> : null}
          {waiting.map((t) => {
            const fit = (fits[t.id] ?? [])[0];
            const rig = fit ? rigById.get(fit.rig_id) ?? null : bestRig(t, rigs);
            const d = fit ? fit.days : daysOn(t, rig?.id ?? null);
            return (
              <div key={t.id} className={`rb-card-wrap${drag === t.id ? " dragging" : ""}`}>
                <button type="button" className="rb-card" onClick={() => setPanel(t.id)} {...dragProps(t.id)}>
                  {dispatch ? <GripVertical size={15} className="faint rb-grip" aria-hidden="true" /> : null}
                  <span className="col tight" style={{ minWidth: 0, textAlign: "left" }}>
                    <span className="rb-t ellipsis">#{t.job_number} {t.customer}</span>
                    <span className="rb-s ellipsis">{t.name}{t.place ? ` · ${t.place}` : ""}</span>
                    <span className="tiny faint ellipsis">{workText(t.lines)} · {fit ? daysText(fit.exact) : `about ${d} day${d === 1 ? "" : "s"}`}</span>
                    {t.not_before ? <span className="tiny warn-text">Customer wants {rangeText(t.not_before, 1)} or later</span> : null}
                  </span>
                </button>
                {dispatch && fit ? (
                  <Link href={`/ops/schedule/book/${t.id}?rig=${fit.rig_id}&start=${fit.start}`} className="rb-fit" title={fit.why}>
                    <CalendarCheck size={14} aria-hidden="true" />
                    <span>Best fit: {fit.rig} · {rangeText(fit.start, fit.days)}</span>
                  </Link>
                ) : null}
              </div>
            );
          })}
          {!waiting.length ? <span className="small muted">Everything sold is on the board. New jobs show up here when a customer signs.</span> : null}
        </aside>

        <div className="rb-grid" role="grid" aria-label="Rigs by day">
          <div className="rb-head">
            <div className="rb-corner"><span className="tiny faint">Rig</span></div>
            <div className="rb-days">
              {days.map((d) => {
                const p = dayParts(d);
                const w = weather?.days[d];
                return (
                  <div key={d} className={`rb-day${p.weekend ? " wk" : ""}${d === today ? " today" : ""}`}>
                    <span className="tiny">{p.dow}</span>
                    <b>{p.num}</b>
                    {w ? <span className={`rb-wx${w.lo <= 35 ? " cold" : ""}`} title={`${weather?.place}: ${w.sky}, ${w.rain}% chance of rain`}>{w.hi}°/{w.lo}°{w.rain >= 40 ? ` · ${w.rain}%` : ""}</span> : null}
                  </div>
                );
              })}
            </div>
          </div>
          {rigs.length ? rigs.map((r) => row(r, placed.filter((t) => t.rig_id === r.id))) : (
            <div className="rb-empty small muted">
              No rigs yet. {dispatch ? <Link href="/ops/schedule/rigs">Add your rigs and crews</Link> : "The office adds them."} to start scheduling.
            </div>
          )}
          {noRig.length ? row(null, noRig) : null}
        </div>

        {/* Phones: one day after another. */}
        <div className="rb-list">
          {days.map((d) => {
            const on = placed.filter((t) => t.start_date! <= d && addDays(t.start_date!, t.days - 1) >= d);
            const p = dayParts(d);
            return (
              <section key={d} className={`rb-lday${d === today ? " today" : ""}`}>
                <div className="row between"><b>{p.dow}, {p.mon} {p.num}</b><span className="tiny faint">{on.length ? `${on.length} trip${on.length === 1 ? "" : "s"}` : "Open"}</span></div>
                {on.map((t) => {
                  const rig = t.rig_id ? rigById.get(t.rig_id) : null;
                  return (
                    <button key={t.id} type="button" className="rb-litem" onClick={() => setPanel(t.id)} style={{ ["--rig" as string]: rig?.color ?? "#71717a" }}>
                      <span className="col tight" style={{ minWidth: 0, textAlign: "left" }}>
                        <span className="rb-t ellipsis">#{t.job_number} {t.customer}</span>
                        <span className="rb-s ellipsis">{rig?.name ?? "No rig"}{t.start_time ? ` · ${timeText(t.start_time)}` : ""} · {t.name}</span>
                      </span>
                      <ChevronRight size={16} className="faint" />
                    </button>
                  );
                })}
              </section>
            );
          })}
        </div>
      </div>

      {opened ? (
        <TripPanel
          key={opened.id}
          t={opened}
          rigs={rigs}
          crew={crew}
          rigCrew={rigCrew}
          dispatch={dispatch}
          defaultDay={opened.start_date ?? (from <= today && today <= addDays(from, 6) ? today : from)}
          defaultRig={opened.rig_id ?? (fits[opened.id] ?? [])[0]?.rig_id ?? bestRig(opened, rigs)?.id ?? null}
          rates={rates}
          onClose={() => setPanel(null)}
          onDone={() => { setPanel(null); router.refresh(); }}
        />
      ) : null}
    </>
  );
}

function TripPanel({
  t, rigs, crew, rigCrew, dispatch, defaultDay, defaultRig, rates, onClose, onDone,
}: {
  rates: Record<string, RigRates>;
  t: BoardTrip;
  rigs: Rig[];
  crew: CrewPerson[];
  rigCrew: Record<string, { crew_id: string; lead: boolean }[]>;
  dispatch: boolean;
  defaultDay: string;
  defaultRig: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [rig, setRig] = useState<string>(defaultRig ?? "");
  const rigObj = rigs.find((r) => r.id === rig) ?? null;
  // The whole job's work: tick what goes on this trip (the rest waits under Not scheduled).
  type Work = JobLine & { trip: { id: string; seq: number; name: string; status: string; start_date: string | null; days: number } | null };
  const [work, setWork] = useState<Work[] | null>(null);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(t.lines.map((l) => l.id)));
  const [name, setName] = useState(t.name_auto === false ? t.name : "");
  useEffect(() => {
    if (!dispatch) return;
    let live = true;
    void jobWork(t.job_id).then((r) => { if (live && r.ok) setWork(r.lines as Work[]); });
    return () => { live = false; };
  }, [dispatch, t.job_id]);
  const lockedTrip = (w: Work) => !!w.trip && w.trip.id !== t.id && w.trip.status !== "unscheduled";
  const chosen: JobLine[] = work ? work.filter((w) => picked.has(w.id)) : t.lines;
  const autoName = tripLabel(chosen.map((l) => l.kind));
  const pick = (id: string) => setPicked((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const daysFor = (id: string) => (rates[id] ? estimate(chosen, rates[id]).days : suggestDays(chosen, rigs.find((r) => r.id === id) ?? null));
  const suggested = rig ? daysFor(rig) : suggestDays(chosen, null);
  const [day, setDay] = useState(defaultDay);
  const [days, setDays] = useState(t.status === "unscheduled" ? suggested : t.days);
  const [time, setTime] = useState(t.start_time?.slice(0, 5) ?? "");
  const startCrew = t.crew.length ? t.crew : rigCrew[defaultRig ?? ""] ?? [];
  const [people, setPeople] = useState<Set<string>>(new Set(startCrew.map((c) => c.crew_id)));
  const [lead, setLead] = useState<string>(startCrew.find((c) => c.lead)?.crew_id ?? startCrew[0]?.crew_id ?? "");
  const [notes, setNotes] = useState(t.notes ?? "");
  const [busy, start] = useTransition();
  const [err, setErr] = useState<string | null>(null);
  const crewTouched = useRef(false);

  // A different rig brings its own regular crew (until someone picks people by hand).
  const pickRig = (id: string) => {
    setRig(id);
    if (!crewTouched.current && !t.crew.length) {
      const list = rigCrew[id] ?? [];
      setPeople(new Set(list.map((c) => c.crew_id)));
      setLead(list.find((c) => c.lead)?.crew_id ?? list[0]?.crew_id ?? "");
    }
    if (t.status === "unscheduled") setDays(daysFor(id));
  };
  const toggle = (id: string) => {
    crewTouched.current = true;
    setPeople((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  };

  const save = () =>
    start(async () => {
      setErr(null);
      if (!chosen.length) return setErr("Tick at least one item for this trip.");
      const list = [...people];
      const ids = lead && people.has(lead) ? [lead, ...list.filter((x) => x !== lead)] : list;
      const r = work
        ? await planTrip({ trip: t.id, lines: [...picked], name, rig: rig || null, start: day, days, time: time || null, crew: ids, notes })
        : await scheduleTrip({ trip: t.id, rig: rig || null, start: day, days, time: time || null, crew: ids });
      if (!r.ok) return setErr(r.error);
      onDone();
    });
  const off = () =>
    start(async () => {
      const r = await unscheduleTrip(t.id);
      if (!r.ok) return setErr(r.error);
      onDone();
    });

  return (
    <div className="to-modal" role="dialog" aria-modal="true" aria-label={`Trip: ${t.name}`} onClick={busy ? undefined : onClose}>
      <div className="to-modal-panel rb-panel" onClick={(e) => e.stopPropagation()}>
        <div className="row between" style={{ gap: 10, alignItems: "flex-start" }}>
          <span className="col tight" style={{ minWidth: 0 }}>
            <span className="tiny faint">{t.status === "unscheduled" ? "Schedule a trip" : `Trip ${t.seq}`}</span>
            <b style={{ fontSize: 18 }}>#{t.job_number} {t.customer}</b>
            {t.place ? <span className="small muted">{t.place}</span> : null}
          </span>
          <button type="button" className="to-x" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>

        {dispatch ? (
          <div className="field">
            <span className="label">1. What&apos;s on this trip</span>
            {work ? (
              <ul className="job-lines compact rb-pick">
                {work.map((w) => {
                  const locked = lockedTrip(w);
                  return (
                    <li key={w.id} className={picked.has(w.id) ? "on" : locked ? "off" : ""}>
                      <label className="row grow" style={{ gap: 8, alignItems: "center", minWidth: 0, cursor: locked ? "default" : "pointer" }}>
                        <input type="checkbox" checked={picked.has(w.id)} disabled={locked} onChange={() => pick(w.id)} aria-label={`${w.name} on this trip`} />
                        {w.area_code ? <span className="q-code">{w.area_code}</span> : null}
                        <span className="grow col tight" style={{ minWidth: 0 }}>
                          <span className="small ellipsis">{w.name}</span>
                          <span className="tiny faint ellipsis">
                            {lineText(w)}
                            {locked && w.trip ? ` · on ${w.trip.name}${w.trip.start_date ? `, ${rangeText(w.trip.start_date, w.trip.days)}` : ""}` : !picked.has(w.id) ? " · not scheduled yet" : ""}
                          </span>
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <span className="small muted">Loading the job&apos;s work…</span>
            )}
            <span className="tiny faint">{workText(chosen)}{work && work.some((w) => !picked.has(w.id) && !lockedTrip(w)) ? ". What you leave unticked stays under Not scheduled for another trip." : ""}</span>
          </div>
        ) : (
          <ul className="job-lines compact">
            {t.lines.map((l) => (
              <li key={l.id}>
                {l.area_code ? <span className="q-code">{l.area_code}</span> : null}
                <span className="grow col tight" style={{ minWidth: 0 }}>
                  <span className="small ellipsis">{l.name}</span>
                  <span className="tiny faint ellipsis">{lineText(l)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
        {dispatch ? (
          <label className="field">
            <span className="label">2. Trip name</span>
            <input className="input sm" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={autoName} aria-label="Trip name" />
            <span className="tiny faint">{name.trim() ? "Shows on the board and the crew's phones." : `Leave it empty and it's named from what's ticked: ${autoName}.`}</span>
          </label>
        ) : null}
        {t.status !== "unscheduled" && t.confirm_state && CONFIRM[t.confirm_state] ? (
          <span className={`pill ${t.confirm_state === "yes" ? "ok" : "warn"}`} style={{ alignSelf: "flex-start" }}>{CONFIRM[t.confirm_state]}</span>
        ) : null}

        {dispatch ? (
          <>
            <span className="label" style={{ marginBottom: -4 }}>3. When and who</span>
            <div className="grid2">
              <label className="field">
                <span className="label">Rig</span>
                <select className="select sm" value={rig} onChange={(e) => pickRig(e.target.value)}>
                  {!rigs.length ? <option value="">No rigs yet</option> : null}
                  {rigs.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="label">First day</span>
                <input className="input sm" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
              </label>
            </div>
            <div className="grid2">
              <div className="field">
                <span className="label">How many days</span>
                <div className="mat-qty" role="group" aria-label="How many days">
                  <button type="button" onClick={() => setDays((d) => Math.max(1, d - 1))} aria-label="One day less"><Minus size={15} /></button>
                  <input inputMode="numeric" value={days} onChange={(e) => setDays(Math.max(1, Math.min(60, Number(e.target.value.replace(/\D/g, "")) || 1)))} aria-label="Days" />
                  <button type="button" onClick={() => setDays((d) => Math.min(60, d + 1))} aria-label="One more day"><Plus size={15} /></button>
                </div>
                <span className="tiny faint">
                  Suggested: {suggested} day{suggested === 1 ? "" : "s"}{rigObj ? ` on ${rigObj.name}` : ""}
                  {days !== suggested ? <> · <button type="button" className="linkbtn tiny" onClick={() => setDays(suggested)}>Use it</button></> : null}
                </span>
              </div>
              <label className="field">
                <span className="label"><Clock size={13} style={{ verticalAlign: -2 }} /> Start time (optional)</span>
                <input className="input sm" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
              </label>
            </div>
            <div className="field">
              <span className="label"><Users size={13} style={{ verticalAlign: -2 }} /> Crew</span>
              {crew.length ? (
                <div className="crew-pick">
                  {crew.map((c) => (
                    <div key={c.id} className="crew-opt">
                      <label className="check grow"><input type="checkbox" checked={people.has(c.id)} onChange={() => toggle(c.id)} /> {c.name}</label>
                      <label className="tiny faint check"><input type="radio" name="lead" checked={lead === c.id} onChange={() => { crewTouched.current = true; setLead(c.id); if (!people.has(c.id)) toggle(c.id); }} /> Lead</label>
                    </div>
                  ))}
                </div>
              ) : (
                <span className="small muted">No crew yet. <Link href="/ops/schedule/rigs">Add people</Link>.</span>
              )}
            </div>
            <label className="field">
              <span className="label">Note for the crew on this trip (optional)</span>
              <textarea className="input" rows={2} maxLength={1000} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Bring the 300 ft hose. Customer home after 2." />
            </label>
            {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="btn sm" disabled={busy || !day || !chosen.length} onClick={save}>
                <CalendarPlus size={15} /> {busy ? "Saving…" : t.status === "unscheduled" ? `Add to the schedule · ${rangeText(day, days)}` : "Save changes"}
              </button>
              {t.status === "scheduled" ? <button type="button" className="btn sm ghost" disabled={busy} onClick={off}>Take off the board</button> : null}
              <Link className="btn sm dark" href={`/ops/schedule/book/${t.id}`}><CalendarCheck size={15} /> {t.status === "unscheduled" ? "Book and text the customer" : "Text the customer"}</Link>
              <Link className="btn sm dark" href={`/ops/stock/check?trip=${t.id}`}><PackageCheck size={15} /> Stock check</Link>
              <Link className="btn sm dark" href={`/ops/jobs/${t.job_id}`}><ExternalLink size={15} /> Job</Link>
            </div>
          </>
        ) : (
          <div className="col" style={{ gap: 6 }}>
            <span className="small"><b>{rangeText(t.start_date, t.days)}</b>{t.start_time ? ` · ${timeText(t.start_time)}` : ""}</span>
            <Link className="btn sm dark" href={`/ops/jobs/${t.job_id}`}><ExternalLink size={15} /> Job</Link>
          </div>
        )}
      </div>
    </div>
  );
}
