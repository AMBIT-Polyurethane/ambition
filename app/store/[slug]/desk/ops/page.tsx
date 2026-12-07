import { createClient } from "@/lib/supabase/server";
import { getPartner, partnerMe } from "@/lib/partner-store";
import { DeskOps, type OpsCustomer } from "@/components/partner/desk-ops";
import type { DeskPriceItem } from "@/components/partner/desk-customers";
import { ORDERS_EMAIL } from "@/lib/env";

export const metadata = { title: "AMBIT-OPS" };

// The store owner puts their contractors on AMBIT-OPS: the contractor, the prices the store charges them, and a
// request AMBIT approves (0139).
export default async function DeskOpsPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [me, partner] = await Promise.all([partnerMe(slug), getPartner(slug)]);
  const supabase = await createClient();
  const [cust, items] = await Promise.all([
    supabase.from("partner_customers")
      .select("id, company, contact, email, phone, city, state, off_pct, active, ops_status, ops_requested_at, ops_decided_at, ops_reason, ops_note")
      .eq("partner_id", slug).order("company").limit(2000),
    supabase.from("partner_items").select("id, sku, name, image_url, price, per_customer").eq("partner_id", slug).eq("active", true).eq("per_customer", true).order("sort").order("name").limit(200),
  ]);
  if (cust.error) {
    return <div className="adc-err">AMBIT-OPS requests need database update 0139. Ask AMBIT to run it.</div>;
  }
  // AMBIT's own billing account (for drop ships) is a customer of the store, not a contractor to put on AMBIT-OPS.
  const customers = ((cust.data ?? []) as (Omit<OpsCustomer, "off_pct"> & { off_pct: string })[])
    .filter((c) => (c.email ?? "").toLowerCase() !== ORDERS_EMAIL.toLowerCase())
    .map((c) => ({ ...c, off_pct: Number(c.off_pct) }));
  const ids = customers.map((c) => c.id);
  const prices: Record<string, Record<string, number>> = {};
  if (ids.length) {
    const { data } = await supabase.from("partner_customer_prices").select("customer_id, item_id, price").in("customer_id", ids).limit(20000);
    for (const r of (data ?? []) as { customer_id: string; item_id: string; price: string }[]) (prices[r.customer_id] ??= {})[r.item_id] = Number(r.price);
  }
  const foam: DeskPriceItem[] = ((items.data ?? []) as (Omit<DeskPriceItem, "price"> & { price: string | null })[]).map((i) => ({ ...i, price: i.price === null ? null : Number(i.price) }));
  return <DeskOps slug={slug} store={partner?.short || partner?.name || "your store"} customers={customers} foam={foam} prices={prices} readOnly={me.kind !== "owner"} />;
}
