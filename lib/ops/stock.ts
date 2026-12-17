// AMBIT-OPS stock: what's in the shop and on each rig, and the stock check (what the scheduled work
// needs against what's on hand and on the way from AMBIT). Shared by the server pages.

import { isFoamKind, type QProduct } from "@/lib/ops/quote-calc";
import type { CatalogItem } from "@/lib/ops/materials";
import { BATT_MAKERS, battMaker, battMakerLabel, categoryLabel } from "@/lib/ops/cost-hub";

export type StockRow = {
  id: string;
  place_kind: "location" | "rig";
  place_id: string;
  item_key: string;
  product_id: string | null;
  ops_product_id: string | null;
  name: string;
  unit: string;
  maker: string;
  lot_no: string;
  qty: number;
  updated_at: string;
};

export type Place = { kind: "location" | "rig"; id: string; name: string; color?: string | null };

export const STOCK_COLS = "id, place_kind, place_id, item_key, product_id, ops_product_id, name, unit, maker, lot_no, qty, updated_at";

/**
 * Something that can be stocked: a Cost HUB item (Dec 17 2026: every product in the contractor's Cost HUB, by the name
 * they gave it), kept under AMBIT's SKU when it's an item AMBIT sells (so AMBIT deliveries add to the same line), else
 * under its own id. `group` is the heading it sits under in the Add stock list.
 */
export type StockItem = { item_key: string; product_id: string | null; ops_product_id: string | null; name: string; unit: string; foam: "iso" | "resin" | null; group: string; sku: string | null; alt_sku?: string | null; hidden?: boolean };
/** A Cost HUB product as Stock reads it (product or service, its category, its family). */
export type StockSource = QProduct & { item_type?: string | null; category?: string | null; family?: string | null };

export const ISO_MAKERS = ["Covestro", "Wanhua", "Huntsman", "BASF", "Other"];

/**
 * Contractors stock foam as four things (Dec 16 2026): ISO, Open Cell, Closed Cell and Roofing Foam, in drums. No
 * maker, lot or Winter/Summer: an AMBIT delivery of an ISO lot or a Winter resin just adds to these. The database does
 * the same (ops_stock_norm, 0171), so old rows and new ones line up.
 */
export const FOAM_STOCK = [
  { key: "FOAM:ISO", name: "ISO" },
  { key: "FOAM:OC", name: "Open Cell" },
  { key: "FOAM:CC", name: "Closed Cell" },
  { key: "FOAM:ROOF", name: "Roofing Foam" },
] as const;
export function foamGroup(itemKey: string, name = ""): (typeof FOAM_STOCK)[number] | null {
  const k = itemKey.trim().toUpperCase();
  const hit = FOAM_STOCK.find((g) => g.key === k);
  if (hit) return hit;
  if (k === "ISO" || k.startsWith("ISO-") || /(^|[^a-z])(iso|pmdi|mdi)([^a-z]|$)|a[- ]side/i.test(name)) return FOAM_STOCK[0];
  if (/^AMBI?-SEAL/.test(k) || /ambi-?seal|open[- ]cell/i.test(name)) return FOAM_STOCK[1];
  if (/^AMBI?-TITE/.test(k) || /ambi-?tite|closed[- ]cell/i.test(name)) return FOAM_STOCK[2];
  if (/^AMB-ROOF/.test(k) || /ambi-?roof|roofing foam/i.test(name)) return FOAM_STOCK[3];
  return null;
}
/** The key an item is stocked under: the foam group, else itself. */
export const stockKeyOf = (itemKey: string, name = "") => foamGroup(itemKey, name)?.key ?? itemKey.trim().toUpperCase();

const unitOf = (u: string | null | undefined) => (u && u.trim() ? u.trim() : "each");

/** The heading a Cost HUB item sits under in the Add stock list, and that list's order. */
const FOAM_GROUP = "Spray foam (from AMBIT)";
function groupOf(p: StockSource, own: { key: string; label: string }[]): string {
  if (p.kind === "batt" || p.family === "batt") return `Batts · ${battMakerLabel(battMaker(p.name))}`;
  if (p.kind === "blown" || (p.family ?? "").startsWith("loose") || (p.family ?? "").startsWith("dense") || (p.family ?? "") === "wet_cell") return "Blown-in";
  if (p.category && p.category !== "other" && p.category !== "foam") return categoryLabel(p.category, own);
  return "Supplies and other";
}
const GROUP_ORDER = [FOAM_GROUP, ...BATT_MAKERS.map((m) => `Batts · ${m.label}`), "Batts · Other batts", "Blown-in", "Fiberglass", "Cellulose", "Rock wool", "Air seal", "Mesh / net", "Poly / plastic", "Coatings"];
const groupRank = (g: string) => {
  const i = GROUP_ORDER.indexOf(g);
  return i >= 0 ? i : g === "Supplies and other" ? 1000 : 500;
};

/**
 * The things a contractor can stock: every product in their Cost HUB (not services), by the name they gave it. Foam is
 * always AMBIT's: ISO plus Open Cell, Closed Cell and Roofing Foam, in drums. `sku` is the SKU their Cost HUB shows (K1254,
 * U1339...); `alt_sku` is AMBIT's when it differs, so a search finds either. Items hidden in the Cost HUB stay stockable
 * (Dec 17 2026: hiding a maker for quotes doesn't empty the shelf) and come back as `hidden`.
 */
export function stockItems(products: StockSource[], catalog: Map<string, CatalogItem>, own: { key: string; label: string }[] = []): StockItem[] {
  const out = new Map<string, StockItem>();
  const add = (i: StockItem) => {
    const was = out.get(i.item_key);
    if (!was || (was.hidden && !i.hidden)) out.set(i.item_key, i);
  };
  const clean = (t: string | null | undefined) => (t && t.trim() ? t.trim() : null);
  const byId = new Map([...catalog.values()].map((c) => [c.id, c]));
  for (const p of products) {
    if (p.item_type === "service" || ["labor", "removal", "service"].includes(p.kind)) continue;
    const hidden = !p.active;
    if (isFoamKind(p.kind)) {
      if (hidden) continue;
      // Foam: ISO plus the product's foam (Open Cell, Closed Cell, Roofing Foam), in drums.
      const g = foamGroup(p.sku ?? "", `${p.name} ${p.kind === "foam_oc" ? "open cell" : p.kind === "foam_cc" ? "closed cell" : p.kind === "foam_roof" ? "roofing foam" : ""}`);
      add({ item_key: "FOAM:ISO", product_id: null, ops_product_id: null, name: "ISO", unit: "drum", foam: "iso", group: FOAM_GROUP, sku: null });
      if (g && g.key !== "FOAM:ISO") add({ item_key: g.key, product_id: null, ops_product_id: null, name: g.name, unit: "drum", foam: "resin", group: FOAM_GROUP, sku: null });
      continue;
    }
    // An item AMBIT sells stays under AMBIT's SKU (deliveries and "Order what's low" line up), shown by their name.
    const c = (p.product_id ? byId.get(p.product_id) : null) ?? (p.sku ? catalog.get(p.sku.trim().toUpperCase()) : null) ?? null;
    const group = groupOf(p, own);
    const hubSku = clean(p.sku);
    if (c) {
      const ambit = c.sku.trim();
      const sku = hubSku ?? ambit;
      add({ item_key: ambit.toUpperCase(), product_id: c.id, ops_product_id: null, name: p.name || c.name, unit: unitOf(p.unit || c.unit), foam: null, group, sku, alt_sku: sku.toUpperCase() === ambit.toUpperCase() ? null : ambit, hidden });
    } else add({ item_key: `OPS:${p.id}`.toUpperCase(), product_id: null, ops_product_id: p.id, name: p.name, unit: unitOf(p.unit), foam: null, group, sku: hubSku, hidden });
  }
  const foamRank = (i: StockItem) => (i.foam === "iso" ? 0 : i.foam ? 1 : 2);
  return [...out.values()].sort((a, b) => foamRank(a) - foamRank(b) || groupRank(a.group) - groupRank(b.group) || a.group.localeCompare(b.group) || Number(Boolean(a.hidden)) - Number(Boolean(b.hidden)) || a.name.localeCompare(b.name));
}

/** "Covestro · Lot PA86002836" */
export const lotText = (r: Pick<StockRow, "maker" | "lot_no"> & { item_key?: string }) =>
  r.item_key && foamGroup(r.item_key) ? "" : [r.maker || null, r.lot_no ? `Lot ${r.lot_no}` : "No lot #"].filter(Boolean).join(" · ");

export const qtyText = (n: number) => Number(n).toLocaleString("en-US", { maximumFractionDigits: 2 });

/** Totals per item across the given rows. */
export function totals(rows: Pick<StockRow, "item_key" | "qty">[]) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.item_key, (m.get(r.item_key) ?? 0) + Number(r.qty));
  return m;
}

export type Incoming = { order_id: string; order_no: number; scheduled_for: string | null; status: string; item_key: string; product_id: string | null; name: string; qty: number };

export type CheckRow = {
  item_key: string;
  product_id: string | null;
  name: string;
  unit: string;
  need: number; // whole units (sets → drums, bags)
  exact: number;
  onRig: number;
  inShop: number;
  coming: number;
  short: number;
  why: string;
};
