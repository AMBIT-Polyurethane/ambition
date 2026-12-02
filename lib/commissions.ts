import type { SupabaseClient } from "@supabase/supabase-js";

// Sales commissions (0128). Worked out live by the database from completed orders, so it's always current:
//   pending   = order complete, the customer hasn't paid
//   earned    = the customer paid (counts in the month they paid)
//   forfeited = paid more than 90 days past due (or still unpaid by then): no commission
//   Pending over 60 days past due shows in red: the commission is lost at 90 (Al's rule).

export type CommStatus = "pending" | "earned" | "forfeited";

export type CommRow = {
  order_id: string;
  order_no: number;
  rep_id: string;
  rep_name: string | null;
  company_name: string | null;
  completed_on: string;
  invoice_no: string | null;
  sales: number;
  foam_sets: number;
  foam_comm: number;
  batt_sqft: number;
  batt_comm: number;
  blowin_bags: number;
  blowin_comm: number;
  other_sales: number;
  other_comm: number;
  commission: number;
  due_on: string | null;
  paid_on: string | null;
  status: CommStatus;
  reason: string | null;
  /** The month an earned or forfeited order counts in (first of the month). */
  month: string | null;
  manual: boolean;
  note: string | null;
};

export type CommRates = {
  start: string;
  blowin_start: string;
  blowin_per_bag: number;
  other_pct: number;
  late_days: number;
  /** Pending this many days past due shows in red with a warning. */
  warn_days: number;
  batt_psf: Record<string, number>;
};

export const DEFAULT_RATES: CommRates = {
  start: "2026-12-01",
  blowin_start: "2027-01-01",
  blowin_per_bag: 0.45,
  other_pct: 1.5,
  late_days: 90,
  warn_days: 60,
  batt_psf: { "11": 0.005, "13": 0.0075, "15": 0.0075, "19": 0.01, "30": 0.015, "38": 0.02 },
};
export const BATT_RS = ["11", "13", "15", "19", "30", "38"];

export const COMM_STATUS: Record<CommStatus, { label: string; pill: string }> = {
  pending: { label: "Pending", pill: "warn" },
  earned: { label: "Earned", pill: "ok" },
  forfeited: { label: "No commission", pill: "grey" },
};

const NUMS = ["sales", "foam_sets", "foam_comm", "batt_sqft", "batt_comm", "blowin_bags", "blowin_comm", "other_sales", "other_comm", "commission"] as const;

/** Every commissionable order (a rep gets only their own; admins pass a rep or null for everyone). */
export async function loadCommissions(db: SupabaseClient, rep: string | null, from?: string | null): Promise<{ rows: CommRow[]; error: string | null }> {
  // from: admins only, a month before the plan started (0129). Without it the database uses the real start date.
  const { data, error } = await db.rpc("commission_orders", from ? { p_rep: rep, p_from: from } : { p_rep: rep });
  if (error && from && /p_from|function .*does not exist|schema cache/i.test(error.message)) {
    return { rows: [], error: "Looking at months before the plan started needs database update 0129 first." };
  }
  if (error) {
    return { rows: [], error: /commission_orders|schema cache|does not exist/i.test(error.message) ? "Commissions need database update 0128 first." : error.message };
  }
  const rows = ((data ?? []) as CommRow[]).map((r) => {
    const o = { ...r } as Record<string, unknown>;
    for (const k of NUMS) o[k] = Number(o[k] ?? 0);
    o.order_no = Number(r.order_no);
    return o as CommRow;
  });
  return { rows, error: null };
}

export async function loadRates(db: SupabaseClient): Promise<CommRates> {
  const { data } = await db.from("app_settings").select("value").eq("key", "commission_rates").maybeSingle<{ value: Partial<CommRates> }>();
  const v = data?.value ?? {};
  return { ...DEFAULT_RATES, ...v, batt_psf: { ...DEFAULT_RATES.batt_psf, ...(v.batt_psf ?? {}) } };
}

/** "2026-12" for this month (Central time). */
export function thisMonth(): string {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }).slice(0, 7);
}
export function cleanMonth(m: string | undefined | null): string {
  return m && /^\d{4}-(0[1-9]|1[0-2])$/.test(m) ? m : thisMonth();
}
export function shiftMonth(m: string, by: number): string {
  const [y, mo] = m.split("-").map(Number);
  const d = new Date(Date.UTC(y, mo - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}
export function monthName(m: string): string {
  const [y, mo] = m.split("-").map(Number);
  return new Date(Date.UTC(y, mo - 1, 15)).toLocaleDateString("en-US", { month: "long", year: "numeric", timeZone: "UTC" });
}

/** The month's buckets: earned and forfeited in that month, and everything still pending. */
export function buckets(rows: CommRow[], m: string) {
  const inMonth = (r: CommRow) => (r.month ?? "").slice(0, 7) === m;
  const earned = rows.filter((r) => r.status === "earned" && inMonth(r));
  const forfeited = rows.filter((r) => r.status === "forfeited" && inMonth(r));
  const pending = rows.filter((r) => r.status === "pending");
  const sum = (list: CommRow[]) => Math.round(list.reduce((s, r) => s + r.commission, 0) * 100) / 100;
  return { earned, forfeited, pending, earnedT: sum(earned), forfeitedT: sum(forfeited), pendingT: sum(pending) };
}

/** A month before the plan started (Dec 1, 2026): admins can see it as a sample, never owed. */
export function isSampleMonth(m: string, rates: Pick<CommRates, "start">): boolean {
  return m < rates.start.slice(0, 7);
}

/**
 * A sample month: just that month's completed orders, and where each stands now (earned if the customer has paid,
 * pending, or no commission). Shows what the month's business pays under the plan.
 */
export function sampleBuckets(rows: CommRow[], m: string) {
  const mine = rows.filter((r) => r.completed_on.slice(0, 7) === m);
  const earned = mine.filter((r) => r.status === "earned");
  const forfeited = mine.filter((r) => r.status === "forfeited");
  const pending = mine.filter((r) => r.status === "pending");
  const sum = (list: CommRow[]) => Math.round(list.reduce((s, r) => s + r.commission, 0) * 100) / 100;
  return { earned, forfeited, pending, earnedT: sum(earned), forfeitedT: sum(forfeited), pendingT: sum(pending) };
}

/** "2 sets foam · 1,760 sq ft batts · 10 bags blow-in · $540.00 other" */
export function whatSold(r: CommRow, money: (n: number) => string): string {
  const out: string[] = [];
  if (r.foam_sets) out.push(`${r.foam_sets % 1 ? r.foam_sets.toFixed(1) : r.foam_sets} ${r.foam_sets === 1 ? "set" : "sets"} foam`);
  if (r.batt_sqft) out.push(`${Math.round(r.batt_sqft).toLocaleString("en-US")} sq ft batts`);
  if (r.blowin_bags) out.push(`${r.blowin_bags} ${r.blowin_bags === 1 ? "bag" : "bags"} blow-in${r.blowin_comm ? "" : " (not counted yet)"}`);
  if (r.other_sales) out.push(`${money(r.other_sales)} other`);
  return out.join(" · ") || "No commissionable items";
}

/** Days past due today (Central), or 0. */
export function daysPastDue(due: string | null): number {
  if (!due) return 0;
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const d = Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${due.slice(0, 10)}T00:00:00Z`)) / 86_400_000);
  return d > 0 ? d : 0;
}

/** Pending and far enough past due that the commission is about to be lost (shown in red). */
export function atRisk(r: CommRow, rates: Pick<CommRates, "warn_days">): boolean {
  return r.status === "pending" && daysPastDue(r.due_on) > rates.warn_days;
}

/** "75 days past due. Commission is lost at 90 days past due." */
export function riskText(r: CommRow, rates: Pick<CommRates, "late_days">): string {
  return `${daysPastDue(r.due_on)} days past due. Commission is lost if it goes ${rates.late_days} days past due.`;
}

/** Orders about to lose their commission first (most days past due on top), then the rest as they were. */
export function riskFirst(rows: CommRow[], rates: Pick<CommRates, "warn_days">): CommRow[] {
  return rows
    .map((r, i) => ({ r, i, risk: atRisk(r, rates) ? daysPastDue(r.due_on) : -1 }))
    .sort((a, b) => b.risk - a.risk || a.i - b.i)
    .map((x) => x.r);
}
