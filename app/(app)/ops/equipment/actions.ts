"use server";

import { revalidatePath } from "next/cache";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { EQUIP_KINDS, MAINT_PRESETS, type EquipKind } from "@/lib/ops/equipment";

// AMBIT-OPS equipment and maintenance (0138). The owner, office and dispatcher keep the list; anyone on the team
// can log maintenance.

type Res = { ok: true; id?: string; note?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const t = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const num = (v: unknown, lo: number, hi: number): number | null => {
  const s = String(v ?? "").replace(/[$,\s]/g, "");
  if (!s) return null;
  const x = Number(s);
  return Number.isFinite(x) && x >= lo && x <= hi ? x : NaN;
};
const bad = (x: number | null) => x !== null && Number.isNaN(x);
const needs138 = (m: string) => (/ops_equipment|ops_maint|relation/i.test(m) ? "Equipment needs database update 0138 first." : m);
const done = () => {
  revalidatePath("/ops/equipment");
  revalidatePath("/ops/schedule/rigs");
  revalidatePath("/ops/setup/rigs");
};

export type EquipInput = { id?: string | null; kind: string; name: string; make: string; model: string; serial: string; year: string; hours: string; miles: string; on_rig_id: string | null; status: string; notes: string; save_to_list?: boolean };

/** A make and model they typed, kept on their own list for next time (0138). */
async function keepOnList(supabase: Awaited<ReturnType<typeof requireOps>>["supabase"], companyId: string, by: string, kind: string, make: string | null, model: string | null) {
  if (!make) return;
  await supabase.from("ops_equipment_catalog").insert({ company_id: companyId, kind, make, model, created_by: by }).then(() => null, () => null);
}

export async function saveEquipment(input: EquipInput): Promise<Res> {
  const { supabase, ws, profile } = await requireOps(opsCan.dispatch);
  const name = t(input.name, 80);
  if (!name) return { ok: false, error: "Name it (for example Removal vac 1 or Generator on Truck 2)." };
  const kind = (EQUIP_KINDS.some((k) => k.key === input.kind) ? input.kind : "other") as EquipKind;
  const year = num(input.year, 1950, 2100);
  const hours = num(input.hours, 0, 1000000);
  const miles = num(input.miles, 0, 10000000);
  if ([year, hours, miles].some(bad)) return { ok: false, error: "Check the year, hours and miles." };
  const row = {
    name,
    make: t(input.make, 60) || null,
    model: t(input.model, 60) || null,
    serial: t(input.serial, 60) || null,
    year,
    hours,
    miles,
    on_rig_id: input.on_rig_id && UUID.test(input.on_rig_id) ? input.on_rig_id : null,
    status: ["active", "down", "retired"].includes(input.status) ? input.status : "active",
    notes: t(input.notes, 500) || null,
    updated_at: new Date().toISOString(),
  };
  if (input.save_to_list) await keepOnList(supabase, ws.company.id, profile.id, kind, row.make, row.model);
  if (input.id && UUID.test(input.id)) {
    const { error } = await supabase.from("ops_equipment").update(row).eq("id", input.id);
    if (error) return { ok: false, error: needs138(error.message) };
    done();
    return { ok: true, id: input.id };
  }
  if (kind === "rig") return { ok: false, error: "Rigs come from Schedule › Rigs (add the rig there and it shows up here)." };
  const { data, error } = await supabase.from("ops_equipment").insert({ ...row, kind, company_id: ws.company.id, sort: 100 }).select("id").single<{ id: string }>();
  if (error || !data) return { ok: false, error: needs138(error?.message ?? "That didn't save.") };
  // The usual maintenance for this kind, to start from.
  const presets = MAINT_PRESETS[kind] ?? [];
  if (presets.length) await supabase.from("ops_maint_tasks").insert(presets.map((p, i) => ({ ...p, company_id: ws.company.id, equipment_id: data.id, sort: i })));
  done();
  return { ok: true, id: data.id, note: presets.length ? `Added, with ${presets.length} usual maintenance items to start from.` : "Added." };
}

/** The usual maintenance for a piece of equipment (rigs start empty until you ask). Only adds what's missing. */
export async function addUsualMaintenance(equipmentId: string): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.dispatch);
  if (!UUID.test(equipmentId)) return { ok: false, error: "Not found." };
  const [{ data: e }, { data: have }] = await Promise.all([
    supabase.from("ops_equipment").select("kind").eq("id", equipmentId).maybeSingle<{ kind: EquipKind }>(),
    supabase.from("ops_maint_tasks").select("name").eq("equipment_id", equipmentId),
  ]);
  if (!e) return { ok: false, error: "Not found." };
  const names = new Set(((have ?? []) as { name: string }[]).map((x) => x.name.toLowerCase()));
  const add = (MAINT_PRESETS[e.kind] ?? []).filter((p) => !names.has(p.name.toLowerCase()));
  if (!add.length) return { ok: true, note: "The usual items are already here." };
  const { error } = await supabase.from("ops_maint_tasks").insert(add.map((p, i) => ({ ...p, company_id: ws.company.id, equipment_id: equipmentId, sort: 50 + i })));
  if (error) return { ok: false, error: needs138(error.message) };
  done();
  return { ok: true, note: `Added ${add.length}.` };
}

export type TaskInput = { id?: string | null; equipment_id: string; name: string; every_days: string; every_hours: string; every_miles: string; last_on: string; last_hours: string; last_miles: string };

export async function saveTask(input: TaskInput): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.dispatch);
  if (!UUID.test(input.equipment_id)) return { ok: false, error: "Not found." };
  const name = t(input.name, 80);
  if (!name) return { ok: false, error: "What needs doing (for example Oil change)?" };
  const d = num(input.every_days, 1, 3650);
  const h = num(input.every_hours, 1, 100000);
  const m = num(input.every_miles, 1, 1000000);
  const lh = num(input.last_hours, 0, 1000000);
  const lm = num(input.last_miles, 0, 10000000);
  if ([d, h, m, lh, lm].some(bad)) return { ok: false, error: "Check the numbers." };
  const lastOn = /^\d{4}-\d{2}-\d{2}$/.test(input.last_on) ? input.last_on : null;
  const row = { name, every_days: d, every_hours: h, every_miles: m, last_on: lastOn, last_hours: lh, last_miles: lm };
  if (input.id && UUID.test(input.id)) {
    const { error } = await supabase.from("ops_maint_tasks").update(row).eq("id", input.id);
    if (error) return { ok: false, error: needs138(error.message) };
  } else {
    const { error } = await supabase.from("ops_maint_tasks").insert({ ...row, company_id: ws.company.id, equipment_id: input.equipment_id, sort: 100 });
    if (error) return { ok: false, error: needs138(error.message) };
  }
  done();
  return { ok: true };
}

export async function removeTask(id: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.dispatch);
  if (!UUID.test(id)) return { ok: false, error: "Not found." };
  const { error } = await supabase.from("ops_maint_tasks").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true };
}

export type LogInput = { equipment_id: string; task_id: string | null; what: string; done_on: string; hours: string; miles: string; cost: string; notes: string };

/** It was done: the log, and the task's "last done" and the machine's hours and miles move forward. */
export async function logMaintenance(input: LogInput): Promise<Res> {
  const { supabase, ws, profile } = await requireOps();
  if (!UUID.test(input.equipment_id)) return { ok: false, error: "Not found." };
  const hours = num(input.hours, 0, 1000000);
  const miles = num(input.miles, 0, 10000000);
  const cost = num(input.cost, 0, 1000000);
  if ([hours, miles, cost].some(bad)) return { ok: false, error: "Check the hours, miles and cost." };
  const what = t(input.what, 120);
  if (!what) return { ok: false, error: "What was done?" };
  const { error } = await supabase.from("ops_maint_log").insert({
    company_id: ws.company.id,
    equipment_id: input.equipment_id,
    task_id: input.task_id && UUID.test(input.task_id) ? input.task_id : null,
    what,
    done_on: /^\d{4}-\d{2}-\d{2}$/.test(input.done_on) ? input.done_on : new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" }),
    hours,
    miles,
    cost,
    notes: t(input.notes, 500) || null,
    by_name: profile.full_name || profile.email,
  });
  if (error) return { ok: false, error: needs138(error.message) };
  done();
  return { ok: true, note: "Logged." };
}
