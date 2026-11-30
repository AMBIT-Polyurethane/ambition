"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import { CalendarCheck, CircleAlert, CircleCheck, Clock, MessageSquareText, Minus, PackageCheck, Plus, Truck, Users } from "lucide-react";
import { bookTrip, markConfirmed } from "../../actions";
import { daysText } from "@/lib/ops/capacity";
import { bookedText, tripDates } from "@/lib/ops/trip-text";
import { addDays, dayParts, unitsText } from "@/lib/ops/schedule";
import { OrderButton } from "@/components/ops/order-button";

export type RigOption = {
  id: string;
  name: string;
  color: string | null;
  proportioners: number;
  rateText: string;
  exact: number;
  days: number;
  parts: { label: string; text: string; from: string }[];
  start: string;
  best: boolean;
  crew: string[];
};

type StockRow = { name: string; unit: string; need: number; have: number; coming: number; short: number; product_id: string | null };

const dayText = (d: string) => { const p = dayParts(d); return `${p.dow} ${p.mon} ${p.num}`; };

export function BookForm({
  trip, tripCrew, options, rigsAll, firstRig, firstStart, crew, off, stock, sms, text, notBefore, today,
}: {
  trip: { id: string; status: string; start_date: string | null; days: number; start_time: string | null; arrive_minutes: number; confirm_state: string; rig_id: string | null };
  tripCrew: string[];
  options: RigOption[];
  rigsAll: { id: string; name: string }[];
  firstRig: string | null;
  firstStart: string;
  crew: { id: string; name: string }[];
  off: { crew_id: string; from: string; to: string }[];
  stock: { week: string; rows: StockRow[] };
  sms: { ready: boolean; phone: string; optedOut: boolean; consented: boolean };
  text: { company: string; customer: string | null; what: string | null; phone: string | null };
  notBefore: string | null;
  today: string;
}) {
  const [rig, setRig] = useState<string>(firstRig ?? rigsAll[0]?.id ?? "");
  const opt = options.find((o) => o.id === rig) ?? null;
  const [start, setStart] = useState(firstStart);
  const [days, setDays] = useState(trip.status === "unscheduled" ? opt?.days ?? 1 : trip.days);
  const [time, setTime] = useState(trip.start_time?.slice(0, 5) ?? "07:30");
  const [minutes, setMinutes] = useState(trip.arrive_minutes ?? 30);
  const [people, setPeople] = useState<string[]>(tripCrew.length ? tripCrew : opt?.crew ?? []);
  const [sendText, setSendText] = useState(sms.ready && !!sms.phone && !sms.optedOut);
  const [phone, setPhone] = useState(sms.phone);
  const [consent, setConsent] = useState(sms.consented);
  const [remind, setRemind] = useState(true);
  const [busy, start_] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  const pick = (o: RigOption) => {
    setRig(o.id);
    setDays(o.days);
    setStart(o.start);
    if (!tripCrew.length) setPeople(o.crew);
  };
  const regular = useMemo(() => new Set([...tripCrew, ...(opt?.crew ?? [])]), [tripCrew, opt]);
  const toggle = (id: string) => setPeople((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
  const dates = useMemo(() => Array.from({ length: Math.max(1, days) }, (_, i) => addDays(start, i)), [start, days]);
  const offNow = people
    .map((id) => ({ id, d: dates.find((d) => off.some((o) => o.crew_id === id && o.from <= d && o.to >= d)) }))
    .filter((x) => x.d)
    .map((x) => `${crew.find((c) => c.id === x.id)?.name ?? "Someone"} is off ${dayText(x.d!)}`);
  const weekend = dates.filter((d) => dayParts(d).weekend);
  const message = bookedText({ company: text.company, customer: text.customer, what: text.what, start, days, time: time || null, minutes, phone: text.phone });
  const short = stock.rows.filter((r) => r.short > 0);

  const submit = (withText: boolean) =>
    start_(async () => {
      setErr(null);
      const r = await bookTrip({
        trip: trip.id, rig: rig || null, start, days, time: time || null, minutes, crew: people,
        text: withText, phone, consent, remind, message,
      });
      if (r && !r.ok) setErr(r.error);
    });
  const confirm = (state: "yes" | "no" | "none") =>
    start_(async () => {
      setErr(null);
      const r = await markConfirmed(trip.id, state);
      if (r && !r.ok) setErr(r.error);
    });

  return (
    <div className="book">
      <div className="col" style={{ gap: 16, minWidth: 0 }}>
        <section className="card col" style={{ gap: 10 }} aria-labelledby="bk-rig">
          <div className="col tight">
            <b id="bk-rig" style={{ fontSize: 17 }}><Truck size={17} style={{ verticalAlign: -3 }} /> Pick a rig</b>
            <span className="tiny faint">Days come from each rig&apos;s regular crew: their real rates from the last 8 weeks once there are enough work orders. 2 proportioners = 2 guns spray at once.</span>
          </div>
          {notBefore ? <div className="alert info small"><span>The customer asked for {dayText(notBefore)} or later, so the first free days start there.</span></div> : null}
          {options.length ? (
            <div className="bk-rigs" role="radiogroup" aria-label="Rig">
              {options.map((o) => (
                <button key={o.id} type="button" role="radio" aria-checked={rig === o.id} className={`bk-rig${rig === o.id ? " on" : ""}`} onClick={() => pick(o)} style={{ ["--rig" as string]: o.color ?? "#71717a" }}>
                  <span className="row between" style={{ gap: 6, width: "100%" }}>
                    <b>{o.name}</b>
                    {o.best ? <span className="pill bk-best">Best fit</span> : null}
                  </span>
                  <span className="tiny muted">{o.rateText}</span>
                  <span className="bk-days">{daysText(o.exact)}</span>
                  <span className="tiny">First free: <b>{tripDates(o.start, o.days)}</b></span>
                </button>
              ))}
            </div>
          ) : (
            <label className="field">
              <span className="label">Rig</span>
              <select className="select sm" value={rig} onChange={(e) => setRig(e.target.value)}>
                {rigsAll.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <span className="tiny faint">No rig is set up to do all of this work. Check what each rig does on Rigs and crews.</span>
            </label>
          )}
          {opt && opt.parts.length ? (
            <dl className="bk-math">
              {opt.parts.map((p) => (
                <div key={p.label} className="row between" style={{ gap: 10, alignItems: "baseline" }}>
                  <dt className="small">{p.label}<span className="tiny faint"> · {p.from}</span></dt>
                  <dd className="small" style={{ margin: 0, fontWeight: 700, textAlign: "right" }}>{p.text}</dd>
                </div>
              ))}
              <div className="row between bk-total"><dt>On site</dt><dd style={{ margin: 0 }}>{daysText(opt.exact)} → book {opt.days} day{opt.days === 1 ? "" : "s"}</dd></div>
            </dl>
          ) : null}
        </section>

        <section className="card col" style={{ gap: 12 }} aria-labelledby="bk-when">
          <b id="bk-when" style={{ fontSize: 17 }}><Clock size={17} style={{ verticalAlign: -3 }} /> Dates and crew</b>
          <div className="grid2">
            <label className="field">
              <span className="label">First day</span>
              <input className="input sm" type="date" value={start} min={today} onChange={(e) => setStart(e.target.value)} />
            </label>
            <div className="field">
              <span className="label">Days</span>
              <div className="mat-qty" role="group" aria-label="How many days">
                <button type="button" onClick={() => setDays((d) => Math.max(1, d - 1))} aria-label="One day less"><Minus size={15} /></button>
                <input inputMode="numeric" value={days} onChange={(e) => setDays(Math.max(1, Math.min(60, Number(e.target.value.replace(/\D/g, "")) || 1)))} aria-label="Days" />
                <button type="button" onClick={() => setDays((d) => Math.min(60, d + 1))} aria-label="One more day"><Plus size={15} /></button>
              </div>
            </div>
          </div>
          <div className="grid2">
            <label className="field">
              <span className="label">Crew arrives at</span>
              <input className="input sm" type="time" value={time} onChange={(e) => setTime(e.target.value)} />
            </label>
            <label className="field">
              <span className="label">Arrival window</span>
              <select className="select sm" value={minutes} onChange={(e) => setMinutes(Number(e.target.value))}>
                <option value={0}>Exact time</option>
                <option value={30}>30 minutes</option>
                <option value={60}>1 hour</option>
                <option value={120}>2 hours</option>
              </select>
            </label>
          </div>
          <span className="small"><b>{tripDates(start, days)}</b>{weekend.length ? <span className="warn-text"> · includes a weekend day</span> : null}</span>
          <div className="field">
            <span className="label"><Users size={13} style={{ verticalAlign: -2 }} /> Crew</span>
            <div className="crew-pick bk-crew">
              {[...crew].sort((a, b) => Number(regular.has(b.id)) - Number(regular.has(a.id))).map((c) => (
                <label key={c.id} className="check crew-opt"><input type="checkbox" checked={people.includes(c.id)} onChange={() => toggle(c.id)} /> {c.name}</label>
              ))}
            </div>
            {offNow.length ? <div className="alert warn small"><CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} /><span>{offNow.join(". ")}.</span></div> : null}
          </div>
        </section>

        <section className="card col" style={{ gap: 10 }} aria-labelledby="bk-mat">
          <div className="row between" style={{ gap: 8, flexWrap: "wrap" }}>
            <b id="bk-mat" style={{ fontSize: 17 }}><PackageCheck size={17} style={{ verticalAlign: -3 }} /> Material</b>
            <span className="tiny faint">This trip plus everything else booked the week of {dayText(stock.week)}</span>
          </div>
          {stock.rows.length ? (
            <div className="table-wrap">
              <table className="ops-table">
                <thead><tr><th>Item</th><th className="num">Week needs</th><th className="num">On hand</th><th className="num">Coming</th><th className="num">Short</th></tr></thead>
                <tbody>
                  {stock.rows.map((r) => (
                    <tr key={r.name} className={r.short ? "low" : ""}>
                      <td style={{ minWidth: 170 }}>{r.name}</td>
                      <td className="num"><b>{unitsText(r.need, r.unit)}</b></td>
                      <td className="num">{r.have}</td>
                      <td className="num">{r.coming || "–"}</td>
                      <td className="num">{r.short ? <b className="red">{r.short}</b> : <CircleCheck size={15} className="ok-text" aria-label="Enough" />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : <span className="small muted">Nothing from AMBIT for this work (or its lines have no sizes yet).</span>}
          {short.length ? (
            <OrderButton
              className="btn sm"
              items={short.map((r) => ({ product_id: r.product_id ?? "", qty: r.short }))}
              label={`Order what's short from AMBIT (${short.length})`}
              note="Goes in your AMBIT cart. Book the trip first so you don't lose it."
            />
          ) : null}
        </section>
      </div>

      <aside className="col" style={{ gap: 16, minWidth: 0 }}>
        <section className="card col" style={{ gap: 10 }} aria-labelledby="bk-text">
          <b id="bk-text" style={{ fontSize: 17 }}><MessageSquareText size={17} style={{ verticalAlign: -3 }} /> Text the customer</b>
          {trip.confirm_state === "yes" ? <span className="pill ok" style={{ alignSelf: "flex-start" }}>Confirmed these dates</span> : null}
          {trip.confirm_state === "asked" ? <span className="pill warn" style={{ alignSelf: "flex-start" }}>Texted, no reply yet</span> : null}
          {trip.confirm_state === "no" ? <span className="pill warn" style={{ alignSelf: "flex-start" }}>Said the dates don&apos;t work</span> : null}
          {!sms.ready ? <div className="alert info small"><span>Texting isn&apos;t turned on for AMBIT OPS yet, so book it and call the customer.</span></div> : null}
          {sms.optedOut ? <div className="alert warn small"><span>This number replied STOP, so it can&apos;t be texted. Call them.</span></div> : null}
          <label className="check"><input type="checkbox" checked={sendText} disabled={!sms.ready || sms.optedOut} onChange={(e) => setSendText(e.target.checked)} /> Text them the dates and ask them to reply YES</label>
          {sendText ? (
            <>
              <label className="field">
                <span className="label">Customer&apos;s cell</span>
                <input className="input sm" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(405) 555-0173" />
              </label>
              {!sms.consented ? (
                <label className="check small"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /> The customer said it&apos;s OK to text them about their appointment</label>
              ) : null}
              <label className="check small"><input type="checkbox" checked={remind} onChange={(e) => setRemind(e.target.checked)} /> Reminder text the day before at 3 PM</label>
              <div className="bk-bubble">{message} Reply STOP to opt out.</div>
            </>
          ) : null}
        </section>

        {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
        <div className="col" style={{ gap: 8 }}>
          <button type="button" className="btn" disabled={busy || !start || (sendText && (!phone || !consent))} onClick={() => submit(sendText)}>
            <CalendarCheck size={16} /> {busy ? "Saving…" : `${trip.status === "unscheduled" ? "Book" : "Save"} ${tripDates(start, days)}${sendText ? " and text" : ""}`}
          </button>
          {sendText && (!phone || !consent) ? <span className="tiny faint">{!phone ? "Add their cell number to text them." : "Tick that they said it's OK to text them."}</span> : null}
          {trip.status !== "unscheduled" && trip.confirm_state !== "yes" ? (
            <button type="button" className="btn sm dark" disabled={busy} onClick={() => confirm("yes")}><CircleCheck size={15} /> They confirmed on the phone</button>
          ) : null}
          {trip.status !== "unscheduled" && trip.confirm_state === "yes" ? (
            <button type="button" className="btn sm ghost" disabled={busy} onClick={() => confirm("none")}>Clear the confirmation</button>
          ) : null}
          <Link href="/ops/schedule" className="btn sm ghost">Cancel</Link>
        </div>
      </aside>
    </div>
  );
}
