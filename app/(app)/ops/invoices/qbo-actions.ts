"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { getLink, linked, log, qboSettingsOf, revoke, setIncomeAccount, syncAll } from "@/lib/ops/qbo";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

// Settings › Invoices & QuickBooks: terms and the payment note for new invoices, and the QuickBooks connection.

const back = (k: "msg" | "err", text: string): never => redirect(`/ops/settings/invoices?${k}=${encodeURIComponent(text)}`);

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
  const settings = { invoices: fd.get("invoices") === "on", payments_out: fd.get("payments_out") === "on", payments_in: fd.get("payments_in") === "on" };
  const before = qboSettingsOf(link!.settings);
  const { error } = await db.from("ops_qbo_links").update({ settings }).eq("company_id", ws.company.id);
  if (error) back("err", error.message);
  if (JSON.stringify(before) !== JSON.stringify(settings)) await log(db, ws.company.id, "settings", true, `${profile.full_name || profile.email} changed what goes to QuickBooks`);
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
  if (!r.ok) back("err", `QuickBooks: ${r.error ?? "that didn't work"}`);
  const parts = [r.added ? `${r.added} new payment${r.added === 1 ? "" : "s"} from QuickBooks` : null, r.changed ? `${r.changed} changed` : null, r.removed ? `${r.removed} removed` : null].filter(Boolean);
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
