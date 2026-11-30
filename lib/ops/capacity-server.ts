import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { addDays, todayCentral } from "@/lib/ops/schedule";
import type { RateBook } from "@/lib/ops/capacity";

// Real spray rates from the last 8 weeks of work orders (the foam the crews logged, day by day).
// A day only counts for open cell when the crew sprayed only open cell that day (and the same for closed cell),
// so a day split between the two doesn't drag either rate down. By rig (the trip's rig) and by sprayer.

const OC = new Set(["foam_oc"]);
const CC = new Set(["foam_cc", "foam_roof", "foam_other"]);

export async function loadRateBook(supabase: SupabaseClient, companyId: string, weeks = 8): Promise<RateBook> {
  const since = addDays(todayCentral(), -weeks * 7);
  const { data: mats } = await supabase
    .from("ops_wo_materials")
    .select("wo_id, work_date, kind, qty")
    .eq("company_id", companyId)
    .eq("deleted", false)
    .gte("work_date", since)
    .in("kind", [...OC, ...CC])
    .range(0, 9999);
  const rows = (mats ?? []) as { wo_id: string; work_date: string | null; kind: string; qty: number }[];
  const book: RateBook = { rig: {}, crew: {}, weeks };
  if (!rows.length) return book;
  const woIds = [...new Set(rows.map((r) => r.wo_id))];
  const wos = new Map<string, { rig: string | null; sprayer: string | null }>();
  for (let i = 0; i < woIds.length; i += 200) {
    const { data } = await supabase.from("ops_work_orders").select("id, sprayer_crew_id, trip:ops_trips(rig_id)").in("id", woIds.slice(i, i + 200));
    for (const w of (data ?? []) as unknown as { id: string; sprayer_crew_id: string | null; trip: { rig_id: string | null } | null }[]) {
      wos.set(w.id, { rig: w.trip?.rig_id ?? null, sprayer: w.sprayer_crew_id });
    }
  }
  // who|date → sets of each kind
  const byRig = new Map<string, { oc: number; cc: number }>();
  const bySprayer = new Map<string, { oc: number; cc: number }>();
  for (const r of rows) {
    if (!r.work_date) continue;
    const w = wos.get(r.wo_id);
    if (!w) continue;
    const q = Number(r.qty) || 0;
    if (q <= 0) continue;
    const add = (m: Map<string, { oc: number; cc: number }>, who: string | null) => {
      if (!who) return;
      const k = `${who}|${r.work_date}`;
      const v = m.get(k) ?? { oc: 0, cc: 0 };
      if (OC.has(r.kind)) v.oc += q; else v.cc += q;
      m.set(k, v);
    };
    add(byRig, w.rig);
    add(bySprayer, w.sprayer);
  }
  const fold = (m: Map<string, { oc: number; cc: number }>, out: RateBook["rig"]) => {
    for (const [k, v] of m) {
      const who = k.split("|")[0];
      const e = (out[who] ??= {});
      if (v.oc > 0 && v.cc === 0) {
        const a = (e.oc ??= { sets: 0, days: 0 });
        a.sets += v.oc;
        a.days += 1;
      } else if (v.cc > 0 && v.oc === 0) {
        const a = (e.cc ??= { sets: 0, days: 0 });
        a.sets += v.cc;
        a.days += 1;
      }
    }
  };
  fold(byRig, book.rig);
  fold(bySprayer, book.crew);
  return book;
}
