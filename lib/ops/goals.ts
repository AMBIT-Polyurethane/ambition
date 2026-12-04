// AMBIT-OPS goals (0138): sales and production goals by month or year, against what really got done
// (ops_goal_actuals). Client-safe.

export type GoalMetric = "sales" | "revenue" | "jobs" | "oc_sets" | "cc_sets" | "bags" | "leads" | "quotes";
export type GoalPeriod = "month" | "year";

export const GOAL_METRICS: { key: GoalMetric; label: string; group: "Sales" | "Production"; money?: boolean; unit?: string; hint: string }[] = [
  { key: "sales", label: "Sales (signed)", group: "Sales", money: true, hint: "Quotes signed by customers, by the day they signed" },
  { key: "quotes", label: "Quotes sent", group: "Sales", unit: "quotes", hint: "Quotes sent to customers" },
  { key: "leads", label: "New leads", group: "Sales", unit: "leads", hint: "Leads added (website, calls, referrals)" },
  { key: "revenue", label: "Revenue (jobs finished)", group: "Production", money: true, hint: "The sold price of jobs whose work orders finished" },
  { key: "jobs", label: "Jobs finished", group: "Production", unit: "jobs", hint: "Jobs with a finished work order" },
  { key: "oc_sets", label: "Open cell sets sprayed", group: "Production", unit: "sets", hint: "From the crews' work orders" },
  { key: "cc_sets", label: "Closed cell sets sprayed", group: "Production", unit: "sets", hint: "Closed cell and roofing foam, from the work orders" },
  { key: "bags", label: "Bags blown", group: "Production", unit: "bags", hint: "Blown-in bags, from the work orders" },
];
export const isMetric = (k: string): k is GoalMetric => GOAL_METRICS.some((m) => m.key === k);

export type Actuals = Record<GoalMetric, number>;
export type GoalRow = { metric: GoalMetric; period: GoalPeriod; starts_on: string; target: number };

export const fmtGoal = (m: GoalMetric, n: number) => {
  const d = GOAL_METRICS.find((x) => x.key === m);
  if (d?.money) return `$${Math.round(n).toLocaleString("en-US")}`;
  const v = Math.round(n * 10) / 10;
  return v.toLocaleString("en-US");
};

/** Month helpers on "YYYY-MM". */
export const monthStart = (m: string) => `${m}-01`;
export const monthEnd = (m: string) => {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo, 0)).toISOString().slice(0, 10);
};
export const shiftMonth = (m: string, by: number) => {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return d.toISOString().slice(0, 7);
};
export const monthName = (m: string, short = false) =>
  new Date(`${m}-15T12:00:00`).toLocaleDateString("en-US", { month: short ? "short" : "long", year: "numeric" });

/** How far through the period we are (0 to 1), for "on pace". */
export function elapsed(from: string, to: string, today: string) {
  if (today < from) return 0;
  if (today >= to) return 1;
  const a = new Date(`${from}T12:00:00`).getTime();
  const b = new Date(`${to}T12:00:00`).getTime();
  const t = new Date(`${today}T12:00:00`).getTime();
  return (t - a + 86400000) / (b - a + 86400000);
}

/** Where it ends up at this pace, and whether that beats the goal. */
export function pace(actual: number, target: number, done: number) {
  const projected = done > 0 ? actual / done : actual;
  return { projected, pct: target > 0 ? actual / target : 0, onPace: target > 0 ? projected >= target : true };
}
