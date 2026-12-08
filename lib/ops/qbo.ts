import "server-only";
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";

// AMBIT-OPS ↔ QuickBooks Online (0141). Each contractor connects their own QuickBooks company (Intuit sign-in,
// OAuth 2.0); AMBIT never sees their QuickBooks password. What moves, each switchable:
//   * invoices: an AMBIT-OPS invoice goes to QuickBooks when it's sent (its customer is made there if needed)
//   * payments_out: a payment typed in AMBIT-OPS is recorded against that invoice in QuickBooks
//   * payments_in: a payment received in QuickBooks comes back to AMBIT-OPS (Intuit's webhook, and an hourly check)
// Keys live in ops_qbo_links, encrypted here (AES-256-GCM). Only the server reads those tables.
//
// Vercel → Settings → Environment Variables:
//   QBO_CLIENT_ID, QBO_CLIENT_SECRET   the Intuit developer app's keys (Production keys for real companies)
//   QBO_ENVIRONMENT                    "production" (default) or "sandbox" (Intuit's test companies)
//   QBO_WEBHOOK_TOKEN                  the webhook verifier token from the Intuit app (for payments coming back)
//   OPS_TOKEN_KEY                      optional: the key that encrypts the QuickBooks keys (else one is made from
//                                      the Supabase secret key)
//   QBO_REDIRECT_URI                   optional: defaults to <site>/api/ops/qbo/callback

export const qboReady = () => !!process.env.QBO_CLIENT_ID?.trim() && !!process.env.QBO_CLIENT_SECRET?.trim();
export const qboEnv = (): "production" | "sandbox" => (process.env.QBO_ENVIRONMENT?.trim() === "sandbox" ? "sandbox" : "production");
const AUTH_URL = () => process.env.QBO_AUTH_URL?.trim() || "https://appcenter.intuit.com/connect/oauth2";
const TOKEN_URL = () => process.env.QBO_TOKEN_URL?.trim() || "https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer";
const REVOKE_URL = () => process.env.QBO_REVOKE_URL?.trim() || "https://developer.api.intuit.com/v2/oauth2/tokens/revoke";
const apiBase = (env: string) => process.env.QBO_API_URL?.trim() || (env === "sandbox" ? "https://sandbox-quickbooks.api.intuit.com" : "https://quickbooks.api.intuit.com");
const MINOR = "75";
export const redirectUri = (origin: string) => process.env.QBO_REDIRECT_URI?.trim() || `${origin}/api/ops/qbo/callback`;

/**
 * What moves, each way, each one switched on or off by the contractor (Settings > Invoices & QuickBooks):
 *   customers_out / customers_in   customers added or changed here go there / theirs come here
 *   invoices / invoices_in         invoices sent here go there / invoices made in QuickBooks come here
 *   payments_out / payments_in     payments recorded here go there / payments received there come here
 *   items_out / items_in           Cost HUB products and services go there / QuickBooks products and services come here
 * The first three that existed (invoices, payments both ways) start on; the rest start off.
 */
export type QboSettings = {
  customers_out: boolean; customers_in: boolean;
  invoices: boolean; invoices_in: boolean;
  payments_out: boolean; payments_in: boolean;
  items_out: boolean; items_in: boolean;
};
export const QBO_KEYS = ["customers_out", "customers_in", "invoices", "invoices_in", "payments_out", "payments_in", "items_out", "items_in"] as const;
export const DEFAULT_QBO: QboSettings = { customers_out: false, customers_in: false, invoices: true, invoices_in: false, payments_out: true, payments_in: true, items_out: false, items_in: false };
export const qboSettingsOf = (raw: unknown): QboSettings => {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  return {
    customers_out: r.customers_out === true, customers_in: r.customers_in === true,
    invoices: r.invoices !== false, invoices_in: r.invoices_in === true,
    payments_out: r.payments_out !== false, payments_in: r.payments_in !== false,
    items_out: r.items_out === true, items_in: r.items_in === true,
  };
};

// ------------------------------------------------------------------ encryption and the sign-in state

const key = () => createHash("sha256").update(`ambit-ops-qbo|${process.env.OPS_TOKEN_KEY?.trim() || process.env.SUPABASE_SECRET_KEY?.trim() || "local"}`).digest();
export function seal(text: string): string {
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(text, "utf8"), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), ct]).toString("base64url")}`;
}
export function unseal(s: string | null | undefined): string | null {
  if (!s || !s.startsWith("v1:")) return null;
  try {
    const b = Buffer.from(s.slice(3), "base64url");
    const d = createDecipheriv("aes-256-gcm", key(), b.subarray(0, 12));
    d.setAuthTag(b.subarray(12, 28));
    return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString("utf8");
  } catch {
    return null;
  }
}

const hmac = (s: string) => createHmac("sha256", key()).update(s).digest("base64url");
export function makeState(companyId: string, userId: string): { state: string; nonce: string } {
  const nonce = randomBytes(16).toString("base64url");
  const body = Buffer.from(JSON.stringify({ c: companyId, u: userId, t: Date.now(), n: nonce })).toString("base64url");
  return { state: `${body}.${hmac(body)}`, nonce };
}
export function readState(state: string | null, nonce: string | null): { c: string; u: string } | null {
  if (!state || !nonce) return null;
  const [body, sig] = state.split(".");
  if (!body || !sig) return null;
  const a = Buffer.from(sig);
  const b = Buffer.from(hmac(body));
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const o = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { c: string; u: string; t: number; n: string };
    if (o.n !== nonce || Date.now() - o.t > 20 * 60 * 1000) return null;
    return { c: o.c, u: o.u };
  } catch {
    return null;
  }
}

export function authUrl(state: string, origin: string): string {
  const u = new URL(AUTH_URL());
  u.searchParams.set("client_id", process.env.QBO_CLIENT_ID!.trim());
  u.searchParams.set("response_type", "code");
  u.searchParams.set("scope", "com.intuit.quickbooks.accounting");
  u.searchParams.set("redirect_uri", redirectUri(origin));
  u.searchParams.set("state", state);
  return u.toString();
}

/** Intuit's webhook signature: base64 HMAC-SHA256 of the raw body with the verifier token. */
export function webhookOk(raw: string, sig: string | null): boolean {
  const token = process.env.QBO_WEBHOOK_TOKEN?.trim();
  if (!token || !sig) return false;
  const want = Buffer.from(createHmac("sha256", token).update(raw).digest("base64"));
  const got = Buffer.from(sig);
  return want.length === got.length && timingSafeEqual(want, got);
}

// ------------------------------------------------------------------ tokens

type Tokens = { access_token: string; refresh_token: string; expires_in: number; x_refresh_token_expires_in: number };
const basic = () => `Basic ${Buffer.from(`${process.env.QBO_CLIENT_ID!.trim()}:${process.env.QBO_CLIENT_SECRET!.trim()}`).toString("base64")}`;

async function tokenCall(body: Record<string, string>): Promise<Tokens> {
  const r = await fetch(TOKEN_URL(), {
    method: "POST",
    headers: { Authorization: basic(), "Content-Type": "application/x-www-form-urlencoded", Accept: "application/json" },
    body: new URLSearchParams(body).toString(),
    cache: "no-store",
  });
  const j = (await r.json().catch(() => ({}))) as Tokens & { error?: string; error_description?: string };
  if (!r.ok || !j.access_token) throw new QboError(j.error_description || j.error || `Intuit said ${r.status}`, r.status);
  return j;
}
export const exchangeCode = (code: string, origin: string) => tokenCall({ grant_type: "authorization_code", code, redirect_uri: redirectUri(origin) });

export async function revoke(refreshEnc: string | null) {
  const t = unseal(refreshEnc);
  if (!t || !qboReady()) return;
  await fetch(REVOKE_URL(), { method: "POST", headers: { Authorization: basic(), "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ token: t }), cache: "no-store" }).catch(() => null);
}

export class QboError extends Error {
  constructor(message: string, public status = 0, public code: string | null = null) {
    super(message);
  }
}

export type QboLink = {
  company_id: string;
  realm_id: string;
  qbo_company: string | null;
  env: string;
  access_enc: string | null;
  refresh_enc: string | null;
  access_expires_at: string | null;
  refresh_expires_at: string | null;
  settings: unknown;
  income_account: string | null;
  income_account_name: string | null;
  connected_at: string;
  connected_by_name: string | null;
  last_sync_at: string | null;
  cdc_since: string | null;
  last_error: string | null;
  last_error_at: string | null;
};

export async function getLink(db: SupabaseClient, companyId: string): Promise<QboLink | null> {
  const { data } = await db.from("ops_qbo_links").select("*").eq("company_id", companyId).maybeSingle();
  return (data as QboLink | null) ?? null;
}
export const linked = (l: QboLink | null): l is QboLink => !!l && !!l.refresh_enc;

export function sealTokens(t: Tokens) {
  return {
    access_enc: seal(t.access_token),
    refresh_enc: seal(t.refresh_token),
    access_expires_at: new Date(Date.now() + (t.expires_in - 60) * 1000).toISOString(),
    refresh_expires_at: new Date(Date.now() + t.x_refresh_token_expires_in * 1000).toISOString(),
  };
}

/**
 * AMBIT's own QuickBooks (0148) uses the same keys, calls and encryption as the contractors' links; its row lives in
 * ambit_qbo_link under company_id "ambit" (contractor links are keyed by their company's uuid, so they never clash).
 */
export const AMBIT_QBO = "ambit";
const linkTable = (l: Pick<QboLink, "company_id">) => (l.company_id === AMBIT_QBO ? "ambit_qbo_link" : "ops_qbo_links");
const whereAgain = (l: Pick<QboLink, "company_id">) => (l.company_id === AMBIT_QBO ? "Admin › QuickBooks" : "Settings › Invoices & QuickBooks");
const appName = (l: Pick<QboLink, "company_id">) => (l.company_id === AMBIT_QBO ? "AMBIT Intelligence" : "AMBIT-OPS");

async function accessToken(db: SupabaseClient, link: QboLink, force = false): Promise<string> {
  const cur = unseal(link.access_enc);
  if (!force && cur && link.access_expires_at && Date.parse(link.access_expires_at) > Date.now() + 120_000) return cur;
  const refreshToken = unseal(link.refresh_enc);
  if (!refreshToken) throw new QboError(`QuickBooks isn't connected. Connect it again in ${whereAgain(link)}.`, 401);
  let t: Tokens;
  try {
    t = await tokenCall({ grant_type: "refresh_token", refresh_token: refreshToken });
  } catch (e) {
    if (e instanceof QboError && (e.status === 400 || e.status === 401)) {
      await db.from(linkTable(link)).update({ access_enc: null, refresh_enc: null, last_error: `QuickBooks signed ${appName(link)} out. Connect it again.`, last_error_at: new Date().toISOString() }).eq("company_id", link.company_id);
      throw new QboError(`QuickBooks signed ${appName(link)} out. Connect it again in ${whereAgain(link)}.`, 401);
    }
    throw e;
  }
  const sealed = sealTokens(t);
  await db.from(linkTable(link)).update(sealed).eq("company_id", link.company_id);
  Object.assign(link, sealed);
  return t.access_token;
}

/** One call to the QuickBooks API (a fresh key once if the first is turned down). */
export async function qbo<T = Record<string, unknown>>(db: SupabaseClient, link: QboLink, method: "GET" | "POST", path: string, body?: unknown, params?: Record<string, string>): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const token = await accessToken(db, link, attempt > 0);
    const u = new URL(`${apiBase(link.env)}/v3/company/${encodeURIComponent(link.realm_id)}/${path}`);
    u.searchParams.set("minorversion", MINOR);
    for (const [k, v] of Object.entries(params ?? {})) u.searchParams.set(k, v);
    const r = await fetch(u, {
      method,
      headers: { Authorization: `Bearer ${token}`, Accept: "application/json", ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
    });
    if (r.status === 401 && attempt === 0) continue;
    const j = (await r.json().catch(() => ({}))) as Record<string, unknown>;
    const fault = (j.Fault ?? (j as { fault?: unknown }).fault) as { Error?: { Message?: string; Detail?: string; code?: string }[] } | undefined;
    if (!r.ok || fault) {
      const e = fault?.Error?.[0];
      throw new QboError(e?.Detail || e?.Message || `QuickBooks said ${r.status}`, r.status, e?.code ?? null);
    }
    return j as T;
  }
  throw new QboError("QuickBooks turned the key down.", 401);
}

export const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
export async function query<T>(db: SupabaseClient, link: QboLink, sql: string, entity: string): Promise<T[]> {
  const j = await qbo<{ QueryResponse?: Record<string, unknown> }>(db, link, "GET", "query", undefined, { query: sql });
  return ((j.QueryResponse?.[entity] as T[] | undefined) ?? []) as T[];
}

export async function companyInfo(db: SupabaseClient, link: QboLink): Promise<{ CompanyName?: string; Country?: string }> {
  const j = await qbo<{ CompanyInfo?: { CompanyName?: string; Country?: string } }>(db, link, "GET", `companyinfo/${encodeURIComponent(link.realm_id)}`);
  return j.CompanyInfo ?? {};
}

export async function log(db: SupabaseClient, companyId: string, kind: string, ok: boolean, message: string) {
  await db.from("ops_qbo_log").insert({ company_id: companyId, kind, ok, message: message.slice(0, 500) });
}

// ------------------------------------------------------------------ matching records

export async function mapGet(db: SupabaseClient, companyId: string, kind: string, localId: string) {
  const { data } = await db.from("ops_qbo_map").select("qbo_id, sync_token").eq("company_id", companyId).eq("kind", kind).eq("local_id", localId).maybeSingle<{ qbo_id: string; sync_token: string | null }>();
  return data ?? null;
}
export async function mapSet(db: SupabaseClient, companyId: string, kind: string, localId: string, qboId: string, syncToken: string | null, name: string | null) {
  await db.from("ops_qbo_map").upsert({ company_id: companyId, kind, local_id: localId, qbo_id: qboId, sync_token: syncToken, name, updated_at: new Date().toISOString() }, { onConflict: "company_id,kind,local_id" });
}

type QCustomer = { Id: string; SyncToken: string; DisplayName: string };
export async function ensureCustomer(db: SupabaseClient, link: QboLink, c: { id: string; name: string; email: string | null; phone: string | null; street?: string | null; city?: string | null; state?: string | null; zip?: string | null; first_name?: string | null; last_name?: string | null; company_name?: string | null }): Promise<string> {
  const have = await mapGet(db, link.company_id, "customer", c.id);
  if (have) return have.qbo_id;
  const name = (c.name || "Customer").trim().slice(0, 100);
  const found = await query<QCustomer>(db, link, `select Id, SyncToken, DisplayName from Customer where DisplayName = '${q(name)}'`, "Customer");
  if (found[0]) {
    await mapSet(db, link.company_id, "customer", c.id, found[0].Id, found[0].SyncToken, found[0].DisplayName);
    return found[0].Id;
  }
  const body = (display: string) => ({
    DisplayName: display,
    ...(c.first_name ? { GivenName: c.first_name.slice(0, 100) } : {}),
    ...(c.last_name ? { FamilyName: c.last_name.slice(0, 100) } : {}),
    ...(c.company_name ? { CompanyName: c.company_name.slice(0, 100) } : {}),
    ...(c.email ? { PrimaryEmailAddr: { Address: c.email } } : {}),
    ...(c.phone ? { PrimaryPhone: { FreeFormNumber: c.phone } } : {}),
    ...(c.street || c.city ? { BillAddr: { Line1: c.street ?? undefined, City: c.city ?? undefined, CountrySubDivisionCode: c.state ?? undefined, PostalCode: c.zip ?? undefined } } : {}),
  });
  let made: { Customer: QCustomer };
  try {
    made = await qbo(db, link, "POST", "customer", body(name));
  } catch (e) {
    // The name is taken by a vendor or employee in QuickBooks.
    if (e instanceof QboError && e.code === "6240") made = await qbo(db, link, "POST", "customer", body(`${name.slice(0, 88)} (customer)`));
    else throw e;
  }
  await mapSet(db, link.company_id, "customer", c.id, made.Customer.Id, made.Customer.SyncToken, made.Customer.DisplayName);
  await log(db, link.company_id, "customer", true, `Added customer ${made.Customer.DisplayName} to QuickBooks`);
  return made.Customer.Id;
}

export const ITEM_NAME = "Insulation Services";
type QAccount = { Id: string; Name: string; AccountType: string; Active?: boolean };
export async function incomeAccounts(db: SupabaseClient, link: QboLink): Promise<QAccount[]> {
  return query<QAccount>(db, link, "select Id, Name, AccountType from Account where AccountType = 'Income' and Active = true maxresults 100", "Account");
}
/** The income account AMBIT-OPS sales (and items it adds) go to: the one picked in Settings, else Services or Sales. */
export async function ensureIncomeAccount(db: SupabaseClient, link: QboLink): Promise<string> {
  if (link.income_account) return link.income_account;
  const list = await incomeAccounts(db, link);
  const pick = list.find((a) => /service/i.test(a.Name)) ?? list.find((a) => /sales|income|revenue/i.test(a.Name)) ?? list[0];
  if (!pick) throw new QboError("Your QuickBooks has no income account to put AMBIT-OPS sales in. Add one in QuickBooks, then try again.");
  await db.from("ops_qbo_links").update({ income_account: pick.Id, income_account_name: pick.Name }).eq("company_id", link.company_id);
  link.income_account = pick.Id;
  link.income_account_name = pick.Name;
  return pick.Id;
}
async function ensureItem(db: SupabaseClient, link: QboLink): Promise<string> {
  const have = await mapGet(db, link.company_id, "item", "default");
  if (have) return have.qbo_id;
  const found = await query<{ Id: string; SyncToken: string; Name: string }>(db, link, `select Id, SyncToken, Name from Item where Name = '${ITEM_NAME}'`, "Item");
  if (found[0]) {
    await mapSet(db, link.company_id, "item", "default", found[0].Id, found[0].SyncToken, found[0].Name);
    return found[0].Id;
  }
  const acct = await ensureIncomeAccount(db, link);
  const made = await qbo<{ Item: { Id: string; SyncToken: string; Name: string } }>(db, link, "POST", "item", { Name: ITEM_NAME, Type: "Service", IncomeAccountRef: { value: acct } });
  await mapSet(db, link.company_id, "item", "default", made.Item.Id, made.Item.SyncToken, made.Item.Name);
  await log(db, link.company_id, "item", true, `Added the item "${ITEM_NAME}" to QuickBooks`);
  return made.Item.Id;
}

// ------------------------------------------------------------------ pushing invoices and payments

type InvRow = {
  id: string; number: number; kind: string; status: string; issue_date: string; due_date: string | null; memo: string | null; po: string | null;
  subtotal: number; tax: number; total: number; aia: Record<string, number> | null; app_no: number | null; qbo_id: string | null; job_id: string | null;
  customer: { id: string; name: string; email: string | null; phone: string | null } | null;
  property: { street: string | null; city: string | null; state: string | null; zip: string | null } | null;
  lines: { sort: number; kind: string; name: string; detail: string | null; qty: number | null; rate: number | null; amount: number; this_period: number | null; stored: number | null }[];
};
export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

async function setInvoiceSync(db: SupabaseClient, id: string, patch: Record<string, unknown>) {
  await db.from("ops_invoices").update(patch).eq("id", id);
}

/** Sends one AMBIT-OPS invoice to QuickBooks (once; a sent invoice doesn't change, it's voided and redone). */
export async function pushInvoice(db: SupabaseClient, companyId: string, invoiceId: string): Promise<{ ok: boolean; error?: string; skipped?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: true, skipped: "not connected" };
  const st = qboSettingsOf(link.settings);
  if (!st.invoices) return { ok: true, skipped: "invoices off" };
  const { data } = await db
    .from("ops_invoices")
    .select("id, number, kind, status, issue_date, due_date, memo, po, subtotal, tax, total, aia, app_no, qbo_id, job_id, customer:ops_customers(id, name, email, phone), property:ops_properties(street, city, state, zip), lines:ops_invoice_lines(sort, kind, name, detail, qty, rate, amount, this_period, stored)")
    .eq("id", invoiceId)
    .eq("company_id", companyId)
    .maybeSingle();
  const inv = data as unknown as InvRow | null;
  if (!inv || inv.status === "draft" || inv.status === "void") return { ok: true, skipped: "not sendable" };
  if (inv.qbo_id) return { ok: true, skipped: "already in QuickBooks" };
  try {
    if (!inv.customer) throw new QboError("The invoice has no customer.");
    const cust = await ensureCustomer(db, link, { ...inv.customer, ...(inv.property ?? {}) });
    const item = await ensureItem(db, link);
    const taxed = Number(inv.tax) > 0;
    const sales = (amount: number, description: string, qty?: number | null, rate?: number | null) => ({
      DetailType: "SalesItemLineDetail",
      Amount: r2(amount),
      Description: description.slice(0, 4000),
      SalesItemLineDetail: { ItemRef: { value: item }, ...(qty && rate ? { Qty: qty, UnitPrice: rate } : {}), TaxCodeRef: { value: taxed ? "TAX" : "NON" } },
    });
    let lines: ReturnType<typeof sales>[];
    if (inv.kind === "aia") {
      // What changed this period: work done and stored (line 4) and retainage (line 5); the difference is due.
      const a = (inv.aia ?? {}) as { completed_to_date?: number; prev_completed?: number; ret_total?: number; prev_ret?: number };
      const due = Number(inv.total);
      const retChange = r2(Number(a.ret_total ?? 0) - Number(a.prev_ret ?? 0));
      const thisPeriod = r2(due + retChange);
      lines = [sales(thisPeriod, `Application #${inv.app_no ?? 1}: work completed and materials stored this period`)];
      if (Math.abs(retChange) >= 0.01) lines.push(sales(-retChange, retChange > 0 ? "Retainage withheld this period" : "Retainage released"));
      lines = lines.map((l) => ({ ...l, SalesItemLineDetail: { ...l.SalesItemLineDetail, TaxCodeRef: { value: "NON" } } }));
    } else {
      lines = [...inv.lines].sort((a, b) => a.sort - b.sort).filter((l) => Number(l.amount) !== 0).map((l) => sales(Number(l.amount), [l.name, l.detail].filter(Boolean).join(" · "), l.qty !== null ? Number(l.qty) : null, l.rate !== null ? Number(l.rate) : null));
    }
    const body = {
      CustomerRef: { value: cust },
      DocNumber: String(inv.number).slice(0, 21),
      TxnDate: inv.issue_date,
      ...(inv.due_date ? { DueDate: inv.due_date } : {}),
      Line: lines,
      ...(taxed && inv.kind !== "aia" ? { TxnTaxDetail: { TotalTax: r2(Number(inv.tax)) } } : {}),
      ...(inv.customer.email ? { BillEmail: { Address: inv.customer.email } } : {}),
      ...(inv.memo ? { CustomerMemo: { value: inv.memo.slice(0, 1000) } } : {}),
      PrivateNote: `From AMBIT-OPS invoice #${inv.number}${inv.po ? `, PO ${inv.po}` : ""}`.slice(0, 4000),
    };
    const made = await qbo<{ Invoice: { Id: string; SyncToken: string; TotalAmt?: number } }>(db, link, "POST", "invoice", body);
    let payLink: string | null = null;
    try {
      const back = await qbo<{ Invoice: { InvoiceLink?: string } }>(db, link, "GET", `invoice/${made.Invoice.Id}`, undefined, { include: "invoiceLink" });
      payLink = back.Invoice?.InvoiceLink ?? null;
    } catch {
      payLink = null;
    }
    await mapSet(db, companyId, "invoice", inv.id, made.Invoice.Id, made.Invoice.SyncToken, `#${inv.number}`);
    await setInvoiceSync(db, inv.id, { qbo_id: made.Invoice.Id, qbo_sync: "synced", qbo_error: null, qbo_synced_at: new Date().toISOString(), qbo_pay_link: payLink });
    await log(db, companyId, "invoice", true, `Invoice #${inv.number} is in QuickBooks`);
    await db.from("ops_qbo_links").update({ last_sync_at: new Date().toISOString(), last_error: null }).eq("company_id", companyId);
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await setInvoiceSync(db, inv.id, { qbo_sync: "error", qbo_error: msg.slice(0, 500) });
    await log(db, companyId, "invoice", false, `Invoice #${inv.number}: ${msg}`);
    await db.from("ops_qbo_links").update({ last_error: msg.slice(0, 500), last_error_at: new Date().toISOString() }).eq("company_id", companyId);
    return { ok: false, error: msg };
  }
}

/** Voids the QuickBooks copy of an invoice voided in AMBIT-OPS. */
export async function voidInQbo(db: SupabaseClient, companyId: string, invoiceId: string): Promise<{ ok: boolean; error?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: true };
  const m = await mapGet(db, companyId, "invoice", invoiceId);
  if (!m) return { ok: true };
  try {
    const cur = await qbo<{ Invoice: { Id: string; SyncToken: string } }>(db, link, "GET", `invoice/${m.qbo_id}`);
    await qbo(db, link, "POST", "invoice", { Id: cur.Invoice.Id, SyncToken: cur.Invoice.SyncToken }, { operation: "void" });
    await log(db, companyId, "invoice", true, `Voided invoice ${m.qbo_id} in QuickBooks`);
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await log(db, companyId, "invoice", false, `Voiding in QuickBooks: ${msg}`);
    return { ok: false, error: msg };
  }
}

/** Records an AMBIT-OPS payment against its invoice in QuickBooks. */
export async function pushPayment(db: SupabaseClient, companyId: string, paymentId: string): Promise<{ ok: boolean; error?: string; skipped?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: true, skipped: "not connected" };
  if (!qboSettingsOf(link.settings).payments_out) return { ok: true, skipped: "payments off" };
  const { data: p } = await db.from("ops_payments").select("id, invoice_id, amount, method, reference, received_on, note, source, qbo_id").eq("id", paymentId).eq("company_id", companyId).maybeSingle();
  if (!p || p.source !== "ops" || p.qbo_id) return { ok: true, skipped: "nothing to send" };
  let { data: inv } = await db.from("ops_invoices").select("id, number, qbo_id, qbo_sync, customer_id").eq("id", p.invoice_id).maybeSingle();
  if (inv && !inv.qbo_id && inv.qbo_sync === "off") {
    // Its invoice was left out of QuickBooks (sent before QuickBooks was connected): so is the payment.
    await db.from("ops_payments").update({ qbo_sync: "off" }).eq("id", p.id);
    return { ok: true, skipped: "invoice not in QuickBooks" };
  }
  if (inv && !inv.qbo_id) {
    await pushInvoice(db, companyId, inv.id);
    ({ data: inv } = await db.from("ops_invoices").select("id, number, qbo_id, qbo_sync, customer_id").eq("id", p.invoice_id).maybeSingle());
  }
  if (!inv?.qbo_id) {
    await db.from("ops_payments").update({ qbo_sync: "error", qbo_error: "The invoice isn't in QuickBooks yet." }).eq("id", p.id);
    return { ok: false, error: "The invoice isn't in QuickBooks yet." };
  }
  try {
    const cust = await mapGet(db, companyId, "customer", inv.customer_id);
    if (!cust) throw new QboError("The customer isn't in QuickBooks yet.");
    const made = await qbo<{ Payment: { Id: string; SyncToken: string } }>(db, link, "POST", "payment", {
      CustomerRef: { value: cust.qbo_id },
      TotalAmt: r2(Number(p.amount)),
      TxnDate: p.received_on,
      ...(p.reference ? { PaymentRefNum: String(p.reference).slice(0, 21) } : {}),
      PrivateNote: `From AMBIT-OPS (${p.method})${p.note ? `: ${p.note}` : ""}`.slice(0, 4000),
      Line: [{ Amount: r2(Number(p.amount)), LinkedTxn: [{ TxnId: inv.qbo_id, TxnType: "Invoice" }] }],
    });
    await db.from("ops_payments").update({ qbo_id: made.Payment.Id, qbo_sync: "synced", qbo_error: null }).eq("id", p.id);
    await mapSet(db, companyId, "payment", p.id, made.Payment.Id, made.Payment.SyncToken, `#${inv.number}`);
    await log(db, companyId, "payment", true, `Payment of $${Number(p.amount).toFixed(2)} on invoice #${inv.number} is in QuickBooks`);
    return { ok: true };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("ops_payments").update({ qbo_sync: "error", qbo_error: msg.slice(0, 500) }).eq("id", p.id);
    await log(db, companyId, "payment", false, `Payment on invoice #${inv.number}: ${msg}`);
    return { ok: false, error: msg };
  }
}

/** Removes the QuickBooks copy of a payment removed in AMBIT-OPS. */
export async function deletePaymentInQbo(db: SupabaseClient, companyId: string, paymentId: string, qboId: string | null): Promise<void> {
  if (!qboId) return;
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return;
  try {
    const cur = await qbo<{ Payment: { Id: string; SyncToken: string } }>(db, link, "GET", `payment/${qboId}`);
    await qbo(db, link, "POST", "payment", { Id: cur.Payment.Id, SyncToken: cur.Payment.SyncToken }, { operation: "delete" });
    await db.from("ops_qbo_map").delete().eq("company_id", companyId).eq("kind", "payment").eq("local_id", paymentId);
    await log(db, companyId, "payment", true, `Removed payment ${qboId} from QuickBooks`);
  } catch (e) {
    await log(db, companyId, "payment", false, `Removing payment ${qboId} from QuickBooks: ${e instanceof Error ? e.message : String(e)}`);
  }
}

// ------------------------------------------------------------------ payments coming back

export type QPayment = { Id: string; status?: string; TxnDate?: string; TotalAmt?: number; PaymentRefNum?: string; PaymentMethodRef?: { name?: string }; Line?: { Amount?: number; LinkedTxn?: { TxnId: string; TxnType: string }[] }[] };
const methodOf = (name?: string) => (!name ? "other" : /check/i.test(name) ? "check" : /cash/i.test(name) ? "cash" : /card|visa|master|amex|discover/i.test(name) ? "card" : /ach|bank|transfer|eft/i.test(name) ? "ach" : "other");

/** QuickBooks payments (new, changed or deleted) applied to the invoices they pay here. */
export async function applyPayments(db: SupabaseClient, companyId: string, pays: QPayment[]): Promise<{ added: number; changed: number; removed: number }> {
  const out = { added: 0, changed: 0, removed: 0 };
  const today = new Date().toISOString().slice(0, 10);
  {
    for (const p of pays) {
      if (p.status === "Deleted") {
        const { data: gone } = await db.from("ops_payments").delete().eq("company_id", companyId).eq("qbo_id", p.Id).eq("source", "quickbooks").select("id");
        out.removed += gone?.length ?? 0;
        await db.from("ops_payments").update({ qbo_sync: "error", qbo_error: "Deleted in QuickBooks" }).eq("company_id", companyId).eq("qbo_id", p.Id).eq("source", "ops");
        continue;
      }
      for (const l of p.Line ?? []) {
        for (const t of (l.LinkedTxn ?? []).filter((x) => x.TxnType === "Invoice")) {
          const { data: m } = await db.from("ops_qbo_map").select("local_id").eq("company_id", companyId).eq("kind", "invoice").eq("qbo_id", t.TxnId).maybeSingle<{ local_id: string }>();
          if (!m) continue;
          const { data: inv } = await db.from("ops_invoices").select("id, customer_id, status").eq("id", m.local_id).maybeSingle();
          if (!inv || inv.status === "void" || inv.status === "draft") continue;
          const amount = r2(Number(l.Amount ?? 0));
          const { data: have } = await db.from("ops_payments").select("id, amount, received_on, source").eq("invoice_id", inv.id).eq("qbo_id", p.Id).maybeSingle();
          if (have) {
            if (have.source === "quickbooks" && (Number(have.amount) !== amount || have.received_on !== p.TxnDate)) {
              if (amount > 0) await db.from("ops_payments").update({ amount, received_on: p.TxnDate ?? have.received_on }).eq("id", have.id);
              else await db.from("ops_payments").delete().eq("id", have.id);
              out.changed++;
            }
            continue;
          }
          if (amount <= 0) continue;
          await db.from("ops_payments").insert({
            company_id: companyId, invoice_id: inv.id, customer_id: inv.customer_id, amount, method: methodOf(p.PaymentMethodRef?.name),
            reference: p.PaymentRefNum ?? null, received_on: p.TxnDate ?? today, source: "quickbooks", qbo_id: p.Id, qbo_sync: "synced",
            note: "Received in QuickBooks", created_by_name: "QuickBooks",
          });
          out.added++;
        }
      }
    }
  }
  return out;
}

/** Payments made, changed or deleted in QuickBooks since the last check (the full sync is in qbo-sync.ts). */
export async function pullPayments(db: SupabaseClient, companyId: string): Promise<{ ok: boolean; added: number; changed: number; removed: number; error?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady() || !qboSettingsOf(link.settings).payments_in) return { ok: true, added: 0, changed: 0, removed: 0 };
  const started = new Date();
  const since = new Date(Math.max(Date.parse(link.cdc_since ?? link.connected_at), Date.now() - 29 * 86400000) - 5 * 60000).toISOString();
  try {
    const j = await qbo<{ CDCResponse?: { QueryResponse?: { Payment?: QPayment[] }[] }[] }>(db, link, "GET", "cdc", undefined, { entities: "Payment", changedSince: since });
    const pays = (j.CDCResponse?.[0]?.QueryResponse ?? []).flatMap((r) => r.Payment ?? []);
    const out = { ok: true, ...(await applyPayments(db, companyId, pays)) };
    await db.from("ops_qbo_links").update({ cdc_since: started.toISOString(), last_sync_at: started.toISOString(), last_error: null }).eq("company_id", companyId);
    if (out.added || out.changed || out.removed) await log(db, companyId, "payments_in", true, `From QuickBooks: ${out.added} new payment${out.added === 1 ? "" : "s"}${out.changed ? `, ${out.changed} changed` : ""}${out.removed ? `, ${out.removed} removed` : ""}`);
    return out;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.from("ops_qbo_links").update({ last_error: msg.slice(0, 500), last_error_at: new Date().toISOString() }).eq("company_id", companyId);
    await log(db, companyId, "payments_in", false, `Checking QuickBooks for payments: ${msg}`);
    return { ok: false, added: 0, changed: 0, removed: 0, error: msg };
  }
}

/** Sends whatever is waiting (invoices sent while QuickBooks was down, payments that failed). The full sync both ways
 * (customers, products and services, invoices, payments) is syncAll in qbo-sync.ts. */
export async function pushWaiting(db: SupabaseClient, companyId: string) {
  const { data: inv } = await db.from("ops_invoices").select("id").eq("company_id", companyId).in("status", ["sent", "partial", "paid"]).is("qbo_id", null).in("qbo_sync", ["pending", "error"]).limit(25);
  for (const i of inv ?? []) await pushInvoice(db, companyId, i.id as string);
  const { data: pays } = await db.from("ops_payments").select("id").eq("company_id", companyId).eq("source", "ops").is("qbo_id", null).in("qbo_sync", ["pending", "error"]).limit(25);
  for (const p of pays ?? []) await pushPayment(db, companyId, p.id as string);
}

/** Where AMBIT-OPS sales land in QuickBooks: the income account on the "Insulation Services" item. */
export async function setIncomeAccount(db: SupabaseClient, companyId: string, accountId: string): Promise<{ ok: boolean; error?: string }> {
  const link = await getLink(db, companyId);
  if (!linked(link) || !qboReady()) return { ok: false, error: "QuickBooks isn't connected." };
  try {
    const list = await incomeAccounts(db, link);
    const acct = list.find((a) => a.Id === accountId);
    if (!acct) return { ok: false, error: "That account isn't in your QuickBooks any more." };
    await db.from("ops_qbo_links").update({ income_account: acct.Id, income_account_name: acct.Name }).eq("company_id", companyId);
    const have = await mapGet(db, companyId, "item", "default");
    if (have) {
      const cur = await qbo<{ Item: { Id: string; SyncToken: string } }>(db, link, "GET", `item/${have.qbo_id}`);
      const up = await qbo<{ Item: { Id: string; SyncToken: string; Name: string } }>(db, link, "POST", "item", { Id: cur.Item.Id, SyncToken: cur.Item.SyncToken, sparse: true, IncomeAccountRef: { value: acct.Id } });
      await mapSet(db, companyId, "item", "default", up.Item.Id, up.Item.SyncToken, up.Item.Name);
    }
    await log(db, companyId, "settings", true, `Sales now go to the income account "${acct.Name}"`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
