// AMBIT-OPS job costing (0132): what a job really cost against what it sold for and what was bid.
//
//   Sold      the signed quote's total less sales tax (or the job's sold total when there's no quote)
//   Bid cost  the quote's cost (materials + labor with the burden, direct margin: no overhead)
//   Actual    materials the crews logged on the work orders, at the cost on the day they were logged
//           + labor at the rates in Settings applied to what was really done: sets used (per set), sq ft and
//             board feet the crews logged (per sq ft / per bd ft), time-clock hours (hourly), plus the burden
//           + other costs the office added (rental, disposal, permits, fuel, subs…)
//   Yield     board feet sprayed per set used, against the product's target
//
// Pure functions: the pages load the rows (lib/ops/costing-server.ts) and this works out the numbers.

import { laborKeyFor, laborOf } from "@/lib/ops/quote-calc";
import { YIELD_DEFAULTS, type LaborRate } from "@/lib/ops/defaults";

export type CostStatus = "not_started" | "in_progress" | "ready" | "costed";
export const COST_STATUS: Record<CostStatus, { label: string; pill: string }> = {
  not_started: { label: "Not started", pill: "grey" },
  in_progress: { label: "In progress", pill: "warn" },
  ready: { label: "Ready to review", pill: "" },
  costed: { label: "Costed", pill: "ok" },
};

export const EXTRA_KINDS: { key: string; label: string }[] = [
  { key: "equipment", label: "Equipment rental" },
  { key: "subcontractor", label: "Subcontractor" },
  { key: "material", label: "Extra material" },
  { key: "labor", label: "Extra labor" },
  { key: "fuel", label: "Fuel and travel" },
  { key: "disposal", label: "Disposal" },
  { key: "permit", label: "Permit or fee" },
  { key: "other", label: "Other" },
];
/** Margin colour: at or over the target is good, under the floor is bad. */
export const marginTone = (m: number | null, target: number, floor: number) => (m === null ? "" : m >= target ? "ok" : m >= floor ? "warn" : "bad");
/** "+2.1 pts" / "−3.0 pts" */
export const pts = (d: number) => `${d >= 0 ? "+" : "−"}${Math.abs(d).toFixed(1)} pts`;

export const extraLabel = (k: string) => EXTRA_KINDS.find((x) => x.key === k)?.label ?? "Other";

export type CProduct = { id: string; kind: string; name: string; unit: string; cost: number | null; yield_bf: number | null; labor_key: string | null; r_value: number | null };
export type CLine = {
  id: string;
  job_id: string;
  product_id: string | null;
  kind: string;
  name: string;
  measure: string | null;
  sqft: number | null;
  lf: number | null;
  height_ft: number | null;
  depth_in: number | null;
  r_value: number | null;
  framing: string | null;
  hours: number | null;
  units: number | null;
  unit: string | null;
  bf: number | null;
  price: number;
  /** From the quote line it came from. */
  est_material: number | null;
  est_labor: number | null;
};
export type CWorkOrder = { id: string; job_id: string; status: string; finished_at: string | null };
export type CMaterial = { wo_id: string; ops_product_id: string | null; kind: string; name: string; unit: string; qty: number; unit_cost: number | null };
export type CArea = { wo_id: string; job_line_id: string | null; kind: string | null; ops_product_id: string | null; sqft: number | null; bf: number | null };
export type CTime = { wo_id: string; crew_id: string; crew_name: string; kind: string; started_at: string; ended_at: string | null };
export type CExtra = { id: string; job_id: string; kind: string; description: string; amount: number; spent_on: string | null; created_by_name: string | null };
export type CJob = {
  id: string;
  number: number;
  title: string | null;
  status: string;
  sold_total: number | null;
  customer: string;
  costed_at: string | null;
  costed_by_name: string | null;
  cost_note: string | null;
  quote: { totals: unknown; signed_option_id: string | null; signed_addons: string[] | null } | null;
};
export type CostSettings = { labor: LaborRate[]; burden_pct: number | null };

export type CostInput = {
  job: CJob;
  lines: CLine[];
  products: Map<string, CProduct>;
  wos: CWorkOrder[];
  materials: CMaterial[];
  areas: CArea[];
  time: CTime[];
  extras: CExtra[];
  settings: CostSettings;
};

export type MaterialRow = { key: string; name: string; unit: string; used: number; est: number | null; unitCost: number | null; cost: number; noCost: boolean };
export type LaborRow = { key: string; name: string; method: string; basis: string; amount: number; est: number; fromEstimate: boolean };
export type YieldRow = { kind: string; name: string; sets: number; bf: number | null; target: number; yieldBf: number | null; pct: number | null; estSets: number; extraSets: number; extraCost: number };
export type CrewRow = { crew_id: string; name: string; site: number; drive: number };

export type JobCost = {
  job: CJob;
  status: CostStatus;
  finishedOn: string | null;
  revenue: number;
  bidCost: number | null;
  bidMaterial: number;
  bidLabor: number;
  materials: MaterialRow[];
  materialCost: number;
  labor: LaborRow[];
  laborCost: number;
  burdenPct: number;
  extras: CExtra[];
  extraCost: number;
  cost: number;
  gp: number;
  margin: number | null;
  bidMargin: number | null;
  /** Actual cost minus bid cost (positive = over). */
  variance: number | null;
  yields: YieldRow[];
  crew: CrewRow[];
  crewHours: number;
  estHours: number;
  openClock: number;
  warnings: string[];
};

const n = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? x : Number(x) || 0);
const r2 = (x: number) => Math.round(x * 100) / 100;
const isFoam = (k: string | null | undefined) => !!k && k.startsWith("foam");
const FOAM_NAME: Record<string, string> = { foam_oc: "Open cell", foam_cc: "Closed cell", foam_roof: "Roofing foam" };
const lineArea = (l: CLine) => (l.measure === "lf" ? n(l.lf) * n(l.height_ft) : n(l.sqft));
/** An open punch (nobody clocked out) counts up to now, but never more than OPEN_CAP_HOURS. */
export const OPEN_CAP_HOURS = 12;
const hoursOf = (t: CTime, now: number) => {
  const h = Math.max(0, ((t.ended_at ? Date.parse(t.ended_at) : now) - Date.parse(t.started_at)) / 3_600_000);
  return t.ended_at ? h : Math.min(h, OPEN_CAP_HOURS);
};

/** Sold (pre-tax) and bid cost from the signed quote's saved totals. */
function fromQuote(job: CJob): { revenue: number; cost: number } | null {
  const q = job.quote;
  if (!q || !q.signed_option_id) return null;
  const t = (q.totals ?? {}) as { options?: Record<string, { total?: number; tax?: number; cost?: number }>; addons?: Record<string, { total?: number; tax?: number; cost?: number }> };
  const opt = t.options?.[q.signed_option_id];
  if (!opt) return null;
  const parts = [opt, ...(q.signed_addons ?? []).map((a) => t.addons?.[a]).filter(Boolean)] as { total?: number; tax?: number; cost?: number }[];
  return { revenue: parts.reduce((s, p) => s + n(p.total) - n(p.tax), 0), cost: parts.reduce((s, p) => s + n(p.cost), 0) };
}

export function jobCost(i: CostInput, now = Date.now()): JobCost {
  const { job, lines, products, settings } = i;
  const warnings: string[] = [];
  const woIds = new Set(i.wos.map((w) => w.id));
  const mats = i.materials.filter((m) => woIds.has(m.wo_id));
  const areas = i.areas.filter((a) => woIds.has(a.wo_id));
  const time = i.time.filter((t) => woIds.has(t.wo_id));

  // ---- status
  const done = i.wos.filter((w) => w.status === "done" || w.status === "reviewed");
  const status: CostStatus = job.costed_at ? "costed" : i.wos.length && done.length === i.wos.length ? "ready" : i.wos.length ? "in_progress" : "not_started";
  const fin = done.map((w) => w.finished_at).filter(Boolean).sort() as string[];
  const finishedOn = status === "ready" || status === "costed" ? (fin.length ? fin[fin.length - 1].slice(0, 10) : null) : null;

  // ---- sold and bid
  const q = fromQuote(job);
  const revenue = r2(q ? q.revenue : n(job.sold_total));
  const bidMaterial = r2(lines.reduce((s, l) => s + n(l.est_material), 0));
  const bidLabor = r2(lines.reduce((s, l) => s + n(l.est_labor), 0));
  const bidCost = q && q.cost > 0 ? r2(q.cost) : bidMaterial + bidLabor > 0 ? r2(bidMaterial + bidLabor) : null;

  // ---- materials (grouped by product), against what the job lines planned
  const mrows = new Map<string, MaterialRow>();
  for (const m of mats) {
    const key = m.ops_product_id ?? `name:${m.name}`;
    const p = m.ops_product_id ? products.get(m.ops_product_id) : undefined;
    const uc = m.unit_cost ?? p?.cost ?? null;
    const r = mrows.get(key) ?? { key, name: p?.name ?? m.name, unit: m.unit, used: 0, est: null, unitCost: null, cost: 0, noCost: false };
    r.used += n(m.qty);
    r.cost += uc === null ? 0 : n(m.qty) * uc;
    if (uc === null && n(m.qty) > 0) r.noCost = true;
    mrows.set(key, r);
  }
  for (const l of lines) {
    if (!l.product_id || l.units === null) continue;
    const r = mrows.get(l.product_id);
    if (r) r.est = (r.est ?? 0) + n(l.units);
    else {
      const p = products.get(l.product_id);
      if (p && ["set", "bag", "bundle", "roll", "pail", "drum", "each"].includes(String(l.unit ?? p.unit))) {
        mrows.set(l.product_id, { key: l.product_id, name: p.name, unit: l.unit ?? p.unit, used: 0, est: n(l.units), unitCost: p.cost, cost: 0, noCost: false });
      }
    }
  }
  const materials = [...mrows.values()].map((r) => ({ ...r, used: r2(r.used), est: r.est === null ? null : r2(r.est), unitCost: r.used ? r2(r.cost / r.used) : r.unitCost, cost: r2(r.cost) }));
  for (const r of materials) if (r.noCost) warnings.push(`${r.name} has no cost, so it counts as $0. Add its cost in Settings > Products.`);
  const materialCost = r2(materials.reduce((s, r) => s + r.cost, 0));

  // ---- labor: Settings rates on what was really done
  const rates = new Map(settings.labor.map((x) => [x.key, x]));
  const burden = 1 + n(settings.burden_pct) / 100;
  const nowMs = now;
  const siteHours = time.filter((t) => t.kind === "site").reduce((s, t) => s + hoursOf(t, nowMs), 0);
  const anyAreas = areas.some((a) => a.job_line_id);
  const setsByKind = new Map<string, number>();
  for (const m of mats) if (isFoam(m.kind)) setsByKind.set(m.kind, (setsByKind.get(m.kind) ?? 0) + n(m.qty));
  const lrows = new Map<string, LaborRow>();
  const addLabor = (key: string, rate: LaborRate | undefined, amount: number, basis: string, est: number, fromEstimate: boolean) => {
    const name = rate?.name ?? "Labor";
    const r = lrows.get(key) ?? { key, name, method: rate?.method ?? "", basis: "", amount: 0, est: 0, fromEstimate: false };
    r.amount += amount;
    r.est += est;
    r.basis = r.basis ? `${r.basis}; ${basis}` : basis;
    r.fromEstimate = r.fromEstimate || fromEstimate;
    lrows.set(key, r);
  };
  const hourlyLines = lines.filter((l) => {
    const k = laborKeyFor(l, l.product_id ? (products.get(l.product_id) ?? null) : null);
    return k && rates.get(k)?.method === "hourly";
  });
  const estHourly = hourlyLines.reduce((s, l) => s + n(l.hours), 0);
  for (const l of lines) {
    const p = l.product_id ? (products.get(l.product_id) ?? null) : null;
    const key = laborKeyFor(l, p);
    const rate = key ? rates.get(key) : undefined;
    const estL = n(l.est_labor);
    if (!key) {
      if (estL) addLabor("other", undefined, 0, "", estL, false);
      continue;
    }
    // what was really done on this line
    let sets = 0;
    if (isFoam(l.kind)) {
      const sameKind = lines.filter((x) => x.kind === l.kind);
      const estTotal = sameKind.reduce((s, x) => s + n(x.units), 0);
      const share = estTotal > 0 ? n(l.units) / estTotal : 1 / sameKind.length;
      sets = (setsByKind.get(l.kind) ?? 0) * share;
    }
    const la = areas.filter((a) => a.job_line_id === l.id);
    const fromEst = !anyAreas && (rate?.method === "per_sqft" || rate?.method === "per_bf");
    const area = la.length ? la.reduce((s, a) => s + n(a.sqft), 0) : fromEst ? lineArea(l) : 0;
    const bf = la.length ? la.reduce((s, a) => s + n(a.bf), 0) : fromEst ? n(l.bf) : 0;
    let hours = 0;
    let hourEst = false;
    if (rate?.method === "hourly") {
      if (siteHours > 0) hours = estHourly > 0 ? siteHours * (n(l.hours) / estHourly) : siteHours / Math.max(1, hourlyLines.length);
      else {
        hours = n(l.hours);
        hourEst = true;
      }
    }
    const main = laborOf(rate, { sets, area, bf, hours });
    if (main === null || main === undefined) {
      if (rate && rate.rate === null && (sets || area || hours)) warnings.push(`No labor rate for ${rate.name}, so its labor counts as $0. Set it in Settings > Pricing.`);
    }
    const basis =
      rate?.method === "per_set" ? `${sets.toFixed(2)} sets`
      : rate?.method === "per_sqft" ? `${Math.round(area).toLocaleString("en-US")} sq ft${fromEst ? " (sold)" : ""}`
      : rate?.method === "per_bf" ? `${Math.round(bf).toLocaleString("en-US")} bd ft${fromEst ? " (sold)" : ""}`
      : rate?.method === "hourly" ? `${hours.toFixed(1)} hr${hourEst ? " (estimated)" : ""}`
      : "";
    addLabor(key, rate, n(main) * burden, basis, estL, fromEst || hourEst);
    if (l.kind === "blown" && l.framing) {
      const mr = rates.get("bibs_mesh");
      const mesh = laborOf(mr, { sets: 0, area, bf: 0, hours: 0 });
      if (mesh) addLabor("bibs_mesh", mr, mesh * burden, `${Math.round(area).toLocaleString("en-US")} sq ft`, 0, fromEst);
    }
  }
  const labor = [...lrows.values()].map((r) => ({ ...r, amount: r2(r.amount), est: r2(r.est) })).filter((r) => r.amount || r.est);
  const laborCost = r2(labor.reduce((s, r) => s + r.amount, 0));
  if (!anyAreas && lines.some((l) => !isFoam(l.kind) && lineArea(l) > 0) && i.wos.length) warnings.push("The crew didn't log areas, so sq ft labor uses what was sold.");

  // ---- other costs
  const extras = i.extras.filter((x) => x.job_id === job.id);
  const extraCost = r2(extras.reduce((s, x) => s + n(x.amount), 0));

  // ---- yield
  const kinds = [...new Set([...mats.filter((m) => isFoam(m.kind)).map((m) => m.kind), ...lines.filter((l) => isFoam(l.kind)).map((l) => l.kind)])];
  const yields: YieldRow[] = kinds.map((k) => {
    const used = mats.filter((m) => m.kind === k);
    const sets = used.reduce((s, m) => s + n(m.qty), 0);
    const ka = areas.filter((a) => a.kind === k);
    const bf = ka.length ? ka.reduce((s, a) => s + n(a.bf), 0) : null;
    const prodTargets = [...new Set([...used.map((m) => m.ops_product_id), ...lines.filter((l) => l.kind === k).map((l) => l.product_id)])]
      .map((id) => (id ? products.get(id)?.yield_bf : null))
      .filter((y): y is number => !!y && y > 0);
    const target = prodTargets.length ? Math.max(...prodTargets) : (YIELD_DEFAULTS as Record<string, number>)[k] ?? 0;
    const yieldBf = bf !== null && sets > 0 ? bf / sets : null;
    const estSets = lines.filter((l) => l.kind === k).reduce((s, l) => s + n(l.units), 0);
    const soldBf = lines.filter((l) => l.kind === k).reduce((s, l) => s + n(l.bf), 0);
    const extraSets = target > 0 && soldBf > 0 ? Math.max(0, sets - soldBf / target) : 0;
    const setCost = sets > 0 ? used.reduce((s, m) => s + n(m.qty) * n(m.unit_cost ?? (m.ops_product_id ? products.get(m.ops_product_id)?.cost : 0)), 0) / sets : 0;
    return {
      kind: k,
      name: FOAM_NAME[k] ?? k,
      sets: r2(sets),
      bf: bf === null ? null : Math.round(bf),
      target,
      yieldBf: yieldBf === null ? null : Math.round(yieldBf),
      pct: yieldBf !== null && target > 0 ? Math.round((yieldBf / target) * 100) : null,
      estSets: r2(estSets),
      extraSets: r2(extraSets),
      extraCost: r2(extraSets * setCost),
    };
  });

  // ---- crew hours
  const crewMap = new Map<string, CrewRow>();
  for (const t of time) {
    const r = crewMap.get(t.crew_id) ?? { crew_id: t.crew_id, name: t.crew_name, site: 0, drive: 0 };
    const h = hoursOf(t, nowMs);
    if (t.kind === "drive") r.drive += h;
    else r.site += h;
    crewMap.set(t.crew_id, r);
  }
  const crew = [...crewMap.values()].map((r) => ({ ...r, site: Math.round(r.site * 10) / 10, drive: Math.round(r.drive * 10) / 10 })).sort((a, b) => b.site - a.site);
  const crewHours = Math.round(crew.reduce((s, r) => s + r.site + r.drive, 0) * 10) / 10;
  const estHours = Math.round(lines.reduce((s, l) => s + n(l.hours), 0) * 10) / 10;
  const openClock = time.filter((t) => !t.ended_at).length;
  if (openClock) warnings.push(`${openClock} time-clock punch${openClock === 1 ? " is" : "es are"} still open (nobody clocked out). Each counts up to now, ${OPEN_CAP_HOURS} hours at most. Fix the times on the work order if they're wrong.`);

  const cost = r2(materialCost + laborCost + extraCost);
  const gp = r2(revenue - cost);
  return {
    job,
    status,
    finishedOn,
    revenue,
    bidCost,
    bidMaterial,
    bidLabor,
    materials,
    materialCost,
    labor,
    laborCost,
    burdenPct: n(settings.burden_pct),
    extras,
    extraCost,
    cost,
    gp,
    margin: revenue > 0 ? (gp / revenue) * 100 : null,
    bidMargin: revenue > 0 && bidCost !== null ? ((revenue - bidCost) / revenue) * 100 : null,
    variance: bidCost !== null ? r2(cost - bidCost) : null,
    yields,
    crew,
    crewHours,
    estHours,
    openClock,
    warnings: [...new Set(warnings)],
  };
}

/** One yield number for a job: percent of target across foam types, weighted by sets used. */
export function yieldPct(j: Pick<JobCost, "yields">): number | null {
  const ys = j.yields.filter((y) => y.pct !== null && y.sets > 0);
  if (!ys.length) return null;
  const sets = ys.reduce((s, y) => s + y.sets, 0);
  return Math.round(ys.reduce((s, y) => s + (y.pct ?? 0) * y.sets, 0) / sets);
}
