import { createClient } from "@/lib/supabase/server";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { getPartner, orderNo, partnerMe } from "@/lib/partner-store";
import { DeskOrders, type DeskOrder } from "@/components/partner/desk-orders";

export const metadata = { title: "Orders" };

type Row = Omit<DeskOrder, "no" | "at" | "account" | "subtotal" | "lines" | "ship_cost" | "placed_by" | "ambit_for"> & {
  ambit_order_id: string | null;
  ship_cost: string | null;
  created_at: string;
  subtotal: string;
  items: { sku: string; name: string; unit: string | null; qty: number; price: number | null; per_lb?: number | null }[];
  customer: { company: string } | null;
};

export default async function DeskOrdersPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const [partner, me] = await Promise.all([getPartner(slug), partnerMe(slug)]);
  const supabase = await createClient();
  const { data } = await supabase
    .from("partner_orders")
    .select("id, created_at, status, name, company, email, phone, delivery, address, po, notes, tracking, subtotal, has_quote, lang, items, source, ship_to, ambit_ref, ambit_order_id, ship_cost, customer:partner_customers(company)")
    .eq("partner_id", slug)
    .order("created_at", { ascending: false })
    .limit(400);
  const rows = (data ?? []) as unknown as Row[];
  // A drop ship from AMBIT: who at AMBIT put the order in, and the customer it's for. The store can't read AMBIT's
  // orders, so the server looks up just those few things.
  const ambitIds = [...new Set(rows.filter((o) => o.source === "ambit" && o.ambit_order_id).map((o) => o.ambit_order_id!))];
  const placed = new Map<string, { company: string | null; name: string | null; email: string | null; phone: string | null; role: string | null }>();
  if (ambitIds.length && serviceReady()) {
    const { data: ao } = await serviceClient().from("orders").select("id, company_name, placed_by_name, placed_by_email, placed_by_phone, placed_by_role").in("id", ambitIds);
    for (const r of (ao ?? []) as { id: string; company_name: string | null; placed_by_name: string | null; placed_by_email: string | null; placed_by_phone: string | null; placed_by_role: string | null }[]) {
      placed.set(r.id, { company: r.company_name, name: r.placed_by_name, email: r.placed_by_email, phone: r.placed_by_phone, role: r.placed_by_role });
    }
  }
  const orders: DeskOrder[] = rows.map((o) => ({
    id: o.id, no: orderNo(partner?.short ?? "", o.id), at: o.created_at, status: o.status, name: o.name, company: o.company, email: o.email, phone: o.phone,
    account: o.customer?.company ?? null, delivery: o.delivery, address: o.address, po: o.po, notes: o.notes, tracking: o.tracking,
    subtotal: Number(o.subtotal), has_quote: o.has_quote, lang: o.lang,
    source: o.source ?? "store", ship_to: o.ship_to ?? null, ambit_ref: o.ambit_ref ?? null,
    ambit_for: (o.ambit_order_id && placed.get(o.ambit_order_id)?.company) || null,
    placed_by: (() => {
      const w = o.ambit_order_id ? placed.get(o.ambit_order_id) : undefined;
      return w?.name ? { name: w.name, email: w.email, phone: w.phone, customer: w.role === "customer" } : null;
    })(),
    ship_cost: o.ship_cost === null || o.ship_cost === undefined ? null : Number(o.ship_cost),
    lines: (o.items ?? []).map((l) => ({ sku: l.sku, name: l.name, unit: l.unit, qty: Number(l.qty), price: l.price === null ? null : Number(l.price), per_lb: l.per_lb == null ? null : Number(l.per_lb) })),
  }));
  return <DeskOrders slug={slug} orders={orders} readOnly={me.kind !== "owner"} />;
}
