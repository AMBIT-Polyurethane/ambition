// AMBIT-OPS "Fix before it's a problem": what could go wrong with the scheduled trips in a range of days.
// Someone on the crew is off, the customer hasn't confirmed (or said no), material is short, a freezing morning
// for foam, or a rig booked twice on the same day. Plain data in, a short list out (the schedule page shows it).

import { addDays, dayParts, type CrewPerson, type Rig } from "@/lib/ops/schedule";

/** A day of forecast (lib/ops/weather.ts). */
export type DayWxLite = { hi: number; lo: number; rain: number; sky: string };
/** Cold enough that foam needs a look at the substrate and drum temperatures. */
export const COLD_F = 35;

export type Issue = {
  key: string;
  day: string | null;
  kind: "off" | "confirm" | "short" | "cold" | "double";
  title: string;
  detail: string;
  href?: string;
  action?: string;
};

export type IssueTrip = {
  id: string;
  job_id: string;
  job_number: number;
  customer: string;
  name: string;
  rig_id: string | null;
  start_date: string;
  days: number;
  confirm_state?: string;
  crew: string[];
  foam: boolean;
};

const dayText = (d: string) => { const p = dayParts(d); return `${p.dow} ${p.mon} ${p.num}`; };

export function findIssues(input: {
  trips: IssueTrip[];
  rigs: Rig[];
  crew: CrewPerson[];
  off: { crew_id: string; from: string; to: string; note?: string | null }[];
  from: string;
  to: string;
  today: string;
  weather?: Record<string, DayWxLite> | null;
  short?: { name: string; short: number; unit: string }[];
}): Issue[] {
  const out: Issue[] = [];
  const crewName = new Map(input.crew.map((c) => [c.id, c.name]));
  const rigName = new Map(input.rigs.map((r) => [r.id, r.name]));
  const days = (t: IssueTrip) => Array.from({ length: t.days }, (_, i) => addDays(t.start_date, i)).filter((d) => d >= input.from && d <= input.to);
  const label = (t: IssueTrip) => `#${t.job_number} ${t.customer}`;

  for (const t of input.trips) {
    for (const d of days(t)) {
      for (const c of t.crew) {
        const o = input.off.find((x) => x.crew_id === c && x.from <= d && x.to >= d);
        if (o) {
          out.push({
            key: `off-${t.id}-${c}-${d}`, day: d, kind: "off",
            title: `${crewName.get(c) ?? "Someone"} is off ${dayText(d)}`,
            detail: `They're on ${label(t)} (${rigName.get(t.rig_id ?? "") ?? "no rig"})${o.note ? `. ${o.note}` : ""}. Swap someone in or move the trip.`,
            href: `/ops/schedule?d=${d}&trip=${t.id}`, action: "Change the crew",
          });
        }
      }
    }
    const soon = t.start_date >= input.today && t.start_date <= addDays(input.today, 3);
    if (t.confirm_state === "no") {
      out.push({ key: `no-${t.id}`, day: t.start_date, kind: "confirm", title: `${label(t)} said the date doesn't work`, detail: `They replied NO to ${dayText(t.start_date)}. Call them and pick another day.`, href: `/ops/schedule/book/${t.id}`, action: "Pick another day" });
    } else if (t.confirm_state === "asked" && soon) {
      out.push({ key: `ask-${t.id}`, day: t.start_date, kind: "confirm", title: `${label(t)} hasn't confirmed`, detail: `Texted for ${dayText(t.start_date)}, no reply yet.`, href: `/ops/schedule/book/${t.id}`, action: "Text again or mark confirmed" });
    }
    if (t.foam && input.weather) {
      const cold = days(t).find((d) => (input.weather?.[d]?.lo ?? 99) <= COLD_F);
      if (cold) {
        out.push({ key: `cold-${t.id}-${cold}`, day: cold, kind: "cold", title: `${label(t)}: ${input.weather[cold].lo}°F low ${dayText(cold)}`, detail: "Check the substrate and drum temperatures against the foam's data sheet before an early start.", href: `/ops/schedule?d=${cold}&trip=${t.id}`, action: "Change the start time" });
      }
    }
  }

  // A rig with two trips on the same day.
  const seen = new Set<string>();
  for (const a of input.trips) {
    if (!a.rig_id) continue;
    for (const b of input.trips) {
      if (a.id >= b.id || a.rig_id !== b.rig_id) continue;
      const both = days(a).find((d) => days(b).includes(d));
      if (both && !seen.has(`${a.rig_id}|${both}`)) {
        seen.add(`${a.rig_id}|${both}`);
        out.push({ key: `dbl-${a.id}-${b.id}`, day: both, kind: "double", title: `${rigName.get(a.rig_id) ?? "A rig"} has 2 trips ${dayText(both)}`, detail: `${label(a)} and ${label(b)}. Fine if they're small; otherwise move one.`, href: `/ops/schedule?d=${both}`, action: "See the day" });
      }
    }
  }

  for (const s of input.short ?? []) {
    out.push({ key: `short-${s.name}`, day: null, kind: "short", title: `Short ${s.short} ${s.unit}${s.short === 1 ? "" : "s"} of ${s.name}`, detail: "Counting the rigs, the shop and AMBIT orders on the way.", href: `/ops/stock/check?from=${input.from}&to=${input.to}`, action: "Order from AMBIT" });
  }

  return out.sort((x, y) => (x.day ?? "0") < (y.day ?? "0") ? -1 : (x.day ?? "0") > (y.day ?? "0") ? 1 : 0);
}
