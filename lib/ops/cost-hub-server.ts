import "server-only";
import { areaTextsOf } from "@/lib/ops/area-text";
import type { SupabaseClient } from "@supabase/supabase-js";
import { toProduct } from "@/lib/ops/quotes";
import { ambitPrices } from "@/lib/ops/seed";
import {
  FOAM_LABOR_SET,
  LABOR_DEFAULTS,
  MESH_ROLL_FT,
  RATE_SEEDS,
  WASTE_PCT,
  ccR,
  depthsFor,
  marginDefault,
  ocR,
  SERVICE_SEEDS,
  type CostBook,
  type Family,
  type ServiceTemplate,
  type HubDepth,
  type HubPackage,
  type HubProduct,
  type HubRate,
} from "@/lib/ops/cost-hub";

// AMBIT-OPS Cost HUB (0136): loading a contractor's price book, and setting it up the first time from AMBIT's
// catalog and starting numbers (foam depths, Knauf batts, Jet Stream, cellulose, caulk, can foam, mesh, poly,
// removals, labor by R-value, and the 30 net & blow packages).

const n = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

export function toHub(r: Record<string, unknown>): HubProduct {
  return {
    ...toProduct(r),
    item_type: r.item_type === "service" ? "service" : "product",
    category: (r.category as string | null) ?? null,
    buy_unit: (r.buy_unit as string | null) ?? null,
    buy_cost: n(r.buy_cost),
    buy_per_stock: n(r.buy_per_stock),
    labor_rate: n(r.labor_rate),
    labor_unit: (r.labor_unit as string | null) ?? null,
    overhead: n(r.overhead),
    margin_pct: n(r.margin_pct),
    facing: r.facing === "faced" || r.facing === "unfaced" ? r.facing : null,
    family: (r.family as Family | null) ?? null,
    preset: (r.preset as string | null) ?? null,
    area_descriptions: areaTextsOf(r.area_descriptions),
  };
}

/** The contractor's whole price book. `ready` once the Cost HUB was set up (labor by R-value exists). */
export async function loadCostBook(supabase: SupabaseClient, companyId: string): Promise<CostBook> {
  const [{ data: p }, { data: d }, { data: r }, { data: k }, { data: ki }] = await Promise.all([
    supabase.from("ops_products").select("*").eq("company_id", companyId).order("sort").order("name"),
    supabase.from("ops_cost_depths").select("*").eq("company_id", companyId).order("depth_in").range(0, 4999),
    supabase.from("ops_cost_rates").select("*").eq("company_id", companyId).order("family").order("sort").order("r_value"),
    supabase.from("ops_cost_packages").select("*").eq("company_id", companyId).order("sort").order("name"),
    supabase.from("ops_cost_package_items").select("*").eq("company_id", companyId).order("sort").range(0, 4999),
  ]);
  const depths: HubDepth[] = ((d ?? []) as Record<string, unknown>[]).map((x) => ({ id: String(x.id), product_id: String(x.product_id), depth_in: Number(x.depth_in), r_value: n(x.r_value), labor_sqft: n(x.labor_sqft), coverage_sqft: n(x.coverage_sqft) }));
  const rates: HubRate[] = ((r ?? []) as Record<string, unknown>[]).map((x) => ({
    id: String(x.id),
    family: x.family as Family,
    r_value: Number(x.r_value),
    framing: String(x.framing ?? ""),
    depth_in: n(x.depth_in),
    coverage_sqft: n(x.coverage_sqft),
    labor_sqft: n(x.labor_sqft),
    staple_sqft: n(x.staple_sqft),
    sort: Number(x.sort ?? 0),
  }));
  const items = (ki ?? []) as Record<string, unknown>[];
  const packages: HubPackage[] = ((k ?? []) as Record<string, unknown>[]).map((x) => ({
    id: String(x.id),
    name: String(x.name),
    preset: (x.preset as string | null) ?? null,
    measure: x.measure === "lf" ? "lf" : "sqft",
    margin_pct: n(x.margin_pct),
    active: x.active !== false,
    sort: Number(x.sort ?? 0),
    items: items
      .filter((i) => i.package_id === x.id)
      .map((i) => ({ id: String(i.id), product_id: String(i.product_id), rate_id: (i.rate_id as string | null) ?? null, coverage_sqft: n(i.coverage_sqft), labor_sqft: n(i.labor_sqft), labor_label: (i.labor_label as string | null) ?? null, sort: Number(i.sort ?? 0) })),
  }));
  return { products: ((p ?? []) as Record<string, unknown>[]).map(toHub), depths, rates, packages, ready: rates.length > 0 };
}

const BATT_NAME = /^R(\d{2})([KU])\b.*KNAUF/i;
const sqftOf = (name: string, fallback: number | null) => {
  const m = /(\d+(?:\.\d+)?)\s*S\/F/i.exec(name);
  return m ? Number(m[1]) : fallback;
};

type SeedResult = { ok: true; added: number } | { ok: false; error: string };

/**
 * Sets the Cost HUB up (safe to run again: it only adds what's missing, and with `labor` fills AMBIT's starting
 * labor where none was typed). `labor: false` leaves every labor box empty for the contractor to fill in.
 */
export async function seedCostHub(supabase: SupabaseClient, companyId: string, o: { labor: boolean; yields?: { oc?: number | null; cc?: number | null }; supplier?: string | null }): Promise<SeedResult> {
  const L = <T,>(v: T) => (o.labor ? v : null);
  let added = 0;
  const { data: existing, error: pe } = await supabase.from("ops_products").select("*").eq("company_id", companyId);
  if (pe) return { ok: false, error: pe.message };
  const prods = ((existing ?? []) as Record<string, unknown>[]).map(toHub);
  let sort = 1000 + prods.length;
  const insert = async (row: Record<string, unknown>) => {
    const { data, error } = await supabase.from("ops_products").insert({ company_id: companyId, sort: sort++, ...row }).select("*").single();
    if (error) {
      if (/duplicate|unique/i.test(error.message)) return null;
      throw new Error(error.message);
    }
    added++;
    const h = toHub(data as Record<string, unknown>);
    prods.push(h);
    return h;
  };
  const patch = async (id: string, row: Record<string, unknown>) => {
    const { error } = await supabase.from("ops_products").update(row).eq("id", id);
    if (error) throw new Error(error.message);
  };

  try {
    // ---------------------------------------------------------------- spray foam
    // Each set is linked to AMBIT's resin drum (and the ISO), so AMBIT's prices can fill its cost.
    const { data: foamCat } = await supabase.from("products").select("id, sku, unit").eq("active", true).in("category_id", ["ambit-foam", "spray-foam"]);
    const foamRows = (foamCat ?? []) as { id: string; sku: string; unit: string }[];
    const isoSku = foamRows.find((c) => /^ISO$/i.test(c.sku))?.sku ?? "ISO";
    const resinOf = (oc: boolean) => foamRows.find((c) => (oc ? /^AMB-SEAL/i : /^AMB-TITE/i).test(c.sku) && !/-W$/i.test(c.sku) && /^drums?$/i.test(c.unit));
    // One product per foam line (Dec 16 2026): Open Cell, Closed Cell and Roofing Foam, each with every blend's SKU
    // (Summer, then Winter) so only the AMBIT order asks which blend.
    const blendsOf = (re: RegExp) => foamRows.filter((c) => re.test(c.sku) && /^drums?$/i.test(c.unit)).map((c) => c.sku).sort();
    const LINES = [
      { kind: "foam_oc", re: /^AMB-SEAL/i, name: "Open Cell (AMBI-SEAL 5.0)", fallback: "AMB-SEAL-50", yieldBf: o.yields?.oc ?? 16500, lb: 950 },
      { kind: "foam_cc", re: /^AMB-TITE/i, name: "Closed Cell (AMBI-TITE 204 HFO)", fallback: "AMB-TITE-20", yieldBf: o.yields?.cc ?? 3700, lb: 975 },
      { kind: "foam_roof", re: /^AMB-ROOF-28/i, name: "Roofing Foam (AMBI-ROOF 2.8)", fallback: "AMB-ROOF-28", yieldBf: 2800, lb: 975 },
    ] as const;
    for (const line of LINES) {
      if (!prods.some((p) => p.kind === line.kind)) {
        const blends = blendsOf(line.re);
        const main = foamRows.find((c) => c.sku === blends[0]);
        await insert({
          kind: line.kind,
          name: line.name,
          sku: main?.sku ?? line.fallback,
          product_id: main?.id ?? null,
          ambit_skus: blends.length ? [isoSku, ...blends] : [],
          unit: "set",
          yield_bf: line.yieldBf,
          lb_per_set: line.lb,
          waste_pct: WASTE_PCT,
          price_unit: "bf",
          preset: line.kind,
        });
      }
    }
    for (const p of prods.filter((x) => x.kind.startsWith("foam_"))) {
      const resin = !p.ambit_skus.length && (p.kind === "foam_oc" || p.kind === "foam_cc") ? resinOf(p.kind === "foam_oc") : undefined;
      if (resin) await patch(p.id, { ambit_skus: [isoSku, resin.sku], product_id: p.product_id ?? resin.id });
      await patch(p.id, {
        item_type: "product",
        category: "foam",
        buy_unit: p.buy_unit ?? "lb",
        buy_per_stock: p.buy_per_stock ?? p.lb_per_set ?? 1000,
        buy_cost: p.buy_cost ?? (p.cost !== null && p.lb_per_set ? Math.round((p.cost / p.lb_per_set) * 10000) / 10000 : null),
        labor_rate: p.labor_rate ?? L(FOAM_LABOR_SET),
        labor_unit: p.labor_unit ?? "set",
        margin_pct: p.margin_pct ?? marginDefault("foam"),
      });
      if (p.kind !== "foam_oc" && p.kind !== "foam_cc" && p.kind !== "foam_roof") continue;
      const rows = depthsFor(p.kind).map((d) => ({ company_id: companyId, product_id: p.id, depth_in: d, r_value: p.kind === "foam_oc" ? ocR(d) : p.kind === "foam_roof" ? null : ccR(d) }));
      const { error } = await supabase.from("ops_cost_depths").upsert(rows, { onConflict: "product_id,depth_in", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    }

    // ---------------------------------------------------------------- AMBIT's catalog: Knauf batts, Jet Stream, caulk, can foam
    const [{ data: catalog }, prices] = await Promise.all([
      supabase.from("products").select("id, sku, name, unit, category_id, sqft_per_unit").eq("active", true).or("name.ilike.%KNAUF%,name.ilike.%caulk%,name.ilike.%gun foam%,sku.eq.540248").order("name"),
      ambitPrices(supabase, companyId).catch(() => null),
    ]);
    const lastPrice = (sku: string) => prices?.sku?.[sku.trim().toUpperCase()]?.price ?? null;
    const cat = (catalog ?? []) as { id: string; sku: string; name: string; unit: string; category_id: string | null; sqft_per_unit: number | null }[];
    for (const c of cat.filter((x) => BATT_NAME.test(x.name))) {
      const m = BATT_NAME.exec(c.name)!;
      const row = {
        kind: "batt",
        item_type: "product",
        category: "fiberglass",
        family: "batt",
        r_value: Number(m[1]),
        facing: m[2].toUpperCase() === "K" ? "faced" : "unfaced",
        sqft_per_unit: sqftOf(c.name, c.sqft_per_unit === null ? null : Number(c.sqft_per_unit)),
        buy_unit: "bag",
        margin_pct: marginDefault("fiberglass"),
      };
      const have = prods.find((p) => p.product_id === c.id);
      if (have) await patch(have.id, { ...row, margin_pct: have.margin_pct ?? row.margin_pct, waste_pct: have.waste_pct || WASTE_PCT });
      else await insert({ ...row, product_id: c.id, ambit_skus: [c.sku], name: c.name, sku: c.sku, unit: "bag", cost: lastPrice(c.sku), cost_source: lastPrice(c.sku) !== null ? "ambit" : "manual", waste_pct: WASTE_PCT, price_unit: "sqft", preset: `batt_${c.sku}` });
    }
    const jsu = prods.find((p) => p.kind === "blown" && (p.coverage_key === "knauf_jsu" || /jet\s*stream/i.test(p.name)));
    const jsuCat = cat.find((x) => /jet\s*stream/i.test(x.name) && x.unit === "bag");
    if (jsu) await patch(jsu.id, { family: "loose_fg", category: "fiberglass", item_type: "product", buy_unit: "bag", margin_pct: jsu.margin_pct ?? marginDefault("fiberglass"), waste_pct: jsu.waste_pct || WASTE_PCT, preset: jsu.preset ?? "jetstream" });
    else
      await insert({ kind: "blown", item_type: "product", category: "fiberglass", family: "loose_fg", product_id: jsuCat?.id ?? null, ambit_skus: jsuCat ? [jsuCat.sku] : [], name: "Knauf Jet Stream ULTRA", sku: jsuCat?.sku ?? "5003646", unit: "bag", buy_unit: "bag", cost: jsuCat ? lastPrice(jsuCat.sku) : null, coverage_key: "knauf_jsu", waste_pct: WASTE_PCT, price_unit: "sqft", margin_pct: marginDefault("fiberglass"), preset: "jetstream" });
    // Other blowing products already in the library (Climate Pro, ProPink…): attic labor by R-value too.
    for (const b of prods.filter((x) => x.kind === "blown" && !x.family && x.id !== jsu?.id)) {
      const cell = /cellulose|greenfiber|nu-?wool|applegate/i.test(b.name);
      await patch(b.id, { family: cell ? "loose_cell" : "loose_fg", category: cell ? "cellulose" : "fiberglass", item_type: "product", buy_unit: b.buy_unit ?? "bag", margin_pct: b.margin_pct ?? marginDefault(cell ? "cellulose" : "fiberglass"), waste_pct: b.waste_pct || WASTE_PCT });
      b.family = cell ? "loose_cell" : "loose_fg";
    }
    const has = (preset: string) => prods.some((p) => p.preset === preset);
    if (!has("cell"))
      await insert({ kind: "blown", item_type: "product", category: "cellulose", family: "loose_cell", name: "Cellulose", sku: "CELL", unit: "bag", buy_unit: "bag", waste_pct: WASTE_PCT, price_unit: "sqft", margin_pct: marginDefault("cellulose"), preset: "cell" });
    const caulk = cat.find((x) => /caulk/i.test(x.name) && /tube/i.test(x.unit));
    if (!has("caulk"))
      await insert({ kind: "coverage", item_type: "product", category: "air_seal", product_id: caulk?.id ?? null, ambit_skus: caulk ? [caulk.sku] : [], name: "Caulk", sku: "CLK", unit: "tube", buy_unit: "tube", cost: caulk ? lastPrice(caulk.sku) : null, sqft_per_unit: 45, labor_rate: L(LABOR_DEFAULTS.air_seal), labor_unit: "sqft", waste_pct: WASTE_PCT, margin_pct: marginDefault("air_seal"), preset: "caulk" });
    const gun = cat.find((x) => x.sku === "540248" || /gun foam/i.test(x.name));
    if (!has("can_foam"))
      await insert({ kind: "coverage", item_type: "product", category: "air_seal", product_id: gun?.id ?? null, ambit_skus: gun ? [gun.sku] : [], name: "Can Foam", sku: "FC", unit: "can", buy_unit: "can", cost: gun ? lastPrice(gun.sku) : null, sqft_per_unit: 1000, labor_rate: null, labor_unit: "sqft", waste_pct: WASTE_PCT, margin_pct: marginDefault("air_seal"), preset: "can_foam" });
    for (const h of [8, 9, 10]) {
      if (!has(`mesh_${h}`))
        await insert({ kind: "coverage", item_type: "product", category: "mesh", name: `Folded Mesh ${h}'`, sku: h === 8 ? "AFA-BDF08375" : null, unit: "roll", buy_unit: "roll", sqft_per_unit: h * MESH_ROLL_FT, labor_rate: L(LABOR_DEFAULTS.mesh), labor_unit: "sqft", waste_pct: WASTE_PCT, margin_pct: marginDefault("mesh"), preset: `mesh_${h}` });
    }
    if (!has("poly"))
      await insert({ kind: "coverage", item_type: "product", category: "poly", name: "Poly / plastic", sku: null, unit: "roll", buy_unit: "roll", sqft_per_unit: null, labor_rate: L(LABOR_DEFAULTS.poly), labor_unit: "sqft", waste_pct: WASTE_PCT, margin_pct: marginDefault("poly"), preset: "poly" });
    if (!has("removal_1_7"))
      await insert({ kind: "service", item_type: "service", category: "other", name: 'Removal 1" to 7"', unit: "sqft", labor_rate: L(LABOR_DEFAULTS.removal_small), labor_unit: "sqft", overhead: null, waste_pct: 0, margin_pct: marginDefault("other"), preset: "removal_1_7" });
    if (!has("removal_7"))
      await insert({ kind: "service", item_type: "service", category: "other", name: 'Removal 7"+', unit: "sqft", labor_rate: L(LABOR_DEFAULTS.removal_big), labor_unit: "sqft", overhead: null, waste_pct: 0, margin_pct: marginDefault("other"), preset: "removal_7" });

    // ---------------------------------------------------------------- labor by R-value
    const rateRows = RATE_SEEDS.map((x, i) => ({ company_id: companyId, family: x.family, r_value: x.r, framing: x.framing ?? "", depth_in: x.depth ?? null, coverage_sqft: x.coverage ?? null, labor_sqft: L(x.labor), staple_sqft: x.staple === undefined ? null : L(x.staple), sort: i }));
    const { error: re } = await supabase.from("ops_cost_rates").upsert(rateRows, { onConflict: "company_id,family,r_value,framing", ignoreDuplicates: true });
    if (re) throw new Error(re.message);
    if (o.labor) {
      // Fill AMBIT's labor where a box was left empty (never over what the contractor typed).
      const { data: rr } = await supabase.from("ops_cost_rates").select("id, family, r_value, framing, labor_sqft, staple_sqft").eq("company_id", companyId);
      for (const x of (rr ?? []) as { id: string; family: string; r_value: number; framing: string; labor_sqft: number | null; staple_sqft: number | null }[]) {
        const seed = RATE_SEEDS.find((s) => s.family === x.family && s.r === Number(x.r_value) && (s.framing ?? "") === x.framing);
        if (!seed) continue;
        const up: Record<string, unknown> = {};
        if (x.labor_sqft === null) up.labor_sqft = seed.labor;
        if (seed.staple !== undefined && x.staple_sqft === null) up.staple_sqft = seed.staple;
        if (Object.keys(up).length) await supabase.from("ops_cost_rates").update(up).eq("id", x.id);
      }
    }

    // ---------------------------------------------------------------- the 30 net & blow packages
    // (read the library again: the patches above changed families and presets)
    const { data: fresh, error: fe } = await supabase.from("ops_products").select("*").eq("company_id", companyId);
    if (fe) throw new Error(fe.message);
    prods.splice(0, prods.length, ...((fresh ?? []) as Record<string, unknown>[]).map(toHub));
    const { data: rr2 } = await supabase.from("ops_cost_rates").select("id, family, framing").eq("company_id", companyId);
    const rateId = (family: string, framing: string) => ((rr2 ?? []) as { id: string; family: string; framing: string }[]).find((x) => x.family === family && x.framing === framing)?.id ?? null;
    const byPreset = (k: string) => prods.find((p) => p.preset === k) ?? null;
    const fg = byPreset("jetstream");
    const cell = byPreset("cell");
    const ck = byPreset("caulk");
    const fc = byPreset("can_foam");
    type Def = { preset: string; name: string; mesh: number; blow: HubProduct | null; family: string; framing: string; air: boolean };
    const defs: Def[] = [];
    for (const air of [false, true]) {
      for (const [short, blow, family, rs] of [["FG", fg, "dense_fg", { "2x4": 15, "2x6": 23 }], ["Cellulose", cell, "dense_cell", { "2x4": 13, "2x6": 21 }]] as const) {
        for (const h of [8, 9, 10]) {
          for (const fr of ["2x4", "2x6"] as const) {
            defs.push({ preset: `nb_${short.toLowerCase()}_${h}_${fr}${air ? "_air" : ""}`, name: `${h}' Net & Blow ${short} ${fr} R-${rs[fr]}${air ? " + Air Seal" : ""}`, mesh: h, blow, family, framing: fr, air });
          }
        }
        for (const [fr, r] of (short === "FG" ? [["2x8", 31], ["2x10", 39]] : [["2x8", 28]]) as [string, number][]) {
          defs.push({ preset: `nb_${short.toLowerCase()}_floor_${fr}${air ? "_air" : ""}`, name: `Mid Floor Net & Blow ${short} ${fr} R-${r}${air ? " + Air Seal" : ""}`, mesh: 8, blow, family, framing: fr, air });
        }
      }
    }
    const { data: have } = await supabase.from("ops_cost_packages").select("preset").eq("company_id", companyId);
    const havePresets = new Set(((have ?? []) as { preset: string | null }[]).map((x) => x.preset));
    let ps = 0;
    for (const d of defs) {
      ps++;
      if (havePresets.has(d.preset) || !d.blow) continue;
      const mesh = byPreset(`mesh_${d.mesh}`);
      const { data: pk, error } = await supabase
        .from("ops_cost_packages")
        .insert({ company_id: companyId, name: d.name, preset: d.preset, measure: "sqft", margin_pct: marginDefault(d.blow.category), sort: ps })
        .select("id")
        .single<{ id: string }>();
      if (error || !pk) {
        if (error && /duplicate|unique/i.test(error.message)) continue;
        throw new Error(error?.message ?? "A package didn't save.");
      }
      const items = [
        mesh ? { product_id: mesh.id, labor_label: "Mesh", sort: 0 } : null,
        { product_id: d.blow.id, rate_id: rateId(d.family, d.framing), labor_label: "Net & blow", sort: 1 },
        d.air && ck ? { product_id: ck.id, labor_label: "Air seal", sort: 2 } : null,
        d.air && fc ? { product_id: fc.id, labor_label: null, sort: 3 } : null,
      ].filter(Boolean) as Record<string, unknown>[];
      const { error: ie } = await supabase.from("ops_cost_package_items").insert(items.map((x) => ({ ...x, package_id: pk.id, company_id: companyId })));
      if (ie) throw new Error(ie.message);
      added++;
    }
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return { ok: false, error: /ops_cost|item_type|buy_unit|family|column|relation/i.test(m) ? "The Cost HUB needs database update 0136 first." : m };
  }
  // Costs from AMBIT's pricing (their own price list, else AMBIT's base price): never over a cost they typed.
  await fillAmbitPrices(supabase, companyId, o.supplier || "AMBIT").catch(() => null);
  // The prebuilt quote services (0137), and how AMBIT's foam reads on a proposal.
  await seedServices(supabase, companyId).catch(() => null);
  for (const [k, text] of [["foam_cc", "AMBI-TITE 204 2lb Closed Cell Foam"], ["foam_oc", "AMBI-SEAL 5.0 Open Cell Foam"]] as const) {
    await supabase.from("ops_products").update({ description: text }).eq("company_id", companyId).eq("kind", k).is("description", null).ilike("name", k === "foam_cc" ? "%ambi%tite%" : "%ambi%seal%");
  }
  return { ok: true, added };
}

/**
 * Fills each product's cost from the contractor's AMBIT prices (A.I.'s pricing matrix: their own price, else the
 * base price). Foam is priced by the lb (a set = the lb in it); batts by the sq ft (a bag = its sq ft); the rest
 * by the unit. Costs the contractor typed in themselves are left alone.
 */
export async function fillAmbitPrices(supabase: SupabaseClient, companyId: string, from = "AMBIT"): Promise<{ ok: boolean; filled: number; error?: string }> {
  const { data: rows, error } = await supabase.from("ops_products").select("*").eq("company_id", companyId).eq("active", true);
  if (error) return { ok: false, filled: 0, error: error.message };
  const prods = ((rows ?? []) as Record<string, unknown>[]).map((r) => ({ ...toHub(r), cost_source: String(r.cost_source ?? "manual") }));
  const skus = [...new Set(prods.flatMap((p) => [...p.ambit_skus, p.sku ?? ""]).map((x) => x.trim().toUpperCase()).filter(Boolean))];
  const ids = [...new Set(prods.map((p) => p.product_id).filter(Boolean) as string[])];
  const [{ data: bySku }, { data: byId }] = await Promise.all([
    skus.length ? supabase.from("products").select("id, sku").in("sku", skus) : Promise.resolve({ data: [] }),
    ids.length ? supabase.from("products").select("id, sku").in("id", ids) : Promise.resolve({ data: [] }),
  ]);
  const cat = [...((bySku ?? []) as { id: string; sku: string }[]), ...((byId ?? []) as { id: string; sku: string }[])];
  const idOfSku = new Map(cat.map((c) => [c.sku.trim().toUpperCase(), c.id]));
  const all = [...new Set(cat.map((c) => c.id))];
  if (!all.length) return { ok: true, filled: 0 };
  const { data: px, error: pxe } = await supabase.rpc("ops_ambit_prices", { p_products: all });
  if (pxe) return { ok: false, filled: 0, error: pxe.message };
  const price = new Map(((px ?? []) as { product_id: string; price: number; basis: string }[]).map((x) => [x.product_id, { price: Number(x.price), basis: x.basis }]));
  let filled = 0;
  for (const p of prods) {
    if (p.cost !== null && p.cost_source === "manual") continue; // typed in by the contractor
    let cost: number | null = null;
    let buy: number | null = null;
    if (p.kind.startsWith("foam_")) {
      // A set's $/lb is the resin's (the ISO goes at the resin's $/lb too).
      const resin = [...p.ambit_skus].reverse().map((x) => idOfSku.get(x.trim().toUpperCase())).find((id) => id && price.get(id)?.basis === "lb");
      const pr = resin ? price.get(resin) : null;
      const lbs = Number(p.buy_per_stock ?? p.lb_per_set ?? 0);
      if (pr && lbs > 0) {
        buy = pr.price;
        cost = pr.price * lbs;
      }
    } else {
      const id = p.product_id ?? idOfSku.get((p.ambit_skus[0] ?? p.sku ?? "").trim().toUpperCase());
      const pr = id ? price.get(id) : null;
      if (pr) {
        if (pr.basis === "sqft") cost = p.sqft_per_unit ? pr.price * p.sqft_per_unit : null;
        else if (pr.basis === "lb") cost = p.buy_per_stock ? pr.price * p.buy_per_stock : null;
        else cost = pr.price * (p.buy_unit && p.buy_unit !== p.unit && p.buy_per_stock ? p.buy_per_stock : 1);
        buy = cost !== null && p.buy_per_stock ? cost / p.buy_per_stock : cost;
      }
    }
    if (cost === null) continue;
    const { error: ue } = await supabase
      .from("ops_products")
      .update({ cost: Math.round(cost * 100) / 100, buy_cost: buy === null ? null : Math.round(buy * 10000) / 10000, cost_source: "ambit", cost_note: `Your ${from} price` })
      .eq("id", p.id);
    if (!ue) filled++;
  }
  return { ok: true, filled };
}

/** Puts AMBIT's starting labor on every line (the "Use default labor entries" button, after setup). */
export async function applyDefaultLabor(supabase: SupabaseClient, companyId: string): Promise<{ ok: boolean; error?: string }> {
  const book = await loadCostBook(supabase, companyId);
  for (const p of book.products) {
    const up: Record<string, unknown> = {};
    if (p.kind.startsWith("foam_")) up.labor_rate = FOAM_LABOR_SET;
    else if (p.preset === "caulk") up.labor_rate = LABOR_DEFAULTS.air_seal;
    else if (p.preset?.startsWith("mesh_")) up.labor_rate = LABOR_DEFAULTS.mesh;
    else if (p.preset === "poly") up.labor_rate = LABOR_DEFAULTS.poly;
    else if (p.preset === "removal_1_7") up.labor_rate = LABOR_DEFAULTS.removal_small;
    else if (p.preset === "removal_7") up.labor_rate = LABOR_DEFAULTS.removal_big;
    if (Object.keys(up).length) {
      const { error } = await supabase.from("ops_products").update(up).eq("id", p.id);
      if (error) return { ok: false, error: error.message };
    }
  }
  await supabase.from("ops_cost_depths").update({ labor_sqft: null }).eq("company_id", companyId).not("labor_sqft", "is", null);
  for (const r of book.rates) {
    const seed = RATE_SEEDS.find((s) => s.family === r.family && s.r === r.r_value && (s.framing ?? "") === r.framing);
    if (seed) await supabase.from("ops_cost_rates").update({ labor_sqft: seed.labor, staple_sqft: seed.staple ?? null }).eq("id", r.id);
  }
  return { ok: true };
}

// ------------------------------------------------------------------ services on quotes (0137)
const toService = (r: Record<string, unknown>): ServiceTemplate => ({
  id: String(r.id),
  name: String(r.name ?? ""),
  uses: (String(r.uses ?? "product") as ServiceTemplate["uses"]),
  product_id: (r.product_id as string | null) ?? null,
  descriptions: Array.isArray(r.descriptions) ? (r.descriptions as { label?: unknown; text?: unknown }[]).map((d) => ({ label: String(d.label ?? "Standard"), text: String(d.text ?? "") })).filter((d) => d.text) : [],
  areas: Array.isArray(r.areas) ? (r.areas as unknown[]).map(String) : [],
  preset: (r.preset as string | null) ?? null,
  active: r.active !== false,
  sort: Number(r.sort ?? 0),
});

/** The company's quote services (empty until database update 0137 has run). */
export async function loadServices(supabase: SupabaseClient, companyId: string): Promise<ServiceTemplate[]> {
  const { data, error } = await supabase.from("ops_service_templates").select("*").eq("company_id", companyId).order("sort").order("name");
  if (error) return [];
  return ((data ?? []) as Record<string, unknown>[]).map(toService);
}

/** AMBIT's prebuilt services (Closed Cell Foam Insulation, Open Cell…), each using the company's own product. Only adds what's missing. */
export async function seedServices(supabase: SupabaseClient, companyId: string): Promise<{ ok: boolean; added: number; error?: string }> {
  const [{ data: have, error }, { data: prods }] = await Promise.all([
    supabase.from("ops_service_templates").select("preset").eq("company_id", companyId),
    supabase.from("ops_products").select("id, kind, name, preset, family, item_type, active, sort").eq("company_id", companyId).eq("active", true).order("sort"),
  ]);
  if (error) return { ok: false, added: 0, error: error.message };
  const got = new Set(((have ?? []) as { preset: string | null }[]).map((x) => x.preset));
  const list = (prods ?? []) as { id: string; kind: string; name: string; preset: string | null; family: string | null; item_type: string | null }[];
  const productFor = (uses: string) =>
    uses === "foam_oc" || uses === "foam_cc"
      ? list.find((p) => p.kind === uses && !/winter/i.test(p.name)) ?? list.find((p) => p.kind === uses) ?? null
      : uses === "loose_fg"
        ? list.find((p) => p.preset === "jetstream") ?? list.find((p) => p.family === "loose_fg") ?? null
        : uses === "loose_cell"
          ? list.find((p) => p.family === "loose_cell") ?? null
          : uses === "service"
            ? list.find((p) => p.preset === "removal_1_7") ?? list.find((p) => p.item_type === "service") ?? null
            : null;
  const rows = SERVICE_SEEDS.filter((x) => !got.has(x.preset)).map((x) => ({
    company_id: companyId,
    name: x.name,
    uses: x.uses,
    product_id: productFor(x.uses)?.id ?? null,
    descriptions: [{ label: "Standard", text: x.text }, ...(x.extra ?? [])],
    preset: x.preset,
    sort: SERVICE_SEEDS.findIndex((s) => s.preset === x.preset),
  }));
  if (!rows.length) return { ok: true, added: 0 };
  const { error: ie } = await supabase.from("ops_service_templates").insert(rows);
  if (ie) return { ok: false, added: 0, error: ie.message };
  return { ok: true, added: rows.length };
}
