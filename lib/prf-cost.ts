import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { FIBERGLASS_CATS, QUOTE_TYPES } from "@/lib/prf";
import { fgTypeCost, type Item } from "@/lib/prf-suggest";

// Admins only: AMBIT's cost on a price request's fiberglass lines, in the line's own unit (per sq ft for batts, per
// bag for blow-in, per unit for a single item), so the margin at the asked price can be shown. Costs are today's
// (product_costs, which only admins can read); fiberglass types use the same Knauf cost the suggested prices use.

type CostLine = { id: number; product_id: string | null; basis?: string | null; quote_type?: string | null; applies_to?: string[] | null };

/** Line id → AMBIT's cost per the line's unit (fiberglass lines with a cost only). */
export async function fiberglassCosts(db: SupabaseClient, lines: CostLine[]): Promise<Map<number, number>> {
  const out = new Map<number, number>();
  const ids = [...new Set(lines.flatMap((l) => [...(l.applies_to ?? []), ...(l.product_id ? [l.product_id] : [])]))];
  if (!ids.length) return out;
  const [{ data: prods }, { data: costs }] = await Promise.all([
    db.from("products").select("id, sku, name, category_id, list_price, sqft_per_unit").in("id", ids),
    db.from("product_costs").select("product_id, cost").in("product_id", ids),
  ]);
  const items = new Map(
    ((prods ?? []) as { id: string; sku: string; name: string; category_id: string | null; list_price: number | null; sqft_per_unit: number | null }[]).map((p) => [
      p.id,
      { id: p.id, sku: p.sku, name: p.name, category_id: p.category_id, list: p.list_price === null ? null : Number(p.list_price), sqft_per_unit: p.sqft_per_unit === null ? null : Number(p.sqft_per_unit) } as Item,
    ]),
  );
  const cost = new Map(((costs ?? []) as { product_id: string; cost: number }[]).map((c) => [c.product_id, Number(c.cost)]));
  for (const l of lines) {
    const qt = l.quote_type ?? "";
    if (qt.startsWith("fg:")) {
      // A fiberglass type: the products it covered when it was asked (else every one of that type we know of).
      const t = QUOTE_TYPES.find((x) => x.key === qt);
      if (!t) continue;
      const prods = (l.applies_to ?? []).map((id) => items.get(id)).filter((x): x is Item => !!x);
      const c = fgTypeCost(t, prods.length ? prods : [...items.values()].filter((p) => t.match(p)), cost);
      if (c !== null) out.set(l.id, c);
      continue;
    }
    // A single fiberglass item.
    const p = l.product_id ? items.get(l.product_id) : undefined;
    if (!p || !FIBERGLASS_CATS.includes(p.category_id ?? "")) continue;
    const c = cost.get(p.id);
    if (!c || c <= 0) continue;
    if ((l.basis ?? "unit") === "sqft") {
      if (p.sqft_per_unit && p.sqft_per_unit > 0) out.set(l.id, c / p.sqft_per_unit);
    } else out.set(l.id, c);
  }
  return out;
}

/** Margin (percent of the price) at a price, or null when there's no price. */
export const marginAt = (price: number, cost: number) => (price > 0 ? ((price - cost) / price) * 100 : null);
