// AMBIT-OPS quote math, shared by the quote screen (live numbers), the server (what gets saved), the
// proposal and material orders. Direct margin: cost is materials + labor (with the labor burden) only,
// never overhead. Foam: board feet = sq ft x inches; sets = board feet (+ waste) / yield per set.
// Blown: bags from the maker's coverage chart. Batts: sq ft (+ waste) / sq ft per bag.

import { atticRow, chartFor, chartKeyFor, wallRow } from "@/lib/ops/coverage";
import type { LaborRate, OpsSettings } from "@/lib/ops/defaults";
import { FAMILY_LABEL, chartOf, chartRow, foamLaborSqft, isFamily, itemMargin, packageMath, rateRow, stockCost, usesChart, type CostBook, type Family, type HubProduct } from "@/lib/ops/cost-hub";

export type QProduct = {
  id: string;
  kind: string;
  name: string;
  sku: string | null;
  unit: string;
  cost: number | null;
  yield_bf: number | null;
  lb_per_set: number | null;
  r_value: number | null;
  sqft_per_unit: number | null;
  waste_pct: number;
  labor_key: string | null;
  coverage_key: string | null;
  description: string | null;
  price: number | null;
  price_unit: string | null;
  active: boolean;
  product_id: string | null;
  ambit_skus: string[];
};

export type Measure = "sqft" | "lf" | "each" | "hours";

export type QLine = {
  id: string;
  option_id: string | null; // null = add-on
  sort: number;
  area_code: string | null;
  product_id: string | null;
  kind: string;
  name: string;
  detail: string | null;
  measure: Measure;
  sqft: number | null;
  lf: number | null;
  height_ft: number | null;
  qty: number | null;
  depth_in: number | null;
  r_value: number | null;
  framing: string | null;
  hours: number | null;
  waste_pct: number | null;
  units: number | null;
  unit: string | null;
  bf: number | null;
  cost_material: number;
  cost_labor: number;
  price: number;
  price_locked: boolean;
  takeoff_item_id: string | null;
  /** Cost HUB (0136): an item package on this line, and the line's own margin (blank = the item's default). */
  package_id?: string | null;
  margin_pct?: number | null;
  /** 0137: the description on the proposal (editable on each quote), custom entries' SKU, rate and cost per unit,
   *  "attach product documents", and the service the line started from. */
  description?: string | null;
  sku?: string | null;
  rate?: number | null;
  unit_cost?: number | null;
  attach_docs?: boolean;
  service_id?: string | null;
};

/** scope (0146): a lump sum option's own description; empty = built from its lines. */
export type QOption = { id: string; name: string; note: string | null; sort: number; scope?: string | null };

export type QuoteParams = {
  price_level: "retail" | "builder";
  target_margin: number | null;
  floor_margin: number | null;
  burden_pct: number | null;
  tax_rate: number | null;
  tax_labor: boolean;
  tax_exempt: boolean;
  deposit_pct: number | null;
  min_job: number | null;
  /**
   * A surcharge on the whole quote (a % of the price). Shown: its own line on the customer's proposal. Not shown:
   * built into the prices the customer sees. Taxed like the work it's on.
   */
  surcharge_pct?: number | null;
  surcharge_show?: boolean;
  surcharge_label?: string | null;
  /**
   * A discount on the whole quote (a % of the price) with the contractor's own description. It comes off before the
   * surcharge and the tax and shows on the customer's proposal as its own line. The margin is after it.
   */
  discount_pct?: number | null;
  discount_label?: string | null;
};

/** The surcharge's name on the proposal ("Surcharge" when it has none). */
export const surchargeName = (label: string | null | undefined) => (label ?? "").trim() || "Surcharge";
/** The discount's description on the proposal ("Discount" when it has none). */
export const discountName = (label: string | null | undefined) => (label ?? "").trim() || "Discount";

export const FOAM_KINDS = ["foam_oc", "foam_cc", "foam_roof", "foam_other"];
export const isFoamKind = (k: string) => FOAM_KINDS.includes(k);

export const KIND_LABEL: Record<string, string> = {
  foam_oc: "Open cell foam",
  foam_cc: "Closed cell foam",
  foam_roof: "Roofing foam",
  foam_other: "Spray foam",
  blown: "Blown fiberglass",
  batt: "Batts",
  bibs_mesh: "BIBS mesh",
  removal: "Insulation removal",
  air_seal: "Air sealing",
  coating: "Roof coating",
  intumescent: "Intumescent coating",
  supply: "Supplies",
  labor: "Labor",
  credit: "Credit or rebate",
  other: "Other",
  coverage: "Material",
  service: "Service",
  package: "Package",
  custom: "Custom entry",
};

/** How a line of this kind is measured. */
export function measureFor(kind: string, laborUnit?: string | null): Measure {
  if (kind === "service") return laborUnit === "hour" ? "hours" : laborUnit === "sqft" || laborUnit === "lf" ? "sqft" : "each";
  if (kind === "supply" || kind === "other" || kind === "credit" || kind === "custom") return "each";
  if (kind === "air_seal" || kind === "labor") return "hours";
  return "sqft";
}

const r2 = (n: number) => Math.round(n * 100) / 100;
const pos = (n: number | null | undefined) => (typeof n === "number" && Number.isFinite(n) && n > 0 ? n : 0);

/** R-value from a batt name ("R-19 Kraft 15in") or the product's own field. */
export const battR = (p: Pick<QProduct, "r_value" | "name">) => p.r_value ?? (Number(/\bR-?(\d{1,2})/i.exec(p.name)?.[1]) || null);

/** Which labor rate in Settings a line uses. */
export function laborKeyFor(line: Pick<QLine, "kind" | "framing" | "r_value">, p: Pick<QProduct, "labor_key" | "kind" | "r_value" | "name"> | null): string | null {
  if (p?.labor_key) return p.labor_key;
  const kind = p?.kind ?? line.kind;
  switch (kind) {
    case "foam_oc":
    case "foam_cc":
    case "foam_roof":
      return kind;
    case "foam_other":
      return "foam_oc";
    case "blown":
      return line.framing ? (line.framing === "2x4" ? "bibs_2x4" : "bibs_2x6") : "blown_attic";
    case "batt": {
      const r = (p ? battR(p) : null) ?? line.r_value ?? 0;
      return r <= 15 ? "batt_r11_13" : r <= 21 ? "batt_r19" : "batt_r30_38";
    }
    case "bibs_mesh":
      return "bibs_mesh";
    case "intumescent":
      return "intumescent";
    case "removal":
      return "removal";
    case "air_seal":
      return "air_seal";
    case "labor":
      return "prep";
    default:
      return null;
  }
}

export type LineMath = {
  area: number; // sq ft worked on
  bf: number | null;
  units: number | null; // sets, bags or each (with waste; not rounded)
  unit: string | null;
  cost_material: number;
  cost_labor: number; // with the burden
  labor_parts: { name: string; amount: number }[];
  price: number;
  margin: number | null; // %
  /** The margin the price was figured at (the line's own, the item's default, or the quote's target). */
  margin_used: number | null;
  detail: string;
  warn: string | null;
  per_bf: number | null;
  per_sqft: number | null;
};

export const lineArea = (l: Pick<QLine, "measure" | "sqft" | "lf" | "height_ft">) => (l.measure === "lf" ? pos(l.lf) * pos(l.height_ft) : pos(l.sqft));

export function laborOf(rate: LaborRate | undefined, q: { sets: number; area: number; bf: number; hours: number }) {
  if (!rate || rate.rate === null || rate.rate === undefined) return null;
  switch (rate.method) {
    case "per_set":
      return q.sets * rate.rate;
    case "per_sqft":
      return q.area * rate.rate;
    case "per_bf":
      return q.bf * rate.rate;
    case "hourly":
      return (q.hours || (rate.hours_per_unit ? rate.hours_per_unit * q.sets : 0)) * rate.rate;
  }
}

/** The margin used to price a quote: the builder margin for builders (if one is set), else the target. */
export const marginFor = (q: Pick<QuoteParams, "price_level" | "target_margin">, s: Pick<OpsSettings, "builder_margin">) =>
  q.price_level === "builder" && s.builder_margin !== null ? s.builder_margin : q.target_margin;

/**
 * A line's typed price per sq ft. A line is priced one of three ways, whichever was typed last: its margin
 * (margin_pct, blank = the default), a dollar amount (price_locked + price), or a price per sq ft (price_locked +
 * rate; the price follows the square feet). A custom entry's rate is its own (quantity x rate), not this.
 */
export const psfOf = (l: Pick<QLine, "kind" | "price_locked" | "rate">): number | null =>
  l.kind !== "custom" && l.kind !== "credit" && l.price_locked && l.rate !== null && l.rate !== undefined && Number.isFinite(Number(l.rate)) && Number(l.rate) >= 0 ? Number(l.rate) : null;

/** Everything about one line: quantities, cost, and the price at the quote's margin (unless typed in). */
export function lineMath(l: QLine, p: QProduct | null, s: Pick<OpsSettings, "labor" | "builder_margin">, q: QuoteParams, book?: CostBook | null): LineMath {
  if (l.kind === "custom") return customMath(l);
  const hub = book && book.ready ? book : null;
  if (hub) {
    const hp = p ? hub.products.find((x) => x.id === p.id) ?? null : null;
    if (l.kind === "package" || (hp && (hp.category || hp.family || hp.item_type === "service" || hp.kind === "coverage"))) return hubLineMath(l, hp, hub, s, q);
  }
  const kind = p?.kind ?? l.kind;
  const area = lineArea(l);
  const waste = (l.waste_pct ?? p?.waste_pct ?? 0) / 100;
  const burden = 1 + pos(q.burden_pct) / 100;
  const rates = new Map(s.labor.map((x) => [x.key, x]));
  const hours = pos(l.hours);
  let bf: number | null = null;
  let units: number | null = null;
  let unit: string | null = p?.unit ?? null;
  let material = 0;
  let warn: string | null = null;
  const parts: { name: string; amount: number }[] = [];
  const bits: string[] = [];

  const cost = p?.cost ?? null;
  if (p && cost === null && !["removal", "air_seal", "labor", "credit"].includes(kind)) warn = `${p.name} has no cost yet (Settings > Products).`;

  if (isFoamKind(kind)) {
    const depth = pos(l.depth_in);
    bf = area * depth;
    const yieldBf = pos(p?.yield_bf);
    units = yieldBf ? (bf * (1 + waste)) / yieldBf : null;
    unit = "set";
    material = units !== null && cost !== null ? units * cost : 0;
    if (!depth) warn = "Add the depth in inches.";
    else if (!yieldBf) warn = `${p?.name ?? "This foam"} has no yield per set.`;
    if (depth) bits.push(`${depth}" ${(KIND_LABEL[kind] ?? "foam").toLowerCase()}`);
    if (l.r_value) bits.push(`R-${l.r_value}`);
  } else if (kind === "blown") {
    const chart = chartFor(p?.coverage_key ?? (p ? chartKeyFor(p.name) : null));
    if (l.framing) {
      const row = chart ? wallRow(chart, l.framing, l.r_value) : null;
      units = row ? ((area * row.bags_per_1000) / 1000) * (1 + waste) : null;
      if (row) bits.push(`${l.framing} walls dense-packed, R-${row.r}`);
      else warn = chart ? `${chart.product} has no ${l.framing} wall coverage.` : "Pick a blown product with a coverage chart.";
    } else {
      const row = chart ? atticRow(chart, l.r_value) : null;
      units = row ? ((area * row.bags_per_1000) / 1000) * (1 + waste) : null;
      if (row) bits.push(`R-${row.r} at ${row.inches}" (${row.bags_per_1000} bags per 1,000 sq ft)`);
      else warn = !l.r_value ? "Pick the R-value." : chart ? null : "Pick a blown product with a coverage chart.";
    }
    unit = "bag";
    material = units !== null && cost !== null ? units * cost : 0;
  } else if (kind === "batt") {
    const per = pos(p?.sqft_per_unit);
    units = per ? (area * (1 + waste)) / per : null;
    unit = p?.unit || "bag";
    material = units !== null && cost !== null ? units * cost : 0;
    const r = p ? battR(p) : l.r_value;
    if (r) bits.push(`R-${r} batts`);
    if (!per) warn = `${p?.name ?? "This batt"} needs its sq ft per bag (Settings > Products).`;
  } else if (["coating", "intumescent"].includes(kind)) {
    const per = pos(p?.sqft_per_unit);
    units = per ? (area * (1 + waste)) / per : null;
    material = units !== null && cost !== null ? units * cost : 0;
  } else if (["supply", "other"].includes(kind)) {
    units = pos(l.qty);
    unit = p?.unit ?? "each";
    material = cost !== null ? units * cost : 0;
  } else if (kind === "credit") {
    units = null;
  }

  // Labor: the rate for this kind of work in Settings, plus mesh for blown walls (paid on its own).
  const key = laborKeyFor(l, p);
  const sets = unit === "set" ? units ?? 0 : 0;
  const main = laborOf(key ? rates.get(key) : undefined, { sets, area, bf: bf ?? 0, hours });
  if (main !== null && main !== undefined) parts.push({ name: rates.get(key!)?.name ?? "Labor", amount: main });
  else if (key && !["credit"].includes(kind) && (area || hours || sets)) {
    const r = rates.get(key);
    if (r && r.rate === null) warn = warn ?? `No labor rate for ${r.name} (Settings > Pricing).`;
  }
  if (kind === "blown" && l.framing) {
    const mesh = laborOf(rates.get("bibs_mesh"), { sets: 0, area, bf: 0, hours: 0 });
    if (mesh) parts.push({ name: rates.get("bibs_mesh")?.name ?? "Mesh", amount: mesh });
  }
  const labor = parts.reduce((a, x) => a + x.amount, 0) * burden;
  const costAll = material + labor;

  const m = l.margin_pct ?? marginFor(q, s);
  const psf = psfOf(l);
  let price = l.price;
  if (psf !== null && area > 0 && kind !== "credit") price = r2(psf * area);
  else if (!l.price_locked && kind !== "credit") price = m !== null && m < 100 ? r2(costAll / (1 - m / 100)) : r2(l.price || 0);
  if (kind === "credit") price = -Math.abs(l.price || 0);
  const margin = price > 0 ? ((price - costAll) / price) * 100 : null;
  if (area && ["foam_oc", "foam_cc", "foam_roof", "foam_other", "blown", "batt", "removal", "coating", "intumescent"].includes(kind)) bits.unshift(`${Math.round(area).toLocaleString("en-US")} sq ft`);
  if (kind === "supply" || kind === "other") bits.unshift(`${pos(l.qty).toLocaleString("en-US")} ${p?.unit ?? "each"}`);
  if (hours && (kind === "air_seal" || kind === "labor")) bits.unshift(`${hours} hr`);

  return {
    area,
    bf,
    units,
    unit,
    cost_material: r2(material),
    cost_labor: r2(labor),
    labor_parts: parts.map((x) => ({ ...x, amount: r2(x.amount * burden) })),
    price,
    margin,
    margin_used: m,
    detail: bits.join(" · "),
    warn,
    per_bf: bf && price ? price / bf : null,
    per_sqft: area && price ? price / area : null,
  };
}

/** A custom entry: quantity x rate is the price; quantity x your cost (if typed) is the cost. */
function customMath(l: QLine): LineMath {
  const qty = pos(l.qty);
  const price = r2(qty * pos(l.rate));
  const cost = r2(qty * pos(l.unit_cost));
  return {
    area: 0,
    bf: null,
    units: qty || null,
    unit: l.unit || "each",
    cost_material: cost,
    cost_labor: 0,
    labor_parts: [],
    price,
    margin: price > 0 && cost > 0 ? ((price - cost) / price) * 100 : null,
    margin_used: null,
    detail: qty ? `${qty.toLocaleString("en-US")} ${l.unit || "each"}` : "", // (the rate shows only on a line-item bid)
    warn: !qty ? "Type the quantity." : !pos(l.rate) ? "Type the rate." : null,
    per_bf: null,
    per_sqft: null,
  };
}

// ------------------------------------------------------------------ Cost HUB lines (0136)
/** The margin a line is priced at: its own, else the builder margin for builders, else the item's default, else the quote's. */
export function lineMargin(l: Pick<QLine, "margin_pct">, itemDefault: number | null, q: Pick<QuoteParams, "price_level" | "target_margin">, s: Pick<OpsSettings, "builder_margin">): number | null {
  if (l.margin_pct !== null && l.margin_pct !== undefined) return l.margin_pct;
  if (q.price_level === "builder" && s.builder_margin !== null) return s.builder_margin;
  return itemDefault ?? q.target_margin;
}

/** A line priced from the Cost HUB: its material and waste, its labor (by depth, R-value or framing), its margin. */
function hubLineMath(l: QLine, hp: HubProduct | null, book: CostBook, s: Pick<OpsSettings, "labor" | "builder_margin">, q: QuoteParams): LineMath {
  const kind = l.kind === "package" ? "package" : hp?.kind ?? l.kind;
  const area = lineArea(l);
  const burden = 1 + pos(q.burden_pct) / 100;
  const waste = (l.waste_pct ?? hp?.waste_pct ?? 0) / 100;
  const cost = hp ? stockCost(hp) : null;
  const parts: { name: string; amount: number }[] = [];
  const bits: string[] = [];
  let material = 0;
  let units: number | null = null;
  let unit: string | null = hp?.unit ?? null;
  let bf: number | null = null;
  let warn: string | null = hp && cost === null && hp.item_type !== "service" ? `${hp.name} has no cost yet (Cost HUB).` : null;
  let itemDefault: number | null = hp ? itemMargin(hp) : null;
  const sq = (n: number) => `${Math.round(n).toLocaleString("en-US")} sq ft`;

  if (kind === "package") {
    const pkg = book.packages.find((x) => x.id === l.package_id) ?? null;
    if (!pkg) warn = "Pick a package (Cost HUB › Item packages).";
    else {
      const pm = packageMath(book, pkg);
      const qty = pkg.measure === "lf" ? pos(l.lf) : area;
      material = (pm.material + pm.waste) * qty;
      if (pm.labor) parts.push({ name: "Labor", amount: pm.labor * qty });
      itemDefault = pkg.margin_pct ?? 40;
      unit = null;
      if (qty) bits.push(pkg.measure === "lf" ? `${Math.round(qty).toLocaleString("en-US")} linear ft` : sq(qty));
      bits.push(pkg.name);
      if (pm.missing.length) warn = `Missing in the Cost HUB: ${pm.missing.join(", ")}.`;
    }
  } else if (hp && hp.item_type === "service") {
    const u = hp.labor_unit ?? "sqft";
    const qty = u === "sqft" ? area : u === "lf" ? pos(l.lf) || area : u === "hour" ? pos(l.hours) : pos(l.qty) || (u === "job" ? 1 : 0);
    if (hp.labor_rate === null) warn = `${hp.name} has no labor cost yet (Cost HUB › Services).`;
    parts.push({ name: hp.name, amount: pos(hp.labor_rate) * qty });
    material = pos(hp.overhead) * qty; // overhead (dump fees, bags…) counts with materials
    units = u === "sqft" || u === "lf" ? null : qty; // (sq ft is already in the detail)
    unit = u === "sqft" ? "sq ft" : u === "lf" ? "linear ft" : u === "hour" ? "hour" : u;
    if (qty) bits.push(u === "sqft" ? sq(qty) : `${qty.toLocaleString("en-US")} ${unit}`);
  } else if (hp && isFoamKind(hp.kind)) {
    const depth = pos(l.depth_in);
    bf = area * depth;
    const y = pos(hp.yield_bf);
    // A depth with its own coverage (the product's coverage chart) wins over the yield.
    const cov = depth ? book.depths.find((d) => d.product_id === hp.id && Math.abs(d.depth_in - depth) < 0.001)?.coverage_sqft ?? null : null;
    units = cov ? (area * (1 + waste)) / cov : y ? (bf * (1 + waste)) / y : null;
    unit = "set";
    material = units !== null && cost !== null ? units * cost : 0;
    if (!depth) warn = "Add the depth in inches.";
    else if (!y && !cov) warn = `${hp.name} has no yield per set (Cost HUB › Spray foam).`;
    else parts.push({ name: "Spray labor", amount: foamLaborSqft(book, hp, depth) * area });
    if (area) bits.push(sq(area));
    if (depth) bits.push(`${depth}" ${(KIND_LABEL[hp.kind] ?? "foam").toLowerCase()}`);
    const r = l.r_value ?? book.depths.find((d) => d.product_id === hp.id && Math.abs(d.depth_in - depth) < 0.001)?.r_value ?? null;
    if (r) bits.push(`R-${r}`);
  } else if (hp && usesChart(book, hp)) {
    // Its own coverage chart (loose fill and the like): the row at the line's depth or R-value.
    const row = chartRow(chartOf(book, hp.id), l.depth_in, l.r_value);
    const cov = row?.coverage_sqft ?? (pos(hp.sqft_per_unit) || null);
    units = cov ? (area * (1 + waste)) / cov : null;
    unit = hp.unit || "bag";
    material = units !== null && cost !== null ? units * cost : 0;
    const lab = row?.labor_sqft ?? (hp.labor_unit === "sqft" ? pos(hp.labor_rate) : 0);
    if (lab) parts.push({ name: "Labor", amount: lab * area });
    const at = row ? (row.r_value ? `R-${row.r_value}` : `${row.depth_in}"`) : "";
    if (!row) warn = warn ?? "Pick the depth or R-value from the coverage chart.";
    else if (!cov) warn = warn ?? `${hp.name} has no coverage at ${at} (its coverage chart in the Cost HUB).`;
    else if (!lab) warn = warn ?? `${hp.name} has no labor at ${at} (its coverage chart in the Cost HUB).`;
    if (area) bits.push(sq(area));
    if (row) bits.push(`${row.r_value ? `R-${row.r_value} at ` : ""}${row.depth_in}"`);
  } else if (hp && (hp.family === "batt" || hp.kind === "batt")) {
    const per = pos(hp.sqft_per_unit);
    units = per ? (area * (1 + waste)) / per : null;
    unit = hp.unit || "bag";
    material = units !== null && cost !== null ? units * cost : 0;
    const r = hp.r_value ?? battR(hp) ?? l.r_value;
    const row = book.rates.find((x) => x.family === "batt" && x.r_value === Number(r)) ?? (r ? rateRow(book, "batt", r) : null);
    if (!per) warn = warn ?? `${hp.name} needs its sq ft per bag (Cost HUB › Batts).`;
    if (row?.labor_sqft === null || !row) warn = warn ?? `No batt labor for R-${r ?? "?"} (Cost HUB › Batts).`;
    if (row) {
      parts.push({ name: "Friction fit", amount: pos(row.labor_sqft) * area });
      if (hp.facing === "faced" && pos(row.staple_sqft)) parts.push({ name: "Face staple", amount: pos(row.staple_sqft) * area });
    }
    if (area) bits.push(sq(area));
    if (r) bits.push(`R-${r} ${hp.facing === "faced" ? "kraft faced " : hp.facing === "unfaced" ? "unfaced " : ""}batts`);
  } else if (hp && isFamily(hp.family)) {
    // Blown-in: attic by R-value, or walls / floors by framing (dense pack).
    const fam: Family = l.framing ? (hp.family === "loose_fg" ? "dense_fg" : hp.family === "loose_cell" ? "dense_cell" : hp.family) : hp.family;
    const row = rateRow(book, fam, l.r_value, l.framing);
    const chart = chartFor(hp.coverage_key ?? null);
    const crow = chart ? (l.framing ? wallRow(chart, l.framing, l.r_value) : atticRow(chart, l.r_value)) : null;
    const per1000 = crow ? crow.bags_per_1000 : row?.coverage_sqft ? 1000 / row.coverage_sqft : null;
    units = per1000 ? ((area * per1000) / 1000) * (1 + waste) : null;
    unit = hp.unit || "bag";
    material = units !== null && cost !== null ? units * cost : 0;
    if (!row) warn = warn ?? (l.framing ? `No ${l.framing} dense pack row in the Cost HUB (Net & blow).` : l.r_value ? `No R-${l.r_value} row in the Cost HUB (Blown-in).` : "Pick the R-value.");
    else if (row.labor_sqft === null) warn = warn ?? `No labor for ${FAMILY_LABEL[fam].toLowerCase()} R-${row.r_value} (Cost HUB).`;
    if (row) parts.push({ name: l.framing ? "Net & blow" : "Blowing", amount: pos(row.labor_sqft) * area });
    if (area) bits.push(sq(area));
    if (row) bits.push(l.framing ? `${l.framing} dense pack, R-${row.r_value}` : `R-${row.r_value}${row.depth_in ? ` at ${row.depth_in}"` : ""}`);
  } else if (hp) {
    // Priced by the sq ft it covers (caulk, can foam, mesh, poly…) or by the each.
    const per = pos(hp.sqft_per_unit);
    if (per && l.measure !== "each") {
      units = (area * (1 + waste)) / per;
      if (area) bits.push(sq(area));
    } else {
      units = pos(l.qty);
      if (units) bits.push(`${units.toLocaleString("en-US")} ${hp.unit}`);
    }
    material = cost !== null ? units * cost : 0;
    const u = hp.labor_unit ?? "sqft";
    const lab = pos(hp.labor_rate) * (u === "sqft" ? area : u === "unit" ? units : u === "hour" ? pos(l.hours) : u === "lf" ? pos(l.lf) : 0);
    if (lab) parts.push({ name: "Labor", amount: lab });
  }

  const labor = parts.reduce((a, x) => a + x.amount, 0) * burden;
  const costAll = material + labor;
  const m = lineMargin(l, itemDefault, q, s);
  const psf = psfOf(l);
  let price = l.price;
  if (psf !== null && area > 0) price = r2(psf * area);
  else if (!l.price_locked) price = m !== null && m < 100 ? r2(costAll / (1 - m / 100)) : r2(l.price || 0);
  const margin = price > 0 ? ((price - costAll) / price) * 100 : null;
  return {
    area,
    bf,
    units,
    unit,
    cost_material: r2(material),
    cost_labor: r2(labor),
    labor_parts: parts.map((x) => ({ ...x, amount: r2(x.amount * burden) })),
    price,
    margin,
    margin_used: m,
    detail: bits.join(" · "),
    warn,
    per_bf: bf && price ? price / bf : null,
    per_sqft: area && price ? price / area : null,
  };
}

/** price: the work (and any minimum job charge), before the surcharge. surcharge: its amount. tax: on both. */
/** price: before the discount (discount: the amount off). total = price - discount + surcharge + tax. */
export type OptionTotals = { price: number; discount: number; surcharge: number; cost: number; margin: number | null; min_adj: number; tax: number; total: number; deposit: number };
export type AddonTotals = { price: number; discount: number; surcharge: number; cost: number; tax: number; total: number };
export type QuoteTotals = {
  options: Record<string, OptionTotals>;
  addons: Record<string, AddonTotals>;
  below_floor: string[];
  /** The quote's surcharge, when it has one (invoices show it the same way the proposal did). */
  surcharge?: { pct: number; show: boolean; label: string };
  /** The quote's discount, when it has one (0163). */
  discount?: { pct: number; label: string };
};

/** The tax on a line: all of it, or just the materials' share (if labor isn't taxed). */
function taxOf(price: number, mat: number, lab: number, q: QuoteParams) {
  if (q.tax_exempt || !q.tax_rate) return 0;
  const taxable = q.tax_labor || mat + lab <= 0 ? price : price * (mat / (mat + lab));
  return r2((taxable * q.tax_rate) / 100);
}

/** Option totals, add-on totals, and which options are under the lowest margin. */
export function quoteTotals(options: QOption[], lines: QLine[], q: QuoteParams): QuoteTotals {
  const out: QuoteTotals = { options: {}, addons: {}, below_floor: [] };
  const sp = Math.min(100, pos(q.surcharge_pct));
  // The surcharge is a share of the price, taxed like the work it's on.
  const sur = (price: number) => (sp ? r2((price * sp) / 100) : 0);
  if (sp) out.surcharge = { pct: sp, show: q.surcharge_show !== false, label: surchargeName(q.surcharge_label) };
  // The discount comes off the price first (the surcharge and the tax are on what's left).
  const dp = Math.min(100, pos(q.discount_pct));
  const off = (price: number) => (dp ? r2((price * dp) / 100) : 0);
  const keep = 1 - dp / 100;
  if (dp) out.discount = { pct: dp, label: discountName(q.discount_label) };
  for (const o of options) {
    const mine = lines.filter((l) => l.option_id === o.id);
    let price = mine.reduce((a, l) => a + l.price, 0);
    const cost = mine.reduce((a, l) => a + l.cost_material + l.cost_labor, 0);
    let tax = mine.reduce((a, l) => a + taxOf(l.price, l.cost_material, l.cost_labor, q), 0);
    const min = pos(q.min_job);
    const minAdj = price > 0 && min > price ? r2(min - price) : 0;
    if (minAdj) {
      tax += taxOf(minAdj, 1, 0, { ...q, tax_labor: true });
      price += minAdj;
    }
    price = r2(price);
    const discount = off(price);
    const net = r2(price - discount);
    const surcharge = sur(net);
    tax = r2(tax * keep);
    tax = r2(tax + sur(tax));
    const total = r2(net + surcharge + tax);
    // The margin on the work itself, after the discount (the surcharge is on top of it).
    const margin = net > 0 ? ((net - cost) / net) * 100 : null;
    out.options[o.id] = { price, discount, surcharge, cost: r2(cost), margin, min_adj: minAdj, tax, total, deposit: r2((total * pos(q.deposit_pct)) / 100) };
    if (q.floor_margin !== null && margin !== null && margin < q.floor_margin - 0.0001) out.below_floor.push(o.id);
  }
  for (const l of lines.filter((x) => x.option_id === null)) {
    const price = r2(l.price);
    const discount = off(price);
    const net = r2(price - discount);
    const base = r2(taxOf(l.price, l.cost_material, l.cost_labor, q) * keep);
    const surcharge = sur(net);
    const tax = r2(base + sur(base));
    out.addons[l.id] = { price, discount, surcharge, cost: r2(l.cost_material + l.cost_labor), tax, total: r2(net + surcharge + tax) };
  }
  return out;
}

export const money = (n: number | null | undefined, cents = true) =>
  n === null || n === undefined || !Number.isFinite(n) ? "–" : n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: cents ? 2 : 0, maximumFractionDigits: cents ? 2 : 0 });
export const pct = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? "–" : `${n.toFixed(1)}%`);

/** A blank line of a kind, ready to fill in. */
export function newLine(o: Partial<QLine> & { id: string }): QLine {
  const kind = o.kind ?? "other";
  return {
    option_id: null,
    sort: 0,
    area_code: null,
    product_id: null,
    kind,
    name: KIND_LABEL[kind] ?? "Item",
    detail: null,
    measure: measureFor(kind),
    sqft: null,
    lf: null,
    height_ft: null,
    qty: null,
    depth_in: null,
    r_value: null,
    framing: null,
    hours: null,
    waste_pct: null,
    units: null,
    unit: null,
    bf: null,
    cost_material: 0,
    cost_labor: 0,
    price: 0,
    price_locked: false,
    takeoff_item_id: null,
    ...o,
  };
}

/** Recomputes every line (sizes, costs and prices) for saving or showing. */
export function priceLines(lines: QLine[], products: Map<string, QProduct>, s: Pick<OpsSettings, "labor" | "builder_margin">, q: QuoteParams, book?: CostBook | null): QLine[] {
  return lines.map((l) => {
    const p = l.product_id ? products.get(l.product_id) ?? null : null;
    const m = lineMath(l, p, s, q, book);
    return {
      ...l,
      kind: p?.kind ?? l.kind,
      detail: m.detail || l.detail,
      bf: m.bf === null ? null : Math.round(m.bf * 10) / 10,
      units: m.units === null ? null : Math.round(m.units * 1000) / 1000,
      unit: m.unit,
      cost_material: m.cost_material,
      cost_labor: m.cost_labor,
      price: m.price,
    };
  });
}

// ------------------------------------------------------------------ alike lines: one line per assembly and depth
/** The assembly a line is for, from its name: "Roof line · 4/12: ambi-seal 5.0" is "Roof line". */
export function assemblyLabel(name: string): string {
  const n = (name ?? "").trim();
  const dot = n.indexOf(" · ");
  if (dot > 0) return n.slice(0, dot).trim();
  const colon = n.indexOf(": ");
  return colon > 0 ? n.slice(0, colon).trim() : n;
}

/** Lines that are the same work: same assembly, product (or package), depth, R-value, framing, measure, work area,
 *  waste and pricing (the same margin, a price per sq ft, or typed dollar amounts). Custom entries and credits never. */
function alikeKey(l: QLine, label: string): string | null {
  if (l.kind === "custom" || l.kind === "credit" || !label) return null;
  const psf = psfOf(l);
  const pricing = psf !== null ? `psf:${psf}` : l.price_locked ? "$" : `m:${l.margin_pct ?? ""}`;
  return [label.toLowerCase(), l.option_id ?? "", l.kind, l.product_id ?? "", l.package_id ?? "", l.service_id ?? "", l.depth_in ?? "", l.r_value ?? "", l.framing ?? "", l.measure, l.area_code ?? "", l.waste_pct ?? "", pricing].join("|");
}

const addN = (a: number | null | undefined, b: number | null | undefined) => (a === null || a === undefined ? b ?? null : b === null || b === undefined ? a : Math.round((Number(a) + Number(b)) * 100) / 100);

/**
 * Alike lines as one line (it keeps the first one's place, id, wording and pricing): the square feet, linear feet,
 * counts and hours added up, and typed dollar amounts too. A combined line is named for its assembly
 * ("Roof line: ambi-seal 5.0 open cell foam"); renameAll names every line that way (a takeoff coming in).
 */
export function combineAlike(lines: QLine[], labelOf: (l: QLine) => string = (l) => assemblyLabel(l.name), renameAll = false): { lines: QLine[]; merged: number; groups: { label: string; count: number }[] } {
  const keyed = lines.map((l) => {
    const label = labelOf(l);
    return { l, label, key: alikeKey(l, label) };
  });
  const count = new Map<string, number>();
  for (const x of keyed) if (x.key) count.set(x.key, (count.get(x.key) ?? 0) + 1);
  const out: QLine[] = [];
  const by = new Map<string, QLine>();
  let merged = 0;
  for (const { l, label, key } of keyed) {
    const had = key ? by.get(key) : undefined;
    if (had) {
      merged++;
      had.sqft = addN(had.sqft, l.sqft);
      had.lf = addN(had.lf, l.lf);
      had.qty = addN(had.qty, l.qty);
      had.hours = addN(had.hours, l.hours);
      if (had.price_locked && psfOf(had) === null) had.price = Math.round((had.price + l.price) * 100) / 100;
      had.attach_docs = !!had.attach_docs || !!l.attach_docs;
      continue;
    }
    const many = key ? (count.get(key) ?? 0) > 1 : false;
    const tail = l.name.includes(": ") ? l.name.slice(l.name.indexOf(": ")) : "";
    const line = key && (many || renameAll) ? { ...l, name: `${label}${tail}`.slice(0, 160) } : { ...l };
    if (key) by.set(key, line);
    out.push(line);
  }
  const groups = [...count.entries()].filter(([, n]) => n > 1).map(([k, n]) => ({ label: keyed.find((x) => x.key === k)!.label, count: n }));
  return { lines: out, merged, groups };
}
