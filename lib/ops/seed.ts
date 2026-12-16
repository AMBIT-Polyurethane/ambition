import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { foamOf, lastPricesFrom, type LastPrice, type LastPrices, type PricePart } from "@/lib/order-doc/loads";
import { DEFAULT_SETTINGS, YIELD_DEFAULTS } from "@/lib/ops/defaults";
import { COVERAGE, chartKeyFor } from "@/lib/ops/coverage";
import { dateShort, orderNo } from "@/lib/format";

// AMBIT-OPS: the product library a contractor starts with, built from AMBIT's catalog and the prices
// on the contractor's own AMBIT invoices (the order desk's invoice prices). Foam becomes sets
// (ISO + that resin); blown fiberglass always (with its maker's coverage chart); batts they've bought
// before. Blown brands AMBIT doesn't stock are listed turned off, ready for a typed-in cost. Everything
// else is added from the AMBIT catalog when they first quote it.

export type StarterProduct = {
  product_id: string | null;
  ambit_skus: string[];
  kind: string;
  name: string;
  sku: string | null;
  unit: string;
  cost: number | null;
  cost_source: "ambit" | "manual";
  cost_note: string | null;
  yield_bf: number | null;
  lb_per_set: number | null;
  r_value: number | null;
  sqft_per_unit: number | null;
  waste_pct: number;
  price_unit: string | null;
  active: boolean;
  coverage_key: string | null;
  labor_key: string | null;
  description: string | null;
};

type CatalogRow = { id: string; sku: string; name: string; unit: string; category_id: string | null; sqft_per_unit: number | null };

const ISO_LB = 500;
/** Resin drum weights from AMBIT invoices: AMBI-SEAL 5.0 450 lb, AMBI-TITE 204 HFO 475 lb (editable). */
const resinLb = (sku: string) => (/^AMB-SEAL/i.test(sku) ? 450 : 475);

// One product per foam line (Dec 16 2026): contractors bid and stock "Open Cell" and "Closed Cell", never Winter vs
// Summer. Both blends' SKUs stay on the product (ambit_skus) so the AMBIT order can still pick one.
const FOAM_LINES: { re: RegExp; kind: string; label: string; name: string; always: boolean }[] = [
  { re: /^AMB-SEAL/i, kind: "foam_oc", label: "open cell", name: "Open Cell (AMBI-SEAL 5.0)", always: true },
  { re: /^AMB-TITE/i, kind: "foam_cc", label: "closed cell", name: "Closed Cell (AMBI-TITE 204 HFO)", always: true },
  { re: /^AMB-ROOF-28/i, kind: "foam_roof", label: "roofing foam", name: "Roofing Foam (AMBI-ROOF 2.8)", always: true },
  { re: /^AMB-JACK/i, kind: "foam_other", label: "spray foam", name: "AMBI-JACK 4.0", always: false },
];

const isBlown = (n: string) => /jet ?stream|climate ?pro|blow|loose.?fill|\bL77\b/i.test(n);
const rOf = (n: string) => {
  const m = /\bR-?(\d{1,2})/i.exec(n);
  return m ? Number(m[1]) : null;
};

/** The latest price on any of the contractor's priced AMBIT orders (newest first). */
export async function ambitPrices(supabase: SupabaseClient, companyId: string): Promise<LastPrices> {
  const { data: orders } = await supabase
    .from("orders")
    .select("id, order_no, priced_at")
    .eq("company_id", companyId)
    .neq("status", "cancelled")
    .not("priced_at", "is", null)
    .order("priced_at", { ascending: false })
    .limit(60);
  if (!orders?.length) return { sku: {}, iso: {} };
  const { data: items } = await supabase
    .from("order_items")
    .select("id, order_id, sku, name, unit, qty, unit_price, price_parts, product:products!order_items_product_id_fkey(category_id)")
    .in("order_id", orders.map((o) => o.id));
  type Row = { id: number; order_id: string; sku: string; name: string; unit: string; qty: number; unit_price: number | null; price_parts: PricePart[] | null; product: { category_id: string | null } | null };
  const rows = ((items ?? []) as unknown as Row[]).map(({ product, ...i }) => ({ ...i, foam: foamOf(i, product?.category_id) }));
  return lastPricesFrom(orders as { id: string; order_no: number; priced_at: string | null }[], rows);
}

const note = (p: LastPrice) => `From your AMBIT invoice on ${orderNo(p.order)} (${dateShort(p.on)})`;
const key = (s: string) => s.trim().toUpperCase();

export async function starterProducts(supabase: SupabaseClient, companyId: string): Promise<StarterProduct[]> {
  const [{ data: catalog }, prices] = await Promise.all([
    supabase
      .from("products")
      .select("id, sku, name, unit, category_id, sqft_per_unit")
      .eq("active", true)
      .in("category_id", ["ambit-foam", "spray-foam", "fiberglass"])
      .order("name"),
    ambitPrices(supabase, companyId),
  ]);
  const rows = (catalog ?? []) as CatalogRow[];
  const out: StarterProduct[] = [];

  // Spray foam: one set = 1 ISO drum + 1 drum of the resin.
  const isoSku = rows.find((r) => /^ISO$/i.test(r.sku))?.sku ?? "ISO";
  for (const line of FOAM_LINES) {
    // Summer first, then Winter: the AMBIT order starts on the blend for the time of year.
    const blends = rows.filter((x) => line.re.test(x.sku) && /^drums?$/i.test(x.unit)).sort((a, b) => a.sku.localeCompare(b.sku));
    if (!blends.length) continue;
    const priced = blends.map((r) => ({ r, resin: prices.sku[key(r.sku)], iso: prices.iso[key(r.sku)] }));
    if (!line.always && !priced.some((x) => x.resin)) continue;
    // The newest AMBIT invoice price of either blend.
    const best = priced.filter((x) => x.resin && x.iso).sort((a, b) => Date.parse(b.resin!.on) - Date.parse(a.resin!.on))[0] ?? null;
    const main = best?.r ?? blends[0];
    const cost = best ? Math.round((best.resin!.price + best.iso!.price) * 100) / 100 : null;
    const newer = best ? (Date.parse(best.resin!.on) >= Date.parse(best.iso!.on) ? best.resin! : best.iso!) : null;
    out.push({
      product_id: main.id,
      ambit_skus: [isoSku, ...blends.map((r) => r.sku)],
      kind: line.kind,
      name: line.name,
      sku: main.sku,
      unit: "set",
      cost,
      cost_source: cost !== null ? "ambit" : "manual",
      cost_note: newer ? note(newer) : "No AMBIT invoice price yet",
      yield_bf: line.kind === "foam_oc" ? YIELD_DEFAULTS.foam_oc : line.kind === "foam_cc" ? YIELD_DEFAULTS.foam_cc : line.kind === "foam_roof" ? YIELD_DEFAULTS.foam_roof : null,
      lb_per_set: ISO_LB + resinLb(main.sku),
      r_value: null,
      sqft_per_unit: null,
      waste_pct: DEFAULT_SETTINGS.waste_pct,
      price_unit: "bf",
      active: true,
      coverage_key: null,
      labor_key: null,
      description: null,
    });
  }

  // Fiberglass: blown products always; batts they've bought from AMBIT.
  for (const r of rows.filter((x) => x.category_id === "fiberglass")) {
    const last = prices.sku[key(r.sku)];
    const blown = isBlown(r.name);
    if (!blown && !last) continue;
    out.push({
      product_id: r.id,
      ambit_skus: [r.sku],
      kind: blown ? "blown" : "batt",
      name: r.name,
      sku: r.sku,
      unit: r.unit || "bag",
      cost: last ? last.price : null,
      cost_source: last ? "ambit" : "manual",
      cost_note: last ? note(last) : "No AMBIT invoice price yet",
      yield_bf: null,
      lb_per_set: null,
      r_value: blown ? null : rOf(r.name),
      sqft_per_unit: r.sqft_per_unit === null ? null : Number(r.sqft_per_unit),
      // Blown: the chart already has the bag count per 1,000 sq ft, so no waste on top unless they add it.
      waste_pct: blown ? 0 : DEFAULT_SETTINGS.waste_pct,
      price_unit: "sqft",
      active: true,
      coverage_key: blown ? chartKeyFor(r.name) : null,
      labor_key: null,
      description: null,
    });
  }
  // The other blown brands (charts loaded), turned off until they type a cost and turn one on.
  for (const c of COVERAGE) {
    if (out.some((x) => x.coverage_key === c.key)) continue;
    out.push({
      product_id: null,
      ambit_skus: [],
      kind: "blown",
      name: `${c.maker} ${c.product}`,
      sku: null,
      unit: "bag",
      cost: null,
      cost_source: "manual",
      cost_note: "Not stocked by AMBIT: type your cost to use it",
      yield_bf: null,
      lb_per_set: null,
      r_value: null,
      sqft_per_unit: null,
      waste_pct: 0,
      price_unit: "sqft",
      active: false,
      coverage_key: c.key,
      labor_key: null,
      description: null,
    });
  }
  return out;
}
