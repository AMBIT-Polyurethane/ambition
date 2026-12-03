import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { jobCost, type CArea, type CExtra, type CJob, type CLine, type CMaterial, type CProduct, type CTime, type CWorkOrder, type CostSettings, type JobCost } from "@/lib/ops/costing";

// Loads what job costing needs (0132): one job, or every job in the workspace, and works out the numbers.

type Q = { range: (a: number, b: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> };

/** Every row, 1,000 at a time (the API returns at most 1,000 per request). */
async function every<T>(make: () => Q): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    const { data, error } = await make().range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}

function chunks<T>(xs: T[], size = 100): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}

const JOB = "id, number, title, status, sold_total, quote_id, costed_at, costed_by_name, cost_note, created_at, customer:ops_customers(name), quote:ops_quotes(totals, signed_option_id, signed_addons)";
const LINE = "id, job_id, quote_line_id, product_id, kind, name, measure, sqft, lf, height_ft, depth_in, r_value, framing, hours, units, unit, bf, price";

type JobRow = {
  id: string; number: number; title: string | null; status: string; sold_total: number | null; quote_id: string | null;
  costed_at: string | null; costed_by_name: string | null; cost_note: string | null; created_at: string;
  customer: { name: string } | null; quote: { totals: unknown; signed_option_id: string | null; signed_addons: string[] | null } | null;
};

export async function loadJobCosts(supabase: SupabaseClient, companyId: string, settings: CostSettings, jobId?: string): Promise<JobCost[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const byJob = (q: any): Q => (jobId ? q.eq("job_id", jobId) : q);
  const jobs = await every<JobRow>(() => {
    let q = supabase.from("ops_jobs").select(JOB).eq("company_id", companyId).neq("status", "cancelled").order("created_at", { ascending: false });
    if (jobId) q = q.eq("id", jobId);
    return q as unknown as Q;
  });
  if (!jobs.length) return [];
  const [lines, wos, products, extras] = await Promise.all([
    every<Record<string, unknown>>(() => byJob(supabase.from("ops_job_lines").select(LINE).eq("company_id", companyId))),
    every<CWorkOrder>(() => byJob(supabase.from("ops_work_orders").select("id, job_id, status, finished_at").eq("company_id", companyId))),
    every<CProduct>(() => supabase.from("ops_products").select("id, kind, name, unit, cost, yield_bf, labor_key, r_value").eq("company_id", companyId) as unknown as Q),
    every<CExtra>(() => byJob(supabase.from("ops_job_costs").select("id, job_id, kind, description, amount, spent_on, created_by_name").eq("company_id", companyId).order("created_at"))).catch(() => [] as CExtra[]),
  ]);
  const woIds = wos.map((w) => w.id);
  const inWo = async <T,>(table: string, cols: string, extra?: (q: { eq: (k: string, v: boolean) => unknown }) => unknown): Promise<T[]> => {
    if (!woIds.length) return [];
    if (!jobId) {
      return every<T>(() => {
        const q = supabase.from(table).select(cols).eq("company_id", companyId).eq("deleted", false);
        return (extra ? extra(q as never) : q) as unknown as Q;
      });
    }
    const out: T[] = [];
    for (const ids of chunks(woIds)) {
      const { data } = await supabase.from(table).select(cols).in("wo_id", ids).eq("deleted", false);
      out.push(...((data ?? []) as T[]));
    }
    return out;
  };
  const [mats, areas, timeRows, crewRows] = await Promise.all([
    inWo<CMaterial>("ops_wo_materials", "wo_id, ops_product_id, kind, name, unit, qty, unit_cost"),
    inWo<CArea>("ops_wo_areas", "wo_id, job_line_id, kind, ops_product_id, sqft, bf"),
    inWo<Omit<CTime, "crew_name">>("ops_wo_time", "wo_id, crew_id, kind, started_at, ended_at"),
    supabase.from("ops_crew").select("id, name").eq("company_id", companyId),
  ]);
  // The bid cost of each line, from the quote line it came from.
  const qlIds = [...new Set(lines.map((l) => l.quote_line_id as string | null).filter(Boolean))] as string[];
  const ql = new Map<string, { cost_material: number; cost_labor: number }>();
  for (const ids of chunks(qlIds)) {
    const { data } = await supabase.from("ops_quote_lines").select("id, cost_material, cost_labor").in("id", ids);
    for (const r of (data ?? []) as { id: string; cost_material: number; cost_labor: number }[]) ql.set(r.id, r);
  }
  const crewName = new Map(((crewRows.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const time: CTime[] = timeRows.map((t) => ({ ...t, crew_name: crewName.get(t.crew_id) ?? "Crew" }));
  const prodMap = new Map(products.map((p) => [p.id, { ...p, cost: p.cost === null ? null : Number(p.cost), yield_bf: p.yield_bf === null ? null : Number(p.yield_bf) }]));
  const num = (x: unknown) => (x === null || x === undefined ? null : Number(x));
  const cl: CLine[] = lines.map((l) => {
    const q = l.quote_line_id ? ql.get(l.quote_line_id as string) : undefined;
    return {
      id: l.id as string, job_id: l.job_id as string, product_id: (l.product_id as string) ?? null, kind: String(l.kind), name: String(l.name),
      measure: (l.measure as string) ?? null, sqft: num(l.sqft), lf: num(l.lf), height_ft: num(l.height_ft), depth_in: num(l.depth_in), r_value: num(l.r_value),
      framing: (l.framing as string) ?? null, hours: num(l.hours), units: num(l.units), unit: (l.unit as string) ?? null, bf: num(l.bf), price: Number(l.price ?? 0),
      est_material: q ? Number(q.cost_material) : null, est_labor: q ? Number(q.cost_labor) : null,
    };
  });
  const woByJob = new Map<string, CWorkOrder[]>();
  for (const w of wos) woByJob.set(w.job_id, [...(woByJob.get(w.job_id) ?? []), w]);
  const linesByJob = new Map<string, CLine[]>();
  for (const l of cl) linesByJob.set(l.job_id, [...(linesByJob.get(l.job_id) ?? []), l]);
  const extraNum = extras.map((x) => ({ ...x, amount: Number(x.amount) }));
  const matNum = mats.map((m) => ({ ...m, qty: Number(m.qty), unit_cost: m.unit_cost === null ? null : Number(m.unit_cost) }));
  const areaNum = areas.map((a) => ({ ...a, sqft: num(a.sqft), bf: num(a.bf) }));
  const now = Date.now();
  return jobs.map((j) => {
    const job: CJob = {
      id: j.id, number: j.number, title: j.title, status: j.status, sold_total: num(j.sold_total), customer: j.customer?.name ?? "Customer",
      costed_at: j.costed_at, costed_by_name: j.costed_by_name, cost_note: j.cost_note, quote: j.quote,
    };
    return jobCost(
      { job, lines: linesByJob.get(j.id) ?? [], products: prodMap, wos: woByJob.get(j.id) ?? [], materials: matNum, areas: areaNum, time, extras: extraNum, settings },
      now,
    );
  });
}
