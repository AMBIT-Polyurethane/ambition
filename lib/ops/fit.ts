// AMBIT-OPS best fit: where a trip that needs a date fits soonest. For each rig that does the work, the days it
// takes there (its regular crew's rates, see capacity.ts), then the first run of free weekdays where the rig has
// nothing booked and none of its regular crew is off, on or after the day the customer asked for.
// Shared by the schedule page and the booking page.

import { estimate, rigRates, daysText, type RateBook, type RigRates } from "@/lib/ops/capacity";
import { addDays, dayParts, type CrewPerson, type JobLine, type Rig } from "@/lib/ops/schedule";

export type Busy = { rig_id: string | null; start: string; days: number; trip_id: string };
export type Off = { crew_id: string; from: string; to: string };
export type Slot = {
  rig_id: string;
  rig: string;
  start: string;
  days: number;
  exact: number;
  rates: RigRates;
  why: string;
  best?: boolean;
};

const KIND_TO_DOES: Record<string, string> = { bibs_mesh: "blown", intumescent: "coating", foam_other: "foam_cc", removal: "other", air_seal: "other", supply: "other", labor: "other" };

/** What the work needs a rig to do (foam_oc, foam_cc, blown …). */
export function needsOf(lines: Pick<JobLine, "kind">[]) {
  const kinds = new Set(lines.map((l) => KIND_TO_DOES[l.kind] ?? l.kind));
  return [...kinds].filter((k) => ["foam_oc", "foam_cc", "foam_roof", "blown", "batt", "coating"].includes(k));
}

const weekend = (d: string) => dayParts(d).weekend;

/** The rigs that can do the work, each with its days, and the soonest free run of weekdays (up to `horizon` days out). */
export function bestFits(input: {
  lines: Pick<JobLine, "kind" | "units" | "sqft">[];
  rigs: Rig[];
  crew: CrewPerson[];
  rigCrew: Record<string, { crew_id: string; lead: boolean }[]>;
  book: RateBook;
  busy: Busy[];
  off: Off[];
  from: string;
  notBefore?: string | null;
  skipTrip?: string | null;
  horizon?: number;
  limit?: number;
}): Slot[] {
  const need = needsOf(input.lines);
  const crewById = new Map(input.crew.map((c) => [c.id, c]));
  const start0 = input.notBefore && input.notBefore > input.from ? input.notBefore : input.from;
  const horizon = input.horizon ?? 42;
  const out: Slot[] = [];
  for (const rig of input.rigs) {
    if (!rig.active || !need.every((k) => rig.does.includes(k))) continue;
    const regular = (input.rigCrew[rig.id] ?? []).map((x) => crewById.get(x.crew_id)).filter((c): c is CrewPerson => !!c);
    const rates = rigRates(rig, regular, input.book);
    const est = estimate(input.lines, rates);
    const n = est.days;
    const taken = input.busy.filter((b) => b.rig_id === rig.id && b.trip_id !== input.skipTrip);
    const isBusy = (d: string) => taken.some((b) => b.start <= d && addDays(b.start, b.days - 1) >= d);
    const isOff = (d: string) => regular.some((c) => input.off.some((o) => o.crew_id === c.id && o.from <= d && o.to >= d));
    for (let i = 0; i < horizon; i++) {
      const s = addDays(start0, i);
      if (weekend(s)) continue;
      let ok = true;
      for (let k = 0; k < n; k++) {
        const d = addDays(s, k);
        if ((n <= 5 && weekend(d)) || isBusy(d) || isOff(d)) { ok = false; break; }
      }
      if (!ok) continue;
      const rate = est.parts.filter((p) => p.label !== "Changeover").map((p) => p.from).filter((v, j, a) => a.indexOf(v) === j).join("; ");
      out.push({
        rig_id: rig.id,
        rig: rig.name,
        start: s,
        days: n,
        exact: est.exact,
        rates,
        why: `${daysText(est.exact)} on ${rig.name}${rate ? ` (${rate})` : ""}.${rig.proportioners >= 2 && est.parts.some((p) => p.label === "Open cell" || p.label === "Closed cell") ? " 2 proportioners, so 2 guns spray at once." : ""}`,
      });
      break;
    }
  }
  // Soonest finish first, then the fewest days.
  out.sort((a, b) => (addDays(a.start, a.days - 1) < addDays(b.start, b.days - 1) ? -1 : addDays(a.start, a.days - 1) > addDays(b.start, b.days - 1) ? 1 : a.exact - b.exact));
  const list = out.slice(0, input.limit ?? 3);
  if (list[0]) list[0].best = true;
  return list;
}

/** "Wed Dec 2" / "Wed Dec 2 to Thu Dec 3" */
export function slotText(start: string, days: number): string {
  const p = (d: string) => { const x = dayParts(d); return `${x.dow} ${x.mon} ${x.num}`; };
  return days <= 1 ? p(start) : `${p(start)} to ${p(addDays(start, days - 1))}`;
}
