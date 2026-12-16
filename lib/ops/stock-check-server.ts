import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { LINE_COLS, toLine } from "@/lib/ops/jobs-server";
import { loadProducts } from "@/lib/ops/quotes";
import { materialNeeds, type CatalogItem } from "@/lib/ops/materials";
import type { QLine } from "@/lib/ops/quote-calc";
import { STOCK_COLS, foamGroup, stockKeyOf, type CheckRow, type StockRow } from "@/lib/ops/stock";
import type { JobLine } from "@/lib/ops/schedule";

// Does some scheduled work have what it needs? Foam in whole sets (an ISO and a resin drum each), bags.
// Counts what's on the rigs, in the shop, and on AMBIT orders that haven't arrived. Used by the stock check,
// the booking page (this week's trips plus the one being booked) and the schedule's "fix" list.

export type StockCheck = {
  rows: CheckRow[];
  short: CheckRow[];
  elsewhere: { name: string; exact: number; unit: string }[];
  missing: string[];
  coming: number;
};

export async function checkStock(
  supabase: SupabaseClient,
  companyId: string,
  trips: { id: string; rig_id: string | null }[],
  opts: { extraLines?: JobLine[]; oneTrip?: boolean } = {},
): Promise<StockCheck> {
  const ids = trips.map((t) => t.id);
  const [products, { data: lineRows }, { data: stockRows }, { data: orders }, { data: cat }] = await Promise.all([
    loadProducts(supabase, companyId),
    ids.length ? supabase.from("ops_job_lines").select(LINE_COLS).in("trip_id", ids) : Promise.resolve({ data: [] }),
    supabase.from("ops_stock").select(STOCK_COLS).eq("company_id", companyId),
    supabase.from("orders").select("id, order_no, scheduled_for, items:order_items(product_id, sku, qty)").eq("company_id", companyId).in("status", ["new", "processing"]),
    supabase.from("products").select("id, sku, name, unit").eq("active", true),
  ]);
  const lines = [...(lineRows ?? []).map((r) => toLine(r as Record<string, unknown>)), ...(opts.extraLines ?? [])];
  const catalog = new Map(((cat ?? []) as CatalogItem[]).map((c) => [c.sku.trim().toUpperCase(), c]));
  const needs = materialNeeds(lines as unknown as QLine[], new Map(products.map((p) => [p.id, p])), catalog);
  const stock = (stockRows ?? []) as StockRow[];
  const tripRigs = new Set(trips.map((t) => t.rig_id).filter(Boolean) as string[]);
  const coming = new Map<string, number>();
  type O = { id: string; order_no: number; scheduled_for: string | null; items: { product_id: string | null; sku: string | null; qty: number }[] };
  // Foam is compared as ISO, Open Cell, Closed Cell and Roofing Foam (Dec 16 2026): any blend or lot counts.
  for (const o of (orders ?? []) as O[]) for (const i of o.items) if (i.sku) coming.set(stockKeyOf(i.sku), (coming.get(stockKeyOf(i.sku)) ?? 0) + Number(i.qty));
  const rows: CheckRow[] = needs.rows.map((n) => {
    const g = foamGroup(n.sku, n.name);
    const key = g?.key ?? n.sku.trim().toUpperCase();
    const mine = stock.filter((s) => stockKeyOf(s.item_key, s.name) === key);
    const onRig = mine.filter((s) => s.place_kind === "rig" && (opts.oneTrip ? tripRigs.has(s.place_id) : true)).reduce((a, s) => a + Number(s.qty), 0);
    const inShop = mine.filter((s) => s.place_kind === "location").reduce((a, s) => a + Number(s.qty), 0);
    const c = coming.get(key) ?? 0;
    return { item_key: key, product_id: n.product_id, name: g?.name ?? n.name, unit: g ? "drum" : n.unit, need: n.qty, exact: n.exact, onRig, inShop, coming: c, short: Math.max(0, Math.ceil(n.qty - onRig - inShop - c - 1e-9)), why: n.why };
  });
  return { rows, short: rows.filter((r) => r.short > 0), elsewhere: needs.elsewhere, missing: needs.missing, coming: coming.size };
}
