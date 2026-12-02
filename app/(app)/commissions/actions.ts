"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { BATT_RS, DEFAULT_RATES, loadRates } from "@/lib/commissions";

type Res = { ok: true } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const nice = (m: string) => (/commission_|schema cache|does not exist/i.test(m) ? "Commissions need database update 0128 first." : m.replace(/^.*?ERROR:\s*/, ""));

async function admin() {
  const s = await getSession();
  return s?.profile && s.profile.role === "admin" ? { ...s, profile: s.profile } : null;
}
const refresh = () => {
  revalidatePath("/commissions");
  revalidatePath("/commissions/admin");
};

/** One order: the date the customer paid, pay it anyway, no commission, or back to automatic (all empty). */
export async function setCommission(input: { order: string; paidOn: string; force: "" | "earned" | "forfeited"; note: string }): Promise<Res> {
  const s = await admin();
  if (!s) return { ok: false, error: "Only admins change commissions." };
  if (!UUID.test(input.order)) return { ok: false, error: "Order not found." };
  if (input.paidOn && !DATE.test(input.paidOn)) return { ok: false, error: "Pick the date they paid." };
  // "Pay it anyway" with no date counts in this month's statement.
  const paid = input.paidOn || (input.force === "earned" ? new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }) : "");
  const { error } = await s.supabase.rpc("commission_set", {
    p_order: input.order,
    p_paid_on: paid || null,
    p_force: input.force || null,
    p_note: input.note.trim().slice(0, 500) || null,
  });
  if (error) return { ok: false, error: nice(error.message) };
  refresh();
  return { ok: true };
}

/** Add a rep to commissions, change their foam rate per set, or take them off. */
export async function saveCommissionRep(input: { user: string; foam: string; active: boolean }): Promise<Res> {
  const s = await admin();
  if (!s) return { ok: false, error: "Only admins change commissions." };
  if (!UUID.test(input.user)) return { ok: false, error: "Pick the rep." };
  const foam = Number(String(input.foam).replace(/[^\d.]/g, ""));
  if (!Number.isFinite(foam) || foam < 0) return { ok: false, error: "Type the foam rate per set, like 10." };
  const { error } = await s.supabase.rpc("commission_rep_set", { p_user: input.user, p_foam: foam, p_active: input.active });
  if (error) return { ok: false, error: nice(error.message) };
  refresh();
  return { ok: true };
}

/** The rates every rep shares (batts by R-value, blow-in per bag, everything else as a percent) and the start dates. */
export async function saveCommissionRates(input: Record<string, string>): Promise<Res> {
  const s = await admin();
  if (!s) return { ok: false, error: "Only admins change commissions." };
  const cur = await loadRates(s.supabase);
  const n = (v: string | undefined, fallback: number, max: number) => {
    const x = Number(String(v ?? "").replace(/[^\d.]/g, ""));
    return v !== undefined && String(v).trim() !== "" && Number.isFinite(x) && x >= 0 && x <= max ? x : fallback;
  };
  const d = (v: string | undefined, fallback: string) => (v && DATE.test(v) ? v : fallback);
  const batt_psf: Record<string, number> = {};
  for (const r of BATT_RS) batt_psf[r] = n(input[`r${r}`], cur.batt_psf[r] ?? DEFAULT_RATES.batt_psf[r] ?? 0, 1);
  const value = {
    start: d(input.start, cur.start),
    blowin_start: d(input.blowin_start, cur.blowin_start),
    blowin_per_bag: n(input.blowin_per_bag, cur.blowin_per_bag, 100),
    other_pct: n(input.other_pct, cur.other_pct, 50),
    late_days: Math.round(n(input.late_days, cur.late_days, 365)),
    warn_days: Math.round(n(input.warn_days, cur.warn_days, 365)),
    batt_psf,
  };
  const { error } = await s.supabase
    .from("app_settings")
    .upsert({ key: "commission_rates", value, updated_at: new Date().toISOString(), updated_by_name: s.profile.full_name ?? s.profile.email });
  if (error) return { ok: false, error: error.message };
  refresh();
  return { ok: true };
}
