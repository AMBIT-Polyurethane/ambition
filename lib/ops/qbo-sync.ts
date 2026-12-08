import "server-only";
import { randomUUID } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { itemMargin, priceAt, stockCost } from "@/lib/ops/cost-hub";
import { toHub } from "@/lib/ops/cost-hub-server";
import {
  ITEM_NAME,
  QboError,
  applyPayments,
  ensureCustomer,
  ensureIncomeAccount,
  getLink,
  linked,
  log,
  mapGet,
  mapSet,
  pushWaiting,
  q,
  qbo,
  qboReady,
  qboSettingsOf,
  query,
  r2,
  type QPayment,
  type QboLink,
} from "@/lib/ops/qbo";

// AMBIT-OPS <-> QuickBooks, both ways (0147). Each direction is its own switch (qboSettingsOf):
//   Customers           here -> QuickBooks (new and changed)       QuickBooks -> here (new and changed)
//   Invoices            here -> QuickBooks (when sent; qbo.ts)      QuickBooks -> here (made there, with payments)
//   Payments            here -> QuickBooks (qbo.ts)                 QuickBooks -> here (qbo.ts applyPayments)
//   Products, services  Cost HUB -> QuickBooks items               QuickBooks items -> Cost HUB
// Records are matched in ops_qbo_map (kind + local id + QuickBooks id). "Changed" means: changed since the map was
// last written (either way), so nothing bounces back and forth. A record made here is never overwritten by
// QuickBooks except where it came from there (customers: blanks are never written over; items: only ones that came
// from QuickBooks; invoices: only ones made in QuickBooks).
// Runs: hourly (api/ops/qbo/sync), on Intuit's webhook, on "Sync now", and the one-time "bring over" buttons.

type Addr = { Line1?: string; Line2?: string; City?: string; CountrySubDivisionCode?: string; PostalCode?: string };
export type QCust = {
  Id: string; SyncToken?: string; DisplayName?: string; GivenName?: string; FamilyName?: string; CompanyName?: string;
  PrimaryEmailAddr?: { Address?: string }; PrimaryPhone?: { FreeFormNumber?: string }; Mobile?: { FreeFormNumber?: string };
  BillAddr?: Addr; ShipAddr?: Addr; Notes?: string; Active?: boolean; Job?: boolean; ParentRef?: { value: string }; status?: string;
};
export type QItem = { Id: string; SyncToken?: string; Name?: string; Sku?: string; Type?: string; Description?: string; UnitPrice?: number; PurchaseCost?: number; Active?: boolean; status?: string };
export type QInvLine = {
  Id?: string; Description?: string; Amount?: number; DetailType?: string;
  SalesItemLineDetail?: { ItemRef?: { value?: string; name?: string }; Qty?: number; UnitPrice?: number };
  GroupLineDetail?: { GroupItemRef?: { name?: string }; Quantity?: number };
};
export type QInvoice = {
  Id: string; SyncToken?: string; DocNumber?: string; TxnDate?: string; DueDate?: string; TotalAmt?: number; Balance?: number;
  CustomerRef?: { value: string; name?: string }; CustomerMemo?: { value?: string }; PrivateNote?: string; Line?: QInvLine[];
  TxnTaxDetail?: { TotalTax?: number }; LinkedTxn?: { TxnId: string; TxnType: string }[]; status?: string;
};

const GRACE = 5000; // a record changed less than this after its last sync isn't "changed"
const txt = (s: string | undefined | null, n: number) => (s ?? "").trim().slice(0, n) || null;
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
const ours = (note?: string) => /^From AMBIT-OPS/i.test(note ?? "");
const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

// ------------------------------------------------------------------ pure mapping (tested on its own)

/** A QuickBooks customer as an AMBIT-OPS customer row. */
export function custFromQbo(c: QCust) {
  const person = [c.GivenName, c.FamilyName].filter(Boolean).join(" ");
  const name = txt(c.DisplayName, 160) ?? txt(person, 160) ?? txt(c.CompanyName, 160) ?? "Customer";
  const company = txt(c.CompanyName, 160);
  const isCompany = !!company && (!person.trim() || name.toLowerCase() === company.toLowerCase());
  return {
    kind: isCompany ? ("company" as const) : ("person" as const),
    name,
    first_name: txt(c.GivenName, 80),
    last_name: txt(c.FamilyName, 80),
    company_name: company,
    email: txt(c.PrimaryEmailAddr?.Address, 200)?.toLowerCase() ?? null,
    phone: txt(c.PrimaryPhone?.FreeFormNumber, 40),
    phone2: txt(c.Mobile?.FreeFormNumber, 40),
    notes: txt(c.Notes, 2000),
  };
}

/** A QuickBooks address as a property row (null when it has no street or city). */
export function addrFromQbo(a?: Addr) {
  const street = txt([a?.Line1, a?.Line2].filter(Boolean).join(", "), 200);
  const city = txt(a?.City, 80);
  if (!street && !city) return null;
  return { street, city, state: txt(a?.CountrySubDivisionCode, 20)?.toUpperCase() ?? null, zip: txt(a?.PostalCode, 20) };
}

/** A QuickBooks product or service as a Cost HUB item (priced by the each; its margin from QuickBooks' price). */
export function itemFromQbo(i: QItem) {
  const service = i.Type === "Service";
  const cost = num(i.PurchaseCost) && (i.PurchaseCost as number) > 0 ? r2(i.PurchaseCost as number) : null;
  const price = num(i.UnitPrice) && (i.UnitPrice as number) > 0 ? (i.UnitPrice as number) : null;
  const margin = cost !== null && price !== null && price > cost ? Math.min(95, Math.round(((price - cost) / price) * 1000) / 10) : null;
  return {
    item_type: service ? "service" : "product",
    kind: service ? "service" : "supply",
    category: "other",
    name: (txt(i.Name, 120) ?? "Item").replace(/^.*:/, "").trim() || "Item",
    sku: txt(i.Sku, 40),
    unit: "each",
    buy_unit: service ? null : "each",
    buy_cost: service ? null : cost,
    buy_per_stock: service ? null : 1,
    cost: service ? null : cost,
    cost_source: "quickbooks",
    labor_rate: service ? cost : null,
    labor_unit: service ? "unit" : null,
    overhead: null,
    waste_pct: 0,
    margin_pct: margin,
    active: true,
  };
}

/** A QuickBooks invoice as an AMBIT-OPS invoice (header and lines), for a customer here. */
export function invoiceFromQbo(inv: QInvoice) {
  const total = r2(num(inv.TotalAmt) ?? 0);
  const tax = r2(num(inv.TxnTaxDetail?.TotalTax) ?? 0);
  const lines: { kind: string; name: string; detail: string | null; qty: number | null; rate: number | null; amount: number }[] = [];
  for (const l of inv.Line ?? []) {
    const amount = r2(num(l.Amount) ?? 0);
    if (l.DetailType === "SubTotalLineDetail") continue;
    if (l.DetailType === "DiscountLineDetail") {
      lines.push({ kind: "adjust", name: "Discount", detail: txt(l.Description, 500), qty: null, rate: null, amount: -Math.abs(amount) });
    } else if (l.DetailType === "SalesItemLineDetail") {
      const d = l.SalesItemLineDetail ?? {};
      const item = txt((d.ItemRef?.name ?? "").replace(/^.*:/, ""), 160);
      const desc = txt(l.Description, 2000);
      lines.push({ kind: "item", name: item ?? desc ?? "Item", detail: item ? desc : null, qty: num(d.Qty), rate: num(d.UnitPrice), amount });
    } else if (l.DetailType === "GroupLineDetail") {
      lines.push({ kind: "item", name: txt(l.GroupLineDetail?.GroupItemRef?.name, 160) ?? txt(l.Description, 160) ?? "Items", detail: txt(l.Description, 2000), qty: num(l.GroupLineDetail?.Quantity), rate: null, amount });
    } else if (l.Description || amount) {
      lines.push({ kind: "item", name: txt(l.Description, 160) ?? "Item", detail: null, qty: null, rate: null, amount });
    }
  }
  return {
    header: {
      title: `QuickBooks invoice ${inv.DocNumber ?? inv.Id}`.slice(0, 140),
      issue_date: inv.TxnDate ?? new Date().toISOString().slice(0, 10),
      due_date: inv.DueDate ?? null,
      memo: txt(inv.CustomerMemo?.value, 1500),
      subtotal: r2(total - tax),
      tax,
      total,
    },
    lines,
    /** What QuickBooks says has been paid (payments, credits) */
    paid: r2(total - (num(inv.Balance) ?? total)),
    voided: total === 0 && /void/i.test(inv.PrivateNote ?? ""),
  };
}

// ------------------------------------------------------------------ helpers

type Ctx = {
  link: QboLink;
  maps: Map<string, Map<string, { local: string; at: number }>>; // kind -> qbo id -> local
  locals?: { id: string; name: string; email: string | null }[];
  products?: { id: string; name: string; sku: string | null; cost_source: string | null }[];
};

async function loadMaps(db: SupabaseClient, companyId: string, kind: string) {
  const out = new Map<string, { local: string; at: number }>();
  for (let from = 0; ; from += 1000) {
    const { data } = await db.from("ops_qbo_map").select("local_id, qbo_id, updated_at").eq("company_id", companyId).eq("kind", kind).range(from, from + 999);
    for (const r of (data ?? []) as { local_id: string; qbo_id: string; updated_at: string }[]) out.set(r.qbo_id, { local: r.local_id, at: Date.parse(r.updated_at) });
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function ctxFor(db: SupabaseClient, link: QboLink): Promise<Ctx> {
  const [customer, item, invoice] = await Promise.all([loadMaps(db, link.company_id, "customer"), loadMaps(db, link.company_id, "item"), loadMaps(db, link.company_id, "invoice")]);
  return { link, maps: new Map([["customer", customer], ["item", item], ["invoice", invoice]]) };
}
async function allRows<T>(fetchPage: (from: number) => PromiseLike<{ data: unknown[] | null }>, max = 20000): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data } = await fetchPage(from);
    out.push(...((data ?? []) as T[]));
    if (!data || data.length < 1000) break;
  }
  return out;
}
async function qboAll<T>(db: SupabaseClient, link: QboLink, select: string, entity: string, max = 10000): Promise<T[]> {
  const out: T[] = [];
  for (let start = 1; start <= max; start += 1000) {
    const page = await query<T>(db, link, `${select} startposition ${start} maxresults 1000`, entity);
    out.push(...page);
    if (page.length < 1000) break;
  }
  return out;
}

// ------------------------------------------------------------------ customers

/** One QuickBooks customer here: matched (by its link, else email or exact name), changed, or added. */
async function pullCustomer(db: SupabaseClient, ctx: Ctx, c: QCust, force = false): Promise<{ id: string | null; what: "added" | "changed" | "matched" | null }> {
  const companyId = ctx.link.company_id;
  if (c.status === "Deleted" || (c.Active === false && !force)) return { id: null, what: null };
  const maps = ctx.maps.get("customer")!;
  const row = custFromQbo(c);
  const have = maps.get(c.Id);
  if (have) {
    const { data: cur } = await db.from("ops_customers").select("id, name, first_name, last_name, company_name, email, phone, phone2").eq("id", have.local).maybeSingle<Record<string, string | null>>();
    if (cur) {
      // Their changes come here, but an empty box there never wipes what's here.
      const patch: Record<string, string> = {};
      for (const k of ["name", "first_name", "last_name", "company_name", "email", "phone", "phone2"] as const) {
        const v = row[k];
        if (v && v !== cur[k]) patch[k] = v;
      }
      if (Object.keys(patch).length) await db.from("ops_customers").update(patch).eq("id", cur.id);
      await mapSet(db, companyId, "customer", cur.id as string, c.Id, c.SyncToken ?? null, row.name);
      maps.set(c.Id, { local: cur.id as string, at: Date.now() });
      return { id: cur.id as string, what: Object.keys(patch).length ? "changed" : null };
    }
  }
  if (!ctx.locals) ctx.locals = await allRows((from) => db.from("ops_customers").select("id, name, email").eq("company_id", companyId).range(from, from + 999));
  const email = row.email;
  const same = ctx.locals.find((x) => (email && x.email?.toLowerCase() === email) || x.name.trim().toLowerCase() === row.name.toLowerCase());
  if (same) {
    await mapSet(db, companyId, "customer", same.id, c.Id, c.SyncToken ?? null, row.name);
    maps.set(c.Id, { local: same.id, at: Date.now() });
    return { id: same.id, what: "matched" };
  }
  const id = randomUUID();
  const { error } = await db.from("ops_customers").insert({ id, company_id: companyId, ...row, source: "quickbooks" });
  if (error) throw new QboError(`Couldn't add ${row.name}: ${error.message}`);
  const bill = addrFromQbo(c.BillAddr);
  const ship = addrFromQbo(c.ShipAddr);
  const props = [bill && { ...bill, label: "Billing address" }, ship && (!bill || ship.street !== bill.street) && { ...ship, label: "Ship-to address" }].filter(Boolean) as Record<string, unknown>[];
  if (props.length) await db.from("ops_properties").insert(props.map((p) => ({ ...p, company_id: companyId, customer_id: id })));
  await mapSet(db, companyId, "customer", id, c.Id, c.SyncToken ?? null, row.name);
  maps.set(c.Id, { local: id, at: Date.now() });
  ctx.locals.push({ id, name: row.name, email });
  return { id, what: "added" };
}

/** The customer here for a QuickBooks customer id (bringing it over if it isn't here; a sub-customer's parent). */
async function localCustomer(db: SupabaseClient, ctx: Ctx, qboId: string): Promise<{ id: string; job: string | null }> {
  const have = ctx.maps.get("customer")!.get(qboId);
  if (have) return { id: have.local, job: null };
  const j = await qbo<{ Customer: QCust }>(db, ctx.link, "GET", `customer/${encodeURIComponent(qboId)}`);
  const c = j.Customer;
  if (c.Job && c.ParentRef?.value && c.ParentRef.value !== qboId) {
    const parent = await localCustomer(db, ctx, c.ParentRef.value);
    return { id: parent.id, job: c.DisplayName ?? null };
  }
  const r = await pullCustomer(db, ctx, c, true);
  if (!r.id) throw new QboError(`Couldn't bring customer ${c.DisplayName ?? qboId} over.`);
  return { id: r.id, job: null };
}

/** Every active QuickBooks customer, brought over once (matched to ones already here by email or name). */
export async function importCustomers(db: SupabaseClient, companyId: string): Promise<{ ok: boolean; added: number; matched: number; total: number; error?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: false, added: 0, matched: 0, total: 0, error: "QuickBooks isn't connected." };
  const ctx = await ctxFor(db, link);
  let added = 0;
  let matched = 0;
  try {
    const list = (await qboAll<QCust>(db, link, "select * from Customer where Active = true", "Customer")).filter((c) => !c.Job);
    for (const c of list) {
      const r = await pullCustomer(db, ctx, c);
      if (r.what === "added") added++;
      else if (r.what === "matched") matched++;
    }
    await log(db, companyId, "customers_in", true, `Brought in QuickBooks customers: ${added} new, ${matched} matched to ones already here`);
    return { ok: true, added, matched, total: list.length };
  } catch (e) {
    await log(db, companyId, "customers_in", false, `Bringing in customers: ${errText(e)}`);
    return { ok: false, added, matched, total: 0, error: errText(e) };
  }
}

/** Customers added or changed here since they last went over (at most `limit` a run). */
export async function pushCustomers(db: SupabaseClient, companyId: string, limit = 100): Promise<{ ok: boolean; added: number; changed: number; left: number; error?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: false, added: 0, changed: 0, left: 0, error: "QuickBooks isn't connected." };
  type L = { id: string; name: string; first_name: string | null; last_name: string | null; company_name: string | null; email: string | null; phone: string | null; phone2: string | null; updated_at: string };
  const locals = await allRows<L>((from) => db.from("ops_customers").select("id, name, first_name, last_name, company_name, email, phone, phone2, updated_at").eq("company_id", companyId).range(from, from + 999));
  const maps = new Map<string, { qbo: string; at: number }>();
  for (const [qid, m] of await loadMaps(db, companyId, "customer")) maps.set(m.local, { qbo: qid, at: m.at });
  const todo = locals.filter((c) => { const m = maps.get(c.id); return !m || Date.parse(c.updated_at) > m.at + GRACE; });
  let added = 0;
  let changed = 0;
  let firstErr: string | null = null;
  for (const c of todo.slice(0, limit)) {
    try {
      const { data: prop } = await db.from("ops_properties").select("street, city, state, zip").eq("customer_id", c.id).order("created_at").limit(1).maybeSingle<{ street: string | null; city: string | null; state: string | null; zip: string | null }>();
      const m = maps.get(c.id);
      if (!m) {
        await ensureCustomer(db, link, { ...c, ...(prop ?? {}) });
        added++;
        continue;
      }
      const cur = await qbo<{ Customer: QCust }>(db, link, "GET", `customer/${encodeURIComponent(m.qbo)}`);
      const body: Record<string, unknown> = {
        Id: cur.Customer.Id, SyncToken: cur.Customer.SyncToken, sparse: true, DisplayName: c.name.slice(0, 100),
        ...(c.first_name ? { GivenName: c.first_name.slice(0, 100) } : {}),
        ...(c.last_name ? { FamilyName: c.last_name.slice(0, 100) } : {}),
        ...(c.company_name ? { CompanyName: c.company_name.slice(0, 100) } : {}),
        ...(c.email ? { PrimaryEmailAddr: { Address: c.email } } : {}),
        ...(c.phone ? { PrimaryPhone: { FreeFormNumber: c.phone } } : {}),
        ...(c.phone2 ? { Mobile: { FreeFormNumber: c.phone2 } } : {}),
        ...(prop && (prop.street || prop.city) ? { BillAddr: { Line1: prop.street ?? undefined, City: prop.city ?? undefined, CountrySubDivisionCode: prop.state ?? undefined, PostalCode: prop.zip ?? undefined } } : {}),
      };
      let up: { Customer: QCust };
      try {
        up = await qbo(db, link, "POST", "customer", body);
      } catch (e) {
        // The name is already used by someone else in QuickBooks: keep their name there, send the rest.
        if (e instanceof QboError && e.code === "6240") {
          delete body.DisplayName;
          up = await qbo(db, link, "POST", "customer", body);
        } else throw e;
      }
      await mapSet(db, companyId, "customer", c.id, up.Customer.Id, up.Customer.SyncToken ?? null, up.Customer.DisplayName ?? c.name);
      changed++;
    } catch (e) {
      firstErr = firstErr ?? `${c.name}: ${errText(e)}`;
    }
  }
  if (added || changed) await log(db, companyId, "customers_out", true, `To QuickBooks: ${added} new customer${added === 1 ? "" : "s"}${changed ? `, ${changed} changed` : ""}`);
  if (firstErr) await log(db, companyId, "customers_out", false, `Sending customers: ${firstErr}`);
  return { ok: !firstErr, added, changed, left: Math.max(0, todo.length - limit), error: firstErr ?? undefined };
}

// ------------------------------------------------------------------ products and services (Cost HUB items)

async function pullItem(db: SupabaseClient, ctx: Ctx, i: QItem): Promise<"added" | "changed" | "matched" | null> {
  const companyId = ctx.link.company_id;
  if (i.status === "Deleted" || i.Active === false || !["Service", "NonInventory", "Inventory"].includes(i.Type ?? "")) return null;
  const maps = ctx.maps.get("item")!;
  const have = maps.get(i.Id);
  if (have?.local === "default") return null; // AMBIT-OPS's own "Insulation Services"
  if ((i.Name ?? "").trim() === ITEM_NAME) return null;
  const row = itemFromQbo(i);
  if (have) {
    const { data: cur } = await db.from("ops_products").select("id, cost_source").eq("id", have.local).maybeSingle<{ id: string; cost_source: string | null }>();
    if (!cur) return null;
    // Only items that came from QuickBooks follow QuickBooks; Cost HUB items made here stay as they are.
    if (cur.cost_source === "quickbooks") {
      const { item_type: _t, kind: _k, category: _c, active: _a, ...patch } = row;
      await db.from("ops_products").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", cur.id);
    }
    await mapSet(db, companyId, "item", cur.id, i.Id, i.SyncToken ?? null, row.name);
    maps.set(i.Id, { local: cur.id, at: Date.now() });
    return cur.cost_source === "quickbooks" ? "changed" : null;
  }
  if (!ctx.products) ctx.products = await allRows((from) => db.from("ops_products").select("id, name, sku, cost_source").eq("company_id", companyId).range(from, from + 999));
  const same = ctx.products.find((p) => (row.sku && p.sku && p.sku.toLowerCase() === row.sku.toLowerCase()) || p.name.trim().toLowerCase() === row.name.toLowerCase());
  if (same) {
    await mapSet(db, companyId, "item", same.id, i.Id, i.SyncToken ?? null, row.name);
    maps.set(i.Id, { local: same.id, at: Date.now() });
    return "matched";
  }
  const id = randomUUID();
  const { error } = await db.from("ops_products").insert({ id, company_id: companyId, ...row, sort: 7000 });
  if (error) throw new QboError(`Couldn't add ${row.name}: ${error.message}`);
  await mapSet(db, companyId, "item", id, i.Id, i.SyncToken ?? null, row.name);
  maps.set(i.Id, { local: id, at: Date.now() });
  ctx.products.push({ id, name: row.name, sku: row.sku, cost_source: "quickbooks" });
  return "added";
}

/** Every active QuickBooks product and service, brought into the Cost HUB once (matched by SKU or name). */
export async function importItems(db: SupabaseClient, companyId: string): Promise<{ ok: boolean; added: number; matched: number; total: number; error?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: false, added: 0, matched: 0, total: 0, error: "QuickBooks isn't connected." };
  const ctx = await ctxFor(db, link);
  let added = 0;
  let matched = 0;
  try {
    const list = await qboAll<QItem>(db, link, "select * from Item where Active = true", "Item");
    for (const i of list) {
      const r = await pullItem(db, ctx, i);
      if (r === "added") added++;
      else if (r === "matched") matched++;
    }
    await log(db, companyId, "items_in", true, `Brought in QuickBooks products and services: ${added} new, ${matched} matched`);
    return { ok: true, added, matched, total: list.length };
  } catch (e) {
    await log(db, companyId, "items_in", false, `Bringing in products and services: ${errText(e)}`);
    return { ok: false, added, matched, total: 0, error: errText(e) };
  }
}

let expenseCache: { realm: string; id: string | null } | null = null;
/** Where an item's cost goes in QuickBooks: a cost of goods sold or materials / supplies expense account. */
async function expenseAccount(db: SupabaseClient, link: QboLink): Promise<string | null> {
  if (expenseCache?.realm === link.realm_id) return expenseCache.id;
  type A = { Id: string; Name: string };
  const cogs = await query<A>(db, link, "select Id, Name from Account where AccountType = 'Cost of Goods Sold' and Active = true maxresults 100", "Account").catch(() => [] as A[]);
  const exp = cogs.length ? [] : await query<A>(db, link, "select Id, Name from Account where AccountType = 'Expense' and Active = true maxresults 200", "Account").catch(() => [] as A[]);
  const pick = cogs.find((a) => /material|suppl|job/i.test(a.Name)) ?? cogs[0] ?? exp.find((a) => /material|suppl|job/i.test(a.Name)) ?? null;
  expenseCache = { realm: link.realm_id, id: pick?.Id ?? null };
  return expenseCache.id;
}
const itemName = (s: string) => s.replace(/[:\t\n"]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100) || "Item";

/** Cost HUB products and services added or changed since they last went over (at most `limit` a run). */
export async function pushItems(db: SupabaseClient, companyId: string, limit = 100): Promise<{ ok: boolean; added: number; changed: number; left: number; error?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: false, added: 0, changed: 0, left: 0, error: "QuickBooks isn't connected." };
  const rows = await allRows<Record<string, unknown>>((from) => db.from("ops_products").select("*").eq("company_id", companyId).eq("active", true).range(from, from + 999));
  const maps = new Map<string, { qbo: string; at: number }>();
  for (const [qid, m] of await loadMaps(db, companyId, "item")) maps.set(m.local, { qbo: qid, at: m.at });
  const todo = rows.filter((r) => { const m = maps.get(String(r.id)); return !m || Date.parse(String(r.updated_at)) > m.at + GRACE; });
  let added = 0;
  let changed = 0;
  let firstErr: string | null = null;
  let income: string | null = null;
  let expense: string | null | undefined;
  for (const r of todo.slice(0, limit)) {
    const p = toHub(r);
    try {
      income = income ?? (await ensureIncomeAccount(db, link));
      const service = p.item_type === "service";
      const cost = service ? (p.labor_rate ?? 0) + (p.overhead ?? 0) : stockCost(p);
      const price = cost !== null && cost > 0 ? r2(priceAt(cost, itemMargin(p))) : null;
      if (!service && cost !== null && expense === undefined) expense = await expenseAccount(db, link);
      const fields: Record<string, unknown> = {
        Name: itemName(p.name),
        Description: (p.description || p.name).slice(0, 4000),
        ...(p.sku ? { Sku: p.sku.slice(0, 100) } : {}),
        ...(price !== null ? { UnitPrice: price } : {}),
        ...(cost !== null && cost > 0 && (service || expense) ? { PurchaseCost: r2(cost), ...(expense ? { ExpenseAccountRef: { value: expense } } : {}) } : {}),
        IncomeAccountRef: { value: income },
      };
      const m = maps.get(p.id);
      let saved: { Item: { Id: string; SyncToken: string; Name: string } };
      if (m) {
        const cur = await qbo<{ Item: { Id: string; SyncToken: string } }>(db, link, "GET", `item/${encodeURIComponent(m.qbo)}`);
        saved = await qbo(db, link, "POST", "item", { Id: cur.Item.Id, SyncToken: cur.Item.SyncToken, sparse: true, ...fields });
        changed++;
      } else {
        try {
          saved = await qbo(db, link, "POST", "item", { ...fields, Type: service ? "Service" : "NonInventory" });
          added++;
        } catch (e) {
          // Already a QuickBooks item with that name: link the two.
          if (!(e instanceof QboError && e.code === "6240")) throw e;
          const found = await query<{ Id: string; SyncToken: string; Name: string }>(db, link, `select Id, SyncToken, Name from Item where Name = '${q(fields.Name as string)}'`, "Item");
          if (!found[0]) throw e;
          saved = { Item: found[0] };
        }
      }
      await mapSet(db, companyId, "item", p.id, saved.Item.Id, saved.Item.SyncToken, saved.Item.Name);
    } catch (e) {
      firstErr = firstErr ?? `${p.name}: ${errText(e)}`;
    }
  }
  if (added || changed) await log(db, companyId, "items_out", true, `To QuickBooks: ${added} new product${added === 1 ? "" : "s"} and service${added === 1 ? "" : "s"}${changed ? `, ${changed} changed` : ""}`);
  if (firstErr) await log(db, companyId, "items_out", false, `Sending Cost HUB items: ${firstErr}`);
  return { ok: !firstErr, added, changed, left: Math.max(0, todo.length - limit), error: firstErr ?? undefined };
}

// ------------------------------------------------------------------ invoices made in QuickBooks

const needs147 = (m: string) => (/source/.test(m) ? "Invoices from QuickBooks need database update 0147 first." : m);

/** What QuickBooks says is paid but no payment here covers (a credit, or a payment from before): one line for it. */
async function settleFromQbo(db: SupabaseClient, companyId: string, invoiceId: string, customerId: string, paid: number) {
  const { data: pays } = await db.from("ops_payments").select("id, amount, reference, qbo_id").eq("invoice_id", invoiceId);
  const list = (pays ?? []) as { id: string; amount: number; reference: string | null; qbo_id: string | null }[];
  const adj = list.find((p) => p.reference === "QB-BALANCE" && !p.qbo_id);
  const real = r2(list.filter((p) => p !== adj).reduce((a, p) => a + Number(p.amount), 0));
  const gap = r2(paid - real);
  if (gap >= 0.01) {
    if (adj) await db.from("ops_payments").update({ amount: gap }).eq("id", adj.id);
    else await db.from("ops_payments").insert({ company_id: companyId, invoice_id: invoiceId, customer_id: customerId, amount: gap, method: "other", reference: "QB-BALANCE", received_on: new Date().toISOString().slice(0, 10), source: "quickbooks", qbo_sync: "synced", note: "Paid or credited in QuickBooks", created_by_name: "QuickBooks" });
  } else if (adj) await db.from("ops_payments").delete().eq("id", adj.id);
}

/** One QuickBooks invoice here: new ones (made in QuickBooks) come over with their payments; ones that came from
 * QuickBooks follow it; ones made here are ours and are left alone. */
async function pullInvoice(db: SupabaseClient, ctx: Ctx, inv: QInvoice): Promise<"added" | "changed" | "voided" | null> {
  const companyId = ctx.link.company_id;
  const maps = ctx.maps.get("invoice")!;
  let have = maps.get(inv.Id)?.local ?? null;
  if (!have) {
    const { data } = await db.from("ops_invoices").select("id").eq("company_id", companyId).eq("qbo_id", inv.Id).maybeSingle<{ id: string }>();
    have = data?.id ?? null;
  }
  if (have) {
    const { data: cur } = await db.from("ops_invoices").select("id, source, status, customer_id").eq("id", have).maybeSingle<{ id: string; source?: string; status: string; customer_id: string }>();
    if (!cur) return null;
    if (cur.source !== "quickbooks") {
      if (inv.status === "Deleted") await db.from("ops_invoices").update({ qbo_sync: "error", qbo_error: "Deleted in QuickBooks" }).eq("id", cur.id);
      return null; // made here: ours
    }
    const m = invoiceFromQbo(inv);
    if (inv.status === "Deleted" || m.voided) {
      if (cur.status === "void") return null;
      await db.from("ops_invoices").update({ status: "void", voided_at: new Date().toISOString(), void_reason: inv.status === "Deleted" ? "Deleted in QuickBooks" : "Voided in QuickBooks" }).eq("id", cur.id);
      return "voided";
    }
    await db.from("ops_invoices").update({ ...m.header, qbo_synced_at: new Date().toISOString() }).eq("id", cur.id);
    await db.from("ops_invoice_lines").delete().eq("invoice_id", cur.id);
    if (m.lines.length) await db.from("ops_invoice_lines").insert(m.lines.map((l, i) => ({ ...l, sort: i, company_id: companyId, invoice_id: cur.id })));
    await settleFromQbo(db, companyId, cur.id, cur.customer_id, m.paid);
    await mapSet(db, companyId, "invoice", cur.id, inv.Id, inv.SyncToken ?? null, m.header.title);
    return "changed";
  }
  if (inv.status === "Deleted" || ours(inv.PrivateNote) || !inv.CustomerRef?.value) return null;
  const m = invoiceFromQbo(inv);
  if (m.voided || m.header.total <= 0) return null;
  const cust = await localCustomer(db, ctx, inv.CustomerRef.value);
  const id = randomUUID();
  const { error } = await db.from("ops_invoices").insert({
    id, company_id: companyId, customer_id: cust.id, kind: "standard", status: "sent", ...m.header,
    ...(cust.job ? { title: `${cust.job} · ${m.header.title}`.slice(0, 140) } : {}),
    sent_at: `${m.header.issue_date}T12:00:00Z`, source: "quickbooks", qbo_id: inv.Id, qbo_sync: "synced", qbo_synced_at: new Date().toISOString(), created_by_name: "QuickBooks",
  });
  if (error) throw new QboError(needs147(error.message));
  if (m.lines.length) await db.from("ops_invoice_lines").insert(m.lines.map((l, i) => ({ ...l, sort: i, company_id: companyId, invoice_id: id })));
  await mapSet(db, companyId, "invoice", id, inv.Id, inv.SyncToken ?? null, m.header.title);
  maps.set(inv.Id, { local: id, at: Date.now() });
  // Its payments so far (they pay this invoice here too), then anything else QuickBooks counts as paid.
  const payIds = (inv.LinkedTxn ?? []).filter((t) => t.TxnType === "Payment").map((t) => t.TxnId).slice(0, 25);
  const pays: QPayment[] = [];
  for (const pid of payIds) {
    try {
      pays.push((await qbo<{ Payment: QPayment }>(db, ctx.link, "GET", `payment/${encodeURIComponent(pid)}`)).Payment);
    } catch {
      /* a payment we can't read: the balance line below covers it */
    }
  }
  if (pays.length) await applyPayments(db, companyId, pays);
  await settleFromQbo(db, companyId, id, cust.id, m.paid);
  return "added";
}

/** Open QuickBooks invoices (with a balance), brought over once with their payments. At most `limit` a run. */
export async function importInvoices(db: SupabaseClient, companyId: string, limit = 150): Promise<{ ok: boolean; added: number; total: number; error?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: false, added: 0, total: 0, error: "QuickBooks isn't connected." };
  const ctx = await ctxFor(db, link);
  let added = 0;
  try {
    const list = await qboAll<QInvoice>(db, link, "select * from Invoice where Balance > '0'", "Invoice", 3000);
    const fresh = list.filter((i) => !ctx.maps.get("invoice")!.has(i.Id) && !ours(i.PrivateNote));
    for (const inv of fresh.slice(0, limit)) if ((await pullInvoice(db, ctx, inv)) === "added") added++;
    await log(db, companyId, "invoices_in", true, `Brought in ${added} open QuickBooks invoice${added === 1 ? "" : "s"}`);
    return { ok: true, added, total: fresh.length };
  } catch (e) {
    await log(db, companyId, "invoices_in", false, `Bringing in invoices: ${errText(e)}`);
    return { ok: false, added, total: 0, error: errText(e) };
  }
}

// ------------------------------------------------------------------ the regular sync

export type SyncResult = { ok: boolean; added: number; changed: number; removed: number; error?: string; counts: Record<string, number> };

/** Everything QuickBooks changed since the last check, for each switch that's on: customers, then items, then
 * payments, then invoices (so an invoice finds its customer and its payments). */
export async function pullAll(db: SupabaseClient, companyId: string): Promise<SyncResult> {
  const out: SyncResult = { ok: true, added: 0, changed: 0, removed: 0, counts: {} };
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return out;
  const st = qboSettingsOf(link.settings);
  const ents = [st.customers_in && "Customer", st.items_in && "Item", st.payments_in && "Payment", st.invoices_in && "Invoice"].filter(Boolean) as string[];
  const started = new Date();
  if (!ents.length) {
    await db.from("ops_qbo_links").update({ cdc_since: started.toISOString(), last_sync_at: started.toISOString() }).eq("company_id", companyId);
    return out;
  }
  const since = new Date(Math.max(Date.parse(link.cdc_since ?? link.connected_at), Date.now() - 29 * 86400000) - 5 * 60000).toISOString();
  const bump = (k: string, n = 1) => (out.counts[k] = (out.counts[k] ?? 0) + n);
  try {
    const j = await qbo<{ CDCResponse?: { QueryResponse?: Record<string, unknown>[] }[] }>(db, link, "GET", "cdc", undefined, { entities: ents.join(","), changedSince: since });
    const got = (name: string) => (j.CDCResponse?.[0]?.QueryResponse ?? []).flatMap((r) => (r[name] as unknown[] | undefined) ?? []);
    const ctx = await ctxFor(db, link);
    const problems: string[] = [];
    for (const c of got("Customer") as QCust[]) {
      if (c.Job) continue;
      try { const r = await pullCustomer(db, ctx, c); if (r.what === "added" || r.what === "changed") bump(`customers_${r.what}`); } catch (e) { problems.push(errText(e)); }
    }
    for (const i of got("Item") as QItem[]) {
      try { const r = await pullItem(db, ctx, i); if (r === "added" || r === "changed") bump(`items_${r}`); } catch (e) { problems.push(errText(e)); }
    }
    const p = await applyPayments(db, companyId, got("Payment") as QPayment[]);
    out.added = p.added;
    out.changed = p.changed;
    out.removed = p.removed;
    for (const inv of got("Invoice") as QInvoice[]) {
      try { const r = await pullInvoice(db, ctx, inv); if (r) bump(`invoices_${r}`); } catch (e) { problems.push(errText(e)); }
    }
    await db.from("ops_qbo_links").update({ cdc_since: started.toISOString(), last_sync_at: started.toISOString(), last_error: problems[0]?.slice(0, 500) ?? null, ...(problems.length ? { last_error_at: started.toISOString() } : {}) }).eq("company_id", companyId);
    const said = [
      p.added && `${p.added} payment${p.added === 1 ? "" : "s"}`, p.changed && `${p.changed} payment${p.changed === 1 ? "" : "s"} changed`, p.removed && `${p.removed} payment${p.removed === 1 ? "" : "s"} removed`,
      out.counts.customers_added && `${out.counts.customers_added} new customer${out.counts.customers_added === 1 ? "" : "s"}`, out.counts.customers_changed && `${out.counts.customers_changed} customer${out.counts.customers_changed === 1 ? "" : "s"} changed`,
      out.counts.items_added && `${out.counts.items_added} new item${out.counts.items_added === 1 ? "" : "s"}`, out.counts.items_changed && `${out.counts.items_changed} item${out.counts.items_changed === 1 ? "" : "s"} changed`,
      out.counts.invoices_added && `${out.counts.invoices_added} new invoice${out.counts.invoices_added === 1 ? "" : "s"}`, out.counts.invoices_changed && `${out.counts.invoices_changed} invoice${out.counts.invoices_changed === 1 ? "" : "s"} changed`, out.counts.invoices_voided && `${out.counts.invoices_voided} voided`,
    ].filter(Boolean);
    if (said.length) await log(db, companyId, "sync_in", true, `From QuickBooks: ${said.join(", ")}`);
    if (problems.length) {
      await log(db, companyId, "sync_in", false, `From QuickBooks, ${problems.length} didn't come over: ${problems[0]}`);
      out.ok = false;
      out.error = problems[0];
    }
    return out;
  } catch (e) {
    const msg = errText(e);
    await db.from("ops_qbo_links").update({ last_error: msg.slice(0, 500), last_error_at: new Date().toISOString() }).eq("company_id", companyId);
    await log(db, companyId, "sync_in", false, `Checking QuickBooks: ${msg}`);
    return { ...out, ok: false, error: msg };
  }
}

/** The whole sync for one contractor: what's waiting to go over (invoices, payments, then changed customers and
 * Cost HUB items, each if switched on), then everything QuickBooks changed. */
export async function syncAll(db: SupabaseClient, companyId: string): Promise<SyncResult> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: true, added: 0, changed: 0, removed: 0, counts: {} };
  const st = qboSettingsOf(link.settings);
  await pushWaiting(db, companyId);
  const counts: Record<string, number> = {};
  if (st.customers_out) {
    const r = await pushCustomers(db, companyId, 100);
    counts.customers_sent = r.added + r.changed;
  }
  if (st.items_out) {
    const r = await pushItems(db, companyId, 100);
    counts.items_sent = r.added + r.changed;
  }
  const r = await pullAll(db, companyId);
  return { ...r, counts: { ...counts, ...r.counts } };
}

/** For the webhook: what changed in QuickBooks, for one connected company. */
export const pullChanges = pullAll;
export { mapGet };
