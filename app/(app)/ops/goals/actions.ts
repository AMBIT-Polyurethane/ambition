"use server";

import { revalidatePath } from "next/cache";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { isMetric, shiftMonth, type GoalPeriod } from "@/lib/ops/goals";

type Res = { ok: true; note?: string } | { ok: false; error: string };
const needs138 = (m: string) => (/ops_goals|relation|schema cache/i.test(m) ? "Goals need database update 0138 first." : m);

/** Save the goals for one month or one year. A blank box clears that goal. */
export async function saveGoals(period: GoalPeriod, startsOn: string, targets: Record<string, string>): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  if (!["month", "year"].includes(period) || !/^\d{4}-\d{2}-01$/.test(startsOn)) return { ok: false, error: "Pick a month or year." };
  if (period === "year" && !startsOn.endsWith("-01-01")) return { ok: false, error: "Pick a year." };
  const put: { company_id: string; metric: string; period: string; starts_on: string; target: number; updated_at: string }[] = [];
  const clear: string[] = [];
  for (const [metric, raw] of Object.entries(targets)) {
    if (!isMetric(metric)) continue;
    const t = String(raw ?? "").replace(/[$,\s]/g, "");
    if (!t) {
      clear.push(metric);
      continue;
    }
    const n = Number(t);
    if (!Number.isFinite(n) || n < 0 || n > 1e11) return { ok: false, error: "Goals are numbers (no letters)." };
    put.push({ company_id: ws.company.id, metric, period, starts_on: startsOn, target: Math.round(n * 100) / 100, updated_at: new Date().toISOString() });
  }
  if (put.length) {
    const { error } = await supabase.from("ops_goals").upsert(put, { onConflict: "company_id,metric,period,starts_on" });
    if (error) return { ok: false, error: needs138(error.message) };
  }
  if (clear.length) {
    const { error } = await supabase.from("ops_goals").delete().eq("company_id", ws.company.id).eq("period", period).eq("starts_on", startsOn).in("metric", clear);
    if (error) return { ok: false, error: needs138(error.message) };
  }
  revalidatePath("/ops/goals");
  revalidatePath("/ops");
  return { ok: true, note: "Goals saved." };
}

/** Use this month's goals for every month left in the year (months that already have goals are left alone). */
export async function copyRestOfYear(month: string): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  if (!/^\d{4}-\d{2}$/.test(month)) return { ok: false, error: "Pick a month." };
  const { data, error } = await supabase.from("ops_goals").select("metric, target").eq("company_id", ws.company.id).eq("period", "month").eq("starts_on", `${month}-01`);
  if (error) return { ok: false, error: needs138(error.message) };
  const rows = (data ?? []) as { metric: string; target: number }[];
  if (!rows.length) return { ok: false, error: "Save this month's goals first." };
  const months: string[] = [];
  for (let m = shiftMonth(month, 1); m.slice(0, 4) === month.slice(0, 4); m = shiftMonth(m, 1)) months.push(m);
  if (!months.length) return { ok: true, note: "This is the last month of the year." };
  const { data: have } = await supabase.from("ops_goals").select("starts_on").eq("company_id", ws.company.id).eq("period", "month").in("starts_on", months.map((m) => `${m}-01`));
  const taken = new Set(((have ?? []) as { starts_on: string }[]).map((h) => h.starts_on));
  const open = months.filter((m) => !taken.has(`${m}-01`));
  if (!open.length) return { ok: true, note: "Every month left this year already has goals." };
  const { error: e2 } = await supabase.from("ops_goals").insert(open.flatMap((m) => rows.map((r) => ({ company_id: ws.company.id, metric: r.metric, period: "month", starts_on: `${m}-01`, target: r.target }))));
  if (e2) return { ok: false, error: needs138(e2.message) };
  revalidatePath("/ops/goals");
  return { ok: true, note: `Copied to ${open.length} month${open.length === 1 ? "" : "s"}.` };
}
