import Link from "next/link";
import { CalendarDays, CircleAlert, CircleCheck, PackageCheck } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { LINE_COLS, TRIP_COLS, loadCrew, loadRigs, toLine } from "@/lib/ops/jobs-server";
import { addDays, lineText, rangeText, timeText, todayCentral, workOf, type JobLine, type Trip } from "@/lib/ops/schedule";
import { TopBar } from "@/components/ui";

export const metadata = { title: "Today" };
export const dynamic = "force-dynamic";

type TripRow = Trip & { job: { id: string; number: number; status: string; customer: { name: string } | null; property: { city: string | null } | null } | null };
type Punch = { id: string; wo_id: string; crew_id: string; kind: "drive" | "site"; started_at: string; ended_at: string | null; deleted: boolean };
type Mat = { wo_id: string; work_date: string | null; kind: string; name: string; unit: string; qty: number; by_name: string | null; created_at: string; deleted: boolean };

const TZ = "America/Chicago";
const dayOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: TZ });
/** Hours since midnight, Central ("7:30 AM" → 7.5). */
function hourOf(iso: string) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", minute: "numeric", hour12: false }).formatToParts(new Date(iso));
  const h = Number(p.find((x) => x.type === "hour")?.value ?? 0) % 24;
  const m = Number(p.find((x) => x.type === "minute")?.value ?? 0);
  return h + m / 60;
}
const clock = (iso: string) => new Date(iso).toLocaleTimeString("en-US", { timeZone: TZ, hour: "numeric", minute: "2-digit" });
const H0 = 6;
const H1 = 19;
const pct = (h: number) => `${(Math.max(0, Math.min(1, (h - H0) / (H1 - H0))) * 100).toFixed(2)}%`;
const wide = (a: number, b: number) => `${(Math.max(0.6, ((Math.min(b, H1) - Math.max(a, H0)) / (H1 - H0)) * 100)).toFixed(2)}%`;
const n2 = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US");

/** Dispatch for today: where every crew is (from clock-ins), how far along the work is (from the material logged),
 *  what needs someone now, and what to load tonight for tomorrow. */
export default async function TodayPage() {
  const { supabase, ws } = await requireOps(opsCan.jobs);
  const co = ws.company.id;
  const today = todayCentral();
  const tomorrow = addDays(today, 1);
  const nowIso = new Date().toISOString();
  const now = hourOf(nowIso);
  const sel = `${TRIP_COLS}, job:ops_jobs!inner(id, number, status, customer:ops_customers(name), property:ops_properties(city))`;
  const [rigs, crew, { data: tripData }, { data: offRows }] = await Promise.all([
    loadRigs(supabase, co),
    loadCrew(supabase, co, true),
    supabase.from("ops_trips").select(sel).eq("company_id", co).in("status", ["scheduled", "in_progress", "done"]).lte("start_date", tomorrow).gte("end_date", today).order("start_date"),
    supabase.from("ops_crew_off").select("crew_id, from_date, to_date").eq("company_id", co).lte("from_date", tomorrow).gte("to_date", today),
  ]);
  const trips = ((tripData ?? []) as unknown as TripRow[]).filter((t) => t.job && t.job.status !== "cancelled" && t.start_date);
  const on = (t: TripRow, d: string) => t.start_date! <= d && addDays(t.start_date!, t.days - 1) >= d;
  const todays = trips.filter((t) => on(t, today));
  const tomorrows = trips.filter((t) => on(t, tomorrow) && t.status !== "done");
  const ids = trips.map((t) => t.id);
  const [{ data: lineRows }, { data: tcRows }, { data: woRows }] = ids.length
    ? await Promise.all([
        supabase.from("ops_job_lines").select(LINE_COLS).in("trip_id", ids),
        supabase.from("ops_trip_crew").select("trip_id, crew_id, lead").in("trip_id", ids),
        supabase.from("ops_work_orders").select("id, trip_id, status").in("trip_id", ids),
      ])
    : [{ data: [] }, { data: [] }, { data: [] }];
  const lines = (lineRows ?? []).map((r) => toLine(r as Record<string, unknown>));
  const wos = (woRows ?? []) as { id: string; trip_id: string; status: string }[];
  const woIds = wos.map((w) => w.id);
  const since = new Date(Date.now() - 30 * 3600 * 1000).toISOString();
  const [{ data: punchRows }, { data: matRows }] = woIds.length
    ? await Promise.all([
        supabase.from("ops_wo_time").select("id, wo_id, crew_id, kind, started_at, ended_at, deleted").in("wo_id", woIds).gte("started_at", since).order("started_at"),
        supabase.from("ops_wo_materials").select("wo_id, work_date, kind, name, unit, qty, by_name, created_at, deleted").in("wo_id", woIds).eq("work_date", today),
      ])
    : [{ data: [] }, { data: [] }];
  const punches = ((punchRows ?? []) as Punch[]).filter((p) => !p.deleted && dayOf(p.started_at) === today);
  const mats = ((matRows ?? []) as Mat[]).filter((m) => !m.deleted);
  const tripCrew = (tcRows ?? []) as { trip_id: string; crew_id: string; lead: boolean }[];
  const crewName = new Map(crew.map((c) => [c.id, c.name]));
  const first = (id: string) => (crewName.get(id) ?? "Someone").split(/\s+/)[0];
  const woOf = new Map(wos.map((w) => [w.trip_id, w]));
  const linesOf = (tripId: string) => lines.filter((l) => l.trip_id === tripId);
  const crewOf = (tripId: string) => tripCrew.filter((c) => c.trip_id === tripId).sort((a, b) => Number(b.lead) - Number(a.lead)).map((c) => c.crew_id);
  const label = (t: TripRow) => `#${t.job?.number} ${t.job?.customer?.name ?? "Customer"}`;
  const offs = (offRows ?? []) as { crew_id: string; from_date: string; to_date: string }[];

  // Lanes: one per rig with work today (and the trips with no rig).
  type Lane = { key: string; rig: string; color: string; trip: TripRow; segs: { left: string; width: string; cls: string; label: string }[]; status: string; statusCls: string; sub: string };
  const lanes: Lane[] = todays.map((t) => {
    const rig = rigs.find((r) => r.id === t.rig_id);
    const wo = woOf.get(t.id);
    const mine = wo ? punches.filter((p) => p.wo_id === wo.id) : [];
    const segs: Lane["segs"] = [];
    for (const kind of ["drive", "site"] as const) {
      const list = mine.filter((p) => p.kind === kind);
      if (!list.length) continue;
      // Merge the crew's punches of a kind that overlap into blocks.
      const blocks = list.map((p) => [hourOf(p.started_at), p.ended_at ? hourOf(p.ended_at) : now] as [number, number]).sort((a, b) => a[0] - b[0]);
      const merged: [number, number][] = [];
      for (const b of blocks) {
        const last = merged[merged.length - 1];
        if (last && b[0] <= last[1] + 0.1) last[1] = Math.max(last[1], b[1]);
        else merged.push([...b]);
      }
      for (const [a, b] of merged) segs.push({ left: pct(a), width: wide(a, b), cls: kind, label: kind === "site" ? "On site" : "" });
    }
    const planned = workOf(linesOf(t.id));
    const perDay = (n: number) => n / Math.max(1, t.days);
    const used = mats.filter((m) => wo && m.wo_id === wo.id);
    const usedOc = used.filter((m) => m.kind === "foam_oc").reduce((a, m) => a + Number(m.qty), 0);
    const usedCc = used.filter((m) => ["foam_cc", "foam_roof", "foam_other"].includes(m.kind)).reduce((a, m) => a + Number(m.qty), 0);
    const parts: string[] = [];
    if (planned.oc) parts.push(`${n2(usedOc)} of ${n2(perDay(planned.oc))} sets open cell`);
    if (planned.cc) parts.push(`${n2(usedCc)} of ${n2(perDay(planned.cc))} sets closed cell`);
    const onSite = mine.some((p) => p.kind === "site" && !p.ended_at);
    const driving = mine.some((p) => p.kind === "drive" && !p.ended_at);
    const anyIn = mine.length > 0;
    const allOut = anyIn && mine.every((p) => !!p.ended_at);
    const firstSite = mine.filter((p) => p.kind === "site").map((p) => p.started_at).sort()[0];
    const status = t.status === "done" || wo?.status === "done" || wo?.status === "reviewed" ? "Finished" : onSite ? `On site since ${clock(firstSite)}` : driving ? "On the way" : allOut ? "Clocked out" : "Not started";
    // Planned rest of the day (dashed) when they're working.
    if (onSite) segs.push({ left: pct(now), width: wide(now, Math.max(now + 0.5, 16.5)), cls: "plan", label: "" });
    const day = Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${t.start_date}T12:00:00Z`)) / 864e5) + 1;
    return {
      key: t.id, rig: rig?.name ?? "No rig", color: rig?.color ?? "#71717a", trip: t, segs,
      status, statusCls: status.startsWith("On site") || status === "Finished" ? "ok-text" : status === "Not started" ? "warn-text" : "",
      sub: [t.days > 1 ? `day ${day} of ${t.days}` : null, parts.join(" · ") || null].filter(Boolean).join(" · "),
    };
  });

  // What needs someone now.
  const alerts: { key: string; title: string; detail: string; href: string; action: string }[] = [];
  for (const t of todays) {
    if (t.status === "done") continue;
    const start = t.start_time ? Number(t.start_time.slice(0, 2)) + Number(t.start_time.slice(3, 5)) / 60 : 8;
    if (now < start + 0.5) continue;
    const wo = woOf.get(t.id);
    const missing = crewOf(t.id).filter((c) => !punches.some((p) => p.crew_id === c && wo && p.wo_id === wo.id)).map(first);
    if (missing.length) {
      const who = missing.length === 1 ? `${missing[0]} hasn't` : `${missing.slice(0, -1).join(", ")} and ${missing[missing.length - 1]} haven't`;
      alerts.push({ key: `in-${t.id}`, title: `${who} clocked in`, detail: `${label(t)}${t.start_time ? `, start ${timeText(t.start_time)}` : ""}.`, href: `/ops/jobs/${t.job_id}`, action: "Open the job" });
    }
  }
  for (const t of tomorrows) {
    if (t.start_date !== tomorrow) continue;
    if (t.confirm_state === "asked") alerts.push({ key: `c-${t.id}`, title: `${label(t)} hasn't confirmed tomorrow`, detail: "Texted, no reply yet.", href: `/ops/schedule/book/${t.id}`, action: "Text again or mark confirmed" });
    else if (t.confirm_state === "no") alerts.push({ key: `c-${t.id}`, title: `${label(t)} said tomorrow doesn't work`, detail: "Call them and move the trip.", href: `/ops/schedule/book/${t.id}`, action: "Move it" });
    else if (!t.confirm_state || t.confirm_state === "none") alerts.push({ key: `c-${t.id}`, title: `${label(t)} wasn't asked to confirm tomorrow`, detail: "Text them the time or call.", href: `/ops/schedule/book/${t.id}`, action: "Text them" });
    for (const c of crewOf(t.id)) {
      if (offs.some((o) => o.crew_id === c && o.from_date <= tomorrow && o.to_date >= tomorrow)) {
        alerts.push({ key: `off-${t.id}-${c}`, title: `${crewName.get(c) ?? "Someone"} is off tomorrow`, detail: `They're on ${label(t)}.`, href: `/ops/schedule?d=${tomorrow}&trip=${t.id}`, action: "Change the crew" });
      }
    }
  }

  // Today's check-ins and material, newest first.
  const feed = [
    ...punches.map((p) => ({ at: p.started_at, text: `${first(p.crew_id)} clocked in (${p.kind === "drive" ? "driving" : "on site"})`, trip: wos.find((w) => w.id === p.wo_id)?.trip_id })),
    ...punches.filter((p) => p.ended_at).map((p) => ({ at: p.ended_at!, text: `${first(p.crew_id)} clocked out`, trip: wos.find((w) => w.id === p.wo_id)?.trip_id })),
    ...mats.map((m) => ({ at: m.created_at, text: `${m.by_name ? m.by_name.split(/\s+/)[0] : "Crew"} logged ${n2(Number(m.qty))} ${m.unit}${Number(m.qty) === 1 ? "" : "s"} of ${m.name}`, trip: wos.find((w) => w.id === m.wo_id)?.trip_id })),
  ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 14);
  const tripLabel = (id: string | undefined) => { const t = trips.find((x) => x.id === id); return t ? label(t) : ""; };
  const ticks = [6, 8, 10, 12, 14, 16, 18];

  return (
    <main className="shell full">
      <TopBar title="Today" back="/ops/schedule" right={<Link href="/ops/schedule" className="btn sm dark" style={{ marginLeft: "auto" }}><CalendarDays size={15} /> <span>Week</span></Link>} />
      <span className="small muted">{new Date().toLocaleDateString("en-US", { timeZone: TZ, weekday: "long", month: "long", day: "numeric" })} · {clock(nowIso)} · {todays.length} trip{todays.length === 1 ? "" : "s"} today, {tomorrows.length} tomorrow</span>

      <section className="card col" style={{ gap: 8 }} aria-labelledby="td-lanes">
        <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
          <b id="td-lanes" style={{ fontSize: 17 }}>Where every crew is</b>
          <span className="tiny faint">From the crew&apos;s clock-ins and the material they log</span>
        </div>
        {lanes.length ? (
          <div className="td-wrap">
            <div className="td-row td-axis">
              <span />
              <div className="td-track axis">
                {ticks.map((h) => <span key={h} style={{ left: pct(h) }}>{h === 12 ? "Noon" : h < 12 ? `${h} AM` : `${h - 12} PM`}</span>)}
                {now >= H0 && now <= H1 ? <span className="td-now-label" style={{ left: pct(now) }}>{clock(nowIso)}</span> : null}
              </div>
              <span />
            </div>
            {lanes.map((l) => (
              <div key={l.key} className="td-row">
                <Link href={`/ops/jobs/${l.trip.job_id}`} className="col tight td-who" style={{ minWidth: 0, ["--rig" as string]: l.color }}>
                  <span className="tiny faint">{l.rig}</span>
                  <b className="small ellipsis">{label(l.trip)}</b>
                  <span className="tiny muted ellipsis">{crewOf(l.trip.id).map(first).join(", ") || "No crew"}{l.trip.job?.property?.city ? ` · ${l.trip.job.property.city}` : ""}</span>
                </Link>
                <div className="td-track">
                  {l.segs.map((s, i) => <span key={i} className={`td-seg ${s.cls}`} style={{ left: s.left, width: s.width }}>{s.label}</span>)}
                  {now >= H0 && now <= H1 ? <span className="td-now" style={{ left: pct(now) }} aria-hidden="true" /> : null}
                </div>
                <span className="col tight">
                  <b className={`small ${l.statusCls}`}>{l.status}</b>
                  <span className="tiny faint">{l.sub}</span>
                </span>
              </div>
            ))}
          </div>
        ) : <span className="small muted">No trips today.</span>}
      </section>

      <div className="td-cols">
        <section className="card col" style={{ gap: 8 }} aria-labelledby="td-now">
          <b id="td-now" style={{ fontSize: 17 }}>Needs you now{alerts.length ? ` (${alerts.length})` : ""}</b>
          {alerts.length ? (
            <ul className="fix-list one">
              {alerts.map((a) => (
                <li key={a.key} className="fix-item">
                  <CircleAlert size={17} style={{ flex: "none", marginTop: 2 }} aria-hidden="true" />
                  <span className="grow col tight" style={{ minWidth: 0 }}><b className="small">{a.title}</b><span className="tiny muted">{a.detail}</span></span>
                  <Link href={a.href} className="btn sm dark">{a.action}</Link>
                </li>
              ))}
            </ul>
          ) : <span className="small muted"><CircleCheck size={15} className="ok-text" style={{ verticalAlign: -3 }} /> Nothing waiting on you.</span>}
        </section>

        <div className="col" style={{ gap: 16, minWidth: 0 }}>
          <section className="card col" style={{ gap: 8 }} aria-labelledby="td-load">
            <b id="td-load" style={{ fontSize: 17 }}>Load tonight for tomorrow</b>
            {tomorrows.length ? tomorrows.map((t) => {
              const ls = linesOf(t.id).filter((l: JobLine) => l.units);
              return (
                <div key={t.id} className="col tight td-load">
                  <div className="row between" style={{ gap: 8 }}>
                    <b className="small">{rigs.find((r) => r.id === t.rig_id)?.name ?? "No rig"} · {label(t)}</b>
                    <Link href={`/ops/stock/check?trip=${t.id}`} className="linkbtn tiny"><PackageCheck size={13} style={{ verticalAlign: -2 }} /> Stock check</Link>
                  </div>
                  <span className="tiny faint">{rangeText(t.start_date, t.days)}{t.start_time ? ` · ${timeText(t.start_time)}` : ""}</span>
                  {ls.length ? <ul className="td-items">{ls.map((l) => <li key={l.id} className="small">{l.name}<span className="faint"> · {lineText(l)}</span></li>)}</ul> : <span className="tiny faint">No material on its lines.</span>}
                </div>
              );
            }) : <span className="small muted">Nothing booked tomorrow.</span>}
          </section>

          <section className="card col" style={{ gap: 4 }} aria-labelledby="td-feed">
            <b id="td-feed" style={{ fontSize: 17 }}>Check-ins and material today</b>
            {feed.length ? feed.map((f, i) => (
              <div key={i} className="td-feed">
                <span className="tiny faint">{clock(f.at)}</span>
                <span className="small">{f.text}{f.trip ? <span className="faint"> · {tripLabel(f.trip)}</span> : null}</span>
              </div>
            )) : <span className="small muted">Nothing logged yet today.</span>}
          </section>
        </div>
      </div>
    </main>
  );
}
