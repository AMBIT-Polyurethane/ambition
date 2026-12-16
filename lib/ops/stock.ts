// AMBIT-OPS stock: what's in the shop and on each rig, and the stock check (what the scheduled work
// needs against what's on hand and on the way from AMBIT). Shared by the server pages.

import { isFoamKind, type QProduct } from "@/lib/ops/quote-calc";
import type { CatalogItem } from "@/lib/ops/materials";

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

/** Something that can be stocked: an AMBIT item (by SKU) or one of the contractor's own products. */
export type StockItem = { item_key: string; product_id: string | null; ops_product_id: string | null; name: string; unit: string; foam: "iso" | "resin" | null };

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

/** The things a contractor stocks: ISO and each resin for their foam sets, their fiberglass and supplies. */
export function stockItems(products: QProduct[], catalog: Map<string, CatalogItem>): StockItem[] {
  const out = new Map<string, StockItem>();
  const add = (i: StockItem) => { if (!out.has(i.item_key)) out.set(i.item_key, i); };
  const byId = new Map([...catalog.values()].map((c) => [c.id, c]));
  for (const p of products) {
    if (!p.active || ["labor", "other", "removal", "air_seal"].includes(p.kind)) continue;
    if (isFoamKind(p.kind)) {
      // Foam: ISO plus the product's foam (Open Cell, Closed Cell, Roofing Foam), in drums.
      const g = foamGroup(p.sku ?? "", `${p.name} ${p.kind === "foam_oc" ? "open cell" : p.kind === "foam_cc" ? "closed cell" : p.kind === "foam_roof" ? "roofing foam" : ""}`);
      add({ item_key: "FOAM:ISO", product_id: null, ops_product_id: null, name: "ISO", unit: "drum", foam: "iso" });
      if (g && g.key !== "FOAM:ISO") add({ item_key: g.key, product_id: null, ops_product_id: null, name: g.name, unit: "drum", foam: "resin" });
      else add({ item_key: `OPS:${p.id}`.toUpperCase(), product_id: null, ops_product_id: p.id, name: p.name, unit: "set", foam: null });
      continue;
    }
    const c = (p.product_id ? byId.get(p.product_id) : null) ?? (p.sku ? catalog.get(p.sku.trim().toUpperCase()) : null) ?? null;
    if (c) add({ item_key: c.sku.trim().toUpperCase(), product_id: c.id, ops_product_id: null, name: c.name, unit: unitOf(c.unit), foam: null });
    else add({ item_key: `OPS:${p.id}`.toUpperCase(), product_id: null, ops_product_id: p.id, name: p.name, unit: unitOf(p.unit), foam: null });
  }
  return [...out.values()].sort((a, b) => (a.foam === b.foam ? a.name.localeCompare(b.name) : a.foam === "iso" ? -1 : b.foam === "iso" ? 1 : a.foam ? -1 : 1));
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
