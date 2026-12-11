import { QUOTE_TYPES, linesOf, type QuoteType } from "@/lib/prf";

// Suggested prices on the smart Price Request (0128).
//   Fiberglass: from AMBIT's cost, at a margin that depends on how they buy (the rep picks Full truck or Partial).
//   Foam, intumescents, coatings: what an existing customer pays now (worked out on the screen), or the base price
//   for a new customer. Any price under AMBIT's cost is flagged.

export type Truck = "full" | "partial";

/** Margin ranges (percent of the selling price). */
export const FG_MARGINS: Record<Truck, { blowin: [number, number]; batt: [number, number]; label: string }> = {
  full: { blowin: [3, 5], batt: [12, 14], label: "Full truck" },
  partial: { blowin: [6, 9], batt: [15, 20], label: "Partial" },
};

/** Fiberglass is priced from this brand's cost (AMBIT buys Knauf, not JM). */
export const FG_PRICE_BRAND = /knauf/i;

/** Suggested prices set by hand (by SKU), ahead of the base or list price. */
export const PRF_SUGGEST: Record<string, number> = { "NOBURN-XD": 300 };

/** One price box's hint: the fiberglass ranges, the base price, and the cost floor (no suggestion under it). */
export type PriceHint = { fg?: Record<Truck, [number, number]>; base?: number; floor?: number };

export type Item = { id: string; sku: string; name: string; category_id: string | null; list: number | null; sqft_per_unit: number | null };

/** Price at a margin, rounded up so the margin is at least what's asked: 4 decimals per sq ft, cents per bag or item. */
export function atMargin(cost: number, pct: number, perSqft: boolean): number {
  const p = cost / (1 - pct / 100);
  const k = perSqft ? 10000 : 100;
  return Math.ceil(p * k - 1e-9) / k;
}

/** The middle of a range, at the same rounding. */
export function mid(r: [number, number], perSqft: boolean): number {
  const k = perSqft ? 10000 : 100;
  return Math.round(((r[0] + r[1]) / 2) * k) / k;
}

/**
 * AMBIT's cost for a fiberglass type, per sq ft (batts) or per bag (blow-in). Priced from Knauf (AMBIT doesn't buy JM
 * any more): the highest Knauf cost in the type, so every Knauf size keeps the margin. Only a type with no Knauf cost
 * falls back to the others. Null when nothing in the type has a cost.
 */
export function fgTypeCost(t: Pick<QuoteType, "basis">, prods: Item[], cost: Map<string, number>): number | null {
  const costed = (list: Item[]) => list.filter((p) => (cost.get(p.id) ?? 0) > 0 && (t.basis !== "sqft" || (p.sqft_per_unit ?? 0) > 0));
  const knauf = costed(prods.filter((p) => FG_PRICE_BRAND.test(p.name)));
  const per = (knauf.length ? knauf : prods)
    .map((p) => {
      const c = cost.get(p.id);
      if (!c || c <= 0) return null;
      if (t.basis === "sqft") return p.sqft_per_unit && p.sqft_per_unit > 0 ? c / p.sqft_per_unit : null;
      return c;
    })
    .filter((x): x is number => x !== null);
  return per.length ? Math.max(...per) : null;
}

/**
 * Hints keyed like the PRF's price boxes: "type:<key>" for foam and fiberglass types, the product id for items.
 * cost = AMBIT's cost per unit (bag, pail, drum); base = base prices ({price, basis}).
 */
export function priceHints(items: Item[], cost: Map<string, number>, base: Map<string, { price: number; basis: string }>): Record<string, PriceHint> {
  const out: Record<string, PriceHint> = {};
  for (const t of QUOTE_TYPES) {
    const prods = items.filter((p) => t.match(p));
    if (!prods.length) continue;
    const h: PriceHint = {};
    if (t.line === "fiberglass") {
      const c = fgTypeCost(t, prods, cost);
      if (c !== null) {
        const sq = t.basis === "sqft";
        const kind = t.key === "fg:BLOWIN" ? "blowin" : "batt";
        h.floor = Math.ceil(c * (sq ? 10000 : 100) - 1e-9) / (sq ? 10000 : 100);
        h.fg = {
          full: [atMargin(c, FG_MARGINS.full[kind][0], sq), atMargin(c, FG_MARGINS.full[kind][1], sq)],
          partial: [atMargin(c, FG_MARGINS.partial[kind][0], sq), atMargin(c, FG_MARGINS.partial[kind][1], sq)],
        };
      }
    }
    const b = sameBase(t, prods, base);
    if (b !== null) h.base = b;
    if (h.fg || h.base !== undefined || h.floor !== undefined) out[`type:${t.key}`] = h;
  }
  for (const p of items) {
    if (!linesOf(p).length) continue;
    const h: PriceHint = {};
    const b = base.get(p.id);
    const fixed = PRF_SUGGEST[p.sku.toUpperCase()];
    if (fixed) h.base = fixed;
    else if (b && b.basis === "unit" && b.price > 0) h.base = Number(b.price);
    else if (p.list && p.list > 0) h.base = p.list;
    const c = cost.get(p.id);
    if (c && c > 0) h.floor = Math.round(c * 100) / 100;
    if (h.base !== undefined || h.floor !== undefined) out[p.id] = h;
  }
  return out;
}

/** A type's base price when its products all share one (per lb, per sq ft or per bag). */
function sameBase(t: QuoteType, prods: Item[], base: Map<string, { price: number; basis: string }>): number | null {
  const got = prods.map((p) => base.get(p.id)).filter((x): x is { price: number; basis: string } => Boolean(x && x.basis === t.basis && x.price > 0));
  if (!got.length) return null;
  return got.every((x) => Number(x.price) === Number(got[0].price)) ? Number(got[0].price) : null;
}
