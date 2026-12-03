"use client";

import { useEffect, useState } from "react";
import { Check, CircleAlert, FlagTriangleRight, HandCoins, Lock, Moon } from "lucide-react";
import { isFoam, readingChecks } from "@/lib/ops/field/calc";
import type { FieldTrip, Op, TimeOp } from "@/lib/ops/field/types";
import { money } from "@/lib/ops/quote-calc";
import { payLineText } from "@/lib/ops/pay";
import { myTripPay } from "@/app/(app)/ops/work-orders/pay-actions";
import { Pick, SignaturePad, TextField, YES_NO, localDate, nowIso, timeOf, useField } from "./bits";
import { tripDays } from "./trip-view";

/** Completion photos a crew needs before they can complete the project (0134; the database checks it too). */
export const PHOTOS_TO_CLOSE = 5;

type DayEnd = { at?: string; by?: string; note?: string | null };
const dayEndOf = (trip: FieldTrip, date: string): DayEnd | null => {
  const d = trip.days_log.find((x) => x.date === date);
  const e = (d?.quality as Record<string, unknown> | undefined)?.day_end;
  return e && typeof e === "object" ? (e as DayEnd) : null;
};

/** Wrap up: end for the day (clock out, materials checked) or complete the project (photos, sign-offs). */
export function FinishTab({ trip, goTo }: { trip: FieldTrip; goTo: (tab: string) => void }) {
  const { editable } = useField();
  const days = tripDays(trip);
  const today = localDate();
  const lastDay = today >= days[days.length - 1];
  const [mode, setMode] = useState<"day" | "done">(lastDay ? "done" : "day");
  if (!editable(trip)) return <Complete trip={trip} goTo={goTo} />;
  return (
    <div className="col" style={{ gap: 12 }}>
      <div className="fld-wrap-pick" role="radiogroup" aria-label="Wrap up">
        <button type="button" role="radio" aria-checked={mode === "day"} className={mode === "day" ? "on" : ""} onClick={() => setMode("day")}>
          <Moon size={20} />
          <b>End for the day</b>
          <span>Coming back tomorrow</span>
        </button>
        <button type="button" role="radio" aria-checked={mode === "done"} className={mode === "done" ? "on" : ""} onClick={() => setMode("done")}>
          <FlagTriangleRight size={20} />
          <b>Complete project</b>
          <span>The job is done</span>
        </button>
      </div>
      <MyPiecePay trip={trip} />
      {mode === "day" ? <EndDay trip={trip} goTo={goTo} /> : <Complete trip={trip} goTo={goTo} />}
    </div>
  );
}

/** The signed-in installer's own piece-rate pay on this trip (only for piece-rate installers, only with signal). */
function MyPiecePay({ trip }: { trip: FieldTrip }) {
  const { online, bundle } = useField();
  const [pay, setPay] = useState<Awaited<ReturnType<typeof myTripPay>>>(null);
  const sig = `${trip.id}:${trip.areas.length}:${trip.materials.length}`;
  useEffect(() => {
    if (!online || bundle.office) return;
    let live = true;
    myTripPay(trip.id).then((r) => live && setPay(r)).catch(() => undefined);
    return () => {
      live = false;
    };
  }, [online, bundle.office, trip.id, sig]);
  if (!pay) return null;
  const s = pay.share;
  return (
    <section className="card col fld-pay" style={{ gap: 6 }}>
      <div className="row between" style={{ gap: 8 }}>
        <b><HandCoins size={17} style={{ verticalAlign: -3 }} /> Your piece pay</b>
        <b>{money(s.amount)}</b>
      </div>
      <span className="tiny faint">
        {s.pct < 100 ? `Your ${s.pct}% of ${money(s.total)}. ` : ""}
        {pay.basis === "logged" ? "From what's logged so far." : "From what was sold; it updates as you log areas and sets."}
      </span>
      {s.lines.length ? <span className="tiny faint">{s.lines.map(payLineText).join(" · ")}</span> : null}
      <span className="tiny faint"><Lock size={11} style={{ verticalAlign: -1 }} /> Only you and the office see this.</span>
    </section>
  );
}

/** End for the day: today's material is in (or none was used), everyone's off the clock, a note for the office. */
function EndDay({ trip, goTo }: { trip: FieldTrip; goTo: (tab: string) => void }) {
  const { bundle, queue, isLead } = useField();
  const lead = isLead(trip);
  const today = localDate();
  const ended = dayEndOf(trip, today);
  const stillOn = trip.time.filter((p) => !p.end);
  const mineOn = stillOn.filter((p) => lead || trip.crew.find((c) => c.id === p.crew)?.me);
  const materialWork = trip.work.some((w) => isFoam(w.kind) || w.kind === "blown");
  const todayMats = trip.materials.filter((m) => m.date === today);
  const todayAreas = trip.areas.filter((a) => a.date === today);
  const dayLog = trip.days_log.find((d) => d.date === today);
  const [noneUsed, setNoneUsed] = useState(Boolean((dayLog?.material as Record<string, unknown> | undefined)?.none_used));
  const [note, setNote] = useState("");
  const [err, setErr] = useState<string | null>(null);

  const list = [
    { ok: !materialWork || todayMats.length > 0 || noneUsed, label: todayMats.length ? `Material used today (${todayMats.length} logged)` : "Material used today", tab: "material", need: true },
    { ok: todayAreas.length > 0, label: todayAreas.length ? `Areas done today (${todayAreas.length})` : "Areas done today", tab: "areas", need: false },
    { ok: mineOn.length === 0, label: mineOn.length ? `${mineOn.length} still on the clock (clocks out below)` : "Everyone clocked out", tab: "time", need: false },
  ];

  const end = () => {
    setErr(null);
    if (materialWork && !todayMats.length && !noneUsed) return setErr("Log today's sets or bags on the Material tab first (or check that you used none today). The owner tracks material against the estimate every day.");
    const at = nowIso();
    const ops: Op[] = [];
    for (const p of mineOn) ops.push({ t: "time", trip: trip.id, at, id: p.id, crew: p.crew, kind: p.kind, start: p.start, end: at } satisfies TimeOp);
    ops.push({
      t: "day",
      trip: trip.id,
      at,
      date: today,
      quality: { day_end: { at, by: bundle.me_name ?? "Crew", note: note.trim() || null } },
      ...(noneUsed && !todayMats.length ? { material: { none_used: true } } : {}),
    } as Op);
    queue(ops);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (ended) {
    return (
      <section className="card col" style={{ gap: 8 }}>
        <b><Moon size={18} style={{ verticalAlign: -3 }} /> Ended for the day at {timeOf(ended.at)}</b>
        <span className="small muted">{ended.by ? `By ${ended.by}. ` : ""}{ended.note ? `Note: ${ended.note}` : "See you tomorrow."}</span>
        {mineOn.length ? (
          <button type="button" className="btn sm dark" onClick={() => queue(mineOn.map((p) => ({ t: "time", trip: trip.id, at: nowIso(), id: p.id, crew: p.crew, kind: p.kind, start: p.start, end: nowIso() }) satisfies TimeOp))}>
            Clock out {lead ? "everyone still on" : "me"}
          </button>
        ) : null}
        <span className="tiny faint">Back on the job? Clock in on the Time tab; it starts a new day.</span>
      </section>
    );
  }

  return (
    <div className="col" style={{ gap: 12 }}>
      <section className="card col" style={{ gap: 6 }}>
        <b className="small">Before you leave today</b>
        {list.map((x) => (
          <button key={x.label} type="button" className="fld-checkrow" onClick={() => goTo(x.tab)}>
            {x.ok ? <Check size={16} className="ok-text" /> : <CircleAlert size={16} className={x.need ? "err-text" : "warn-text"} />}
            <span className="grow">{x.label}</span>
          </button>
        ))}
        {materialWork && !todayMats.length ? (
          <label className="check small"><input type="checkbox" checked={noneUsed} onChange={(e) => setNoneUsed(e.target.checked)} /> We used no material today</label>
        ) : null}
      </section>
      <section className="card col" style={{ gap: 8 }}>
        <label className="field">
          <span className="fld-l">Where you left off (for the office and tomorrow&apos;s crew)</span>
          <textarea className="input" rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Walls done; garage ceiling and rim joists tomorrow. Need 2 more sets of closed cell." />
        </label>
      </section>
      {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
      <button type="button" className="btn block" onClick={end}>
        <Moon size={18} /> End for the day{mineOn.length ? ` and clock out ${lead && mineOn.length > 1 ? "everyone" : ""}`.trimEnd() : ""}
      </button>
      <span className="tiny faint">Works with no signal: it saves on this phone and goes to the office when you have signal.</span>
    </div>
  );
}

/** Complete the project: the checklist (5 completion photos required), issues, the sprayer's sign-off, the customer's signature. */
function Complete({ trip, goTo }: { trip: FieldTrip; goTo: (tab: string) => void }) {
  const { bundle, queue, editable, isLead } = useField();
  const can = editable(trip);
  const lead = isLead(trip);
  const wo = trip.wo;
  const setWo = (k: string, v: unknown) => queue({ t: "wo", trip: trip.id, at: nowIso(), [k]: v } as Op);

  const me = trip.crew.find((c) => c.me);
  const defaultSprayer = wo?.sprayer_crew_id ?? me?.id ?? trip.crew.find((c) => c.lead)?.id ?? trip.crew[0]?.id ?? "";
  const [sprayer, setSprayer] = useState(defaultSprayer);
  const [sprayerName, setSprayerName] = useState("");
  const [cert, setCert] = useState(wo?.sprayer_cert ?? "");
  const [custName, setCustName] = useState(trip.customer.name ?? "");
  const [sig, setSig] = useState<string | null>(null);
  const [absent, setAbsent] = useState(false);
  const [absentNote, setAbsentNote] = useState("");
  const [clockOut, setClockOut] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const stillOn = trip.time.filter((p) => !p.end);
  const foamWork = trip.work.some((w) => isFoam(w.kind));
  const hasStart = trip.days_log.some((d) => readingChecks((d.conditions?.readings as Record<string, Record<string, unknown>> | undefined)?.start).dew !== null);
  const list = [
    { ok: trip.time.length > 0, label: "Time punches", tab: "time" },
    { ok: stillOn.length === 0, label: stillOn.length ? `${stillOn.length} still on the clock` : "Everyone clocked out", tab: "time" },
    { ok: !foamWork || trip.materials.some((m) => isFoam(m.kind)), label: "Sets used and lots", tab: "material" },
    { ok: !foamWork || hasStart, label: "Start-of-day readings", tab: "log" },
    { ok: trip.areas.length > 0, label: "Areas and thickness", tab: "areas" },
    { ok: trip.photos.some((p) => p.kind === "before"), label: "Before photos", tab: "photos" },
  ];
  const afterPhotos = trip.photos.filter((p) => p.kind === "after").length;
  const photosOk = bundle.office || afterPhotos >= PHOTOS_TO_CLOSE;

  const finish = () => {
    setErr(null);
    if (!photosOk) return setErr(`Take at least ${PHOTOS_TO_CLOSE} completion photos (the job cleaned up and finished) on the Photos tab, under After. ${afterPhotos} of ${PHOTOS_TO_CLOSE} so far.`);
    if (!sprayerName.trim()) return setErr("The sprayer types their full name to sign the log.");
    if (absent ? !absentNote.trim() : !custName.trim() || !sig) return setErr(absent ? "Say why the customer couldn't sign." : "The customer signs in the box (and their name is typed).");
    const at = nowIso();
    const ops: Op[] = [];
    if (clockOut) {
      for (const p of stillOn) {
        const who = trip.crew.find((c) => c.id === p.crew);
        if (lead || who?.me) ops.push({ t: "time", trip: trip.id, at, id: p.id, crew: p.crew, kind: p.kind, start: p.start, end: at } satisfies TimeOp);
      }
    }
    ops.push({
      t: "finish",
      trip: trip.id,
      at,
      sprayer_crew: sprayer || null,
      sprayer_name: sprayerName.trim(),
      sprayer_cert: cert.trim() || null,
      customer_name: absent ? null : custName.trim(),
      customer_sig: absent ? null : sig,
      customer_absent: absent,
      customer_absent_note: absent ? absentNote.trim() : null,
    });
    queue(ops);
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  if (!can) {
    return (
      <section className="card col" style={{ gap: 8 }}>
        <b><Check size={18} style={{ verticalAlign: -3 }} /> Work order finished</b>
        <span className="small">Sprayer: {wo?.sprayer_name ?? "–"}{wo?.sprayer_cert ? ` (${wo.sprayer_cert})` : ""}</span>
        <span className="small">{wo?.customer_absent ? `Customer didn't sign: ${wo.customer_absent_note ?? ""}` : wo?.customer_name ? `Signed by ${wo.customer_name}` : "Customer signature saved"}</span>
        {wo?.finished_at ? <span className="tiny faint">Finished {timeOf(wo.finished_at)}</span> : null}
        {bundle.settings.share_logs ? <span className="tiny faint">A copy of this spray log goes to AMBIT tech support (your company&apos;s setting).</span> : null}
        {wo?.review_note ? <span className="small">Office note: {wo.review_note}</span> : null}
      </section>
    );
  }

  return (
    <div className="col" style={{ gap: 12 }}>
      <section className="card col" style={{ gap: 6 }}>
        <b className="small">Before you complete the project</b>
        <button type="button" className={`fld-checkrow${photosOk ? "" : " need"}`} onClick={() => goTo("photos")}>
          {photosOk ? <Check size={16} className="ok-text" /> : <CircleAlert size={16} className="err-text" />}
          <span className="grow">Completion photos: {Math.min(afterPhotos, 99)} of {PHOTOS_TO_CLOSE}{photosOk ? "" : " (required)"}</span>
        </button>
        {list.map((x) => (
          <button key={x.label} type="button" className="fld-checkrow" onClick={() => goTo(x.tab)}>
            {x.ok ? <Check size={16} className="ok-text" /> : <CircleAlert size={16} className="warn-text" />}
            <span className="grow">{x.label}</span>
          </button>
        ))}
        <span className="tiny faint">{photosOk ? "The rest are reminders; you can still complete it." : `${PHOTOS_TO_CLOSE} completion photos are required: the job cleaned up and finished, under After on the Photos tab. The rest are reminders.`}</span>
      </section>

      <section className="card col" style={{ gap: 10 }}>
        <b>Issues and notes</b>
        <TextField label="Issue encountered" value={wo?.issue} onSave={(v) => setWo("issue", v)} multiline placeholder="None" maxLength={2000} />
        <Pick label="Did it affect the installed foam?" value={wo?.issue_affected} options={[...YES_NO, { v: "unsure", l: "Not sure" }]} onSave={(v) => setWo("issue_affected", v)} />
        <Pick label="AMBIT tech support contacted?" value={wo?.tech_contacted === true ? "yes" : wo?.tech_contacted === false ? "no" : null} options={YES_NO} onSave={(v) => setWo("tech_contacted", v === null ? null : v === "yes")} />
        <TextField label="Corrective action taken" value={wo?.corrective} onSave={(v) => setWo("corrective", v)} multiline maxLength={2000} />
        <TextField label="Job notes (anything the office or AMBIT should know)" value={wo?.notes} onSave={(v) => setWo("notes", v)} multiline maxLength={4000} />
      </section>

      <section className="card col" style={{ gap: 10 }}>
        <b>Sprayer sign-off</b>
        <label className="field">
          <span className="fld-l">Lead sprayer</span>
          <select className="input" value={sprayer} onChange={(e) => setSprayer(e.target.value)}>
            {trip.crew.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
        <label className="field"><span className="fld-l">Sprayer certification</span><input className="input" value={cert} onChange={(e) => setCert(e.target.value)} placeholder="SPFA PCP, AMBIT Certified…" /></label>
        <label className="field"><span className="fld-l">Lead sprayer types their full name to sign</span><input className="input" value={sprayerName} onChange={(e) => setSprayerName(e.target.value)} autoComplete="name" /></label>
        <span className="tiny faint">I confirm the information in this log is accurate to the best of my knowledge.</span>
      </section>

      <section className="card col" style={{ gap: 10 }}>
        <b>Customer</b>
        <label className="check"><input type="checkbox" checked={absent} onChange={(e) => setAbsent(e.target.checked)} /> The customer isn&apos;t here to sign</label>
        {absent ? (
          <label className="field"><span className="fld-l">Why not</span><input className="input" value={absentNote} onChange={(e) => setAbsentNote(e.target.value)} placeholder="Homeowner at work; builder's super walked it" /></label>
        ) : (
          <>
            <label className="field"><span className="fld-l">Customer name</span><input className="input" value={custName} onChange={(e) => setCustName(e.target.value)} /></label>
            <span className="small muted">I&apos;m satisfied the work listed on this work order was done.</span>
            <SignaturePad onChange={setSig} />
          </>
        )}
      </section>

      {stillOn.length ? (
        <label className="check"><input type="checkbox" checked={clockOut} onChange={(e) => setClockOut(e.target.checked)} /> Clock out {lead ? "everyone still on the clock" : "me"} now</label>
      ) : null}
      {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
      <button type="button" className="btn block" onClick={finish} aria-disabled={!photosOk}><FlagTriangleRight size={18} /> Complete project</button>
      <span className="tiny faint">Works with no signal: it saves on this phone and goes to the office when you have signal.{bundle.settings.share_logs ? " Your company sends finished spray logs to AMBIT tech support." : ""}</span>
    </div>
  );
}
