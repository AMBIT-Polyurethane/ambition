// The live estimate on the takeoff screen (0135): sets of open and closed cell from the board feet and the
// yield, and labor + material for the whole takeoff. It starts from the contractor's own products and labor
// rates when the takeoff is in their AMBIT-OPS workspace; anyone can change it for this takeoff. Client-safe.

import { packageMath, perSqft, type CostBook } from "@/lib/ops/cost-hub";

export type FoamPrice = {
  /** Board feet a set covers. */
  yield_bf: number | null;
  /** Material cost per set. */
  material: number | null;
  /** Labor per set. */
  labor: number | null;
};

export type TakeoffPricing = {
  v: 1;
  oc: FoamPrice;
  cc: FoamPrice;
  /** Everything that isn't spray foam (batts, blown-in...): labor + material per sq ft. */
  other_sqft: number | null;
  /** Where the starting numbers came from. */
  from: "workspace" | "defaults" | "typed";
};

/** AMBIT's starting yields (board feet per set), same as AMBIT-OPS. */
export const YIELD_START = { oc: 16500, cc: 3700 };
/** AMBIT's starting labor per set (AMBIT-OPS defaults). */
export const LABOR_START = { oc: 500, cc: 450 };

const num = (v: unknown, lo: number, hi: number): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= lo && n <= hi ? Math.round(n * 100) / 100 : null;
};

const foam = (v: unknown): FoamPrice => {
  const x = (v ?? {}) as Record<string, unknown>;
  return { yield_bf: num(x.yield_bf, 100, 100000), material: num(x.material, 0, 100000), labor: num(x.labor, 0, 100000) };
};

/** A saved estimate setup, checked (null when there isn't one). */
export function readPricing(v: unknown): TakeoffPricing | null {
  if (!v || typeof v !== "object") return null;
  const x = v as Record<string, unknown>;
  return {
    v: 1,
    oc: foam(x.oc),
    cc: foam(x.cc),
    other_sqft: num(x.other_sqft, 0, 1000),
    from: x.from === "workspace" || x.from === "defaults" ? x.from : "typed",
  };
}

export const defaultPricing = (): TakeoffPricing => ({
  v: 1,
  oc: { yield_bf: YIELD_START.oc, material: null, labor: LABOR_START.oc },
  cc: { yield_bf: YIELD_START.cc, material: null, labor: LABOR_START.cc },
  other_sqft: null,
  from: "defaults",
});

export type Estimate = {
  ocSets: number;
  ccSets: number;
  material: number;
  labor: number;
  other: number;
  total: number;
  /** What's missing for a full number (no material cost per set yet, ...). */
  missing: string[];
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Sets (two decimals) and labor + material for these quantities (plus items priced from the Cost HUB). */
export function estimate(p: TakeoffPricing, q: { ocBf: number; ccBf: number; otherSqft: number; hub?: { material: number; labor: number; missing: string[] } }): Estimate {
  const ocY = p.oc.yield_bf || YIELD_START.oc;
  const ccY = p.cc.yield_bf || YIELD_START.cc;
  const ocSets = r2(q.ocBf / ocY);
  const ccSets = r2(q.ccBf / ccY);
  const missing: string[] = [];
  if (ocSets > 0 && p.oc.material === null) missing.push("open cell material $/set");
  if (ocSets > 0 && p.oc.labor === null) missing.push("open cell labor $/set");
  if (ccSets > 0 && p.cc.material === null) missing.push("closed cell material $/set");
  if (ccSets > 0 && p.cc.labor === null) missing.push("closed cell labor $/set");
  if (q.otherSqft > 0 && p.other_sqft === null) missing.push("other insulation $/sq ft");
  // Cost follows the sets to two decimals, as they're shown.
  if (q.hub) missing.push(...q.hub.missing);
  const material = r2(ocSets * (p.oc.material ?? 0) + ccSets * (p.cc.material ?? 0) + (q.hub?.material ?? 0));
  const labor = r2(ocSets * (p.oc.labor ?? 0) + ccSets * (p.cc.labor ?? 0) + (q.hub?.labor ?? 0));
  const other = r2(q.otherSqft * (p.other_sqft ?? 0));
  return { ocSets, ccSets, material, labor, other, total: r2(material + labor + other), missing };
}

/** Labor per set from an AMBIT-OPS labor rate (per set, or per board foot times the yield). */
export function laborPerSet(rate: { method: string; rate: number | null } | undefined, yieldBf: number | null): number | null {
  if (!rate || rate.rate === null || rate.rate === undefined) return null;
  if (rate.method === "per_set") return rate.rate;
  if (rate.method === "per_bf" && yieldBf) return r2(rate.rate * yieldBf);
  return null;
}

/** What one takeoff item costs per sq ft from the Cost HUB (a package, a product at its R-value, or a service). */
export function hubPerSqft(book: CostBook, ref: { kind: string; id: string }, item: { r_value: string | null; thickness_in: number | null; kind: string }): { material: number; labor: number; name: string; missing: string | null } | null {
  if (ref.kind === "package") {
    const pkg = book.packages.find((x) => x.id === ref.id);
    if (!pkg) return null;
    const pm = packageMath(book, pkg);
    return { material: pm.material + pm.waste, labor: pm.labor, name: pkg.name, missing: pm.missing.length ? `${pkg.name}: ${pm.missing[0]}` : null };
  }
  const p = book.products.find((x) => x.id === ref.id);
  if (!p) return null;
  if (p.item_type === "service") {
    return p.labor_unit === "sqft" ? { material: p.overhead ?? 0, labor: p.labor_rate ?? 0, name: p.name, missing: p.labor_rate === null ? `${p.name}: labor` : null } : { material: 0, labor: 0, name: p.name, missing: `${p.name} isn't priced by the sq ft` };
  }
  const r = Number(String(item.r_value ?? "").replace(/[^0-9.]/g, "")) || null;
  const framing = p.family && p.family !== "batt" && item.kind === "linear" ? (item.thickness_in && item.thickness_in >= 5 ? "2x6" : "2x4") : null;
  const fam = framing ? (p.family === "loose_fg" ? "dense_fg" : p.family === "loose_cell" ? "dense_cell" : p.family) : p.family;
  const ps = perSqft(book, { ...p, family: fam } as typeof p, { r, framing, depth: item.thickness_in });
  return { material: ps.material, labor: ps.labor, name: p.name, missing: ps.note ? `${p.name}: ${ps.note.toLowerCase()}` : null };
}
