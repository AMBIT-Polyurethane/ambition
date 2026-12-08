import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { AMBIT_QBO, QboError, q, query, type QboLink } from "@/lib/ops/qbo";
import {
  compareCustomers, compareInvoices, compareStock, countKinds, invoiceNos,
  type Branch, type Company, type Order, type Product, type QCustomer, type QInvoice, type QItem, type Row, type Stock, type Summary,
} from "@/lib/qbo-ambit-match";

// AMBIT's own QuickBooks (0148), READ-ONLY. Admin > QuickBooks connects it (Al signs in on Intuit's page) and runs the
// check: where A.I. and QuickBooks disagree on stock, prices, customers and invoices. Nothing here sends anything to
// QuickBooks: the only calls are QuickBooks queries (GET). Sending invoices and POs comes later, each on its own switch,
// and only for orders created after start_at.

export type AmbitLink = QboLink & { start_at: string | null };
export type CheckRun = { id: number; ran_at: string; ran_by_name: string | null; env: string | null; summary: Summary; rows: Row[]; error: string | null };

export async function getAmbitLink(db: SupabaseClient): Promise<AmbitLink | null> {
  const { data } = await db.from("ambit_qbo_link").select("*").eq("company_id", AMBIT_QBO).maybeSingle();
  return (data as AmbitLink | null) ?? null;
}
export const ambitLinked = (l: AmbitLink | null): l is AmbitLink => !!l && !!l.refresh_enc;

export async function ambitLog(db: SupabaseClient, kind: string, ok: boolean, message: string) {
  await db.from("ambit_qbo_log").insert({ kind, ok, message: message.slice(0, 500) });
}

/** The location suffixes the admin has confirmed ("OKC" → "okc"; "" = not a location). */
export function suffixMapOf(link: AmbitLink | null): Record<string, string> {
  const raw = (link?.settings as { suffixes?: unknown } | null)?.suffixes;
  const out: Record<string, string> = {};
  if (raw && typeof raw === "object") for (const [k, v] of Object.entries(raw as Record<string, unknown>)) if (typeof v === "string") out[k.toUpperCase()] = v;
  return out;
}

/** Every row of a QuickBooks query, 1,000 at a time. */
async function all<T>(db: SupabaseClient, link: QboLink, entity: string, where = ""): Promise<T[]> {
  const out: T[] = [];
  for (let start = 1, page = 0; page < 30; page++, start += 1000) {
    const got = await query<T>(db, link, `select * from ${entity}${where ? ` where ${where}` : ""} startposition ${start} maxresults 1000`, entity);
    out.push(...got);
    if (got.length < 1000) break;
  }
  return out;
}

/** Every row of an A.I. table (Supabase hands back 1,000 at a time). */
type Q = {
  is(c: string, v: null): Q;
  not(c: string, op: string, v: null): Q;
  order(c: string): Q;
  range(a: number, b: number): PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>;
};
type Where = { isNull?: string; notNull?: string };
async function rowsOf<T>(db: SupabaseClient, table: string, cols: string, where: Where = {}, order: string[] = ["id"]): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < 50_000; from += 1000) {
    let b = db.from(table).select(cols) as unknown as Q;
    if (where.isNull) b = b.is(where.isNull, null);
    if (where.notNull) b = b.not(where.notNull, "is", null);
    for (const o of order) b = b.order(o);
    const { data, error } = await b.range(from, from + 999);
    if (error) throw new Error(error.message);
    out.push(...((data ?? []) as T[]));
    if ((data ?? []).length < 1000) break;
  }
  return out;
}

/** Run the check: read QuickBooks and A.I., compare, keep the result. Changes nothing in either one. */
export async function runAmbitCheck(db: SupabaseClient, who: string): Promise<{ ok: boolean; id?: number; error?: string }> {
  const link = await getAmbitLink(db);
  if (!ambitLinked(link)) return { ok: false, error: "QuickBooks isn't connected." };
  try {
    // A.I.'s side.
    const [branches, products, stock, companies, orders] = await Promise.all([
      rowsOf<Branch>(db, "branches", "id, name, state"),
      rowsOf<Product>(db, "products", "id, sku, name, list_price, customer_priced, active"),
      rowsOf<Stock>(db, "inventory", "branch_id, product_id, sku, on_hand, sell_price", {}, ["product_id", "branch_id"]),
      rowsOf<Company>(db, "companies", "id, name, qb_id, ar_balance, ar_as_of, active", { isNull: "partner_id" }),
      rowsOf<Order>(db, "orders", "id, order_no, invoice_no, invoiced_total, company_id, company_name, status", { notNull: "invoice_no" }),
    ]);

    // QuickBooks' side (queries only).
    const [items, customers] = await Promise.all([
      all<QItem>(db, link, "Item"),
      all<QCustomer>(db, link, "Customer", "Active IN (true, false)"),
    ]);
    const docs = [...new Set(orders.filter((o) => o.status !== "cancelled").flatMap((o) => invoiceNos(o.invoice_no)))];
    const invoices: QInvoice[] = [];
    for (let i = 0; i < docs.length; i += 80) {
      const part = docs.slice(i, i + 80).map((d) => `'${q(d)}'`).join(", ");
      invoices.push(...(await query<QInvoice>(db, link, `select * from Invoice where DocNumber in (${part}) maxresults 1000`, "Invoice")));
    }

    const st = compareStock({ items, products, stock, branches, suffixMap: suffixMapOf(link) });
    const rows: Row[] = [...st.rows, ...compareCustomers(companies, customers), ...compareInvoices(orders, companies, invoices, customers)];
    const summary: Summary = {
      counts: countKinds(rows),
      qb_items: items.length,
      qb_customers: customers.length,
      qb_invoices_found: invoices.length,
      ai_stock_rows: stock.length,
      matched_items: st.matched,
      not_tracked: st.notTracked,
      customer_priced: st.customerPriced,
      orders_checked: orders.filter((o) => o.status !== "cancelled" && invoiceNos(o.invoice_no).length).length,
      customers_checked: companies.filter((c) => c.active !== false).length,
      suffixes: st.suffixes,
    };
    const { data, error } = await db
      .from("ambit_qbo_checks")
      .insert({ ran_by_name: who, realm_id: link.realm_id, env: link.env, summary, rows })
      .select("id")
      .single<{ id: number }>();
    if (error) throw new Error(error.message);
    await db.from("ambit_qbo_link").update({ last_sync_at: new Date().toISOString(), last_error: null, last_error_at: null }).eq("company_id", AMBIT_QBO);
    await ambitLog(db, "check", true, `${who} ran the check: ${rows.length} differences`);
    // Keep the last 20 checks.
    const { data: old } = await db.from("ambit_qbo_checks").select("id").order("ran_at", { ascending: false }).range(20, 200);
    if (old?.length) await db.from("ambit_qbo_checks").delete().in("id", old.map((r) => (r as { id: number }).id));
    return { ok: true, id: data.id };
  } catch (e) {
    const msg = e instanceof QboError || e instanceof Error ? e.message : String(e);
    await db.from("ambit_qbo_link").update({ last_error: msg.slice(0, 500), last_error_at: new Date().toISOString() }).eq("company_id", AMBIT_QBO);
    await ambitLog(db, "check", false, msg);
    return { ok: false, error: msg };
  }
}

export async function latestCheck(db: SupabaseClient): Promise<CheckRun | null> {
  const { data } = await db.from("ambit_qbo_checks").select("*").order("ran_at", { ascending: false }).limit(1).maybeSingle();
  return (data as CheckRun | null) ?? null;
}
