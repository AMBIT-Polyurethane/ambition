"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { applyDefaultLabor, fillAmbitPrices, loadCostBook, seedCostHub, seedServices } from "@/lib/ops/cost-hub-server";
import { CATEGORIES, FAMILY_LABEL, UNITS, USES_LABEL, WASTE_PCT, battMaker, battMakerLabel, ccR, depthsFor, isFamily, marginDefault, ocR, type BattMaker, type Family, type ServiceUses } from "@/lib/ops/cost-hub";
import { ANY_AREA, areaTextsOf } from "@/lib/ops/area-text";
import { chartFor } from "@/lib/ops/coverage";

// AMBIT-OPS Cost HUB (0136): every change to the price book. Owner and office only (the database checks too).

type Res = { ok: true; id?: string; note?: string } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = (v: unknown, lo: number, hi: number): number | null => {
  const t = String(v ?? "").replace(/[$,%\s]/g, "");
  if (!t) return null;
  const x = Number(t);
  return Number.isFinite(x) && x >= lo && x <= hi ? x : NaN;
};
const bad = (x: number | null) => x !== null && Number.isNaN(x);
const t = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const needs136 = (m: string) => (/ops_cost|item_type|buy_unit|buy_cost|family|preset|margin_pct|labor_rate|column|relation/i.test(m) ? "The Cost HUB needs database update 0136 first." : m);
const done = () => {
  revalidatePath("/ops/cost-hub");
  revalidatePath("/ops/setup/cost");
};
const unitOk = (u: string) => (UNITS as readonly string[]).includes(u) || /^[a-z][a-z \-]{0,19}$/i.test(u);

async function markSetup(patch: Record<string, unknown>) {
  const { supabase } = await requireOps(opsCan.manage);
  await supabase.rpc("ops_save_settings", { p_patch: patch });
}

/** First time: AMBIT's catalog and starting numbers, with AMBIT's labor ("Use default labor entries") or blank labor. */
export async function setupCostHub(labor: boolean): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const s = (ws.company.ops_settings ?? {}) as { bid_yields?: { oc?: number; cc?: number } };
  const r = await seedCostHub(supabase, ws.company.id, { labor, yields: { oc: s.bid_yields?.oc ?? null, cc: s.bid_yields?.cc ?? null }, supplier: ws.supplier?.name });
  if (!r.ok) return { ok: false, error: needs136(r.error) };
  await markSetup({ cost_hub_labor: labor ? "default" : "own" });
  done();
  return { ok: true, note: labor ? "AMBIT's default labor is filled in. Change any line." : "Everything is loaded with the labor left blank for you to fill in." };
}

/** Puts AMBIT's starting labor on every line (your own per-depth foam labor is cleared). */
export async function restoreDefaultLabor(): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const r = await applyDefaultLabor(supabase, ws.company.id);
  if (!r.ok) return { ok: false, error: needs136(r.error ?? "That didn't save.") };
  await markSetup({ cost_hub_labor: "default" });
  done();
  return { ok: true, note: "AMBIT's default labor is back on every line." };
}

/** Every AMBIT product's cost from the contractor's AMBIT prices (never over a cost they typed). */
export async function refreshAmbitPricing(): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const from = ws.supplier?.name ?? "AMBIT";
  const r = await fillAmbitPrices(supabase, ws.company.id, from);
  if (!r.ok) return { ok: false, error: /ops_ambit_prices|function/i.test(r.error ?? "") ? "This needs database update 0137 first." : r.error ?? "That didn't work." };
  done();
  return { ok: true, note: r.filled ? `${r.filled} cost${r.filled === 1 ? "" : "s"} filled in from your ${from} prices.` : `No ${from} prices to fill in (costs you typed yourself are left alone).` };
}

/** Onboarding step 4 is done: on to the onboarding call. */
export async function finishCostSetup() {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const book = await loadCostBook(supabase, ws.company.id);
  if (!book.ready) redirect(`/ops/setup/cost?err=${encodeURIComponent("Start the Cost HUB first: use AMBIT's default labor or enter your own.")}`);
  await supabase.rpc("ops_save_settings", { p_patch: { cost_hub_at: new Date().toISOString(), reviewed: { ...((((ws.company.ops_settings ?? {}) as Record<string, unknown>).reviewed as object) ?? {}), products: true, labor: true } } });
  revalidatePath("/ops");
  redirect(`/ops?msg=${encodeURIComponent("Cost HUB saved. Last step: schedule your onboarding.")}`);
}

// ------------------------------------------------------------------ items (products and services)
export type ItemInput = {
  id?: string | null;
  item_type: "product" | "service";
  name: string;
  sku: string;
  category: string;
  foam_kind?: string; // foam_oc | foam_cc | foam_roof (spray foam only)
  labor_from?: "own" | "batt" | "loose"; // insulation: its own labor, batt labor by R-value, or attic loose-fill by R-value
  r_value?: string;
  facing?: string;
  buy_unit: string;
  stock_unit: string;
  buy_cost: string;
  conv: string; // how many: "stock_per_buy" or "buy_per_stock"
  conv_dir: "stock_per_buy" | "buy_per_stock";
  coverage: string; // sq ft per stocked unit
  yield_bf?: string;
  labor_rate: string;
  labor_unit: string;
  overhead: string;
  waste_pct: string;
  margin_pct: string;
  /** Proposal wording by work area code, "*" for any work area, with {depth} {r} {area} {product} (0144). Sent only
   * when it was changed, so saving still works before 0144 is run. */
  area_texts?: Record<string, string>;
  /** The coverage chart (0145): one row per depth, with its R-value, labor per sq ft and sq ft per stocked unit.
   * Sent only when it was opened. Loose fill and the like: the whole chart (rows left out are removed). Spray foam:
   * the rows shown, and chart_remove lists depths taken out. */
  chart?: { depth: string; r: string; labor: string; coverage: string }[];
  chart_remove?: number[];
};

type ChartRow = { depth_in: number; r_value: number | null; labor_sqft: number | null; coverage_sqft: number | null };
const needs145 = "Coverage per row of a chart needs database update 0145 first.";

function readChart(rows: NonNullable<ItemInput["chart"]>): ChartRow[] | string {
  const out: ChartRow[] = [];
  for (const c of rows.slice(0, 200)) {
    const d = num(c.depth, 0.01, 99);
    const r = num(String(c.r ?? "").replace(/^\s*r\s*-?/i, ""), 0, 200);
    const lab = num(c.labor, 0, 1000);
    const cov = num(c.coverage, 0.01, 10000000);
    if ([d, r, lab, cov].some(bad)) return "Check the coverage chart: depth (inches), R-value, labor per sq ft and coverage are numbers.";
    if (d === null) {
      if (r === null && lab === null && cov === null) continue;
      return `Type the depth on the chart row${r !== null ? ` for R-${r}` : ""}.`;
    }
    const depth = Math.round(d * 100) / 100;
    if (out.some((x) => Math.abs(x.depth_in - depth) < 0.001)) return `Two chart rows are ${depth}": keep one.`;
    out.push({ depth_in: depth, r_value: r === null ? null : Math.round(r * 10) / 10, labor_sqft: lab, coverage_sqft: cov });
  }
  return out.sort((a, b) => a.depth_in - b.depth_in);
}

/** Saves a product's chart rows (and takes out the ones removed). */
async function saveChart(supabase: Awaited<ReturnType<typeof requireOps>>["supabase"], companyId: string, productId: string, foam: boolean, rows: ChartRow[], remove: number[]): Promise<string | null> {
  const depths = rows.map((r) => r.depth_in);
  if (foam) {
    const gone = remove.filter((d) => Number.isFinite(d) && !depths.some((x) => Math.abs(x - d) < 0.001)).slice(0, 200);
    if (gone.length) {
      const { error } = await supabase.from("ops_cost_depths").delete().eq("product_id", productId).in("depth_in", gone);
      if (error) return error.message;
    }
  } else {
    // The whole chart was on screen: anything not in it goes.
    let q = supabase.from("ops_cost_depths").delete().eq("product_id", productId);
    if (depths.length) q = q.not("depth_in", "in", `(${depths.join(",")})`);
    const { error } = await q;
    if (error) return error.message;
  }
  if (!rows.length) return null;
  const full = rows.map((r) => ({ company_id: companyId, product_id: productId, ...r }));
  let { error } = await supabase.from("ops_cost_depths").upsert(full, { onConflict: "product_id,depth_in" });
  if (error && /coverage_sqft/.test(error.message)) {
    // Before 0145: depth, R-value and labor still save; coverage can't.
    if (rows.some((r) => r.coverage_sqft !== null)) return needs145;
    ({ error } = await supabase.from("ops_cost_depths").upsert(full.map(({ coverage_sqft: _c, ...x }) => x), { onConflict: "product_id,depth_in" }));
  }
  return error ? error.message : null;
}

export async function saveItem(input: ItemInput): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const service = input.item_type === "service";
  const name = t(input.name, 120);
  if (!name) return { ok: false, error: "Type the item's name." };
  const category = CATEGORIES.some((c) => c.key === input.category) || (ws.settings.product_categories ?? []).some((c) => c.key === input.category) ? input.category : "other";
  const laborUnit = t(input.labor_unit, 20) || "sqft";
  const labor = num(input.labor_rate, 0, 100000);
  const overhead = num(input.overhead, 0, 100000);
  const waste = num(input.waste_pct, 0, 90);
  const margin = num(input.margin_pct, 0, 95);
  if ([labor, overhead, waste, margin].some(bad)) return { ok: false, error: "Check the numbers: labor, overhead, waste (0 to 90%) and margin (0 to 95%)." };

  const chart = input.chart && !service ? readChart(input.chart) : null;
  if (typeof chart === "string") return { ok: false, error: chart };
  const withChart = !!chart && chart.length > 0 && input.category !== "foam";

  let row: Record<string, unknown>;
  if (service) {
    if (labor === null) return { ok: false, error: "Type the labor cost (what you pay per unit)." };
    row = { item_type: "service", kind: "service", category, unit: laborUnit, labor_rate: labor, labor_unit: laborUnit, overhead, waste_pct: 0, buy_unit: null, buy_cost: null, buy_per_stock: null, cost: null, sqft_per_unit: null };
  } else {
    const buyUnit = t(input.buy_unit, 20).toLowerCase() || "each";
    const stockUnit = t(input.stock_unit, 20).toLowerCase() || buyUnit;
    if (!unitOk(buyUnit) || !unitOk(stockUnit)) return { ok: false, error: "A unit can only be letters (for example bag, tube or bundle)." };
    const buyCost = num(input.buy_cost, 0, 1000000);
    const conv = buyUnit === stockUnit ? 1 : num(input.conv, 0.000001, 1000000);
    const coverage = num(input.coverage, 0, 10000000);
    if ([buyCost, conv, coverage].some(bad)) return { ok: false, error: "Check the cost, the unit conversion and the coverage." };
    if (buyUnit !== stockUnit && conv === null) return { ok: false, error: `Type how many ${input.conv_dir === "stock_per_buy" ? `${stockUnit}s are in one ${buyUnit}` : `${buyUnit}s are in one ${stockUnit}`}.` };
    const perStock = buyUnit === stockUnit ? 1 : input.conv_dir === "stock_per_buy" ? 1 / (conv as number) : (conv as number);
    const stockCostV = buyCost === null ? null : Math.round(buyCost * perStock * 100) / 100;
    let kind = coverage ? "coverage" : "supply";
    let family: Family | null = null;
    let r: number | null = null;
    let facing: string | null = null;
    let yieldBf: number | null = null;
    if (category === "foam") {
      kind = ["foam_oc", "foam_cc", "foam_roof"].includes(input.foam_kind ?? "") ? (input.foam_kind as string) : "foam_oc";
      yieldBf = num(input.yield_bf, 100, 100000);
      if (yieldBf === null || bad(yieldBf)) return { ok: false, error: "Type the foam's yield (board feet per set)." };
    } else if (input.labor_from === "batt") {
      kind = "batt";
      family = "batt";
      r = num(input.r_value, 1, 99);
      if (r === null || bad(r)) return { ok: false, error: "Pick the batt's R-value: it takes that R-value's labor." };
      facing = input.facing === "faced" ? "faced" : "unfaced";
      if (!coverage) return { ok: false, error: "Type the sq ft one bag covers." };
    } else if (input.labor_from === "loose" && !withChart) {
      kind = "blown";
      family = category === "cellulose" ? "loose_cell" : "loose_fg";
    }
    // Its own coverage chart: priced by the sq ft, from the row a quote line picks.
    if (withChart) kind = "coverage";
    row = {
      item_type: "product",
      kind,
      category,
      unit: stockUnit,
      buy_unit: buyUnit,
      buy_cost: buyCost,
      buy_per_stock: Math.round(perStock * 1000000) / 1000000,
      cost: stockCostV,
      cost_source: "manual",
      sqft_per_unit: coverage,
      family,
      r_value: r,
      facing,
      ...(yieldBf !== null ? { yield_bf: yieldBf, lb_per_set: buyUnit === "lb" ? perStock : null } : {}),
      labor_rate: kind.startsWith("foam") ? labor ?? 475 : labor,
      labor_unit: kind.startsWith("foam") ? (["set", "bf", "sqft"].includes(laborUnit) ? laborUnit : "set") : withChart ? "sqft" : laborUnit,
      overhead: null,
      waste_pct: waste ?? 10,
    };
  }
  row = { ...row, name, sku: t(input.sku, 40) || null, margin_pct: margin ?? marginDefault(category), active: true, updated_at: new Date().toISOString() };

  const id = input.id && UUID.test(input.id) ? input.id : null;
  if (input.area_texts) row.area_descriptions = cleanTexts(input.area_texts);
  if (id) {
    const { error } = await supabase.from("ops_products").update(row).eq("id", id);
    if (error) return { ok: false, error: /area_descriptions/.test(error.message) ? needs144(error.message) : needs136(error.message) };
    if (chart) {
      const ce = await saveChart(supabase, ws.company.id, id, String(row.kind ?? "").startsWith("foam"), chart, input.chart_remove ?? []);
      if (ce) return { ok: false, error: ce === needs145 ? `The item saved, but its chart didn't: ${needs145}` : `The item saved, but its chart didn't: ${ce}` };
    }
    done();
    return { ok: true, id };
  }
  const { data, error } = await supabase.from("ops_products").insert({ ...row, company_id: ws.company.id, sort: 5000 }).select("id, kind").single<{ id: string; kind: string }>();
  if (error || !data) return { ok: false, error: error && /area_descriptions/.test(error.message) ? needs144(error.message) : needs136(error?.message ?? "That item didn't save.") };
  if (data.kind === "foam_oc" || data.kind === "foam_cc" || data.kind === "foam_roof") {
    const k = data.kind === "foam_oc" ? "foam_oc" : "foam_cc";
    await supabase.from("ops_cost_depths").insert(depthsFor(k).map((d) => ({ company_id: ws.company.id, product_id: data.id, depth_in: d, r_value: k === "foam_oc" ? ocR(d) : ccR(d) })));
  }
  if (chart) {
    const ce = await saveChart(supabase, ws.company.id, data.id, data.kind.startsWith("foam"), chart, []);
    if (ce) {
      done();
      return { ok: true, id: data.id, note: `The item saved, but its chart didn't: ${ce}` };
    }
  }
  done();
  return { ok: true, id: data.id };
}

/**
 * Blown fiberglass brands (Dec 16 2026): each maker's own coverage chart is built in (Knauf, Johns Manville, Owens
 * Corning, CertainTeed). Turning a brand on puts it in the library as a blowing product priced from that maker's
 * chart (bags by R-value or framing), with the blowing labor from the R-value rows. Off = hidden, kept.
 */
/** Show or hide one batt manufacturer's SKUs (hidden = off everywhere: the Batts tab, the quote and the takeoff). */
export async function setBattMaker(maker: BattMaker, on: boolean): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const { data, error } = await supabase.from("ops_products").select("id, name, kind, family").eq("company_id", ws.company.id).or("family.eq.batt,kind.eq.batt");
  if (error) return { ok: false, error: error.message };
  const ids = ((data ?? []) as { id: string; name: string }[]).filter((x) => battMaker(x.name) === maker).map((x) => x.id);
  if (!ids.length) return { ok: false, error: `No ${battMakerLabel(maker)} batts in your Cost HUB.` };
  for (let i = 0; i < ids.length; i += 200) {
    const { error: e } = await supabase.from("ops_products").update({ active: on, updated_at: new Date().toISOString() }).in("id", ids.slice(i, i + 200));
    if (e) return { ok: false, error: e.message };
  }
  done();
  return { ok: true, note: on ? `${battMakerLabel(maker)} batts are showing (${ids.length} SKUs).` : `${battMakerLabel(maker)} batts are hidden. They're off quotes too. Show them again anytime.` };
}

export async function setBlowingBrand(key: string, on: boolean): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const chart = chartFor(key);
  if (!chart) return { ok: false, error: "That brand's coverage chart isn't in AMBIT Intelligence yet." };
  const name = `${chart.maker} ${chart.product}`;
  // The brand's product: by its chart key, or (older libraries) by its name, so it's never added twice.
  const { data: blown, error: he } = await supabase
    .from("ops_products")
    .select("id, name, active, coverage_key, margin_pct, waste_pct")
    .eq("company_id", ws.company.id)
    .eq("kind", "blown");
  if (he) return { ok: false, error: needs136(he.message) };
  type B = { id: string; name: string; active: boolean; coverage_key: string | null; margin_pct: number | null; waste_pct: number | null };
  const mine = ((blown ?? []) as B[]).filter((x) => x.coverage_key === chart.key || (!x.coverage_key && chart.match.test(x.name)));
  const row = mine.find((x) => x.active) ?? mine[0];
  if (!on) {
    if (mine.length) {
      const { error } = await supabase.from("ops_products").update({ active: false }).in("id", mine.map((x) => x.id));
      if (error) return { ok: false, error: error.message };
    }
    done();
    return { ok: true, note: `${name} is turned off. Turn it back on anytime.` };
  }
  const fields = { active: true, kind: "blown", item_type: "product", category: "fiberglass", family: "loose_fg", unit: "bag", buy_unit: "bag", price_unit: "sqft", updated_at: new Date().toISOString() };
  if (row) {
    const { error } = await supabase
      .from("ops_products")
      .update({ ...fields, coverage_key: chart.key, margin_pct: row.margin_pct ?? marginDefault("fiberglass"), waste_pct: row.waste_pct || WASTE_PCT })
      .eq("id", row.id);
    if (error) return { ok: false, error: needs136(error.message) };
    done();
    return { ok: true, id: row.id, note: `${name} is on. Type your cost per bag in Blowing products.` };
  }
  const { data, error } = await supabase
    .from("ops_products")
    .insert({ ...fields, company_id: ws.company.id, name, sku: null, cost: null, cost_source: "manual", coverage_key: chart.key, waste_pct: WASTE_PCT, margin_pct: marginDefault("fiberglass"), sort: 5000 })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) return { ok: false, error: needs136(error?.message ?? "That brand didn't turn on.") };
  done();
  return { ok: true, id: data.id, note: `${name} is on. Type your cost per bag in Blowing products.` };
}

/** Which blown fiberglass product new quotes start with (the Blown-In Fiberglass service). */
export async function setQuoteBlowing(productId: string): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  if (!UUID.test(productId)) return { ok: false, error: "Product not found." };
  const { data: p } = await supabase.from("ops_products").select("id, name, family, active").eq("id", productId).eq("company_id", ws.company.id).maybeSingle<{ id: string; name: string; family: string | null; active: boolean }>();
  if (!p || p.family !== "loose_fg" || !p.active) return { ok: false, error: "Pick a blown fiberglass product that's turned on." };
  const { error } = await supabase.from("ops_service_templates").update({ product_id: p.id }).eq("company_id", ws.company.id).eq("uses", "loose_fg");
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true, note: `New quotes start with ${p.name}. Each quote can still pick another.` };
}

export async function removeItem(id: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(id)) return { ok: false, error: "Item not found." };
  const { error } = await supabase.from("ops_products").update({ active: false }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true, id };
}

/** Quick edits from the tables: cost per stocked unit, sq ft per unit, waste, margin, labor, overhead. */
export type QuickRow = { id: string; cost?: string; buy_cost?: string; sqft_per_unit?: string; waste_pct?: string; margin_pct?: string; labor_rate?: string; overhead?: string };
export async function saveQuick(rows: QuickRow[]): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  for (const r of rows.slice(0, 400)) {
    if (!UUID.test(r.id)) continue;
    const up: Record<string, unknown> = {};
    const fields: [keyof QuickRow, number, number][] = [["cost", 0, 1000000], ["buy_cost", 0, 1000000], ["sqft_per_unit", 0, 10000000], ["waste_pct", 0, 90], ["margin_pct", 0, 95], ["labor_rate", 0, 100000], ["overhead", 0, 100000]];
    for (const [k, lo, hi] of fields) {
      if (r[k] === undefined) continue;
      const v = num(r[k], lo, hi);
      if (bad(v)) return { ok: false, error: `Check the ${String(k).replace(/_/g, " ")} you typed.` };
      if (k === "waste_pct") up[k] = v ?? 0;
      else up[k] = v;
    }
    if ("cost" in up) up.cost_source = "manual";
    if ("cost" in up && !("buy_cost" in up)) {
      const { data: cur } = await supabase.from("ops_products").select("buy_per_stock").eq("id", r.id).maybeSingle<{ buy_per_stock: number | null }>();
      const per = Number(cur?.buy_per_stock ?? 0);
      up.buy_cost = up.cost === null ? null : per > 0 ? Math.round(((up.cost as number) / per) * 10000) / 10000 : up.cost;
    }
    if (!Object.keys(up).length) continue;
    const { error } = await supabase.from("ops_products").update({ ...up, updated_at: new Date().toISOString() }).eq("id", r.id);
    if (error) return { ok: false, error: needs136(error.message) };
  }
  done();
  return { ok: true };
}

// ------------------------------------------------------------------ spray foam
export type FoamInput = { id: string; buy_unit: string; buy_cost: string; lb_per_set: string; yield_bf: string; waste_pct: string; margin_pct: string; labor_unit: string; labor_value: string };

/** A master foam product. Labor typed per set or per board ft is kept as a rate per set ($/bf x yield). */
export async function saveFoam(input: FoamInput): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(input.id)) return { ok: false, error: "Product not found." };
  const buyCost = num(input.buy_cost, 0, 100000);
  const per = num(input.lb_per_set, 1, 100000);
  const y = num(input.yield_bf, 100, 100000);
  const waste = num(input.waste_pct, 0, 90);
  const margin = num(input.margin_pct, 0, 95);
  const lv = num(input.labor_value, 0, 100000);
  if ([buyCost, per, y, waste, margin, lv].some(bad) || y === null) return { ok: false, error: "Check the numbers: cost, pounds in a set, yield (board ft per set), waste, margin and labor." };
  const unit = ["set", "bf", "sqft"].includes(input.labor_unit) ? input.labor_unit : "set";
  const buyUnit = t(input.buy_unit, 20).toLowerCase() || "lb";
  const perStock = buyUnit === "set" ? 1 : per ?? 1000;
  const up: Record<string, unknown> = {
    buy_unit: buyUnit,
    buy_cost: buyCost,
    buy_per_stock: perStock,
    ...(buyUnit === "lb" ? { lb_per_set: perStock } : {}),
    cost: buyCost === null ? null : Math.round(buyCost * perStock * 100) / 100,
    cost_source: "manual",
    yield_bf: y,
    waste_pct: waste ?? 10,
    margin_pct: margin,
    labor_unit: unit,
    updated_at: new Date().toISOString(),
  };
  if (unit === "set" && lv !== null) up.labor_rate = lv;
  if (unit === "bf" && lv !== null) up.labor_rate = Math.round(lv * y * 100) / 100;
  const { error } = await supabase.from("ops_products").update(up).eq("id", input.id);
  if (error) return { ok: false, error: needs136(error.message) };
  done();
  return { ok: true };
}

/** A depth's own labor per sq ft (blank goes back to the rate per set). */
export async function saveDepthLabor(rows: { id: string; labor_sqft: string }[]): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  for (const r of rows.slice(0, 200)) {
    if (!UUID.test(r.id)) continue;
    const v = num(r.labor_sqft, 0, 100);
    if (bad(v)) return { ok: false, error: "Labor per sq ft has to be a number (for example 0.12)." };
    const { error } = await supabase.from("ops_cost_depths").update({ labor_sqft: v }).eq("id", r.id);
    if (error) return { ok: false, error: needs136(error.message) };
  }
  done();
  return { ok: true };
}

export async function addDepth(productId: string, depth: string, r: string): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  if (!UUID.test(productId)) return { ok: false, error: "Product not found." };
  const d = num(depth, 0.25, 48);
  const rv = num(r, 0, 300);
  if (d === null || bad(d) || bad(rv)) return { ok: false, error: "Type the depth in inches (for example 15.5)." };
  const { data: p } = await supabase.from("ops_products").select("kind").eq("id", productId).maybeSingle<{ kind: string }>();
  const auto = p?.kind === "foam_oc" ? ocR(d) : ccR(d);
  const { error } = await supabase.from("ops_cost_depths").insert({ company_id: ws.company.id, product_id: productId, depth_in: Math.round(d * 100) / 100, r_value: rv ?? auto });
  if (error) return { ok: false, error: /duplicate|unique/i.test(error.message) ? `${d}" is already on the list.` : needs136(error.message) };
  done();
  return { ok: true };
}

export async function removeDepth(id: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(id)) return { ok: false, error: "Depth not found." };
  const { error } = await supabase.from("ops_cost_depths").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true };
}

// ------------------------------------------------------------------ labor by R-value
export type RateInput = { id: string; labor_sqft: string; staple_sqft?: string; coverage_sqft?: string; depth_in?: string };
export async function saveRates(rows: RateInput[]): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  for (const r of rows.slice(0, 200)) {
    if (!UUID.test(r.id)) continue;
    const l = num(r.labor_sqft, 0, 100);
    const st = r.staple_sqft === undefined ? undefined : num(r.staple_sqft, 0, 100);
    const cov = r.coverage_sqft === undefined ? undefined : num(r.coverage_sqft, 0, 100000);
    const dep = r.depth_in === undefined ? undefined : num(r.depth_in, 0, 60);
    if ([l, st ?? null, cov ?? null, dep ?? null].some(bad)) return { ok: false, error: "Check the numbers you typed (labor per sq ft, for example 0.07)." };
    const up: Record<string, unknown> = { labor_sqft: l };
    if (st !== undefined) up.staple_sqft = st;
    if (cov !== undefined) up.coverage_sqft = cov;
    if (dep !== undefined) up.depth_in = dep;
    const { error } = await supabase.from("ops_cost_rates").update(up).eq("id", r.id);
    if (error) return { ok: false, error: needs136(error.message) };
  }
  done();
  return { ok: true };
}

export async function addRate(family: string, r: string, framing: string): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  if (!isFamily(family)) return { ok: false, error: "Pick what the R-value is for." };
  const rv = num(r, 1, 99);
  if (rv === null || bad(rv)) return { ok: false, error: "Type the R-value (for example 21)." };
  const fr = family.startsWith("dense") || family === "wet_cell" ? t(framing, 10) : "";
  if ((family.startsWith("dense") || family === "wet_cell") && !fr) return { ok: false, error: "Type the framing (for example 2x6)." };
  const { error } = await supabase.from("ops_cost_rates").insert({ company_id: ws.company.id, family, r_value: Math.round(rv), framing: fr, sort: 900 });
  if (error) return { ok: false, error: /duplicate|unique/i.test(error.message) ? `R-${Math.round(rv)} is already on the ${FAMILY_LABEL[family as Family].toLowerCase()} list.` : needs136(error.message) };
  done();
  return { ok: true };
}

export async function removeRate(id: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(id)) return { ok: false, error: "Not found." };
  const { error } = await supabase.from("ops_cost_rates").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true };
}

// ------------------------------------------------------------------ item packages
export type PackageInput = {
  id?: string | null;
  name: string;
  measure: string;
  margin_pct: string;
  items: { product_id: string; rate_id: string | null; coverage_sqft: string; labor_sqft: string; labor_label: string }[];
};

export async function savePackage(input: PackageInput): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const name = t(input.name, 120);
  if (!name) return { ok: false, error: "Name the package." };
  const margin = num(input.margin_pct, 0, 95);
  if (bad(margin)) return { ok: false, error: "Margin is 0 to 95%." };
  const items = input.items.filter((x) => UUID.test(x.product_id));
  if (!items.length) return { ok: false, error: "Add at least one product or service to the package." };
  const clean = [];
  for (const [i, x] of items.entries()) {
    const cov = num(x.coverage_sqft, 0, 10000000);
    const lab = num(x.labor_sqft, 0, 100);
    if (bad(cov) || bad(lab)) return { ok: false, error: "Check each line's coverage and labor." };
    clean.push({ product_id: x.product_id, rate_id: x.rate_id && UUID.test(x.rate_id) ? x.rate_id : null, coverage_sqft: cov, labor_sqft: lab, labor_label: t(x.labor_label, 40) || null, sort: i, company_id: ws.company.id });
  }
  const row = { name, measure: input.measure === "lf" ? "lf" : "sqft", margin_pct: margin, updated_at: new Date().toISOString() };
  let id = input.id && UUID.test(input.id) ? input.id : null;
  if (id) {
    const { error } = await supabase.from("ops_cost_packages").update(row).eq("id", id);
    if (error) return { ok: false, error: needs136(error.message) };
    await supabase.from("ops_cost_package_items").delete().eq("package_id", id);
  } else {
    const { data, error } = await supabase.from("ops_cost_packages").insert({ ...row, company_id: ws.company.id, sort: 1000 }).select("id").single<{ id: string }>();
    if (error || !data) return { ok: false, error: needs136(error?.message ?? "That package didn't save.") };
    id = data.id;
  }
  const { error: ie } = await supabase.from("ops_cost_package_items").insert(clean.map((x) => ({ ...x, package_id: id })));
  if (ie) return { ok: false, error: needs136(ie.message) };
  done();
  return { ok: true, id };
}

export async function removePackage(id: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(id)) return { ok: false, error: "Package not found." };
  const { error } = await supabase.from("ops_cost_packages").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  done();
  return { ok: true };
}

/** A pre-built package back the way AMBIT set it up. */
export async function resetPackage(id: string): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  if (!UUID.test(id)) return { ok: false, error: "Package not found." };
  const { data } = await supabase.from("ops_cost_packages").select("preset").eq("id", id).maybeSingle<{ preset: string | null }>();
  if (!data?.preset) return { ok: false, error: "Only AMBIT's pre-built packages can be reset." };
  await supabase.from("ops_cost_packages").delete().eq("id", id);
  const r = await seedCostHub(supabase, ws.company.id, { labor: false, supplier: ws.supplier?.name });
  if (!r.ok) return { ok: false, error: needs136(r.error) };
  done();
  return { ok: true };
}

// ------------------------------------------------------------------ quote services (0137)
const needs137 = (m: string) => (/ops_service_templates|relation|column/i.test(m) ? "Quote services need database update 0137 first." : m);

export type ServiceInput = { id?: string | null; name: string; uses: string; product_id: string | null; descriptions: { label: string; text: string }[]; areas: string[] };

export async function saveService(input: ServiceInput): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const name = t(input.name, 120);
  if (!name) return { ok: false, error: "Name the service (how it reads on the quote)." };
  const uses = (Object.keys(USES_LABEL) as ServiceUses[]).includes(input.uses as ServiceUses) ? input.uses : "product";
  const descriptions = (input.descriptions ?? []).map((d) => ({ label: t(d.label, 60) || "Standard", text: t(d.text, 2000) })).filter((d) => d.text).slice(0, 12);
  if (!descriptions.length) return { ok: false, error: "Write at least one description." };
  const row = {
    name,
    uses,
    product_id: input.product_id && UUID.test(input.product_id) ? input.product_id : null,
    descriptions,
    areas: (input.areas ?? []).map((a) => t(a, 12).toUpperCase()).filter(Boolean).slice(0, 40),
    updated_at: new Date().toISOString(),
  };
  if (input.id && UUID.test(input.id)) {
    const { error } = await supabase.from("ops_service_templates").update(row).eq("id", input.id);
    if (error) return { ok: false, error: needs137(error.message) };
    done();
    return { ok: true, id: input.id };
  }
  const { data, error } = await supabase.from("ops_service_templates").insert({ ...row, company_id: ws.company.id, sort: 100 }).select("id").single<{ id: string }>();
  if (error || !data) return { ok: false, error: needs137(error?.message ?? "That service didn't save.") };
  done();
  return { ok: true, id: data.id };
}

export async function removeService(id: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(id)) return { ok: false, error: "Service not found." };
  const { error } = await supabase.from("ops_service_templates").delete().eq("id", id);
  if (error) return { ok: false, error: needs137(error.message) };
  done();
  return { ok: true };
}

export async function loadPrebuiltServices(): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const r = await seedServices(supabase, ws.company.id);
  if (!r.ok) return { ok: false, error: needs137(r.error ?? "That didn't work.") };
  done();
  return { ok: true, note: r.added ? `Added ${r.added} of AMBIT's prebuilt services.` : "AMBIT's prebuilt services are all here." };
}

/** Work areas (code + name) for quotes and takeoffs: the same list as Settings › Pipeline and lists. */
export async function saveWorkAreas(areas: { code: string; name: string }[]): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  const seen = new Set<string>();
  const clean = (areas ?? [])
    .map((a) => ({ code: t(a.code, 6).toUpperCase().replace(/[^A-Z0-9]/g, ""), name: t(a.name, 60) }))
    .filter((a) => a.code && a.name && !seen.has(a.code) && seen.add(a.code))
    .slice(0, 40);
  if (!clean.length) return { ok: false, error: "Keep at least one work area." };
  const { error } = await supabase.rpc("ops_save_settings", { p_patch: { work_areas: clean } });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/ops", "layout");
  return { ok: true, note: "Work areas saved." };
}

const needs144 = (m: string) => (/area_descriptions/.test(m) ? "Saving wording by work area needs database update 0144 first." : m);

/** One new work area, added to the list (from a quote, without leaving it). The code is made from the name. */
export async function addWorkArea(name: string, code?: string): Promise<Res & { code?: string; name?: string }> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const nm = t(name, 60);
  if (!nm) return { ok: false, error: "Type the work area's name (for example Bonus room walls)." };
  const list = ws.settings.work_areas;
  const same = list.find((a) => a.name.toLowerCase() === nm.toLowerCase());
  if (same) return { ok: true, code: same.code, name: same.name, note: `${same.name} is already a work area.` };
  const base = (t(code ?? "", 6).toUpperCase().replace(/[^A-Z0-9]/g, "") || nm.split(/\s+/).map((w) => w[0]).join("").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3) || "WA").slice(0, 6);
  let c = base;
  for (let i = 2; list.some((a) => a.code === c); i++) c = `${base.slice(0, 5)}${i}`.slice(0, 6);
  if (list.length >= 40) return { ok: false, error: "That's 40 work areas already. Remove one in the Cost HUB (Services tab) first." };
  const { error } = await supabase.rpc("ops_save_settings", { p_patch: { work_areas: [...list, { code: c, name: nm }] } });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/ops", "layout");
  return { ok: true, code: c, name: nm, note: `Added ${nm} (${c}) to your work areas.` };
}

/** A product's proposal wording for one work area code (or "*" for any other). Empty text removes it. */
export async function saveAreaText(productId: string, code: string, text: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(productId)) return { ok: false, error: "Item not found." };
  const k = code === ANY_AREA ? ANY_AREA : t(code, 6).toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!k) return { ok: false, error: "Pick the work area." };
  const { data, error: re } = await supabase.from("ops_products").select("area_descriptions").eq("id", productId).maybeSingle();
  if (re) return { ok: false, error: needs144(re.message) };
  if (!data) return { ok: false, error: "Item not found." };
  const texts = areaTextsOf((data as { area_descriptions?: unknown }).area_descriptions);
  const v = t(text, 2000);
  if (v) texts[k] = v;
  else delete texts[k];
  const { error } = await supabase.from("ops_products").update({ area_descriptions: texts, updated_at: new Date().toISOString() }).eq("id", productId);
  if (error) return { ok: false, error: needs144(error.message) };
  done();
  return { ok: true, id: productId, note: v ? "Saved. New quote lines use this wording." : "Back to the standard wording." };
}

function cleanTexts(texts: Record<string, string>): Record<string, string> {
  const clean: Record<string, string> = {};
  for (const [k0, v0] of Object.entries(texts ?? {}).slice(0, 60)) {
    const k = k0 === ANY_AREA ? ANY_AREA : t(k0, 6).toUpperCase().replace(/[^A-Z0-9]/g, "");
    const v = t(String(v0 ?? ""), 2000);
    if (k && v) clean[k] = v;
  }
  return clean;
}

/** All of a product's wording by work area at once (the Cost HUB editor). */
export async function saveAreaTexts(productId: string, texts: Record<string, string>): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(productId)) return { ok: false, error: "Item not found." };
  const clean = cleanTexts(texts);
  const { error } = await supabase.from("ops_products").update({ area_descriptions: clean, updated_at: new Date().toISOString() }).eq("id", productId);
  if (error) return { ok: false, error: needs144(error.message) };
  done();
  return { ok: true, id: productId, note: "Wording saved." };
}

/** A quote service's wording (one of its descriptions), saved from a quote. */
export async function saveServiceText(serviceId: string, index: number, text: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.manage);
  if (!UUID.test(serviceId)) return { ok: false, error: "Service not found." };
  const v = t(text, 2000);
  if (!v) return { ok: false, error: "Type the wording first." };
  const { data } = await supabase.from("ops_service_templates").select("descriptions").eq("id", serviceId).maybeSingle();
  if (!data) return { ok: false, error: "Service not found." };
  const list = (((data as { descriptions?: unknown }).descriptions as { label: string; text: string }[] | null) ?? []).slice();
  const i = Number.isInteger(index) && index >= 0 && index < list.length ? index : -1;
  if (i >= 0) list[i] = { ...list[i], text: v };
  else list.push({ label: "From a quote", text: v });
  const { error } = await supabase.from("ops_service_templates").update({ descriptions: list.slice(0, 12), updated_at: new Date().toISOString() }).eq("id", serviceId);
  if (error) return { ok: false, error: needs137(error.message) };
  done();
  return { ok: true, id: serviceId, note: "Saved. New quote lines use this wording." };
}

/** A product category of the contractor's own (Cost HUB), added from the item screen. */
export async function addCategory(label: string): Promise<Res & { key?: string; label?: string }> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const name = t(label, 40);
  if (!name) return { ok: false, error: "Type the category's name (for example Radiant barrier)." };
  const own = ws.settings.product_categories ?? [];
  const same = [...CATEGORIES, ...own].find((c) => c.label.toLowerCase() === name.toLowerCase());
  if (same) return { ok: true, key: same.key, label: same.label, note: `${same.label} is already a category.` };
  if (own.length >= 60) return { ok: false, error: "That's 60 categories already. Remove one you don't use first." };
  const base = `c_${name.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30) || "cat"}`;
  let key = base;
  for (let i = 2; own.some((c) => c.key === key); i++) key = `${base}_${i}`;
  const { error } = await supabase.rpc("ops_save_settings", { p_patch: { product_categories: [...own, { key, label: name }] } });
  if (error) return { ok: false, error: error.message };
  revalidatePath("/ops", "layout");
  return { ok: true, key, label: name, note: `Added the ${name} category.` };
}

/** Rename or remove one of the contractor's own categories. Removing moves its items to Other. */
export async function editCategory(key: string, label: string | null): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.manage);
  const own = ws.settings.product_categories ?? [];
  if (!own.some((c) => c.key === key)) return { ok: false, error: "That category isn't yours to change." };
  if (label === null) {
    const { error: pe } = await supabase.from("ops_products").update({ category: "other", updated_at: new Date().toISOString() }).eq("company_id", ws.company.id).eq("category", key);
    if (pe) return { ok: false, error: pe.message };
  }
  const name = label === null ? null : t(label, 40);
  if (label !== null && !name) return { ok: false, error: "Type the category's name." };
  const next = label === null ? own.filter((c) => c.key !== key) : own.map((c) => (c.key === key ? { ...c, label: name as string } : c));
  const { error } = await supabase.rpc("ops_save_settings", { p_patch: { product_categories: next } });
  if (error) return { ok: false, error: error.message };
  done();
  revalidatePath("/ops", "layout");
  return { ok: true, note: label === null ? "Category removed (its items moved to Other)." : "Category renamed." };
}
