import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "@/lib/types";
import { before, dayOf, names, orderTotal, salesOrders, type Ctx, type SaleOrder } from "@/lib/reports-data";

// Executive reports › Sales by Warehouse Location (Dec 16 2026). Built from the orders placed in AMBIT A.I., by the
// warehouse each order ships from, with the same rules as Sales goals and the other sales reports: cancelled orders
// and returns don't count, an order counts on the day it was placed (Central time), at the invoice prices entered
// so far. Everything here is plain data, so the page can hand it straight to the browser parts.

export type Period = { from: string; to: string };
export type WarehouseRow = {
  id: string;
  name: string;
  sales: number;
  orders: number;
  customers: number;
  /** Sales in the same length of time just before, or null when A.I. has no orders that far back. */
  prev: number | null;
  /** Sales in the same dates last year, or null when A.I. has no orders that far back. */
  ly: number | null;
};
export type TopCustomer = { key: string; id: string | null; name: string; sales: number; orders: number; share: number };
export type TopProduct = { key: string; sku: string; name: string; qty: number; unit: string; sales: number; customers: number; share: number };
export type ExecSales = {
  /** Every warehouse, biggest sales first (warehouses with no sales stay on the list at $0). */
  warehouses: WarehouseRow[];
  total: { sales: number; orders: number; customers: number; prev: number | null; ly: number | null };
  prevPeriod: Period | null;
  lyPeriod: Period | null;
  /** The first day A.I. has an order (comparisons before it show a dash). */
  firstDay: string | null;
  /** Month by month (newest first), one column per warehouse. */
  months: { head: string[]; rows: (string | number)[][]; total: (string | number)[] };
  /** The warehouse picked for the top lists (null: all of them). */
  picked: string | null;
  /** For the warehouse picked (or all of them). */
  topCustomers: TopCustomer[];
  topProducts: TopProduct[];
  scopeSales: number;
};

const r2 = (n: number) => Math.round(n * 100) / 100;
const shiftYear = (day: string, by: number) => {
  const [y, m, d] = day.split("-").map(Number);
  // Feb 29 → Feb 28 in a year without one.
  const t = new Date(Date.UTC(y + by, m - 1, d, 12));
  if (t.getUTCMonth() !== m - 1) t.setUTCDate(0);
  return t.toISOString().slice(0, 10);
};
const monthLabel = (m: string) => new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** The first day A.I. has a sale (not cancelled), Central time. */
async function firstSaleDay(db: SupabaseClient): Promise<string | null> {
  const { data } = await db.from("orders").select("created_at").neq("status", "cancelled").order("created_at", { ascending: true }).limit(1).maybeSingle<{ created_at: string }>();
  return dayOf(data?.created_at ?? null);
}

const sumOf = (orders: SaleOrder[]) => r2(orders.reduce((s, o) => s + orderTotal(o), 0));
const byBranch = (orders: SaleOrder[]) => {
  const m = new Map<string, number>();
  for (const o of orders) m.set(o.branch_id ?? "none", (m.get(o.branch_id ?? "none") ?? 0) + orderTotal(o));
  return m;
};

/**
 * Sales by warehouse for [from, to] (null = all time), compared with the period just before and the same dates last
 * year, plus the last 12 months month by month and the top customers and products of one warehouse (or all).
 */
export async function execSalesByWarehouse(db: SupabaseClient, p: Profile, today: string, from: string | null, to: string | null, pick: string | null): Promise<ExecSales> {
  const ctx: Ctx = { db, p, today, from, to, branch: null, rep: null, sp: {} };
  const firstDay = await firstSaleDay(db);
  // A comparison only when A.I. has orders for all of that period (a half-covered period would look like a drop).
  const covered = (per: Period | null) => (per && firstDay && per.from >= firstDay ? per : null);
  const end = to ?? today;
  const prevPeriod = covered(before(from, end));
  const lyPeriod = from ? covered({ from: shiftYear(from, -1), to: shiftYear(end, -1) }) : null;
  const [y, m] = today.split("-").map(Number);
  const monthsFrom = new Date(Date.UTC(y, m - 12, 1, 12)).toISOString().slice(0, 10);

  const [nm, now, prev, ly, year] = await Promise.all([
    names(db),
    salesOrders(ctx, from, to, { branch: null }),
    prevPeriod ? salesOrders(ctx, prevPeriod.from, prevPeriod.to, { branch: null }) : Promise.resolve(null),
    lyPeriod ? salesOrders(ctx, lyPeriod.from, lyPeriod.to, { branch: null }) : Promise.resolve(null),
    salesOrders(ctx, monthsFrom, today, { branch: null }),
  ]);

  // ---- each warehouse
  const prevBy = prev ? byBranch(prev) : null;
  const lyBy = ly ? byBranch(ly) : null;
  type Acc = { sales: number; orders: number; customers: Set<string> };
  const acc = new Map<string, Acc>();
  for (const o of now) {
    const k = o.branch_id ?? "none";
    const a = acc.get(k) ?? { sales: 0, orders: 0, customers: new Set<string>() };
    a.sales += orderTotal(o);
    a.orders++;
    a.customers.add(o.company_id ?? o.company_name);
    acc.set(k, a);
  }
  const ids = [...nm.branch.keys()];
  if (acc.has("none") || prevBy?.has("none") || lyBy?.has("none")) ids.push("none");
  const warehouses: WarehouseRow[] = ids
    .map((id) => {
      const a = acc.get(id);
      return {
        id,
        name: id === "none" ? "No warehouse set" : nm.branch.get(id) ?? "Warehouse",
        sales: r2(a?.sales ?? 0),
        orders: a?.orders ?? 0,
        customers: a?.customers.size ?? 0,
        prev: prevBy ? r2(prevBy.get(id) ?? 0) : null,
        ly: lyBy ? r2(lyBy.get(id) ?? 0) : null,
      };
    })
    // "No warehouse set" only when it has something to show.
    .filter((w) => w.id !== "none" || w.sales || w.prev || w.ly)
    .sort((a, b) => b.sales - a.sales || a.name.localeCompare(b.name));

  const allCustomers = new Set(now.map((o) => o.company_id ?? o.company_name));
  const total = {
    sales: sumOf(now),
    orders: now.length,
    customers: allCustomers.size,
    prev: prev ? sumOf(prev) : null,
    ly: ly ? sumOf(ly) : null,
  };

  // ---- month by month, the last 12 months (from the first month A.I. has orders)
  const cols = ids.filter((id) => id !== "none" || year.some((o) => !o.branch_id));
  const monthMap = new Map<string, Map<string, number>>();
  for (const o of year) {
    const mo = dayOf(o.created_at)!.slice(0, 7);
    const row = monthMap.get(mo) ?? new Map<string, number>();
    row.set(o.branch_id ?? "none", (row.get(o.branch_id ?? "none") ?? 0) + orderTotal(o));
    monthMap.set(mo, row);
  }
  const firstMonth = firstDay ? firstDay.slice(0, 7) : null;
  const monthKeys: string[] = [];
  for (let i = 0; i < 12; i++) {
    const k = new Date(Date.UTC(y, m - 1 - i, 15)).toISOString().slice(0, 7);
    if (firstMonth && k < firstMonth) break;
    monthKeys.push(k);
  }
  const rows = monthKeys.map((k) => {
    const row = monthMap.get(k);
    const vals = cols.map((c) => r2(row?.get(c) ?? 0));
    return [monthLabel(k), ...vals, r2(vals.reduce((s, v) => s + v, 0))];
  });
  const colTotals = cols.map((c) => r2(monthKeys.reduce((s, k) => s + (monthMap.get(k)?.get(c) ?? 0), 0)));
  const months = {
    head: ["Month", ...cols.map((c) => (c === "none" ? "No warehouse set" : nm.branch.get(c) ?? "Warehouse")), "All warehouses"],
    rows,
    total: ["Total", ...colTotals, r2(colTotals.reduce((s, v) => s + v, 0))],
  };

  // ---- top customers and products, for the warehouse picked (or all)
  const picked = pick && warehouses.some((w) => w.id === pick) ? pick : null;
  const scope = picked ? now.filter((o) => (o.branch_id ?? "none") === picked) : now;
  const scopeSales = sumOf(scope);
  const cust = new Map<string, TopCustomer>();
  const prod = new Map<string, TopProduct & { who: Set<string> }>();
  for (const o of scope) {
    const ck = o.company_id ?? `name:${o.company_name}`;
    const c = cust.get(ck) ?? { key: ck, id: o.company_id, name: o.company_name || "Customer", sales: 0, orders: 0, share: 0 };
    c.sales += orderTotal(o);
    c.orders++;
    cust.set(ck, c);
    for (const l of o.order_items ?? []) {
      const pk = l.product_id ?? `sku:${l.sku}`;
      const x = prod.get(pk) ?? { key: pk, sku: l.sku, name: l.name, qty: 0, unit: l.unit || "", sales: 0, customers: 0, share: 0, who: new Set<string>() };
      x.qty += Number(l.qty) || 0;
      x.sales += l.line_total == null ? 0 : Number(l.line_total);
      x.who.add(ck);
      prod.set(pk, x);
    }
  }
  const share = (v: number) => (scopeSales > 0 ? Math.round((v / scopeSales) * 1000) / 10 : 0);
  const topCustomers = [...cust.values()]
    .map((c) => ({ ...c, sales: r2(c.sales), share: share(c.sales) }))
    .sort((a, b) => b.sales - a.sales)
    .slice(0, 10);
  const topProducts = [...prod.values()]
    .map(({ who, ...x }) => ({ ...x, qty: Math.round(x.qty * 100) / 100, sales: r2(x.sales), customers: who.size, share: share(x.sales) }))
    .sort((a, b) => b.sales - a.sales || b.qty - a.qty)
    .slice(0, 10);

  return { warehouses, total, prevPeriod, lyPeriod, firstDay, months, picked, topCustomers, topProducts, scopeSales };
}
