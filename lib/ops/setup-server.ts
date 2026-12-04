import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanMachines } from "@/lib/ops/machines";
import { cleanPay } from "@/lib/ops/pay";
import type { SavedRig } from "@/components/ops/setup/rig-setup";
import type { SavedInstaller } from "@/components/ops/setup/installer-setup";

// What the setup screens (0134) load: rigs with their machines, installers with their pay, and what's done.

const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

export async function loadSetup(supabase: SupabaseClient, companyId: string, settings: unknown) {
  const [{ data: rigRows, error: rErr }, { data: crewRows }, { data: payRows }, { data: invRows }] = await Promise.all([
    supabase.from("ops_rigs").select("*").eq("company_id", companyId).eq("active", true).order("sort").order("created_at"),
    supabase.from("ops_crew").select("*").eq("company_id", companyId).eq("active", true).order("created_at"),
    supabase.from("ops_crew_pay").select("*").eq("company_id", companyId),
    supabase.from("invites").select("email").eq("company_id", companyId).is("accepted_at", null).is("cancelled_at", null).limit(500),
  ]);
  const rigs: SavedRig[] = ((rigRows ?? []) as Record<string, unknown>[]).map((r) => ({
    id: String(r.id),
    name: String(r.name ?? "Rig"),
    truck_number: (r.truck_number as string | null) ?? null,
    rig_type: String(r.rig_type ?? "foam"),
    body: (r.body as string | null) ?? null,
    body_note: (r.body_note as string | null) ?? null,
    machines: cleanMachines(r.machines),
    oc_sets_day: Number(r.oc_sets_day ?? 1),
    cc_sets_day: Number(r.cc_sets_day ?? 2),
    bags_day: n(r.bags_day),
    sqft_day: Number(r.sqft_day ?? 0),
    notes: (r.notes as string | null) ?? null,
  }));
  const pay = new Map(((payRows ?? []) as Record<string, unknown>[]).map((p) => [String(p.crew_id), cleanPay(p)]));
  const invited = new Set(((invRows ?? []) as { email: string | null }[]).map((x) => (x.email ?? "").toLowerCase()).filter(Boolean));
  const installers: SavedInstaller[] = ((crewRows ?? []) as Record<string, unknown>[]).map((c) => ({
    id: String(c.id),
    name: String(c.name ?? ""),
    email: (c.email as string | null) ?? null,
    phone: (c.phone as string | null) ?? null,
    title: (c.title as string | null) ?? null,
    profile_id: (c.profile_id as string | null) ?? null,
    invited: !!c.email && invited.has(String(c.email).toLowerCase()),
    oc_sets_day: n(c.oc_sets_day),
    cc_sets_day: n(c.cc_sets_day),
    bags_day: n(c.bags_day),
    batt_sqft_day: n(c.batt_sqft_day),
    pay: pay.get(String(c.id)) ?? null,
  }));
  const s = (settings ?? {}) as { bid_yields?: { oc?: number; cc?: number }; setup_yields_at?: string; cost_hub_at?: string };
  return {
    rigs,
    installers,
    yields: { oc: Number(s.bid_yields?.oc ?? 16500), cc: Number(s.bid_yields?.cc ?? 3700) },
    done: { rigs: rigs.length > 0, installers: installers.length > 0, yields: !!s.setup_yields_at, cost: !!s.cost_hub_at },
    needsUpdate: !!rErr || (rigRows?.length ? !("truck_number" in (rigRows[0] as object)) : false),
  };
}
