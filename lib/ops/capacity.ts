// AMBIT-OPS capacity: how much a rig sprays in a day, and so how many days a trip takes.
// The rule (0123): a rig with 2 proportioners runs 2 guns at once, so its sprayers' rates add (the best 2);
// with 1 proportioner only one gun sprays, so it's the best sprayer's rate no matter who else rides.
// Each sprayer's rate is their real one from the last 8 weeks of work orders once there are enough days of it,
// else the starting rate typed on Rigs and crews, else the rig's own number. Blown-in and batts use the rig's
// square feet a day (one blowing machine sets the pace). Shared by the server pages and the board.

import { workOf, type CrewPerson, type JobLine, type Rig } from "@/lib/ops/schedule";

/** Sets sprayed and the days it took (days with only that kind of foam). */
export type Actual = { sets: number; days: number };
/** Real rates from work orders: by rig id and by sprayer (crew id). */
export type RateBook = {
  rig: Record<string, { oc?: Actual; cc?: Actual }>;
  crew: Record<string, { oc?: Actual; cc?: Actual }>;
  weeks: number;
};
export const EMPTY_BOOK: RateBook = { rig: {}, crew: {}, weeks: 8 };

/** Days of a kind of foam before the real rate is used instead of the starting one. */
export const MIN_DAYS = 3;

export type DayRate = { value: number; from: string };
export type RigRates = { oc: DayRate; cc: DayRate; sqft: DayRate; guns: number };

const first = (name: string) => name.trim().split(/\s+/)[0] || name;
const n2 = (n: number) => (Math.round(n * 100) / 100).toLocaleString("en-US", { maximumFractionDigits: 2 });

function actualRate(a: Actual | undefined) {
  return a && a.days >= MIN_DAYS && a.sets > 0 ? a.sets / a.days : null;
}

/** One rig's rates for a crew (the trip's crew, or the rig's regular crew). */
export function rigRates(rig: Pick<Rig, "id" | "name" | "oc_sets_day" | "cc_sets_day" | "sqft_day" | "proportioners">, crew: Pick<CrewPerson, "id" | "name" | "sprays" | "oc_sets_day" | "cc_sets_day">[], book: RateBook = EMPTY_BOOK): RigRates {
  const guns = Math.max(1, Math.round(Number(rig.proportioners) || 1));
  const kind = (k: "oc" | "cc"): DayRate => {
    const rated = crew
      .filter((c) => c.sprays)
      .map((c) => {
        const real = actualRate(book.crew[c.id]?.[k]);
        const set = k === "oc" ? c.oc_sets_day : c.cc_sets_day;
        const v = real ?? (set && set > 0 ? Number(set) : null);
        return v ? { name: first(c.name), v, real: real !== null } : null;
      })
      .filter((x): x is { name: string; v: number; real: boolean } => !!x)
      .sort((a, b) => b.v - a.v);
    if (rated.length) {
      const top = rated.slice(0, guns);
      const value = top.reduce((t, x) => t + x.v, 0);
      const src = top.every((x) => x.real) ? `last ${book.weeks} weeks` : top.some((x) => x.real) ? "last 8 weeks and starting rates" : "starting rates";
      const who = top.length > 1 ? top.map((x) => `${x.name} ${n2(x.v)}`).join(" + ") : `${top[0].name}`;
      const note = guns === 1 && rated.length > 1 ? ", one gun" : "";
      return { value, from: `${who} (${src}${note})` };
    }
    const real = actualRate(book.rig[rig.id]?.[k]);
    if (real) return { value: real, from: `${rig.name}, last ${book.weeks} weeks` };
    const set = k === "oc" ? rig.oc_sets_day : rig.cc_sets_day;
    return { value: Number(set) > 0 ? Number(set) : k === "oc" ? 1 : 2, from: `${rig.name}'s setting` };
  };
  return {
    oc: kind("oc"),
    cc: kind("cc"),
    sqft: { value: Number(rig.sqft_day) > 0 ? Number(rig.sqft_day) : 4000, from: `${rig.name}'s setting` },
    guns,
  };
}

export type Estimate = {
  /** Days of work, to the tenth (1.49). */
  exact: number;
  /** Days to book (whole days, at least 1). */
  days: number;
  /** Each part in plain words: "Open cell: 3.42 sets ÷ 2.30 a day = 1.49 days". */
  parts: { label: string; text: string; from: string }[];
};

/** How long some work takes on a rig at these rates. A 1-proportioner rig doing open and closed cell stops to change over. */
export function estimate(lines: Pick<JobLine, "kind" | "units" | "sqft">[], rates: RigRates): Estimate {
  const w = workOf(lines);
  const parts: Estimate["parts"] = [];
  let exact = 0;
  if (w.oc > 0) {
    const d = w.oc / rates.oc.value;
    exact += d;
    parts.push({ label: "Open cell", text: `${n2(w.oc)} sets ÷ ${n2(rates.oc.value)} a day = ${n2(d)} days`, from: rates.oc.from });
  }
  if (w.cc > 0) {
    const d = w.cc / rates.cc.value;
    exact += d;
    parts.push({ label: "Closed cell", text: `${n2(w.cc)} sets ÷ ${n2(rates.cc.value)} a day = ${n2(d)} days`, from: rates.cc.from });
  }
  if (w.oc > 0 && w.cc > 0 && rates.guns < 2) {
    exact += 0.1;
    parts.push({ label: "Changeover", text: "Open to closed cell on one machine, about 45 minutes", from: "1 proportioner" });
  }
  if (w.sqft > 0) {
    const d = w.sqft / rates.sqft.value;
    exact += d;
    parts.push({ label: "Blown-in, batts and other", text: `${w.sqft.toLocaleString("en-US")} sq ft ÷ ${rates.sqft.value.toLocaleString("en-US")} a day = ${n2(d)} days`, from: rates.sqft.from });
  }
  const rounded = Math.round(exact * 100) / 100;
  return { exact: rounded, days: Math.max(1, Math.min(60, Math.ceil(rounded - 0.05))), parts };
}

/** "1.5 days" / "about half a day" */
export function daysText(exact: number): string {
  if (exact <= 0) return "No sizes yet";
  if (exact < 0.6) return "about half a day";
  const r = Math.round(exact * 10) / 10;
  return `${r.toLocaleString("en-US")} day${r === 1 ? "" : "s"}`;
}

/** The rig header on the board: "2 proportioners · 2.30 OC · 2.10 CC sets a day". */
export function rigRateText(rig: Pick<Rig, "does" | "proportioners">, r: RigRates): string {
  const foam = rig.does.some((d) => d.startsWith("foam"));
  const sq = rig.does.some((d) => ["blown", "batt", "coating", "other"].includes(d));
  const parts: string[] = [];
  if (foam) parts.push(`${rig.proportioners >= 2 ? `${rig.proportioners} proportioners` : "1 proportioner"} · ${n2(r.oc.value)} OC · ${n2(r.cc.value)} CC sets`);
  if (sq || !foam) parts.push(`${r.sqft.value.toLocaleString("en-US")} sq ft`);
  return `${parts.join(" · ")} a day`;
}
