import "server-only";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getSession, requireActive } from "@/lib/session";
import type { ProjectRow } from "@/lib/proserv/api";

// The Pro Services desk (0168): Jeremiah's own dashboard in AMBIT-OPS. Only the people on
// proserv_desk_users see it (Jeremiah to start), not every admin.

export async function isDesk(supabase: SupabaseClient): Promise<boolean> {
  const { data, error } = await supabase.rpc("proserv_desk");
  return !error && data === true;
}

/** The desk's pages and actions: anyone else goes back to AMBIT-OPS. */
export async function requireDesk() {
  const s = await requireActive();
  if (s.profile.role !== "admin" || !(await isDesk(s.supabase))) redirect("/ops");
  return s;
}

/** For server actions: null when this person isn't on the desk. */
export async function deskOrNull() {
  const s = await getSession();
  if (!s?.profile || s.profile.status !== "active" || s.profile.role !== "admin") return null;
  return (await isDesk(s.supabase)) ? { ...s, profile: s.profile } : null;
}

export const OPEN_STATUSES = ["submitted", "needs_info", "in_design", "review"];

export type JobRow = {
  id: string; kind: string; company_id: string; name: string; end_customer: string | null; address: string | null; due_date: string | null;
  notes: string | null; status: "open" | "sent" | "cancelled"; takeoff_id: string | null; sent_takeoff_id: string | null; sent_at: string | null;
  sent_by_name: string | null; sends: number; price: number | null; billed_at: string | null; created_by_name: string | null; created_at: string; updated_at: string;
};

export type CostRow = { project_id: string; cost: number | null; cost_detail: { offer: string; cost: number | null }[]; paid_at: string | null; paid_by_name: string | null; paid_note: string | null };

/** A project's cost to AMBIT: what it was ordered at, else today's cost for each service (an estimate). */
export function costOf(p: Pick<ProjectRow, "offers">, saved: CostRow | undefined, costs: Map<string, number | null>): { cost: number | null; estimate: boolean } {
  if (saved && saved.cost !== null) return { cost: Number(saved.cost), estimate: false };
  const each = p.offers.map((k) => costs.get(k) ?? null);
  if (!each.length || each.some((c) => c === null)) return { cost: null, estimate: true };
  return { cost: each.reduce<number>((a, c) => a + (c ?? 0), 0), estimate: true };
}

/** AMBIT's cost for each service picked, when the order goes in (kept for "owed to the partner"). */
export async function snapshotCost(db: SupabaseClient, projectId: string, offers: string[]) {
  const { data, error } = await db.from("proserv_costs").select("offer, cost").in("offer", offers);
  if (error) return; // before 0168: nothing to keep yet
  const detail = offers.map((k) => {
    const c = ((data ?? []) as { offer: string; cost: number | null }[]).find((x) => x.offer === k);
    return { offer: k, cost: c?.cost === null || c?.cost === undefined ? null : Number(c.cost) };
  });
  const cost = detail.every((d) => d.cost !== null) ? detail.reduce((a, d) => a + (d.cost ?? 0), 0) : null;
  await db.from("proserv_project_costs").upsert({ project_id: projectId, cost, cost_detail: detail, updated_at: new Date().toISOString() }, { onConflict: "project_id", ignoreDuplicates: false });
}

/** Month key in Central time (AMBIT's books), like 2026-12. */
export const monthOf = (iso: string) => new Date(iso).toLocaleDateString("en-CA", { timeZone: "America/Chicago" }).slice(0, 7);
export const monthName = (key: string) => new Date(`${key}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
