import type { SupabaseClient } from "@supabase/supabase-js";
import { basisFor, perUnit, type Basis } from "@/lib/prices";
import { saleOn, todayCentral } from "@/lib/sale";

// In stock & prices (/in-stock): what one location has free to sell right now, with each item's photo and its sell
// price, the way an order prices it for a customer with no price of their own: the sale price while a sale runs, else
// the base price (0106: per lb for foam, per sq ft for batts, else the list price). Items priced per customer with no
// base price say "Account pricing". Every employee sees it and can show it to a customer, so nothing here is ever a
// cost, a purchase price or one customer's own price.

export type InStockItem = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  photo: string | null;
  category: string;
  /** Free to sell: on the shelf, minus what's already set aside for orders and holds. */
  available: number;
  /** On the shelf (counted), including what's set aside. */
  onShelf: number;
  /** One unit's sell price (a drum, a bag, each). Null: no set price. */
  price: number | null;
  /** On sale: the regular price (when there is one) and the last day of the sale (null: until it's taken off). */
  sale: { was: number | null; ends: string | null } | null;
  /** No price because it's priced per customer (spray foam): "Account pricing" rather than "Ask for price". */
  account: boolean;
  /** Foam per lb / batts per sq ft, when that's how it's priced. */
  rate: { price: number; basis: Exclude<Basis, "unit"> } | null;
};

type Level = { product_id: string; on_hand: number | null; net: number | null };
type Prod = {
  id: string;
  sku: string;
  name: string;
  unit: string;
  category_id: string | null;
  list_price: number | null;
  sqft_per_unit: number | null;
  drum_lbs: number | null;
  image_url: string | null;
  admin_only: boolean | null;
  active: boolean;
  sale_price: number | null;
  sale_ends: string | null;
  customer_priced: boolean | null;
};

export async function inStockSheet(supabase: SupabaseClient, branch: string): Promise<{ items: InStockItem[]; cats: { id: string; name: string }[]; error: string | null }> {
  const { data: levels, error } = await supabase.rpc("stock_for", { p_branch: branch });
  if (error) return { items: [], cats: [], error: error.message };
  const have = ((levels ?? []) as Level[]).filter((l) => Number(l.on_hand ?? 0) > 0 && Number(l.net ?? 0) > 0);
  if (!have.length) return { items: [], cats: [], error: null };
  const ids = have.map((l) => l.product_id);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 200) chunks.push(ids.slice(i, i + 200));
  const [prodRes, baseRes, { data: catRows }] = await Promise.all([
    Promise.all(chunks.map((c) => supabase.from("products").select("id, sku, name, unit, category_id, list_price, sqft_per_unit, drum_lbs, image_url, admin_only, active, sale_price, sale_ends, customer_priced").in("id", c))),
    Promise.all(chunks.map((c) => supabase.from("base_prices").select("product_id, price, basis").in("product_id", c))),
    supabase.from("categories").select("id, name, sort, admin_only, customer_priced").order("sort"),
  ]);
  const prods = new Map<string, Prod>();
  for (const r of prodRes) for (const p of (r.data ?? []) as Prod[]) prods.set(p.id, p);
  const base = new Map<string, { price: number; basis: Basis }>();
  for (const r of baseRes) for (const b of (r.data ?? []) as { product_id: string; price: number; basis: Basis }[]) base.set(b.product_id, { price: Number(b.price), basis: b.basis });
  const catList = (catRows ?? []) as { id: string; name: string; sort: number; admin_only: boolean | null; customer_priced: boolean | null }[];
  const privateCat = new Set(catList.filter((c) => c.admin_only).map((c) => c.id));
  const perCustomerCat = new Set(catList.filter((c) => c.customer_priced).map((c) => c.id));
  const today = todayCentral();

  const items: InStockItem[] = [];
  for (const l of have) {
    const p = prods.get(l.product_id);
    // Private items (admin only) never go on a sheet a customer might see.
    if (!p || !p.active || p.admin_only || (p.category_id && privateCat.has(p.category_id))) continue;
    // The base price, as the database prices an order (price_base): base_prices, else the list price for items sold each.
    const b = base.get(p.id);
    const basis: Basis = b?.basis ?? basisFor(p);
    const raw = b ? b.price : basis === "unit" && p.list_price !== null ? Number(p.list_price) : null;
    const each = raw === null ? null : perUnit(raw, basis, p);
    const regular = each === null ? null : Math.round(each * 100) / 100;
    // A sale price is charged to everyone, even on items normally priced per customer (place_order).
    const onSale = saleOn(p.sale_price, p.sale_ends, today);
    items.push({
      id: p.id,
      sku: p.sku,
      name: p.name,
      unit: p.unit,
      photo: p.image_url,
      category: p.category_id ?? "other",
      available: Number(l.net),
      onShelf: Number(l.on_hand),
      price: onSale ? Number(p.sale_price) : regular,
      sale: onSale ? { was: regular !== null && regular > Number(p.sale_price) ? regular : null, ends: p.sale_ends } : null,
      account: raw === null && (p.customer_priced ?? (p.category_id ? perCustomerCat.has(p.category_id) : false)),
      rate: !onSale && raw !== null && basis !== "unit" ? { price: raw, basis } : null,
    });
  }
  const order = new Map(catList.map((c, i) => [c.id, i]));
  items.sort((a, z) => (order.get(a.category) ?? 999) - (order.get(z.category) ?? 999) || a.name.localeCompare(z.name));
  const used = new Set(items.map((i) => i.category));
  const cats = catList.filter((c) => used.has(c.id)).map((c) => ({ id: c.id, name: c.name }));
  if (used.has("other")) cats.push({ id: "other", name: "Other" });
  return { items, cats, error: null };
}
