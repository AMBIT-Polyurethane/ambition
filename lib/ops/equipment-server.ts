import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MAINT_PRESETS, type EquipKind, type Equipment } from "@/lib/ops/equipment";
import type { LibEntry } from "@/lib/ops/equipment-library";
import type { Machine } from "@/lib/ops/machines";

// The machines picked in rig setup show up on the equipment screen by themselves, on that rig, with their usual
// maintenance (0138). Ones already there are left alone. Quiet before database update 0138.
export async function syncRigMachines(supabase: SupabaseClient, companyId: string, rigId: string, rigName: string, machines: Machine[]) {
  try {
    const { data: have, error } = await supabase.from("ops_equipment").select("kind, make, model").eq("company_id", companyId).eq("on_rig_id", rigId);
    if (error) return;
    const key = (k: string, a: string | null, b: string | null) => `${k}|${(a ?? "").trim().toLowerCase()}|${(b ?? "").trim().toLowerCase()}`;
    const seen = new Set(((have ?? []) as { kind: string; make: string | null; model: string | null }[]).map((h) => key(h.kind, h.make, h.model)));
    for (const m of machines) {
      const kind: EquipKind = m.kind === "proportioner" ? "proportioner" : m.kind === "blower" ? "blower" : "other";
      const make = m.brand.trim() || null;
      const model = m.model.trim() || null;
      if (!make && !model) continue;
      const k = key(kind, make, model);
      if (seen.has(k)) continue;
      seen.add(k);
      const { data: row } = await supabase
        .from("ops_equipment")
        .insert({ company_id: companyId, kind, name: `${rigName} ${model ?? make}`.slice(0, 80), make, model, on_rig_id: rigId, sort: 50 })
        .select("id")
        .single<{ id: string }>();
      const presets = MAINT_PRESETS[kind] ?? [];
      if (row && presets.length) await supabase.from("ops_maint_tasks").insert(presets.map((p, i) => ({ ...p, company_id: companyId, equipment_id: row.id, sort: i })));
    }
  } catch {
    /* equipment is a nice-to-have here; the rig itself is saved */
  }
}

/** What's on each rig, and the contractor's own library additions (for the rig pages). Null before 0138. */
export async function loadRigEquipment(supabase: SupabaseClient, companyId: string) {
  const [eq, own] = await Promise.all([
    supabase.from("ops_equipment").select("id, kind, name, rig_id, on_rig_id, make, model, serial, year, hours, miles, status, notes").eq("company_id", companyId).neq("status", "retired").order("sort").order("name"),
    supabase.from("ops_equipment_catalog").select("kind, make, series, model, spec, company_id").or(`company_id.is.null,company_id.eq.${companyId}`).limit(2000),
  ]);
  if (eq.error) return null;
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const equipment = ((eq.data ?? []) as Equipment[]).map((e) => ({ ...e, hours: n(e.hours), miles: n(e.miles) }));
  const custom: LibEntry[] = ((own.data ?? []) as (Omit<LibEntry, "own"> & { company_id: string | null })[]).map(({ company_id, ...x }) => ({ ...x, own: !!company_id }));
  return { equipment, custom };
}
