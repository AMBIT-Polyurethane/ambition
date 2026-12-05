import "server-only";
import { randomBytes } from "crypto";
import type { SupabaseClient } from "@supabase/supabase-js";
import { logoUrl, type Workspace } from "@/lib/ops/server";
import type { InvoiceDoc } from "@/lib/ops/invoice-doc";
import {
  INVOICE_COLS,
  LINE_COLS,
  addDaysIso,
  contractOf,
  r2,
  toInvoice,
  toLine,
  todayIso,
  type BilledInvoice,
  type Contract,
  type Draft,
  type InvLine,
  type InvoiceRow,
  type JobLineIn,
  type QuoteIn,
} from "@/lib/ops/billing";

// AMBIT-OPS billing (0141): the reads and writes the invoice screens share. Row-level security limits all of it to
// the owner, the office and accounting.

export type JobBilling = {
  aia: boolean;
  retainage_pct: number;
  project_name: string | null;
  project_no: string | null;
  owner_name: string | null;
  owner_address: string | null;
  architect: string | null;
  contract_for: string | null;
  contract_date: string | null;
  po: string | null;
};
export const NO_BILLING: JobBilling = { aia: false, retainage_pct: 0, project_name: null, project_no: null, owner_name: null, owner_address: null, architect: null, contract_for: null, contract_date: null, po: null };

export type JobForBilling = {
  id: string;
  number: number;
  title: string | null;
  status: string;
  sold_total: number | null;
  customer_id: string;
  property_id: string | null;
  customer: { name: string; email: string | null } | null;
};

export type JobBillingCtx = {
  job: JobForBilling;
  contract: Contract;
  billing: JobBilling;
  invoices: (InvoiceRow & { lines: InvLine[] })[];
};

export async function loadJobBilling(supabase: SupabaseClient, ws: Workspace, jobId: string): Promise<JobBillingCtx | null> {
  const [{ data: j }, { data: ls }, { data: b }, { data: inv }] = await Promise.all([
    supabase
      .from("ops_jobs")
      .select("id, number, title, status, sold_total, customer_id, property_id, customer:ops_customers(name, email), quote:ops_quotes(totals, signed_option_id, signed_addons, tax_rate, tax_labor, tax_exempt, deposit_pct)")
      .eq("id", jobId)
      .eq("company_id", ws.company.id)
      .maybeSingle(),
    supabase.from("ops_job_lines").select("id, name, detail, area_code, kind, price, sqft, qty, units, unit, measure, sort").eq("job_id", jobId).order("sort"),
    supabase.from("ops_job_billing").select("*").eq("job_id", jobId).maybeSingle(),
    supabase.from("ops_invoices").select(`${INVOICE_COLS}, lines:ops_invoice_lines(${LINE_COLS})`).eq("job_id", jobId).order("number"),
  ]);
  if (!j) return null;
  const row = j as unknown as JobForBilling & { quote: QuoteIn };
  const areas = new Map(ws.settings.work_areas.map((a) => [a.code, a.name]));
  const contract = contractOf(row, ((ls ?? []) as unknown as JobLineIn[]).map((l) => ({ ...l, price: Number(l.price ?? 0) })), row.quote, (c) => areas.get(c) ?? null);
  const invoices = ((inv ?? []) as Record<string, unknown>[]).map((r) => ({
    ...toInvoice(r),
    lines: ((r.lines as Record<string, unknown>[] | null) ?? []).sort((a, c) => Number(a.sort ?? 0) - Number(c.sort ?? 0)).map(toLine),
  }));
  const br = b as Record<string, unknown> | null;
  const billing: JobBilling = br
    ? {
        aia: br.aia === true,
        retainage_pct: Number(br.retainage_pct ?? 0),
        project_name: (br.project_name as string | null) ?? null,
        project_no: (br.project_no as string | null) ?? null,
        owner_name: (br.owner_name as string | null) ?? null,
        owner_address: (br.owner_address as string | null) ?? null,
        architect: (br.architect as string | null) ?? null,
        contract_for: (br.contract_for as string | null) ?? null,
        contract_date: (br.contract_date as string | null) ?? null,
        po: (br.po as string | null) ?? null,
      }
    : NO_BILLING;
  const { quote: _q, ...job } = row;
  void _q;
  return { job, contract, billing, invoices };
}

export const asBilled = (i: InvoiceRow & { lines?: InvLine[] }): BilledInvoice => i;

/** A new draft invoice and its lines. Returns the new id. */
export async function insertInvoice(
  supabase: SupabaseClient,
  ws: Workspace,
  who: { id: string; name: string },
  o: { job: JobForBilling | null; customer_id: string; property_id: string | null; draft: Draft; po?: string | null; app_no?: number | null; period_to?: string | null; retainage_pct?: number | null; aia?: unknown },
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const terms = ws.settings.invoice_terms_days ?? 0;
  const issue = todayIso();
  const title = o.job ? `${o.draft.title}${o.job.title ? `: ${o.job.title}` : ""}` : o.draft.title;
  const { data, error } = await supabase
    .from("ops_invoices")
    .insert({
      company_id: ws.company.id,
      job_id: o.job?.id ?? null,
      customer_id: o.customer_id,
      property_id: o.property_id,
      kind: o.draft.kind,
      status: "draft",
      title,
      issue_date: issue,
      terms_days: terms,
      due_date: addDaysIso(issue, terms),
      po: o.po ?? null,
      subtotal: o.draft.subtotal,
      tax_rate: o.draft.tax_rate,
      tax: o.draft.tax,
      tax_note: o.draft.tax_note,
      total: o.draft.total,
      app_no: o.app_no ?? null,
      period_to: o.period_to ?? null,
      retainage_pct: o.retainage_pct ?? null,
      aia: o.aia ?? null,
      created_by: who.id,
      created_by_name: who.name,
    })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) return { ok: false, error: /ops_invoices/.test(error?.message ?? "") && /does not exist|schema cache/.test(error?.message ?? "") ? "Run database update 0141 first." : error?.message ?? "That invoice didn't save." };
  const rows = o.draft.lines.map((l, i) => lineRow(ws.company.id, data.id, l, i));
  if (rows.length) {
    const { error: le } = await supabase.from("ops_invoice_lines").insert(rows);
    if (le) {
      await supabase.from("ops_invoices").delete().eq("id", data.id);
      return { ok: false, error: le.message };
    }
  }
  return { ok: true, id: data.id };
}

export function lineRow(companyId: string, invoiceId: string, l: InvLine, i: number) {
  return {
    company_id: companyId,
    invoice_id: invoiceId,
    sort: i,
    kind: l.kind,
    job_line_id: l.job_line_id,
    sov_key: l.sov_key,
    name: l.name.slice(0, 300),
    detail: l.detail ? l.detail.slice(0, 600) : null,
    qty: l.qty,
    unit: l.unit,
    rate: l.rate,
    amount: r2(l.amount),
    scheduled: l.scheduled ?? null,
    prev_done: l.prev_done ?? null,
    this_period: l.this_period ?? null,
    stored: l.stored ?? null,
  };
}

export type InvoiceFull = {
  invoice: InvoiceRow;
  lines: InvLine[];
  payments: Payment[];
  customer: { id: string; name: string; email: string | null; phone: string | null } | null;
  property: { street: string | null; city: string | null; state: string | null; zip: string | null } | null;
  job: { id: string; number: number; title: string | null } | null;
  billing: JobBilling | null;
};
export type Payment = { id: string; amount: number; method: string; reference: string | null; received_on: string; note: string | null; source: string; qbo_sync: string | null; qbo_error: string | null; created_by_name: string | null; created_at: string };

export async function loadInvoice(supabase: SupabaseClient, id: string): Promise<InvoiceFull | null> {
  const { data } = await supabase
    .from("ops_invoices")
    .select(`${INVOICE_COLS}, lines:ops_invoice_lines(${LINE_COLS}), payments:ops_payments(id, amount, method, reference, received_on, note, source, qbo_sync, qbo_error, created_by_name, created_at), customer:ops_customers(id, name, email, phone), property:ops_properties(street, city, state, zip), job:ops_jobs(id, number, title)`)
    .eq("id", id)
    .maybeSingle();
  if (!data) return null;
  const r = data as Record<string, unknown>;
  const lines = ((r.lines as Record<string, unknown>[] | null) ?? []).sort((a, b) => Number(a.sort ?? 0) - Number(b.sort ?? 0)).map(toLine);
  const payments = ((r.payments as Record<string, unknown>[] | null) ?? [])
    .map((p) => ({ ...(p as unknown as Payment), amount: Number(p.amount) }))
    .sort((a, b) => a.received_on.localeCompare(b.received_on) || a.created_at.localeCompare(b.created_at));
  const invoice = toInvoice(r);
  let billing: JobBilling | null = null;
  if (invoice.kind === "aia" && invoice.job_id) {
    const { data: b } = await supabase.from("ops_job_billing").select("*").eq("job_id", invoice.job_id).maybeSingle();
    if (b) billing = { ...NO_BILLING, ...(b as Partial<JobBilling>), retainage_pct: Number((b as Record<string, unknown>).retainage_pct ?? 0) };
  }
  return {
    invoice,
    lines,
    payments,
    customer: (r.customer as InvoiceFull["customer"]) ?? null,
    property: (r.property as InvoiceFull["property"]) ?? null,
    job: (r.job as InvoiceFull["job"]) ?? null,
    billing,
  };
}

export const newPublicToken = () => randomBytes(24).toString("base64url");

export const addressLine = (p: InvoiceFull["property"]) =>
  p ? [p.street, [p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join(", ") : "";

/** The customer's view of an invoice, from the contractor's own screens (drafts too). */
export function docFromFull(f: InvoiceFull, ws: Workspace): { doc: InvoiceDoc; logo: string | null } {
  const i = f.invoice;
  const st = ws.settings;
  return {
    logo: logoUrl(ws.company.ops_logo_path),
    doc: {
      invoice: {
        number: i.number, kind: i.kind, status: i.status, title: i.title, issue_date: i.issue_date, due_date: i.due_date, po: i.po, memo: i.memo,
        subtotal: i.subtotal, tax_rate: i.tax_rate, tax: i.tax, tax_note: i.tax_note, total: i.total, paid: i.paid, balance: i.balance,
        app_no: i.app_no, period_to: i.period_to, retainage_pct: i.retainage_pct, aia: i.aia, voided_at: i.voided_at, pay_link: i.qbo_pay_link,
      },
      company: { name: ws.brand, logo_path: ws.company.ops_logo_path ?? null, phone: st.phone || null, email: st.email || null, website: st.website || null, address: st.address || null, license_no: st.license_no || null, color: st.color || null, pay_note: st.invoice_note || null },
      customer: f.customer ? { name: f.customer.name, email: f.customer.email, phone: f.customer.phone } : null,
      property: f.property,
      job: f.job ? { number: f.job.number, title: f.job.title } : null,
      billing: f.billing,
      lines: f.lines,
      payments: f.payments.map((p) => ({ amount: p.amount, received_on: p.received_on, method: p.method })),
    },
  };
}
