// AMBIT-OPS Cost HUB (0136): each contractor's labor and material price book, and the math every takeoff
// and quote prices itself with. Client-safe (the editor screens and the quote screen use it live).
//
// Material per sq ft = cost per stocked unit / sq ft it covers x (1 + waste). Labor per sq ft comes from:
//   spray foam  - the depth's own labor, else labor per set x depth / yield ($475 a set to start)
//   batts       - the R-value's friction fit, plus face staple on kraft-faced batts
//   blown-in    - the R-value's labor (attic), or the framing's (dense pack, wet spray)
//   other items - their own rate (caulk, mesh, poly: per sq ft)
// Services are labor + overhead per unit. Packages add up their items per sq ft. Every item carries a default
// margin (foam 50%, fiberglass / cellulose / rock wool 40%, everything else 45%), changeable on each quote line.

import type { QProduct } from "@/lib/ops/quote-calc";

export type HubProduct = QProduct & {
  item_type: "product" | "service";
  category: string | null;
  buy_unit: string | null;
  buy_cost: number | null;
  buy_per_stock: number | null;
  labor_rate: number | null;
  labor_unit: string | null;
  overhead: number | null;
  margin_pct: number | null;
  facing: "faced" | "unfaced" | null;
  family: Family | null;
  preset: string | null;
  /** Proposal wording by work area code ("*" = any other) (0144). */
  area_descriptions?: Record<string, string>;
};
/** A row of a product's coverage chart (spray foam: every depth; loose fill and others: the rows the contractor typed).
 * coverage_sqft (0145): sq ft one stocked unit covers at this depth (empty for foam = from the yield). */
export type HubDepth = { id: string; product_id: string; depth_in: number; r_value: number | null; labor_sqft: number | null; coverage_sqft?: number | null };

/** A product's coverage chart, thinnest first. */
export const chartOf = (book: Pick<CostBook, "depths">, productId: string) => book.depths.filter((d) => d.product_id === productId).sort((a, b) => a.depth_in - b.depth_in);
/** Does this product price from its own chart (not spray foam, which always has depths, and not batts)? */
export const usesChart = (book: Pick<CostBook, "depths">, p: Pick<HubProduct, "id" | "kind" | "family" | "item_type">) =>
  p.item_type !== "service" && !p.kind.startsWith("foam") && p.family !== "batt" && p.kind !== "batt" && book.depths.some((d) => d.product_id === p.id);
/** The chart row for a line: the same depth, else the same R-value. */
export function chartRow(rows: HubDepth[], depth?: number | null, r?: number | null): HubDepth | null {
  if (depth) {
    const x = rows.find((d) => Math.abs(d.depth_in - depth) < 0.001);
    if (x) return x;
  }
  if (r) {
    const x = rows.find((d) => d.r_value !== null && Math.abs(d.r_value - r) < 0.05);
    if (x) return x;
  }
  return null;
}
/** The row a new quote line starts on: R-38 if the chart has it, else the first row. */
export const chartStart = (rows: HubDepth[]) => rows.find((d) => d.r_value === 38) ?? rows[0] ?? null;
export type Family = "batt" | "loose_fg" | "loose_cell" | "dense_fg" | "dense_cell" | "wet_cell";
export type HubRate = { id: string; family: Family; r_value: number; framing: string; depth_in: number | null; coverage_sqft: number | null; labor_sqft: number | null; staple_sqft: number | null; sort: number };
export type HubPackageItem = { id: string; product_id: string; rate_id: string | null; coverage_sqft: number | null; labor_sqft: number | null; labor_label: string | null; sort: number };
export type HubPackage = { id: string; name: string; preset: string | null; measure: "sqft" | "lf"; margin_pct: number | null; active: boolean; sort: number; items: HubPackageItem[] };
export type CostBook = { products: HubProduct[]; depths: HubDepth[]; rates: HubRate[]; packages: HubPackage[]; ready: boolean };

/** The Cost HUB's sections (a shared list: the pages read it on the server). */
export const HUB_TABS = [
  { key: "foam", label: "Spray foam" },
  { key: "batts", label: "Batts" },
  { key: "blown", label: "Blown-in" },
  { key: "netblow", label: "Net & blow" },
  { key: "items", label: "Air seal, mesh & poly" },
  { key: "services", label: "Services" },
  { key: "packages", label: "Item packages" },
] as const;
export type HubTab = (typeof HUB_TABS)[number]["key"];

export const FAMILY_LABEL: Record<Family, string> = {
  batt: "Batts",
  loose_fg: "Loose-fill fiberglass (attic)",
  loose_cell: "Loose-fill cellulose (attic)",
  dense_fg: "Net & blow fiberglass (dense pack)",
  dense_cell: "Net & blow cellulose (dense pack)",
  wet_cell: "Wet spray cellulose",
};

export const CATEGORIES = [
  { key: "foam", label: "Spray foam" },
  { key: "fiberglass", label: "Fiberglass" },
  { key: "cellulose", label: "Cellulose" },
  { key: "rock_wool", label: "Rock wool" },
  { key: "air_seal", label: "Air seal" },
  { key: "mesh", label: "Mesh / net" },
  { key: "poly", label: "Poly / plastic" },
  { key: "coating", label: "Coatings" },
  { key: "other", label: "Other" },
] as const;

/** The built-in categories plus the contractor's own. */
export const allCategories = (own: { key: string; label: string }[] | null | undefined) => [...CATEGORIES.filter((c) => c.key !== "other"), ...(own ?? []), CATEGORIES.find((c) => c.key === "other")!];
export const categoryLabel = (key: string | null | undefined, own: { key: string; label: string }[] | null | undefined) =>
  CATEGORIES.find((c) => c.key === key)?.label ?? (own ?? []).find((c) => c.key === key)?.label ?? "Other";
/** A contractor's own category (its key starts with "c_"). */
export const isOwnCategory = (key: string | null | undefined) => !!key && key.startsWith("c_");

export const UNITS = ["lb", "bag", "roll", "tube", "case", "can", "box", "set", "drum", "pail", "gal", "bundle", "each"] as const;
export const LABOR_UNITS = [
  { key: "sqft", label: "per sq ft" },
  { key: "bf", label: "per board ft" },
  { key: "set", label: "per set" },
  { key: "unit", label: "per unit" },
  { key: "lf", label: "per linear ft" },
  { key: "hour", label: "per hour" },
  { key: "job", label: "per job" },
] as const;

// ------------------------------------------------------------------ AMBIT's starting numbers (Pay Setup, Dec 4 2026)
export const FOAM_LABOR_SET = 475;
export const WASTE_PCT = 10;
export const MARGIN = { foam: 50, insulation: 40, other: 45 };
export const marginDefault = (category: string | null | undefined) =>
  category === "foam" ? MARGIN.foam : category === "fiberglass" || category === "cellulose" || category === "rock_wool" ? MARGIN.insulation : MARGIN.other;

/** AMBI-SEAL 5.0 (Intertek CCRR-0393): 1" R-4.1, 3.5" R-13 (straight line between), R-3.72 an inch past 3.5". Over R-10 rounded. */
export function ocR(d: number): number {
  const r = d <= 3.5 ? 4.1 + ((d - 1) * (13 - 4.1)) / 2.5 : 3.72 * d;
  return r > 10 ? Math.round(r) : Math.round(r * 10) / 10;
}
const CC_TABLE: [number, number][] = [[1, 6.8], [2, 13], [3.5, 23], [4, 26], [5, 33], [6, 39], [7, 46], [8, 52], [9, 59], [10, 65], [11, 72], [12, 78]];
/** AMBI-TITE 204 HFO (ICC-ES ESR-4427 Table 1), straight line between the published thicknesses. */
export function ccR(d: number): number {
  let i = CC_TABLE.findIndex(([t]) => t > d) - 1;
  if (i < 0) i = d < CC_TABLE[0][0] ? 0 : CC_TABLE.length - 2;
  const [t0, r0] = CC_TABLE[i];
  const [t1, r1] = CC_TABLE[i + 1];
  const r = r0 + ((d - t0) * (r1 - r0)) / (t1 - t0);
  return r > 10 ? Math.round(r) : Math.round(r * 10) / 10;
}
/** The depths shown before "Show all depths" (Jeremiah, Dec 4 2026). */
export const FOAM_COMMON = { oc: [3, 3.5, 4, 5.5, 6, 8, 8.5, 9, 9.5], cc: [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5.5, 6], roof: [1, 1.5, 2, 2.5, 3] };
/** The depths on a foam product's chart. Roofing foam (Dec 16 2026): 1/2" to 4" by the half inch, its coverage chart. */
export const depthsFor = (kind: string) => {
  const [a, b, step] = kind === "foam_oc" ? [3, 14, 0.25] : kind === "foam_roof" ? [0.5, 4, 0.5] : [1, 12, 0.25];
  const out: number[] = [];
  for (let d = a; d <= b + 1e-9; d += step) out.push(Math.round(d * 100) / 100);
  return out;
};

type RateSeed = { family: Family; r: number; framing?: string; depth?: number; coverage?: number; labor: number; staple?: number };
/** Labor by R-value, with the makers' coverage (Knauf Jet Stream ULTRA; Greenfiber Sanctuary). */
export const RATE_SEEDS: RateSeed[] = [
  ...[11, 13, 15].map((r) => ({ family: "batt" as const, r, labor: 0.07, staple: 0.03 })),
  ...[19, 21].map((r) => ({ family: "batt" as const, r, labor: 0.08, staple: 0.03 })),
  ...[30, 38].map((r) => ({ family: "batt" as const, r, labor: 0.1, staple: 0.03 })),
  // Attic loose-fill: labor per sq ft by R-value (Jeremiah's Pay Setup), coverage per bag from the charts.
  { family: "loose_fg", r: 11, depth: 4, coverage: 210.8, labor: 0.03 },
  { family: "loose_fg", r: 13, depth: 4.75, coverage: 175.3, labor: 0.035 },
  { family: "loose_fg", r: 19, depth: 6.75, coverage: 119.3, labor: 0.04 },
  { family: "loose_fg", r: 30, depth: 10.375, coverage: 73.3, labor: 0.05 },
  { family: "loose_fg", r: 38, depth: 13, coverage: 56.2, labor: 0.05 },
  { family: "loose_fg", r: 44, depth: 14.875, coverage: 47.8, labor: 0.08 },
  { family: "loose_fg", r: 49, depth: 16.375, coverage: 42.5, labor: 0.085 },
  { family: "loose_fg", r: 60, depth: 19.75, coverage: 33.6, labor: 0.1 },
  { family: "loose_cell", r: 13, depth: 3.8, coverage: 65.8, labor: 0.03 },
  { family: "loose_cell", r: 19, depth: 5.5, coverage: 44.2, labor: 0.035 },
  { family: "loose_cell", r: 22, depth: 6.4, coverage: 38.0, labor: 0.04 },
  { family: "loose_cell", r: 30, depth: 8.7, coverage: 25.9, labor: 0.05 },
  { family: "loose_cell", r: 38, depth: 10.9, coverage: 19.0, labor: 0.05 },
  { family: "loose_cell", r: 44, depth: 12.6, coverage: 15.7, labor: 0.08 },
  { family: "loose_cell", r: 49, depth: 13.9, coverage: 14.1, labor: 0.085 },
  { family: "loose_cell", r: 60, depth: 16.9, coverage: 11.6, labor: 0.1 },
  { family: "dense_fg", r: 15, framing: "2x4", depth: 3.5, coverage: 61.0, labor: 0.06 },
  { family: "dense_fg", r: 23, framing: "2x6", depth: 5.5, coverage: 38.8, labor: 0.06 },
  { family: "dense_fg", r: 31, framing: "2x8", depth: 7.25, coverage: 29.4, labor: 0.06 },
  { family: "dense_fg", r: 39, framing: "2x10", depth: 9.25, coverage: 23.1, labor: 0.06 },
  { family: "dense_cell", r: 13, framing: "2x4", depth: 3.5, coverage: 27.0, labor: 0.06 },
  { family: "dense_cell", r: 21, framing: "2x6", depth: 5.5, coverage: 17.2, labor: 0.06 },
  { family: "dense_cell", r: 28, framing: "2x8", depth: 7.5, coverage: 12.6, labor: 0.06 },
  { family: "wet_cell", r: 13, framing: "2x4", depth: 3.5, coverage: 35.0, labor: 0.1 },
  { family: "wet_cell", r: 21, framing: "2x6", depth: 5.5, coverage: 22.3, labor: 0.1 },
];

export const MESH_ROLL_FT = 375;
export const LABOR_DEFAULTS = { mesh: 0.04, poly: 0.04, air_seal: 0.04, removal_small: 0.12, removal_big: 0.18 };

// ------------------------------------------------------------------ math
const pos = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);
const r4 = (n: number) => Math.round(n * 10000) / 10000;

/**
 * Cost per stocked unit. `cost` is the truth (AMBIT invoice refreshes write it); the bought cost x how many bought
 * units make one (1,000 lb in a set) fills it when there's no cost yet.
 */
export const stockCost = (p: Pick<HubProduct, "cost" | "buy_cost" | "buy_per_stock">): number | null =>
  p.cost !== null && p.cost !== undefined ? p.cost : p.buy_cost !== null && p.buy_cost !== undefined && pos(p.buy_per_stock) ? Math.round(p.buy_cost * (p.buy_per_stock as number) * 10000) / 10000 : null;
/** Cost per bought unit (a pound of foam, a case of caulk), from the stocked cost. */
export const buyCost = (p: Pick<HubProduct, "cost" | "buy_cost" | "buy_per_stock">): number | null =>
  p.cost !== null && p.cost !== undefined && pos(p.buy_per_stock) ? Math.round((p.cost / (p.buy_per_stock as number)) * 10000) / 10000 : p.buy_cost ?? p.cost ?? null;

/** Batt manufacturers (Dec 16 2026): the Batts tab splits SKUs by maker so a contractor can hide the ones they don't use.
 * Read from the item's name ("… Owens Corning (175 S/F …)", "… KNAUF-155 S/F …"). */
export const BATT_MAKERS = [
  { key: "oc", label: "Owens Corning", re: /owens\s*corning/i },
  { key: "jm", label: "Johns Manville", re: /johns\s*manville|\bJM\b/i },
  { key: "knauf", label: "Knauf", re: /knauf/i },
  { key: "ct", label: "CertainTeed", re: /certain\s*teed/i },
] as const;
export type BattMaker = (typeof BATT_MAKERS)[number]["key"] | "other";
export const battMaker = (name: string): BattMaker => BATT_MAKERS.find((m) => m.re.test(name))?.key ?? "other";
export const battMakerLabel = (k: BattMaker) => BATT_MAKERS.find((m) => m.key === k)?.label ?? "Other batts";

export const itemMargin = (p: { margin_pct: number | null; category: string | null; kind?: string }) =>
  p.margin_pct ?? marginDefault(p.category ?? (p.kind && p.kind.startsWith("foam") ? "foam" : null));

export const isFamily = (f: string | null | undefined): f is Family => !!f && f in FAMILY_LABEL;

/** The R-value row at or above the one asked for (a job is never short); exact framing for walls. */
export function rateRow(book: Pick<CostBook, "rates">, family: Family, r: number | null | undefined, framing?: string | null): HubRate | null {
  const rows = book.rates.filter((x) => x.family === family).sort((a, b) => a.r_value - b.r_value);
  if (framing) return rows.find((x) => x.framing === framing) ?? null;
  if (!r) return null;
  return rows.find((x) => x.r_value >= r) ?? rows[rows.length - 1] ?? null;
}

/** Spray foam labor per sq ft at a depth: the depth's own, else labor per set x depth / yield. */
export function foamLaborSqft(book: Pick<CostBook, "depths">, p: HubProduct, depth: number): number {
  const row = book.depths.find((d) => d.product_id === p.id && Math.abs(d.depth_in - depth) < 0.001);
  if (row && row.labor_sqft !== null) return row.labor_sqft;
  const y = pos(p.yield_bf);
  return y ? ((p.labor_rate ?? FOAM_LABOR_SET) * depth) / y : 0;
}

export type PerSqft = { material: number; labor: number; overhead: number; coverage: number | null; units_per_sqft: number | null; unit: string; note: string | null };

/**
 * One product (or service) per sq ft at a depth / R-value / framing: material with waste, labor, overhead, and how
 * many stocked units a sq ft takes. Null pieces mean "not enough to price it" (note says what's missing).
 */
export function perSqft(book: CostBook, p: HubProduct, o: { depth?: number | null; r?: number | null; framing?: string | null; rate?: HubRate | null; coverage?: number | null; labor?: number | null } = {}): PerSqft {
  const waste = (p.waste_pct ?? WASTE_PCT) / 100;
  const cost = stockCost(p);
  let coverage: number | null = null;
  let labor = 0;
  let note: string | null = cost === null && p.item_type !== "service" ? `${p.name} has no cost yet` : null;
  if (p.item_type === "service") {
    return { material: 0, labor: pos(p.labor_rate), overhead: pos(p.overhead), coverage: null, units_per_sqft: null, unit: p.labor_unit ?? "sqft", note: null };
  }
  if (p.kind.startsWith("foam")) {
    const d = pos(o.depth);
    const y = pos(p.yield_bf);
    const row = d ? book.depths.find((x) => x.product_id === p.id && Math.abs(x.depth_in - d) < 0.001) : null;
    if (!d) note = note ?? "Pick the depth";
    if (!y && !row?.coverage_sqft) note = note ?? `${p.name} has no yield`;
    coverage = o.coverage ?? row?.coverage_sqft ?? (d && y ? y / d : null); // sq ft per set
    labor = o.labor ?? (d ? foamLaborSqft(book, p, d) : 0);
  } else if (usesChart(book, p)) {
    // Its own coverage chart: the row at this depth or R-value.
    const row = chartRow(chartOf(book, p.id), o.depth, o.r);
    coverage = o.coverage ?? row?.coverage_sqft ?? p.sqft_per_unit ?? null;
    labor = o.labor ?? row?.labor_sqft ?? (p.labor_unit === "sqft" ? pos(p.labor_rate) : 0);
    if (!row && !o.coverage) note = note ?? "Pick the depth or R-value";
  } else if (isFamily(p.family) && p.family !== "batt") {
    const row = o.rate ?? rateRow(book, p.family, o.r, o.framing);
    coverage = o.coverage ?? row?.coverage_sqft ?? null;
    labor = o.labor ?? row?.labor_sqft ?? 0;
    if (!row && !o.coverage) note = note ?? "Pick the R-value";
  } else if (p.family === "batt" || p.kind === "batt") {
    coverage = o.coverage ?? p.sqft_per_unit ?? null;
    const r = p.r_value ?? o.r ?? null;
    const row = book.rates.find((x) => x.family === "batt" && x.r_value === Number(r));
    labor = o.labor ?? (row ? pos(row.labor_sqft) + (p.facing === "faced" ? pos(row.staple_sqft) : 0) : 0);
    if (!coverage) note = note ?? `${p.name} needs its sq ft per bag`;
  } else {
    coverage = o.coverage ?? p.sqft_per_unit ?? null;
    labor = o.labor ?? (p.labor_unit === "sqft" ? pos(p.labor_rate) : 0);
  }
  const material = coverage && cost !== null ? (cost / coverage) * (1 + waste) : 0;
  return { material: r4(material), labor: r4(labor), overhead: 0, coverage, units_per_sqft: coverage ? (1 + waste) / coverage : null, unit: p.unit, note };
}

export type PackageMath = {
  material: number; // per sq ft, before waste
  waste: number; // per sq ft
  labor: number; // per sq ft
  cost: number; // per sq ft
  lines: { item_id: string; product: HubProduct; coverage: number | null; per1000: number | null; material1000: number; labor1000: number; laborLabel: string | null }[];
  missing: string[];
};

/** A package per sq ft: each item's material (with its own waste) and labor, added up. */
export function packageMath(book: CostBook, pkg: HubPackage): PackageMath {
  let mat = 0;
  let waste = 0;
  let labor = 0;
  const missing: string[] = [];
  const lines: PackageMath["lines"] = [];
  for (const it of [...pkg.items].sort((a, b) => a.sort - b.sort)) {
    const p = book.products.find((x) => x.id === it.product_id);
    if (!p) continue;
    if (p.item_type === "service") {
      // A service in a package: its labor (and overhead) per sq ft.
      const l = it.labor_sqft ?? pos(p.labor_rate);
      const o = pos(p.overhead);
      mat += o;
      labor += l;
      lines.push({ item_id: it.id, product: p, coverage: null, per1000: null, material1000: o * 1000, labor1000: l * 1000, laborLabel: it.labor_label ?? p.name });
      continue;
    }
    const rate = it.rate_id ? book.rates.find((x) => x.id === it.rate_id) ?? null : null;
    const coverage = it.coverage_sqft ?? rate?.coverage_sqft ?? p.sqft_per_unit ?? null;
    const cost = stockCost(p);
    const w = (p.waste_pct ?? WASTE_PCT) / 100;
    const m = coverage && cost !== null ? cost / coverage : 0;
    const l = it.labor_sqft ?? rate?.labor_sqft ?? (p.labor_unit === "sqft" ? pos(p.labor_rate) : 0);
    if (cost === null) missing.push(`${p.name}: cost`);
    if (!coverage) missing.push(`${p.name}: coverage`);
    mat += m;
    waste += m * w;
    labor += l;
    lines.push({ item_id: it.id, product: p, coverage, per1000: coverage ? 1000 / coverage : null, material1000: m * 1000, labor1000: l * 1000, laborLabel: it.labor_label });
  }
  return { material: r4(mat), waste: r4(waste), labor: r4(labor), cost: r4(mat + waste + labor), lines, missing };
}

/** What a package line takes in each product (with each item's waste), for material orders. */
export function packageUnits(book: CostBook, pkg: HubPackage, qty: number): { product_id: string; units: number }[] {
  const out: { product_id: string; units: number }[] = [];
  for (const it of pkg.items) {
    const p = book.products.find((x) => x.id === it.product_id);
    if (!p || p.item_type === "service") continue;
    const rate = it.rate_id ? book.rates.find((x) => x.id === it.rate_id) ?? null : null;
    const coverage = it.coverage_sqft ?? rate?.coverage_sqft ?? p.sqft_per_unit ?? null;
    if (!coverage || !qty) continue;
    out.push({ product_id: p.id, units: Math.round(((qty * (1 + (p.waste_pct ?? WASTE_PCT) / 100)) / coverage) * 1000) / 1000 });
  }
  return out;
}

export const priceAt = (cost: number, margin: number | null | undefined) => (margin !== null && margin !== undefined && margin < 100 ? cost / (1 - margin / 100) : cost);

/** A product's labor shown in the unit it's entered in (foam: per set, board ft, or a sample per sq ft). */
export function foamLaborIn(p: HubProduct, unit: string, depth = 3.5): number {
  const set = p.labor_rate ?? FOAM_LABOR_SET;
  const y = pos(p.yield_bf);
  if (unit === "set") return set;
  if (unit === "bf") return y ? set / y : 0;
  return y ? (set * depth) / y : 0;
}

export const money2 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const money3 = (n: number) => `$${n.toLocaleString("en-US", { minimumFractionDigits: 3, maximumFractionDigits: 3 })}`;

// ------------------------------------------------------------------ services on quotes (0137)
/**
 * A service a quote line starts from: named for what's installed ("Closed Cell Foam Insulation"), using a product
 * (or a kind of product), with descriptions that fill in from the line: {depth} {product} {area} {code} {r} {facing}
 * {package}. The first description is the default; others are for special circumstances.
 */
export type ServiceUses = "foam_oc" | "foam_cc" | "batt" | "loose_fg" | "loose_cell" | "package" | "service" | "product" | "other";
export type ServiceTemplate = { id: string; name: string; uses: ServiceUses; product_id: string | null; descriptions: { label: string; text: string }[]; areas: string[]; preset: string | null; active: boolean; sort: number };

export const USES_LABEL: Record<ServiceUses, string> = {
  foam_oc: "Open cell foam (pick the depth)",
  foam_cc: "Closed cell foam (pick the depth)",
  batt: "Batts (pick the R-value)",
  loose_fg: "Blown-in fiberglass (pick the R-value)",
  loose_cell: "Blown-in cellulose (pick the R-value)",
  package: "An item package",
  service: "A labor service (removal, prep…)",
  product: "One product",
  other: "Nothing priced (type the price)",
};

const STD = "as noted on plans or based on walk through & site measure.";
export const SERVICE_SEEDS: { preset: string; name: string; uses: ServiceUses; text: string; extra?: { label: string; text: string }[] }[] = [
  { preset: "svc_cc", name: "Closed Cell Foam Insulation", uses: "foam_cc", text: `All Material, Labor, Prep, & Cleanup for a {depth}" application of {product} at {area} ${STD}`, extra: [{ label: "Vapor retarder / moisture control", text: `All Material, Labor, Prep, & Cleanup for a {depth}" application of {product} at {area}, providing an air barrier and vapor retarder, ${STD}` }] },
  { preset: "svc_oc", name: "Open Cell Foam Insulation", uses: "foam_oc", text: `All Material, Labor, Prep, & Cleanup for a {depth}" application of {product} at {area} ${STD}`, extra: [{ label: "Sealed attic (roof deck)", text: `All Material, Labor, Prep, & Cleanup for a {depth}" application of {product} to the underside of the roof deck at {area}, creating a sealed (unvented) attic, ${STD}` }] },
  { preset: "svc_batt", name: "Fiberglass Batt Insulation", uses: "batt", text: `All Material, Labor, Prep, & Cleanup to install {r} {facing} fiberglass batt insulation at {area} ${STD}` },
  { preset: "svc_blown_fg", name: "Blown-In Fiberglass Insulation", uses: "loose_fg", text: `All Material, Labor, Prep, & Cleanup to install blown-in fiberglass ({product}) to {r} at {area} ${STD}` },
  { preset: "svc_blown_cell", name: "Blown-In Cellulose Insulation", uses: "loose_cell", text: `All Material, Labor, Prep, & Cleanup to install blown-in cellulose to {r} at {area} ${STD}` },
  { preset: "svc_netblow", name: "Net & Blow Insulation", uses: "package", text: `All Material, Labor, Prep, & Cleanup to net and dense pack {package} at {area} ${STD}` },
  { preset: "svc_removal", name: "Insulation Removal", uses: "service", text: `All Labor, Equipment, & Disposal to remove the existing insulation at {area} ${STD}` },
];

/** How a product reads on a proposal ("AMBI-TITE 204 2lb Closed Cell Foam"): its own wording, else from its name. */
export function proposalName(p: { name: string; description?: string | null; kind?: string }): string {
  const own = p.description?.trim() ?? "";
  // A short product name of their own wins; a sentence (a marketing blurb) doesn't read right mid-description.
  if (own && own.length <= 60 && !/[.!?]\s/.test(`${own} `)) return own;
  if (/ambi-?tite/i.test(p.name)) return "AMBI-TITE 204 2lb Closed Cell Foam";
  if (/ambi-?seal/i.test(p.name)) return "AMBI-SEAL 5.0 Open Cell Foam";
  if (/ambi-?roof/i.test(p.name)) return "AMBI-ROOF 2.8 Roofing Foam";
  if (/jet\s*stream/i.test(p.name)) return "Knauf Jet Stream ULTRA";
  return p.name.replace(/\s*\((open|closed) cell\)\s*$/i, "").replace(/\bset\b\s*$/i, "").trim();
}

const inchStr = (d: number) => (Number.isInteger(d) ? String(d) : String(Math.round(d * 100) / 100));

/** A description with the line's values filled in. */
export function fillDescription(text: string, v: { depth?: number | null; product?: string | null; area?: string | null; code?: string | null; r?: number | null; facing?: string | null; pkg?: string | null }): string {
  return text
    .replace(/\{depth\}/g, v.depth ? inchStr(v.depth) : "__")
    .replace(/\{product\}/g, v.product || "the insulation")
    .replace(/\{area\}/g, v.area ? v.area.replace(/\b\w/g, (c) => c.toUpperCase()) : "the work area")
    .replace(/\{code\}/g, v.code || "")
    .replace(/\{r\}/g, v.r ? `R-${v.r}` : "the specified R-value")
    .replace(/\{facing\}/g, v.facing === "faced" ? "kraft-faced" : v.facing === "unfaced" ? "unfaced" : "")
    .replace(/\{package\}/g, v.pkg || "insulation")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.])/g, "$1")
    .trim();
}
