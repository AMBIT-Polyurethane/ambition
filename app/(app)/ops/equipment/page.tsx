import Link from "next/link";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { TopBar } from "@/components/ui";
import { EquipmentBoard } from "@/components/ops/equipment/board";
import type { Equipment, MaintLog, MaintTask } from "@/lib/ops/equipment";
import type { LibEntry } from "@/lib/ops/equipment-library";

export const metadata = { title: "Equipment" };
export const dynamic = "force-dynamic";

// Every rig (they show up by themselves), plus the removal vacs, generators, compressors, forklifts and the rest,
// with what each one needs and when.
export default async function EquipmentPage() {
  const { supabase, ws } = await requireOps(opsCan.dispatch);
  const co = ws.company.id;
  const [eq, tasks, log, rigs, own] = await Promise.all([
    supabase.from("ops_equipment").select("id, kind, name, rig_id, on_rig_id, make, model, serial, year, hours, miles, status, notes").eq("company_id", co).order("sort").order("name"),
    supabase.from("ops_maint_tasks").select("id, equipment_id, name, every_days, every_hours, every_miles, last_on, last_hours, last_miles, notes, active").eq("company_id", co).eq("active", true).order("sort"),
    supabase.from("ops_maint_log").select("id, equipment_id, task_id, what, done_on, hours, miles, cost, notes, by_name").eq("company_id", co).order("done_on", { ascending: false }).order("created_at", { ascending: false }).limit(300),
    supabase.from("ops_rigs").select("id, name").eq("company_id", co).eq("active", true).order("sort"),
    supabase.from("ops_equipment_catalog").select("kind, make, series, model, spec, company_id").or(`company_id.is.null,company_id.eq.${co}`).limit(2000),
  ]);
  const custom = ((own.data ?? []) as (Omit<LibEntry, "own"> & { company_id: string | null })[]).map(({ company_id, ...x }) => ({ ...x, own: !!company_id }));
  const missing = eq.error && /ops_equipment|relation|schema cache/i.test(eq.error.message);
  const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  const equipment = ((eq.data ?? []) as Equipment[]).map((e) => ({ ...e, hours: n(e.hours), miles: n(e.miles) }));
  const maint = ((tasks.data ?? []) as MaintTask[]).map((t) => ({ ...t, every_hours: n(t.every_hours), every_miles: n(t.every_miles), last_hours: n(t.last_hours), last_miles: n(t.last_miles) }));
  const logs = ((log.data ?? []) as MaintLog[]).map((l) => ({ ...l, hours: n(l.hours), miles: n(l.miles), cost: n(l.cost) }));
  return (
    <main className="shell">
      <TopBar title="Equipment" back="/ops" right={<Link href="/ops/schedule/rigs" className="btn sm dark">Rigs and crews</Link>} />
      {missing ? (
        <div className="alert err" role="alert"><span>Equipment needs database update 0138. Run it in Supabase, then refresh.</span></div>
      ) : (
        <EquipmentBoard equipment={equipment} tasks={maint} log={logs} rigs={(rigs.data ?? []) as { id: string; name: string }[]} custom={custom} />
      )}
    </main>
  );
}
