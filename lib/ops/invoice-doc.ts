import { toLine, type AiaSummary, type InvKind, type InvLine, type InvStatus } from "@/lib/ops/billing";

// One invoice as the customer sees it (the private link, the PDF, the Excel pay application): from the database
// function ops_invoice_view (the customer's link) or from the contractor's own screens.

export type InvoiceDoc = {
  invoice: {
    number: number;
    kind: InvKind;
    status: InvStatus;
    title: string | null;
    issue_date: string;
    due_date: string | null;
    po: string | null;
    memo: string | null;
    subtotal: number;
    tax_rate: number | null;
    tax: number;
    tax_note: string | null;
    total: number;
    paid: number;
    balance: number;
    app_no: number | null;
    period_to: string | null;
    retainage_pct: number | null;
    aia: AiaSummary | null;
    voided_at: string | null;
    pay_link: string | null;
  };
  company: { name: string; logo_path: string | null; phone: string | null; email: string | null; website: string | null; address: string | null; license_no: string | null; color: string | null; pay_note: string | null };
  customer: { name: string; email: string | null; phone: string | null } | null;
  property: { street: string | null; city: string | null; state: string | null; zip: string | null } | null;
  job: { number: number; title: string | null } | null;
  billing: { project_name: string | null; project_no: string | null; owner_name: string | null; owner_address: string | null; architect: string | null; contract_for: string | null; contract_date: string | null } | null;
  lines: InvLine[];
  payments: { amount: number; received_on: string; method: string }[];
};

const n = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);
const o = (v: unknown) => (v === null || v === undefined || v === "" ? null : Number(v));

export function docOf(raw: unknown): InvoiceDoc | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const i = r.invoice as Record<string, unknown> | undefined;
  if (!i) return null;
  return {
    invoice: {
      number: n(i.number),
      kind: (i.kind as InvKind) ?? "standard",
      status: (i.status as InvStatus) ?? "sent",
      title: (i.title as string | null) ?? null,
      issue_date: String(i.issue_date ?? ""),
      due_date: (i.due_date as string | null) ?? null,
      po: (i.po as string | null) ?? null,
      memo: (i.memo as string | null) ?? null,
      subtotal: n(i.subtotal),
      tax_rate: o(i.tax_rate),
      tax: n(i.tax),
      tax_note: (i.tax_note as string | null) ?? null,
      total: n(i.total),
      paid: n(i.paid),
      balance: n(i.balance),
      app_no: o(i.app_no),
      period_to: (i.period_to as string | null) ?? null,
      retainage_pct: o(i.retainage_pct),
      aia: (i.aia as AiaSummary | null) ?? null,
      voided_at: (i.voided_at as string | null) ?? null,
      pay_link: (i.pay_link as string | null) ?? null,
    },
    company: { name: "Your contractor", logo_path: null, phone: null, email: null, website: null, address: null, license_no: null, color: null, pay_note: null, ...((r.company as object) ?? {}) },
    customer: (r.customer as InvoiceDoc["customer"]) ?? null,
    property: (r.property as InvoiceDoc["property"]) ?? null,
    job: (r.job as InvoiceDoc["job"]) ?? null,
    billing: (r.billing as InvoiceDoc["billing"]) ?? null,
    lines: ((r.lines as Record<string, unknown>[] | null) ?? []).map(toLine),
    payments: ((r.payments as Record<string, unknown>[] | null) ?? []).map((p) => ({ amount: n(p.amount), received_on: String(p.received_on ?? ""), method: String(p.method ?? "") })),
  };
}

export const docFileName = (d: InvoiceDoc, ext: "pdf" | "xlsx" = "pdf") =>
  `${d.invoice.kind === "aia" ? `Pay application ${d.invoice.app_no ?? ""}` : "Invoice"} ${d.invoice.number} - ${d.customer?.name ?? "customer"}.${ext}`.replace(/[^\w .()-]+/g, "");

export const docAddress = (p: InvoiceDoc["property"]) => (p ? [p.street, [p.city, [p.state, p.zip].filter(Boolean).join(" ")].filter(Boolean).join(", ")].filter(Boolean).join(", ") : "");
