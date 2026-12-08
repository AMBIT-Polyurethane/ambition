"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { QBO_KEYS, getLink, linked, log, qboSettingsOf, revoke, setIncomeAccount } from "@/lib/ops/qbo";
import { importCustomers, importInvoices, importItems, pushCustomers, pushItems, syncAll } from "@/lib/ops/qbo-sync";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

// Settings › Invoices & QuickBooks: terms and the payment note for new invoices, and the QuickBooks connection.

const back = (k: "msg" | "err", text: string): never => redirect(`/ops/settings/invoices?${k}=${encodeURIComponent(text)}`);
const LABEL: Record<string, string> = { customers_out: "customers to QuickBooks", customers_in: "customers from QuickBooks", invoices: "invoices to QuickBooks", invoices_in: "invoices from QuickBooks", payments_out: "payments to QuickBooks", payments_in: "payments from QuickBooks", items_out: "products and services to QuickBooks", items_in: "products and services from QuickBooks" };

export async function saveInvoiceDefaults(fd: FormData) {
  const { supabase } = await requireOps(opsCan.billing);
  const days = Math.max(0, Math.min(120, Math.round(Number(fd.get("terms") ?? 0) || 0)));
  const note = String(fd.get("note") ?? "").slice(0, 1500);
  const { error } = await supabase.rpc("ops_save_invoice_settings", { p_terms: days, p_note: note });
  if (error) back("err", /does not exist|schema cache/.test(error.message) ? "Run database update 0141 first." : error.message);
  revalidatePath("/ops/settings/invoices");
  back("msg", "Saved. New invoices use these.");
}

export async function saveQboSettings(fd: FormData) {
  const { ws, profile } = await requireOps(opsCan.billing);
  if (!serviceReady()) back("err", "The server key isn't set up.");
  const db = serviceClient();
  const link = await getLink(db, ws.company.id);
  if (!linked(link)) back("err", "QuickBooks isn't connected.");
  // Each item, each way, its own box (Settings > Invoices & QuickBooks).
  const settings = Object.fromEntries(QBO_KEYS.map((k) => [k, fd.get(k) === "on"]));
  const before = qboSettingsOf(link!.settings);
  const raw = (link!.settings && typeof link!.settings === "object" ? link!.settings : {}) as Record<string, unknown>;
  const { error } = await db.from("ops_qbo_links").update({ settings: { ...raw, ...settings } }).eq("company_id", ws.company.id);
  if (error) back("err", error.message);
  const changed = QBO_KEYS.filter((k) => before[k] !== settings[k]);
  if (changed.length) await log(db, ws.company.id, "settings", true, `${profile.full_name || profile.email} changed what syncs with QuickBooks (${changed.map((k) => `${LABEL[k]} ${settings[k] ? "on" : "off"}`).join(", ")})`);
  const acct = String(fd.get("income_account") ?? "");
  if (acct && acct !== link!.income_account) {
    const r = await setIncomeAccount(db, ws.company.id, acct);
    if (!r.ok) back("err", r.error ?? "The income account didn't change.");
  }
  revalidatePath("/ops/settings/invoices");
  back("msg", "Saved.");
}

export async function syncQboNow() {
  const { ws } = await requireOps(opsCan.billing);
  if (!serviceReady()) back("err", "The server key isn't set up.");
  const db = serviceClient();
  if (!linked(await getLink(db, ws.company.id))) back("err", "QuickBooks isn't connected.");
  const r = await syncAll(db, ws.company.id);
  revalidatePath("/ops/settings/invoices");
  revalidatePath("/ops/invoices");
  revalidatePath("/ops/customers");
  if (!r.ok) back("err", `QuickBooks: ${r.error ?? "that didn't work"}`);
  const c = r.counts;
  const n = (k: string) => c[k] ?? 0;
  const parts = [
    r.added && `${r.added} payment${r.added === 1 ? "" : "s"} came in`, r.changed && `${r.changed} payment${r.changed === 1 ? "" : "s"} changed`, r.removed && `${r.removed} payment${r.removed === 1 ? "" : "s"} removed`,
    n("customers_sent") && `${n("customers_sent")} customer${n("customers_sent") === 1 ? "" : "s"} sent`, n("customers_added") && `${n("customers_added")} new customer${n("customers_added") === 1 ? "" : "s"} came in`, n("customers_changed") && `${n("customers_changed")} customer${n("customers_changed") === 1 ? "" : "s"} updated`,
    n("items_sent") && `${n("items_sent")} item${n("items_sent") === 1 ? "" : "s"} sent`, n("items_added") && `${n("items_added")} new item${n("items_added") === 1 ? "" : "s"} came in`,
    n("invoices_added") && `${n("invoices_added")} invoice${n("invoices_added") === 1 ? "" : "s"} came in`, n("invoices_changed") && `${n("invoices_changed")} invoice${n("invoices_changed") === 1 ? "" : "s"} updated`,
  ].filter(Boolean);
  back("msg", parts.length ? `Synced: ${parts.join(", ")}.` : "Synced. Everything matches.");
}

export async function disconnectQbo() {
  const { ws, profile } = await requireOps(opsCan.billing);
  if (!serviceReady()) back("err", "The server key isn't set up.");
  const db = serviceClient();
  const link = await getLink(db, ws.company.id);
  if (!link) back("msg", "QuickBooks isn't connected.");
  await revoke(link!.refresh_enc);
  const { error } = await db
    .from("ops_qbo_links")
    .update({ access_enc: null, refresh_enc: null, access_expires_at: null, refresh_expires_at: null, last_error: null, last_error_at: null })
    .eq("company_id", ws.company.id);
  if (error) back("err", error.message);
  await log(db, ws.company.id, "disconnect", true, `${profile.full_name || profile.email} disconnected QuickBooks`);
  revalidatePath("/ops/settings/invoices");
  back("msg", "QuickBooks is disconnected. Nothing in QuickBooks was changed.");
}

/** Invoices sent before QuickBooks was connected (left out on purpose): send them, and their payments, now. */
export async function sendEarlierToQbo() {
  const { ws, profile } = await requireOps(opsCan.billing);
  if (!serviceReady()) back("err", "The server key isn't set up.");
  const db = serviceClient();
  if (!linked(await getLink(db, ws.company.id))) back("err", "QuickBooks isn't connected.");
  const { data } = await db.from("ops_invoices").update({ qbo_sync: "pending" }).eq("company_id", ws.company.id).is("qbo_id", null).eq("qbo_sync", "off").in("status", ["sent", "partial", "paid"]).select("id");
  const ids = (data ?? []).map((r) => r.id as string);
  if (ids.length) await db.from("ops_payments").update({ qbo_sync: "pending" }).in("invoice_id", ids).eq("source", "ops").eq("qbo_sync", "off");
  await log(db, ws.company.id, "settings", true, `${profile.full_name || profile.email} sent ${ids.length} earlier invoice${ids.length === 1 ? "" : "s"} to QuickBooks`);
  // syncAll sends up to 25 a run; the hourly check sends the rest.
  const r = await syncAll(db, ws.company.id);
  revalidatePath("/ops/settings/invoices");
  revalidatePath("/ops/invoices");
  back(r.ok ? "msg" : "err", r.ok ? `Sending ${ids.length} invoice${ids.length === 1 ? "" : "s"} to QuickBooks.${ids.length > 25 ? " The rest go within the hour." : ""}` : `QuickBooks: ${r.error ?? "that didn't work"}`);
}

/** The one-time "bring everything over" buttons (each also turns its box on, so changes keep flowing after). */
async function once(key: "customers_in" | "customers_out" | "items_in" | "items_out" | "invoices_in") {
  const { ws, profile } = await requireOps(opsCan.billing);
  if (!serviceReady()) back("err", "The server key isn't set up.");
  const db = serviceClient();
  const link = await getLink(db, ws.company.id);
  if (!linked(link)) back("err", "QuickBooks isn't connected.");
  const raw = (link!.settings && typeof link!.settings === "object" ? link!.settings : {}) as Record<string, unknown>;
  if (raw[key] !== true) {
    await db.from("ops_qbo_links").update({ settings: { ...raw, ...qboSettingsOf(raw), [key]: true } }).eq("company_id", ws.company.id);
    await log(db, ws.company.id, "settings", true, `${profile.full_name || profile.email} turned on ${LABEL[key]}`);
  }
  return { db, companyId: ws.company.id };
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export async function importQboCustomers() {
  const { db, companyId } = await once("customers_in");
  const r = await importCustomers(db, companyId);
  revalidatePath("/ops/settings/invoices");
  revalidatePath("/ops/customers");
  if (!r.ok) back("err", `QuickBooks: ${r.error ?? "that didn't work"}`);
  back("msg", `${plural(r.total, "QuickBooks customer")}: ${r.added} added here, ${r.matched} matched to customers you already had. New and changed ones keep coming in.`);
}

export async function sendCustomersToQbo() {
  const { db, companyId } = await once("customers_out");
  const r = await pushCustomers(db, companyId, 150);
  revalidatePath("/ops/settings/invoices");
  if (!r.ok && !r.added && !r.changed) back("err", `QuickBooks: ${r.error ?? "that didn't work"}`);
  back(r.ok ? "msg" : "err", `${plural(r.added, "customer")} added to QuickBooks${r.changed ? `, ${r.changed} updated` : ""}.${r.left ? ` ${r.left} more go within the hour (or press it again).` : ""}${r.error ? ` One didn't: ${r.error}` : ""}`);
}

export async function importQboItems() {
  const { db, companyId } = await once("items_in");
  const r = await importItems(db, companyId);
  revalidatePath("/ops/settings/invoices");
  revalidatePath("/ops/cost-hub");
  if (!r.ok) back("err", `QuickBooks: ${r.error ?? "that didn't work"}`);
  back("msg", `${plural(r.total, "QuickBooks product")} and services: ${r.added} added to your Cost HUB (Air seal, mesh & poly, and Services), ${r.matched} matched to items you already had.`);
}

export async function sendItemsToQbo() {
  const { db, companyId } = await once("items_out");
  const r = await pushItems(db, companyId, 150);
  revalidatePath("/ops/settings/invoices");
  if (!r.ok && !r.added && !r.changed) back("err", `QuickBooks: ${r.error ?? "that didn't work"}`);
  back(r.ok ? "msg" : "err", `${plural(r.added, "Cost HUB item")} added to QuickBooks${r.changed ? `, ${r.changed} updated` : ""}.${r.left ? ` ${r.left} more go within the hour (or press it again).` : ""}${r.error ? ` One didn't: ${r.error}` : ""}`);
}

export async function importQboInvoices() {
  const { db, companyId } = await once("invoices_in");
  const r = await importInvoices(db, companyId, 150);
  revalidatePath("/ops/settings/invoices");
  revalidatePath("/ops/invoices");
  if (!r.ok) back("err", `QuickBooks: ${r.error ?? "that didn't work"}`);
  back("msg", `${plural(r.added, "open QuickBooks invoice")} brought in, with ${r.added === 1 ? "its" : "their"} payments.${r.total > r.added ? ` ${r.total - r.added} more: press it again.` : ""}`);
}
