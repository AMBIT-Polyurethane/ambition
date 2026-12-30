import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { orderNo as partnerOrderNo } from "@/lib/partner-store";
import type { OrderStage } from "@/lib/types";

// Drop ships for payables (0176). A drop ship is any order that ships straight from a supplier to the customer:
//   * delivery "Drop ship" on a regular order (every line comes from the supplier typed on the order screen),
//   * Submit Drop Ship Order (drop_ship_order, 0156: every line goes to CFS),
//   * gun parts that go to Contractors Foam Supply because the location doesn't have them on the shelf (0104, 0156).
// It reads partner orders and our costs, which staff can't read directly, so it runs on the server with the service
// key. Callers check the person may see it first (admins, credit check, order desk).

export type DsLine = {
  sku: string;
  name: string;
  qty: number;
  unit: string;
  /** Our price to the customer (the order line), when it's priced. */
  price: number | null;
  /** What the supplier charges AMBIT, when we know it (CFS parts). */
  cost: number | null;
};

export type DsPartnerOrder = { no: string; partner: string; status: string; tracking: string | null; shipCost: number | null; at: string };

export type DsRow = {
  id: string;
  orderNo: number;
  createdAt: string;
  company: string;
  accountNo: string | null;
  delivery: string;
  /** Submit Drop Ship Order (every line to CFS). */
  dsOrder: boolean;
  /** "whole": the whole order ships from the supplier; "parts": only its gun parts go to CFS. */
  kind: "whole" | "parts";
  supplier: string | null;
  status: string;
  stage: OrderStage | null;
  approval: string | null;
  branch: string | null;
  shipTo: string | null;
  customerPo: string | null;
  notes: string | null;
  placedBy: string | null;
  rep: string | null;
  lines: DsLine[];
  /** Our price for the drop-ship lines (priced lines only), and whether some lines aren't priced yet. */
  price: number;
  unpriced: boolean;
  /** What the supplier charges for them, when every line's cost is known. */
  cost: number | null;
  partnerOrders: DsPartnerOrder[];
  netsuitePo: string | null;
  netsuitePoBy: string | null;
  netsuitePoAt: string | null;
  payablesAt: string | null;
  payablesStatus: string | null;
};

type OrderRow = {
  id: string; order_no: number; created_at: string; company_name: string; account_no: string | null; delivery_method: string; drop_ship_order: boolean | null;
  status: string; stage: OrderStage | null; approval_status: string | null; branch_id: string | null; ship_address: string | null; po_number: string | null;
  notes: string | null; placed_by_name: string | null; placed_by_email: string | null; sales_rep_id: string | null; house_account: boolean | null;
  drop_ship_vendor: string | null; netsuite_po: string | null; netsuite_po_by_name: string | null; netsuite_po_at: string | null;
  payables_notified_at: string | null; payables_email_status: string | null; kind?: string | null;
};

type ItemRow = {
  id: number; order_id: string; product_id: string | null; sku: string; name: string; unit: string | null; qty: number; unit_price: number | null; line_total: number | null;
  product: { drop_ship_partner: string | null; vendor_cost: number | null } | null;
};

const ORDER_COLS =
  "id, order_no, created_at, company_name, account_no, delivery_method, drop_ship_order, status, stage, approval_status, branch_id, ship_address, po_number, notes, placed_by_name, placed_by_email, sales_rep_id, house_account, drop_ship_vendor, netsuite_po, netsuite_po_by_name, netsuite_po_at, payables_notified_at, payables_email_status, kind";

const chunks = <T,>(xs: T[], n = 150): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
};

/** Every drop-ship order placed in the last `days` days (or these orders), newest first. */
export async function listDropShips(opts: { days?: number; ids?: string[] } = {}): Promise<DsRow[]> {
  if (!serviceReady()) return [];
  const db = serviceClient();
  let ids: string[];
  if (opts.ids?.length) {
    ids = [...new Set(opts.ids)];
  } else {
    const since = new Date(Date.now() - (opts.days ?? 90) * 86400_000).toISOString();
    const [whole, sent, dsProducts] = await Promise.all([
      db.from("orders").select("id").gte("created_at", since).or("delivery_method.eq.dropship,drop_ship_order.eq.true").limit(1000),
      db.from("partner_orders").select("ambit_order_id").eq("source", "ambit").not("ambit_order_id", "is", null).gte("created_at", since).limit(1000),
      db.from("products").select("id").not("drop_ship_partner", "is", null).limit(1000),
    ]);
    // Orders with gun parts CFS drop ships (whether they went to CFS is worked out per line below).
    const partOrders = new Set<string>();
    for (const part of chunks(((dsProducts.data ?? []) as { id: string }[]).map((p) => p.id), 200)) {
      const { data } = await db.from("order_items").select("order_id").in("product_id", part).limit(5000);
      for (const r of (data ?? []) as { order_id: string }[]) partOrders.add(r.order_id);
    }
    const recentParts: string[] = [];
    for (const part of chunks([...partOrders])) {
      const { data } = await db.from("orders").select("id").in("id", part).gte("created_at", since);
      recentParts.push(...((data ?? []) as { id: string }[]).map((r) => r.id));
    }
    ids = [
      ...new Set([
        ...((whole.data ?? []) as { id: string }[]).map((r) => r.id),
        ...((sent.data ?? []) as { ambit_order_id: string }[]).map((r) => r.ambit_order_id),
        ...recentParts,
      ]),
    ];
  }
  if (!ids.length) return [];
  return build(db, ids);
}

/** One order as a drop ship, or null when nothing on it ships from a supplier. */
export async function dropShipRow(orderId: string): Promise<DsRow | null> {
  return (await listDropShips({ ids: [orderId] }))[0] ?? null;
}

async function build(db: SupabaseClient, ids: string[]): Promise<DsRow[]> {
  const orders: OrderRow[] = [];
  const items: ItemRow[] = [];
  const pos: { ambit_order_id: string; id: number; status: string; tracking: string | null; ship_cost: number | null; created_at: string; partner: { name: string; short: string } | null }[] = [];
  for (const part of chunks(ids)) {
    const [o, i, p] = await Promise.all([
      db.from("orders").select(ORDER_COLS).in("id", part),
      db.from("order_items").select("id, order_id, product_id, sku, name, unit, qty, unit_price, line_total, product:products!order_items_product_id_fkey(drop_ship_partner, vendor_cost)").in("order_id", part).order("id"),
      db.from("partner_orders").select("ambit_order_id, id, status, tracking, ship_cost, created_at, partner:partners(name, short)").in("ambit_order_id", part).order("created_at"),
    ]);
    orders.push(...((o.data ?? []) as unknown as OrderRow[]));
    items.push(...((i.data ?? []) as unknown as ItemRow[]));
    pos.push(...((p.data ?? []) as unknown as typeof pos));
  }

  // Gun parts held from the location's own shelf (a live stock hold, 0156) don't go to CFS.
  const partLines = items.filter((r) => r.product?.drop_ship_partner);
  const held = new Set<number>();
  for (const part of chunks(partLines.map((r) => r.id), 300)) {
    const { data } = await db.from("inventory_lines").select("order_item_id").neq("state", "cancelled").in("order_item_id", part);
    for (const l of (data ?? []) as { order_item_id: number | null }[]) if (l.order_item_id !== null) held.add(Number(l.order_item_id));
  }
  // The supplier's price to AMBIT (vendor_costs, 0114; before that it was on the product).
  const pids = [...new Set(items.map((r) => r.product_id).filter(Boolean) as string[])];
  const cost = new Map<string, number>();
  for (const part of chunks(pids, 300)) {
    const { data, error } = await db.from("vendor_costs").select("product_id, cost").in("product_id", part);
    if (!error) for (const v of (data ?? []) as { product_id: string; cost: number }[]) cost.set(v.product_id, Number(v.cost));
  }
  const repIds = [...new Set(orders.map((o) => o.sales_rep_id).filter(Boolean) as string[])];
  const branchIds = [...new Set(orders.map((o) => o.branch_id).filter(Boolean) as string[])];
  const partnerIds = [...new Set(partLines.map((r) => r.product!.drop_ship_partner!))];
  const [reps, brs, partners] = await Promise.all([
    repIds.length ? db.from("profiles").select("id, full_name, email").in("id", repIds) : Promise.resolve({ data: [] }),
    branchIds.length ? db.from("branches").select("id, name, state").in("id", branchIds) : Promise.resolve({ data: [] }),
    partnerIds.length ? db.from("partners").select("id, name").in("id", partnerIds) : Promise.resolve({ data: [] }),
  ]);
  const repName = new Map(((reps.data ?? []) as { id: string; full_name: string | null; email: string }[]).map((r) => [r.id, r.full_name?.trim() || r.email]));
  const branchName = new Map(((brs.data ?? []) as { id: string; name: string; state: string }[]).map((b) => [b.id, `${b.name}, ${b.state}`]));
  const partnerName = new Map(((partners.data ?? []) as { id: string; name: string }[]).map((p) => [p.id, p.name]));

  const byOrder = new Map<string, ItemRow[]>();
  for (const it of items) (byOrder.get(it.order_id) ?? byOrder.set(it.order_id, []).get(it.order_id)!).push(it);
  const posBy = new Map<string, typeof pos>();
  for (const p of pos) (posBy.get(p.ambit_order_id) ?? posBy.set(p.ambit_order_id, []).get(p.ambit_order_id)!).push(p);

  const out: DsRow[] = [];
  for (const o of orders) {
    if ((o.kind ?? "sale") !== "sale") continue;
    const its = byOrder.get(o.id) ?? [];
    const sentTo = posBy.get(o.id) ?? [];
    const whole = o.delivery_method === "dropship" || Boolean(o.drop_ship_order);
    // A regular order: only its gun parts that aren't held from the location's own shelf.
    let mine = whole ? its : its.filter((r) => r.product?.drop_ship_partner && !held.has(r.id));
    // Already sent to CFS (some before stock holds, 0156): its gun parts, whatever the shelf says now.
    if (!mine.length && sentTo.length) mine = its.filter((r) => r.product?.drop_ship_partner);
    if (!mine.length && !sentTo.length) continue;
    // Gun parts only: a drop ship when CFS has (or will get) the order. Every CFS order cancelled, or the order finished
    // without ever going to CFS, means the parts didn't ship from CFS.
    if (!whole) {
      const live = sentTo.some((p) => p.status !== "cancelled");
      const pending = !sentTo.length && o.status !== "completed" && o.status !== "cancelled";
      if (!live && !pending) continue;
    }
    const lines: DsLine[] = mine.map((r) => ({
      sku: r.sku,
      name: r.name,
      qty: Number(r.qty),
      unit: r.unit ?? "each",
      price: r.line_total === null ? null : Number(r.line_total),
      cost: r.product_id && r.product?.drop_ship_partner ? cost.get(r.product_id) ?? (r.product.vendor_cost === null ? null : Number(r.product.vendor_cost)) : null,
    }));
    const partnersHere = [...new Set(mine.map((r) => r.product?.drop_ship_partner).filter(Boolean) as string[])].map((id) => partnerName.get(id) ?? id);
    const sentNames = sentTo.map((p) => p.partner?.name).filter(Boolean) as string[];
    const supplier = o.drop_ship_vendor?.trim() || [...new Set([...sentNames, ...partnersHere])].join(", ") || null;
    const allCost = lines.length > 0 && lines.every((l) => l.cost !== null);
    out.push({
      id: o.id,
      orderNo: o.order_no,
      createdAt: o.created_at,
      company: o.company_name,
      accountNo: o.account_no,
      delivery: o.delivery_method,
      dsOrder: Boolean(o.drop_ship_order),
      kind: whole ? "whole" : "parts",
      supplier,
      status: o.status,
      stage: o.stage,
      approval: o.approval_status,
      branch: o.branch_id ? branchName.get(o.branch_id) ?? null : null,
      shipTo: o.delivery_method === "pickup" ? null : o.ship_address,
      customerPo: o.po_number,
      notes: o.notes,
      placedBy: o.placed_by_name ?? o.placed_by_email,
      rep: o.sales_rep_id ? repName.get(o.sales_rep_id) ?? null : o.house_account ? "House Account" : null,
      lines,
      price: Math.round(lines.reduce((s, l) => s + (l.price ?? 0), 0) * 100) / 100,
      unpriced: lines.some((l) => l.price === null),
      cost: allCost ? Math.round(lines.reduce((s, l) => s + (l.cost as number) * l.qty, 0) * 100) / 100 : null,
      partnerOrders: sentTo.map((p) => ({
        no: partnerOrderNo(p.partner?.short ?? "", p.id),
        partner: p.partner?.name ?? "",
        status: p.status,
        tracking: p.tracking,
        shipCost: p.ship_cost === null ? null : Number(p.ship_cost),
        at: p.created_at,
      })),
      netsuitePo: o.netsuite_po,
      netsuitePoBy: o.netsuite_po_by_name,
      netsuitePoAt: o.netsuite_po_at,
      payablesAt: o.payables_notified_at,
      payablesStatus: o.payables_email_status,
    });
  }
  return out.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}
