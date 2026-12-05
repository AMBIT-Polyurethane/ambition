"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import {
  aiaLines,
  aiaRows,
  aiaSummary,
  addDaysIso,
  depositDraft,
  finalDraft,
  lastApp,
  nextAppNo,
  prevCertsOf,
  progressDraft,
  r2,
  rowsFromInput,
  todayIso,
  type InvLine,
  type LineKind,
} from "@/lib/ops/billing";
import { docFromFull, insertInvoice, lineRow, loadInvoice, loadJobBilling, newPublicToken } from "@/lib/ops/billing-server";
import { renderInvoicePdf } from "@/lib/ops/invoice-pdf";
import { docFileName } from "@/lib/ops/invoice-doc";
import { deletePaymentInQbo, pushInvoice, pushPayment, voidInQbo } from "@/lib/ops/qbo";
import { currentOrigin } from "@/lib/origin";
import { sendEmail, wrapEmail } from "@/lib/email";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { escapeHtml as h, firstName } from "@/lib/format";

// AMBIT-OPS invoices (0141): make one from a job (deposit, progress, the rest, an AIA pay application) or from
// scratch, change it while it's a draft, send it, take payments, void it. QuickBooks gets each one when it's sent.

type Res = { ok: boolean; error?: string; id?: string; message?: string; link?: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const num = (v: string | number | null | undefined) => {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  const t = v.replace(/[$,%\s]/g, "");
  if (!t) return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};
const isoDate = (v: string | null | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const who = (profile: { id: string; full_name: string | null; email: string }) => ({ id: profile.id, name: profile.full_name || profile.email });
const needs141 = (m: string) => (/ops_invoice|ops_job_billing|ops_payments/.test(m) && /does not exist|schema cache/.test(m) ? "Run database update 0141 first." : m);

/** QuickBooks work after the screen answers (the service key reads the QuickBooks tables). */
function later(fn: (db: ReturnType<typeof serviceClient>) => Promise<unknown>) {
  if (!serviceReady()) return;
  after(async () => {
    try {
      await fn(serviceClient());
    } catch (e) {
      console.error("AMBIT-OPS QuickBooks", e);
    }
  });
}

function touch(id?: string | null, jobId?: string | null) {
  revalidatePath("/ops/invoices");
  if (id) revalidatePath(`/ops/invoices/${id}`);
  if (jobId) revalidatePath(`/ops/jobs/${jobId}`);
}

// ------------------------------------------------------------------ from a job

export async function createJobInvoice(jobId: string, plan: { kind: "deposit" | "progress" | "final"; pct?: string; amount?: string; note?: string }): Promise<Res> {
  const { supabase, profile, ws } = await requireOps(opsCan.billing);
  if (!UUID.test(jobId)) return { ok: false, error: "Job not found." };
  const ctx = await loadJobBilling(supabase, ws, jobId);
  if (!ctx) return { ok: false, error: "Job not found." };
  if (ctx.billing.aia) return { ok: false, error: "This job bills with AIA pay applications. Turn that off on the job first, or make a pay application." };
  const pct = num(plan.pct ?? null);
  const amount = num(plan.amount ?? null);
  let draft;
  if (plan.kind === "deposit" || plan.kind === "progress") {
    if ((pct === null || pct <= 0 || pct > 100) && (amount === null || amount <= 0)) return { ok: false, error: "Type a percent or a dollar amount." };
    if (amount !== null && amount > ctx.contract.subtotal + 0.005) return { ok: false, error: "That's more than the whole job." };
    draft = plan.kind === "deposit"
      ? depositDraft(ctx.contract, { pct, amount: pct === null ? amount : null, jobTitle: ctx.job.title })
      : progressDraft(ctx.contract, { pct, amount: pct === null ? amount : null, jobTitle: ctx.job.title, note: plan.note?.trim().slice(0, 300) || null });
  } else {
    draft = finalDraft(ctx.contract, ctx.invoices);
    if (draft.total <= 0) return { ok: false, error: "Everything on this job is billed already." };
  }
  const res = await insertInvoice(supabase, ws, who(profile), { job: ctx.job, customer_id: ctx.job.customer_id, property_id: ctx.job.property_id, draft, po: ctx.billing.po });
  if (!res.ok) return { ok: false, error: needs141(res.error) };
  touch(res.id, jobId);
  return { ok: true, id: res.id };
}

type AppInput = { period_to: string; retainage_pct: string; rows: Record<string, { pct?: string; amount?: string; stored?: string }> };

export async function createPayApp(jobId: string, input: AppInput): Promise<Res> {
  const { supabase, profile, ws } = await requireOps(opsCan.billing);
  if (!UUID.test(jobId)) return { ok: false, error: "Job not found." };
  const ctx = await loadJobBilling(supabase, ws, jobId);
  if (!ctx) return { ok: false, error: "Job not found." };
  if (!ctx.billing.aia) return { ok: false, error: "Turn on AIA billing for this job first." };
  if (ctx.invoices.some((i) => i.kind === "aia" && i.status === "draft")) return { ok: false, error: "This job has a pay application that isn't sent yet. Finish or delete that one first." };
  if (ctx.invoices.some((i) => ["deposit", "progress", "final"].includes(i.kind) && i.status !== "void")) return { ok: false, error: "This job already has regular invoices. Void them first, or keep billing it with regular invoices." };
  const ret = num(input.retainage_pct) ?? ctx.billing.retainage_pct;
  if (ret < 0 || ret > 50) return { ok: false, error: "Retainage is a percent from 0 to 50." };
  const rows = rowsFromInput(aiaRows(ctx.contract, ctx.invoices), input.rows ?? {});
  const prev = lastApp(ctx.invoices);
  const sum = aiaSummary(rows, ret, prevCertsOf(ctx.invoices), 0, prev);
  if (sum.due < 0) return { ok: false, error: "This application would owe the customer money. Check the percents." };
  if (sum.due < 0.01) return { ok: false, error: "Nothing new to bill: type how far along each line is now (or set retainage to 0 to bill what was held)." };
  const appNo = nextAppNo(ctx.invoices);
  const lines = aiaLines(rows);
  const res = await insertInvoice(supabase, ws, who(profile), {
    job: ctx.job,
    customer_id: ctx.job.customer_id,
    property_id: ctx.job.property_id,
    draft: { kind: "aia", title: `Pay application #${appNo}`, lines, subtotal: sum.due, tax: 0, total: sum.due, tax_rate: null, tax_note: null },
    po: ctx.billing.po,
    app_no: appNo,
    period_to: isoDate(input.period_to) ?? todayIso(),
    retainage_pct: ret,
    aia: sum,
  });
  if (!res.ok) return { ok: false, error: needs141(res.error) };
  // An application's lines carry their own amounts (this period plus stored); the invoice total is what's due.
  touch(res.id, jobId);
  return { ok: true, id: res.id };
}

/** Changes a draft pay application: the percents, stored materials, period and retainage. */
export async function savePayApp(id: string, input: AppInput): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.billing);
  const f = UUID.test(id) ? await loadInvoice(supabase, id) : null;
  if (!f || f.invoice.kind !== "aia" || !f.invoice.job_id) return { ok: false, error: "Pay application not found." };
  if (f.invoice.status !== "draft") return { ok: false, error: "It's sent already. Void it and make a new one to change it." };
  const ctx = await loadJobBilling(supabase, ws, f.invoice.job_id);
  if (!ctx) return { ok: false, error: "Job not found." };
  const prior = ctx.invoices.filter((i) => i.id !== id);
  const ret = num(input.retainage_pct) ?? f.invoice.retainage_pct ?? ctx.billing.retainage_pct;
  if (ret < 0 || ret > 50) return { ok: false, error: "Retainage is a percent from 0 to 50." };
  const base = aiaRows(ctx.contract, prior).map((r) => {
    const mine = f.lines.find((l) => (l.sov_key ?? l.job_line_id) === r.key);
    return mine ? { ...r, this_period: Number(mine.this_period ?? 0), stored: Number(mine.stored ?? 0) } : r;
  });
  const rows = rowsFromInput(base, input.rows ?? {});
  const sum = aiaSummary(rows, ret, prevCertsOf(prior), 0, lastApp(prior));
  if (sum.due < 0) return { ok: false, error: "This application would owe the customer money. Check the percents." };
  const { error: de } = await supabase.from("ops_invoice_lines").delete().eq("invoice_id", id);
  if (de) return { ok: false, error: de.message };
  const { error: le } = await supabase.from("ops_invoice_lines").insert(aiaLines(rows).map((l, i) => lineRow(ws.company.id, id, l, i)));
  if (le) return { ok: false, error: le.message };
  const { error } = await supabase
    .from("ops_invoices")
    .update({ subtotal: sum.due, total: sum.due, tax: 0, aia: sum, retainage_pct: ret, period_to: isoDate(input.period_to) ?? f.invoice.period_to })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  touch(id, f.invoice.job_id);
  return { ok: true, id, message: "Saved." };
}

export type BillingInput = { aia: boolean; retainage_pct: string; project_name: string; project_no: string; owner_name: string; owner_address: string; architect: string; contract_for: string; contract_date: string; po: string };

export async function saveJobBilling(jobId: string, b: BillingInput): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.billing);
  if (!UUID.test(jobId)) return { ok: false, error: "Job not found." };
  const ret = num(b.retainage_pct) ?? 0;
  if (ret < 0 || ret > 50) return { ok: false, error: "Retainage is a percent from 0 to 50." };
  const t = (v: string, max = 200) => v.trim().slice(0, max) || null;
  const { data: inv } = await supabase.from("ops_invoices").select("kind, status").eq("job_id", jobId).neq("status", "void");
  const live = (inv ?? []) as { kind: string; status: string }[];
  if (!b.aia && live.some((i) => i.kind === "aia")) return { ok: false, error: "This job has pay applications, so it stays on AIA billing." };
  if (b.aia && live.some((i) => ["deposit", "progress", "final"].includes(i.kind))) return { ok: false, error: "This job already has regular invoices. Void them first, or keep regular invoices." };
  const { error } = await supabase.from("ops_job_billing").upsert(
    {
      job_id: jobId,
      company_id: ws.company.id,
      aia: !!b.aia,
      retainage_pct: ret,
      project_name: t(b.project_name),
      project_no: t(b.project_no, 60),
      owner_name: t(b.owner_name),
      owner_address: t(b.owner_address, 300),
      architect: t(b.architect),
      contract_for: t(b.contract_for),
      contract_date: isoDate(b.contract_date),
      po: t(b.po, 60),
    },
    { onConflict: "job_id" },
  );
  if (error) return { ok: false, error: needs141(error.message) };
  touch(null, jobId);
  return { ok: true, message: "Saved." };
}

// ------------------------------------------------------------------ from scratch

export async function createBlankInvoice(customerId: string, jobId?: string | null): Promise<Res> {
  const { supabase, profile, ws } = await requireOps(opsCan.billing);
  if (!UUID.test(customerId)) return { ok: false, error: "Pick the customer." };
  let job = null;
  let propertyId: string | null = null;
  if (jobId && UUID.test(jobId)) {
    const ctx = await loadJobBilling(supabase, ws, jobId);
    if (ctx) {
      job = ctx.job;
      propertyId = ctx.job.property_id;
    }
  }
  if (!propertyId) {
    const { data: p } = await supabase.from("ops_properties").select("id").eq("customer_id", customerId).order("created_at").limit(1).maybeSingle();
    propertyId = (p?.id as string | undefined) ?? null;
  }
  const res = await insertInvoice(supabase, ws, who(profile), {
    job,
    customer_id: customerId,
    property_id: propertyId,
    draft: { kind: "standard", title: "Invoice", lines: [{ kind: "item", job_line_id: null, sov_key: null, name: "", detail: null, qty: 1, unit: null, rate: 0, amount: 0 }], subtotal: 0, tax: 0, total: 0, tax_rate: ws.settings.tax_rate, tax_note: null },
  });
  if (!res.ok) return { ok: false, error: needs141(res.error) };
  touch(res.id, job?.id);
  return { ok: true, id: res.id };
}

export type DraftBody = {
  title: string;
  issue_date: string;
  terms_days: string;
  po: string;
  memo: string;
  tax: string;
  lines: { kind: LineKind; job_line_id: string | null; sov_key: string | null; name: string; detail: string; qty: string; unit: string; rate: string; amount: string }[];
};

export async function saveDraft(id: string, b: DraftBody): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.billing);
  const f = UUID.test(id) ? await loadInvoice(supabase, id) : null;
  if (!f) return { ok: false, error: "Invoice not found." };
  if (f.invoice.status !== "draft") return { ok: false, error: "It's sent already. Void it and make a new one to change it." };
  if (f.invoice.kind === "aia") return { ok: false, error: "Change a pay application with its percents." };
  const lines: InvLine[] = [];
  for (const l of b.lines) {
    const name = l.name.trim();
    const qty = num(l.qty);
    const rate = num(l.rate);
    const typed = num(l.amount);
    if (!name && !typed && !(qty && rate)) continue;
    const amount = qty !== null && rate !== null && l.kind === "item" && !l.amount.trim() ? r2(qty * rate) : r2(typed ?? (qty !== null && rate !== null ? qty * rate : 0));
    lines.push({ kind: l.kind, job_line_id: l.job_line_id, sov_key: l.sov_key, name: name || "Item", detail: l.detail.trim() || null, qty: qty !== null && rate !== null ? qty : null, unit: l.unit.trim() || null, rate: qty !== null && rate !== null ? rate : null, amount });
  }
  if (!lines.length) return { ok: false, error: "Add at least one line." };
  const subtotal = r2(lines.reduce((s, l) => s + l.amount, 0));
  const tax = r2(Math.max(0, num(b.tax) ?? 0));
  const total = r2(subtotal + tax);
  if (total < 0) return { ok: false, error: "The total can't be below zero." };
  const issue = isoDate(b.issue_date) ?? f.invoice.issue_date;
  const terms = Math.max(0, Math.min(120, Math.round(num(b.terms_days) ?? 0)));
  const { error: de } = await supabase.from("ops_invoice_lines").delete().eq("invoice_id", id);
  if (de) return { ok: false, error: de.message };
  const { error: le } = await supabase.from("ops_invoice_lines").insert(lines.map((l, i) => lineRow(ws.company.id, id, l, i)));
  if (le) return { ok: false, error: le.message };
  const { error } = await supabase
    .from("ops_invoices")
    .update({ title: b.title.trim().slice(0, 160) || "Invoice", issue_date: issue, terms_days: terms, due_date: addDaysIso(issue, terms), po: b.po.trim().slice(0, 60) || null, memo: b.memo.trim().slice(0, 1500) || null, subtotal, tax, total })
    .eq("id", id);
  if (error) return { ok: false, error: error.message };
  touch(id, f.invoice.job_id);
  return { ok: true, id, message: "Saved." };
}

export async function deleteDraft(id: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.billing);
  const f = UUID.test(id) ? await loadInvoice(supabase, id) : null;
  if (!f) return { ok: false, error: "Invoice not found." };
  if (f.invoice.status !== "draft") return { ok: false, error: "Only a draft can be deleted. Void a sent invoice instead." };
  const { error } = await supabase.from("ops_invoices").delete().eq("id", id);
  if (error) return { ok: false, error: error.message };
  touch(null, f.invoice.job_id);
  return { ok: true, message: `Invoice #${f.invoice.number} deleted.` };
}

// ------------------------------------------------------------------ send, pay, void

export async function sendInvoice(id: string, opts: { email: boolean; to?: string | null; message?: string | null }): Promise<Res & { emailed?: string | null; note?: string | null }> {
  const { supabase, profile, ws } = await requireOps(opsCan.billing);
  const f = UUID.test(id) ? await loadInvoice(supabase, id) : null;
  if (!f) return { ok: false, error: "Invoice not found." };
  if (f.invoice.status === "void") return { ok: false, error: "This invoice is void." };
  if (!f.lines.length) return { ok: false, error: "Add the lines first." };
  if (f.invoice.total <= 0) return { ok: false, error: f.invoice.kind === "aia" ? "Nothing is due on this application. Change the percents first." : "The total is $0. Add the amounts first." };
  const token = f.invoice.public_token ?? newPublicToken();
  const first = f.invoice.status === "draft";
  if (first || !f.invoice.public_token) {
    const { error } = await supabase
      .from("ops_invoices")
      .update({ public_token: token, ...(first ? { status: "sent", sent_at: new Date().toISOString(), qbo_sync: "pending" } : {}) })
      .eq("id", id);
    if (error) return { ok: false, error: error.message };
  }
  const link = `${await currentOrigin()}/i/${token}`;
  if (first) later((db) => pushInvoice(db, ws.company.id, id));
  touch(id, f.invoice.job_id);
  if (!opts.email) return { ok: true, link, emailed: null, message: first ? `Invoice #${f.invoice.number} is marked sent.` : undefined };

  const to = (opts.to || f.customer?.email || "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { ok: true, link, emailed: null, note: "No email address for this customer. Copy the link and text or email it yourself." };
  const brand = ws.brand;
  const hi = firstName(f.customer?.name ?? null, to);
  const msg = (opts.message ?? "").trim().slice(0, 1500);
  const money = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });
  const what = f.invoice.kind === "aia" ? `pay application #${f.invoice.app_no} (invoice #${f.invoice.number})` : `invoice #${f.invoice.number}`;
  const due = f.invoice.due_date && f.invoice.due_date !== f.invoice.issue_date ? ` It's due ${new Date(`${f.invoice.due_date}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric" })}.` : "";
  const html = wrapEmail(
    brand,
    `<div style="font-size:20px;font-weight:800;margin-bottom:10px;">Hi ${h(hi)},</div>
<p style="font-size:15px;line-height:1.5;margin:0 0 12px;">${h(msg || `Here's ${what} from ${brand}${f.job?.title ? ` for ${f.job.title}` : ""}.`)}</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px;"><b>Amount due: ${h(money(f.invoice.balance))}</b>${h(due)}</p>
<p style="margin:0 0 16px;"><a href="${h(link)}" style="display:inline-block;background:#E33527;color:#fff;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:1px;padding:13px 20px;border-radius:8px;">VIEW THE INVOICE</a></p>
${ws.settings.invoice_note ? `<p style="font-size:13px;line-height:1.5;color:#3f3f46;margin:0 0 12px;white-space:pre-line;">${h(ws.settings.invoice_note)}</p>` : ""}
<p style="font-size:13px;line-height:1.5;color:#52525b;margin:0;">Questions? Just reply to this email${ws.settings.phone ? ` or call ${h(ws.settings.phone)}` : ""}. The PDF is attached.</p>
<p style="font-size:11px;color:#a1a1aa;margin:16px 0 0;word-break:break-all;">Button not working? Copy this into your browser: ${h(link)}</p>`,
  );
  const fresh = (await loadInvoice(supabase, id)) ?? f;
  const { doc, logo } = docFromFull(fresh, ws);
  let attachments;
  try {
    const pdf = await renderInvoicePdf(doc, { logo, link });
    attachments = [{ filename: docFileName(doc), content: Buffer.from(pdf), contentType: "application/pdf" }];
  } catch (e) {
    console.error("invoice pdf", e);
  }
  const res = await sendEmail({
    to: [to],
    replyTo: ws.settings.email || profile.email,
    fromName: brand,
    subject: `${f.invoice.kind === "aia" ? `Pay application #${f.invoice.app_no}` : `Invoice #${f.invoice.number}`} from ${brand}`,
    html,
    text: `Hi ${hi}, ${msg || `here's ${what} from ${brand}.`} Amount due: ${money(f.invoice.balance)}.\n${link}`,
    attachments,
  });
  if (res.status === "sent") {
    await supabase.from("ops_invoices").update({ sent_to: to }).eq("id", id);
    await supabase.from("ops_notes").insert({ company_id: ws.company.id, customer_id: f.invoice.customer_id, kind: "email", body: `Emailed invoice #${f.invoice.number} to ${to}`, created_by: profile.id, created_by_name: profile.full_name || profile.email });
    touch(id, f.invoice.job_id);
    return { ok: true, link, emailed: to };
  }
  return { ok: true, link, emailed: null, note: res.status === "not_configured" ? "Email isn't set up in the app yet. Copy the link and send it yourself." : `The email didn't go out (${(res.error ?? "").slice(0, 160)}). Copy the link and send it yourself.` };
}

export type PaymentInput = { amount: string; method: string; reference: string; received_on: string; note: string };

export async function recordPayment(id: string, p: PaymentInput): Promise<Res> {
  const { supabase, profile, ws } = await requireOps(opsCan.billing);
  const f = UUID.test(id) ? await loadInvoice(supabase, id) : null;
  if (!f) return { ok: false, error: "Invoice not found." };
  if (f.invoice.status === "draft") return { ok: false, error: "Send the invoice first (or mark it sent), then record the payment." };
  if (f.invoice.status === "void") return { ok: false, error: "This invoice is void." };
  const amount = num(p.amount);
  if (amount === null || amount <= 0) return { ok: false, error: "Type the amount received." };
  if (amount > f.invoice.balance + 0.005) return { ok: false, error: `That's more than what's owed (${f.invoice.balance.toLocaleString("en-US", { style: "currency", currency: "USD" })}).` };
  const method = ["check", "card", "ach", "cash", "financing", "other"].includes(p.method) ? p.method : "other";
  const { data, error } = await supabase
    .from("ops_payments")
    .insert({ company_id: ws.company.id, invoice_id: id, customer_id: f.invoice.customer_id, amount: r2(amount), method, reference: p.reference.trim().slice(0, 60) || null, received_on: isoDate(p.received_on) ?? todayIso(), note: p.note.trim().slice(0, 300) || null, source: "ops", qbo_sync: "pending", created_by: profile.id, created_by_name: profile.full_name || profile.email })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) return { ok: false, error: needs141(error?.message ?? "That payment didn't save.") };
  later((db) => pushPayment(db, ws.company.id, data.id));
  touch(id, f.invoice.job_id);
  const left = r2(f.invoice.balance - amount);
  return { ok: true, message: left <= 0 ? `Paid in full. Invoice #${f.invoice.number} is closed.` : `Payment saved. ${left.toLocaleString("en-US", { style: "currency", currency: "USD" })} still owed.` };
}

export async function removePayment(paymentId: string): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.billing);
  if (!UUID.test(paymentId)) return { ok: false, error: "Payment not found." };
  const { data: p } = await supabase.from("ops_payments").select("id, invoice_id, source, qbo_id").eq("id", paymentId).maybeSingle();
  if (!p) return { ok: false, error: "Payment not found." };
  if (p.source === "quickbooks") return { ok: false, error: "This payment came from QuickBooks. Delete it there and it leaves here too." };
  const { error } = await supabase.from("ops_payments").delete().eq("id", paymentId);
  if (error) return { ok: false, error: error.message };
  if (p.qbo_id) later((db) => deletePaymentInQbo(db, ws.company.id, paymentId, p.qbo_id as string));
  const { data: inv } = await supabase.from("ops_invoices").select("job_id").eq("id", p.invoice_id).maybeSingle();
  touch(p.invoice_id as string, (inv?.job_id as string | null) ?? null);
  return { ok: true, message: "Payment removed." };
}

export async function voidInvoice(id: string, reason: string): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.billing);
  const f = UUID.test(id) ? await loadInvoice(supabase, id) : null;
  if (!f) return { ok: false, error: "Invoice not found." };
  if (f.invoice.status === "void") return { ok: true };
  if (f.invoice.status === "draft") return { ok: false, error: "Delete the draft instead." };
  if (f.payments.length) return { ok: false, error: "Remove its payments first (or keep it: a paid invoice stays on the books)." };
  const { error } = await supabase.from("ops_invoices").update({ status: "void", voided_at: new Date().toISOString(), void_reason: reason.trim().slice(0, 300) || null }).eq("id", id);
  if (error) return { ok: false, error: error.message };
  if (f.invoice.qbo_id) later((db) => voidInQbo(db, ws.company.id, id));
  touch(id, f.invoice.job_id);
  return { ok: true, message: `Invoice #${f.invoice.number} is void.` };
}

/** Try QuickBooks again for one invoice (after fixing what it complained about). */
export async function retryQbo(id: string): Promise<Res> {
  const { supabase, ws } = await requireOps(opsCan.billing);
  const f = UUID.test(id) ? await loadInvoice(supabase, id) : null;
  if (!f) return { ok: false, error: "Invoice not found." };
  if (!serviceReady()) return { ok: false, error: "The server key isn't set up." };
  const db = serviceClient();
  const r = await pushInvoice(db, ws.company.id, id);
  for (const p of f.payments.filter((x) => x.source === "ops" && x.qbo_sync !== "synced")) await pushPayment(db, ws.company.id, p.id);
  touch(id, f.invoice.job_id);
  return r.ok ? { ok: true, message: r.skipped ? (r.skipped === "not connected" ? "QuickBooks isn't connected." : `Nothing to send (${r.skipped}).`) : "Sent to QuickBooks." } : { ok: false, error: r.error };
}

export async function saveInvoiceSettings(terms: string, note: string): Promise<Res> {
  const { supabase } = await requireOps(opsCan.billing);
  const days = Math.round(num(terms) ?? 0);
  const { error } = await supabase.rpc("ops_save_invoice_settings", { p_terms: days, p_note: note });
  if (error) return { ok: false, error: needs141(error.message) };
  revalidatePath("/ops/settings/invoices");
  return { ok: true, message: "Saved. New invoices use these." };
}

/** The "New invoice" page's form: a blank invoice for a customer (and maybe one of their jobs). */
export async function startInvoice(fd: FormData) {
  const customer = String(fd.get("customer_id") ?? "");
  const job = String(fd.get("job_id") ?? "");
  const r = await createBlankInvoice(customer, UUID.test(job) ? job : null);
  if (!r.ok || !r.id) redirect(`/ops/invoices/new?err=${encodeURIComponent(r.error ?? "That didn't start.")}`);
  redirect(`/ops/invoices/${r.id}`);
}
