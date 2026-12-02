import { redirect } from "next/navigation";
import { requireEmployee } from "@/lib/session";
import { can } from "@/lib/access";
import { saleOn } from "@/lib/sale";
import { priceRules } from "@/lib/price-requests";
import { PRF_CATEGORIES, PRF_HIDE_SKUS } from "@/lib/prf";
import { priceHints } from "@/lib/prf-suggest";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { TopBar } from "@/components/ui";
import { SmartPrf, type PrfCo, type PrfItem } from "@/components/prf/smart-prf";

export const metadata = { title: "New price request" };
export const dynamic = "force-dynamic";
// Sending scores the request right after (the 85+ rule), which can take up to a minute.
export const maxDuration = 60;

/** The smart Price Request: existing or new customer, every detail, the product lines, then prices. */
export default async function NewPriceRequestPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireEmployee();
  if (!(can(profile, "price_requests") || profile.role === "admin")) redirect("/");
  const [{ data: companies }, { data: prods }, rules] = await Promise.all([
    supabase.from("companies").select("id, name, contact_name, phone, email, bill_address, city, state, terms, credit_limit, credit_status, sales_rep_id").eq("active", true).order("name").range(0, 4999),
    supabase.from("products").select("id, sku, name, unit, list_price, sale_price, sale_ends, category_id, admin_only, sqft_per_unit, sort").eq("active", true).in("category_id", PRF_CATEGORIES).is("stock_of", null).order("sort").order("name"),
    priceRules(supabase),
  ]);
  type P = { id: string; sku: string; name: string; unit: string; list_price: number | null; sale_price: number | null; sale_ends: string | null; category_id: string | null; admin_only?: boolean | null; sqft_per_unit: number | null };
  const items: PrfItem[] = ((prods ?? []) as P[]).filter((p) => !p.admin_only && !PRF_HIDE_SKUS.includes(p.sku.toUpperCase())).map((p) => ({ id: p.id, sku: p.sku, name: p.name, unit: p.unit, category_id: p.category_id,
    list: saleOn(p.sale_price, p.sale_ends) ? Number(p.sale_price) : p.list_price === null ? null : Number(p.list_price), sqft_per_unit: p.sqft_per_unit === null ? null : Number(p.sqft_per_unit) }));
  // Suggested prices (0128): fiberglass from AMBIT's cost, the rest from the base price; flagged when under cost.
  // Costs are admin-only, so the server reads them and sends the page only the suggestions.
  const ids = items.map((p) => p.id);
  const db = serviceReady() ? serviceClient() : supabase;
  const [{ data: costs }, { data: bases }] = ids.length
    ? await Promise.all([
        db.from("product_costs").select("product_id, cost").in("product_id", ids),
        supabase.from("base_prices").select("product_id, price, basis").in("product_id", ids),
      ])
    : [{ data: [] }, { data: [] }];
  const hints = priceHints(
    items,
    new Map(((costs ?? []) as { product_id: string; cost: number }[]).map((c) => [c.product_id, Number(c.cost)])),
    new Map(((bases ?? []) as { product_id: string; price: number; basis: string }[]).map((b) => [b.product_id, { price: Number(b.price), basis: b.basis }])),
  );
  return (
    <main className="shell fx-shell">
      <TopBar title="New price request" back="/price-requests" />
      <SmartPrf companies={(companies ?? []) as PrfCo[]} items={items} hints={hints} branch={profile.branch_id ?? ""} startCompany={sp.c ?? sp.company}
        rules={rules.enabled ? { max_pct: rules.max_pct, cat_pct: rules.cat_pct, never: rules.never, max_lines: rules.max_lines } : null} />
    </main>
  );
}
