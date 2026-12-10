// AMBIT-OPS billing (0141): what a job is worth, what's been billed, and the next invoice for it: a deposit,
// progress, the rest, or an AIA pay application (schedule of values, this period, stored materials, retainage).
// Pure math: no database here (billing-server.ts loads and saves).

export type InvKind = "standard" | "deposit" | "progress" | "final" | "aia";
export type InvStatus = "draft" | "sent" | "partial" | "paid" | "void";
export type LineKind = "item" | "deposit" | "progress" | "less" | "adjust" | "sov";

export const KIND_LABEL: Record<InvKind, string> = {
  standard: "Invoice",
  deposit: "Deposit",
  progress: "Progress billing",
  final: "Final invoice",
  aia: "Pay application",
};

export const STATUS_PILL: Record<InvStatus | "overdue", { label: string; cls: string }> = {
  draft: { label: "Draft", cls: "pill grey" },
  sent: { label: "Sent", cls: "pill info" },
  partial: { label: "Part paid", cls: "pill warn" },
  paid: { label: "Paid", cls: "pill ok" },
  void: { label: "Void", cls: "pill grey" },
  overdue: { label: "Overdue", cls: "pill red" },
};

export const METHODS = [
  { key: "check", label: "Check" },
  { key: "card", label: "Card" },
  { key: "ach", label: "Bank transfer (ACH)" },
  { key: "cash", label: "Cash" },
  { key: "financing", label: "Financing company" },
  { key: "other", label: "Other" },
] as const;
export type PayMethod = (typeof METHODS)[number]["key"];

export const r2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const n = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

export type InvLine = {
  id?: string;
  kind: LineKind;
  job_line_id: string | null;
  sov_key: string | null;
  name: string;
  detail: string | null;
  qty: number | null;
  unit: string | null;
  rate: number | null;
  amount: number;
  scheduled?: number | null;
  prev_done?: number | null;
  this_period?: number | null;
  stored?: number | null;
};

export type AiaSummary = {
  contract: number;
  changes: number;
  contract_to_date: number;
  work_done: number;
  stored: number;
  completed_to_date: number;
  ret_pct: number;
  ret_work: number;
  ret_stored: number;
  ret_total: number;
  earned_less_ret: number;
  prev_certs: number;
  due: number;
  balance_to_finish: number;
  /** The last application's line 4 and line 5 (for what changed this period). */
  prev_completed?: number;
  prev_ret?: number;
};

export type InvoiceRow = {
  id: string;
  number: number;
  kind: InvKind;
  status: InvStatus;
  job_id: string | null;
  customer_id: string;
  property_id: string | null;
  title: string | null;
  issue_date: string;
  due_date: string | null;
  terms_days: number | null;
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
  public_token: string | null;
  sent_at: string | null;
  sent_to: string | null;
  viewed_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
  qbo_id: string | null;
  qbo_sync: string | null;
  qbo_error: string | null;
  qbo_pay_link: string | null;
  created_at: string;
};

export const INVOICE_COLS =
  "id, number, kind, status, job_id, customer_id, property_id, title, issue_date, due_date, terms_days, po, memo, subtotal, tax_rate, tax, tax_note, total, paid, balance, app_no, period_to, retainage_pct, aia, public_token, sent_at, sent_to, viewed_at, voided_at, void_reason, qbo_id, qbo_sync, qbo_error, qbo_pay_link, created_at";
export const LINE_COLS = "id, sort, kind, job_line_id, sov_key, name, detail, qty, unit, rate, amount, scheduled, prev_done, this_period, stored";

export function toInvoice(r: Record<string, unknown>): InvoiceRow {
  return {
    ...(r as unknown as InvoiceRow),
    subtotal: n(r.subtotal),
    tax_rate: r.tax_rate === null || r.tax_rate === undefined ? null : Number(r.tax_rate),
    tax: n(r.tax),
    total: n(r.total),
    paid: n(r.paid),
    balance: n(r.balance),
    retainage_pct: r.retainage_pct === null || r.retainage_pct === undefined ? null : Number(r.retainage_pct),
    aia: (r.aia as AiaSummary | null) ?? null,
  };
}

export function toLine(r: Record<string, unknown>): InvLine {
  const o = (v: unknown) => (v === null || v === undefined ? null : Number(v));
  return {
    id: r.id as string,
    kind: (r.kind as LineKind) ?? "item",
    job_line_id: (r.job_line_id as string | null) ?? null,
    sov_key: (r.sov_key as string | null) ?? null,
    name: String(r.name ?? ""),
    detail: (r.detail as string | null) ?? null,
    qty: o(r.qty),
    unit: (r.unit as string | null) ?? null,
    rate: o(r.rate),
    amount: n(r.amount),
    scheduled: o(r.scheduled),
    prev_done: o(r.prev_done),
    this_period: o(r.this_period),
    stored: o(r.stored),
  };
}

/** Central time "today" as YYYY-MM-DD. */
export const todayIso = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
export const addDaysIso = (d: string, days: number) => {
  const t = new Date(`${d}T12:00:00Z`);
  t.setUTCDate(t.getUTCDate() + days);
  return t.toISOString().slice(0, 10);
};
export const termsText = (days: number | null | undefined) => (!days ? "Due on receipt" : `Net ${days}`);

/** Days past due (0 or less: not due yet). */
export function daysLate(inv: Pick<InvoiceRow, "due_date" | "status" | "balance">, today = todayIso()) {
  if (!inv.due_date || !["sent", "partial"].includes(inv.status) || inv.balance <= 0) return 0;
  return Math.round((Date.parse(`${today}T12:00:00Z`) - Date.parse(`${inv.due_date}T12:00:00Z`)) / 86400000);
}
export const isOverdue = (inv: Pick<InvoiceRow, "due_date" | "status" | "balance">, today = todayIso()) => daysLate(inv, today) > 0;
export const pillOf = (inv: Pick<InvoiceRow, "due_date" | "status" | "balance">) => (isOverdue(inv) ? STATUS_PILL.overdue : STATUS_PILL[inv.status]);

// ------------------------------------------------------------------ the contract

export type SovLine = { key: string; job_line_id: string | null; name: string; detail: string | null; value: number; qty: number | null; unit: string | null; tax?: boolean };
export type Contract = {
  subtotal: number;
  tax: number;
  total: number;
  taxRate: number | null;
  taxNote: string | null;
  depositPct: number | null;
  /** The work, priced (before tax), adding up to the subtotal. */
  sov: SovLine[];
};

export type JobLineIn = { id: string; name: string; detail: string | null; area_code: string | null; kind: string; price: number; sqft: number | null; qty: number | null; units: number | null; unit: string | null; measure: string | null };
export type QuoteIn = {
  totals: {
    options?: Record<string, { total?: number; tax?: number; price?: number; surcharge?: number; discount?: number }>;
    addons?: Record<string, { total?: number; tax?: number; price?: number; surcharge?: number; discount?: number }>;
    /** 0161: the quote's surcharge (shown on the proposal as its own line, or built into the prices). */
    surcharge?: { pct: number; show: boolean; label: string } | null;
    /** 0163: the quote's discount (its own line, as on the proposal). */
    discount?: { pct: number; label: string } | null;
  } | null;
  signed_option_id: string | null;
  signed_addons: string[] | null;
  tax_rate: number | null;
  tax_labor: boolean | null;
  tax_exempt: boolean | null;
  deposit_pct: number | null;
} | null;

/** What the job was sold for: before tax, the tax, and the work line by line (the schedule of values). */
export function contractOf(job: { sold_total: number | null }, lines: JobLineIn[], quote: QuoteIn, areaName?: (code: string) => string | null): Contract {
  let subtotal: number | null = null;
  let tax = 0;
  let surcharge = 0;
  let discount = 0;
  if (quote?.signed_option_id && quote.totals?.options?.[quote.signed_option_id]) {
    const parts = [quote.totals.options[quote.signed_option_id], ...(quote.signed_addons ?? []).map((a) => quote.totals?.addons?.[a]).filter(Boolean)] as { total?: number; tax?: number; surcharge?: number; discount?: number }[];
    subtotal = r2(parts.reduce((s, p) => s + n(p.total) - n(p.tax), 0));
    tax = r2(parts.reduce((s, p) => s + n(p.tax), 0));
    surcharge = r2(parts.reduce((s, p) => s + n(p.surcharge), 0));
    discount = r2(parts.reduce((s, p) => s + n(p.discount), 0));
  }
  const sur = surcharge && quote?.totals?.surcharge?.pct ? quote.totals.surcharge : null;
  const work = lines.filter((l) => n(l.price) !== 0);
  // A surcharge built into the prices (0161): every line carries its share, as on the customer's proposal.
  const f = sur && !sur.show ? 1 + sur.pct / 100 : 1;
  const value = (l: JobLineIn) => r2(n(l.price) * f);
  // The discount, as the customer saw it (with a hidden surcharge, its share of the discount too).
  const disc = discount && quote?.totals?.discount?.pct ? quote.totals.discount : null;
  const discValue = disc ? r2(discount * f) : 0;
  const linesSum = r2(work.reduce((s, l) => s + value(l), 0) - discValue + (sur && sur.show ? surcharge : 0));
  if (subtotal === null) {
    subtotal = job.sold_total !== null && job.sold_total !== undefined ? r2(n(job.sold_total)) : linesSum;
    tax = 0;
  }
  const sov: SovLine[] = work.map((l) => ({
    key: l.id,
    job_line_id: l.id,
    name: l.name,
    detail: [l.area_code && areaName ? areaName(l.area_code) : null, l.detail].filter(Boolean).join(" · ") || null,
    value: value(l),
    qty: l.measure === "sqft" && l.sqft ? Number(l.sqft) : l.qty !== null ? Number(l.qty) : null,
    unit: l.measure === "sqft" && l.sqft ? "sq ft" : l.unit,
  }));
  if (disc) sov.push({ key: "discount", job_line_id: null, name: `${disc.label} (${disc.pct}%)`, detail: null, value: -discValue, qty: null, unit: null });
  // Shown on the proposal as its own line: the same on the invoice.
  if (sur && sur.show) sov.push({ key: "surcharge", job_line_id: null, name: `${sur.label} (${sur.pct}%)`, detail: null, value: surcharge, qty: null, unit: null });
  let adj = r2(subtotal - linesSum);
  // Built into the prices: a cent or two of rounding goes on the biggest line, not a line of its own.
  if (f !== 1 && Math.abs(adj) < 1 && Math.abs(adj) >= 0.01 && sov.length) {
    const big = sov.reduce((m, x) => (Math.abs(x.value) > Math.abs(m.value) ? x : m), sov[0]);
    big.value = r2(big.value + adj);
    adj = 0;
  }
  if (Math.abs(adj) >= 0.01) sov.push({ key: "adj", job_line_id: null, name: adj > 0 ? "Other charges" : "Credits and discounts", detail: null, value: adj, qty: null, unit: null });
  const taxRate = quote?.tax_exempt ? 0 : quote?.tax_rate ?? null;
  const taxNote = tax > 0 ? (quote?.tax_labor ? null : "on materials") : null;
  return { subtotal: r2(subtotal), tax, total: r2(subtotal + tax), taxRate, taxNote, depositPct: quote?.deposit_pct ?? null, sov };
}

// ------------------------------------------------------------------ what's billed so far

export type BilledInvoice = Pick<InvoiceRow, "id" | "number" | "kind" | "status" | "subtotal" | "tax" | "total" | "paid" | "balance" | "aia" | "app_no"> & { lines?: InvLine[] };
export type BillingSummary = {
  contract: number;
  billed: number;
  paid: number;
  open: number;
  drafts: number;
  left: number;
  retainage: number;
  billedSub: number;
  billedTax: number;
};

/** The invoices that bill the sold job itself (not pay applications, not extra work). */
export const CONTRACT_KINDS: InvKind[] = ["deposit", "progress", "final"];

export function summaryOf(c: Contract, invoices: BilledInvoice[]): BillingSummary {
  const live = invoices.filter((i) => i.status !== "void" && i.status !== "draft");
  const drafts = invoices.filter((i) => i.status === "draft");
  const counted = invoices.filter((i) => i.status !== "void");
  const lastAia = [...counted].filter((i) => i.kind === "aia" && i.aia).sort((a, b) => n(b.app_no) - n(a.app_no))[0];
  const billed = r2(live.reduce((s, i) => s + i.total, 0));
  return {
    contract: c.total,
    billed,
    paid: r2(live.reduce((s, i) => s + i.paid, 0)),
    open: r2(live.reduce((s, i) => s + i.balance, 0)),
    drafts: r2(drafts.reduce((s, i) => s + i.total, 0)),
    left: r2(Math.max(0, c.total - counted.reduce((s, i) => s + (CONTRACT_KINDS.includes(i.kind) ? i.total : 0), 0) - (lastAia?.aia ? lastAia.aia.completed_to_date : 0))),
    retainage: lastAia?.aia ? lastAia.aia.ret_total : 0,
    billedSub: r2(counted.filter((i) => CONTRACT_KINDS.includes(i.kind)).reduce((s, i) => s + i.subtotal, 0)),
    billedTax: r2(counted.filter((i) => CONTRACT_KINDS.includes(i.kind)).reduce((s, i) => s + i.tax, 0)),
  };
}

// ------------------------------------------------------------------ the next invoice

export type Draft = { kind: InvKind; title: string; lines: InvLine[]; subtotal: number; tax: number; total: number; tax_rate: number | null; tax_note: string | null };

const line = (p: Partial<InvLine> & { name: string; amount: number }): InvLine => ({
  kind: "item", job_line_id: null, sov_key: null, detail: null, qty: null, unit: null, rate: null, ...p,
});
const taxShare = (c: Contract, amount: number) => (c.subtotal > 0 ? r2((c.tax * amount) / c.subtotal) : 0);
const finish = (c: Contract, kind: InvKind, title: string, lines: InvLine[], tax: number): Draft => {
  const subtotal = r2(lines.reduce((s, l) => s + l.amount, 0));
  return { kind, title, lines, subtotal, tax: r2(tax), total: r2(subtotal + tax), tax_rate: c.taxRate, tax_note: c.taxNote };
};

/** A deposit: a percent of the contract, or a dollar amount (before tax). */
export function depositDraft(c: Contract, o: { pct?: number | null; amount?: number | null; jobTitle?: string | null }): Draft {
  const amount = r2(o.amount ?? (c.subtotal * n(o.pct)) / 100);
  const pct = c.subtotal > 0 ? r2((amount / c.subtotal) * 100) : 0;
  const name = o.amount ? "Deposit" : `Deposit: ${pct}% of the contract`;
  return finish(c, "deposit", "Deposit", [line({ kind: "deposit", name, detail: o.jobTitle ?? null, amount })], taxShare(c, amount));
}

/** Progress billing: a percent of the whole job, or a dollar amount (before tax). */
export function progressDraft(c: Contract, o: { pct?: number | null; amount?: number | null; jobTitle?: string | null; note?: string | null }): Draft {
  const amount = r2(o.amount ?? (c.subtotal * n(o.pct)) / 100);
  const pct = c.subtotal > 0 ? r2((amount / c.subtotal) * 100) : 0;
  const name = o.amount ? "Progress billing" : `Progress billing: ${pct}% of the work`;
  return finish(c, "progress", "Progress billing", [line({ kind: "progress", name, detail: o.note || o.jobTitle || null, amount })], taxShare(c, amount));
}

/** The rest: every line of the work, less what was already billed (deposits and progress invoices). */
export function finalDraft(c: Contract, prior: BilledInvoice[]): Draft {
  const lines: InvLine[] = c.sov.map((s) => line({ kind: s.key === "adj" ? "adjust" : "item", job_line_id: s.job_line_id, name: s.name, detail: s.detail, qty: s.qty, unit: s.unit, amount: s.value }));
  // Extra-work invoices (made from scratch) aren't part of the contract, so they don't come off.
  const earlier = prior.filter((i) => i.status !== "void" && CONTRACT_KINDS.includes(i.kind)).sort((a, b) => a.number - b.number);
  for (const i of earlier) lines.push(line({ kind: "less", name: `Less invoice #${i.number} (${KIND_LABEL[i.kind].toLowerCase()})`, amount: -i.subtotal }));
  const tax = Math.max(0, r2(c.tax - earlier.reduce((s, i) => s + i.tax, 0)));
  return finish(c, "final", earlier.length ? "Final invoice" : "Invoice", lines, tax);
}

// ------------------------------------------------------------------ AIA pay applications

export type AiaRow = { key: string; job_line_id: string | null; name: string; detail: string | null; scheduled: number; prev_done: number; this_period: number; stored: number; tax?: boolean };

/** The schedule of values for the next application: every line, what was done before, nothing yet this period. */
export function aiaRows(c: Contract, prior: BilledInvoice[]): AiaRow[] {
  const apps = prior.filter((i) => i.kind === "aia" && i.status !== "void").sort((a, b) => n(a.app_no) - n(b.app_no));
  const last = apps[apps.length - 1];
  const prevOf = (key: string) => {
    const l = last?.lines?.find((x) => (x.sov_key ?? x.job_line_id) === key);
    return l ? r2(n(l.prev_done) + n(l.this_period)) : 0;
  };
  // A schedule of values has no negative lines: credits and other charges are spread over the work by value.
  const work = c.sov.filter((s) => s.key !== "adj" && s.value > 0);
  const sum = work.reduce((t, s) => t + s.value, 0);
  const factor = sum > 0 ? c.subtotal / sum : 1;
  const values = work.map((s) => r2(s.value * factor));
  const diff = r2(c.subtotal - values.reduce((t, v) => t + v, 0));
  if (values.length && diff !== 0) {
    const big = values.indexOf(Math.max(...values));
    values[big] = r2(values[big] + diff);
  }
  const rows: AiaRow[] = work.map((s, i) => ({ key: s.key, job_line_id: s.job_line_id, name: s.name, detail: s.detail, scheduled: values[i], prev_done: prevOf(s.key), this_period: 0, stored: 0 }));
  if (c.tax > 0) rows.push({ key: "tax", job_line_id: null, name: "Sales tax", detail: c.taxNote, scheduled: c.tax, prev_done: prevOf("tax"), this_period: 0, stored: 0, tax: true });
  return rows;
}

/** Tax follows the work: its percent done is the rest of the schedule's. */
export function withTax(rows: AiaRow[]): AiaRow[] {
  const work = rows.filter((r) => !r.tax);
  const sched = work.reduce((s, r) => s + r.scheduled, 0);
  const done = work.reduce((s, r) => s + r.prev_done + r.this_period, 0);
  const pct = sched > 0 ? Math.min(1, done / sched) : 0;
  return rows.map((r) => (r.tax ? { ...r, this_period: r2(Math.max(0, r.scheduled * pct - r.prev_done)) } : r));
}

/** The summary page (G702 lines 1 to 9) from the continuation sheet and the last application. */
export function aiaSummary(rows: AiaRow[], retPct: number, prevCerts: number, changes = 0, prev?: AiaSummary | null): AiaSummary {
  const contract = r2(rows.reduce((s, r) => s + r.scheduled, 0));
  const workDone = r2(rows.reduce((s, r) => s + r.prev_done + r.this_period, 0));
  const stored = r2(rows.reduce((s, r) => s + r.stored, 0));
  const completed = r2(workDone + stored);
  const retWork = r2((workDone * retPct) / 100);
  const retStored = r2((stored * retPct) / 100);
  const retTotal = r2(retWork + retStored);
  const earned = r2(completed - retTotal);
  const contractToDate = r2(contract + changes);
  return {
    contract: r2(contract - changes),
    changes: r2(changes),
    contract_to_date: contractToDate,
    work_done: workDone,
    stored,
    completed_to_date: completed,
    ret_pct: retPct,
    ret_work: retWork,
    ret_stored: retStored,
    ret_total: retTotal,
    earned_less_ret: earned,
    prev_certs: r2(prevCerts),
    due: r2(earned - prevCerts),
    balance_to_finish: r2(contractToDate - earned),
    prev_completed: prev ? r2(prev.completed_to_date) : 0,
    prev_ret: prev ? r2(prev.ret_total) : 0,
  };
}

/** The last application before this one (its summary), if any. */
export function lastApp(prior: BilledInvoice[]): AiaSummary | null {
  const apps = prior.filter((i) => i.kind === "aia" && i.status !== "void" && i.aia).sort((a, b) => n(a.app_no) - n(b.app_no));
  return apps.length ? apps[apps.length - 1].aia : null;
}

/** "Less previous certificates": what the last application certified (its line 6). */
export function prevCertsOf(prior: BilledInvoice[]): number {
  const apps = prior.filter((i) => i.kind === "aia" && i.status !== "void" && i.aia).sort((a, b) => n(a.app_no) - n(b.app_no));
  return apps.length ? n(apps[apps.length - 1].aia!.earned_less_ret) : 0;
}
export const nextAppNo = (prior: BilledInvoice[]) => prior.filter((i) => i.kind === "aia" && i.status !== "void").reduce((m, i) => Math.max(m, n(i.app_no)), 0) + 1;

export function aiaLines(rows: AiaRow[]): InvLine[] {
  return rows.map((r) =>
    line({ kind: "sov", job_line_id: r.job_line_id, sov_key: r.key, name: r.name, detail: r.detail, scheduled: r.scheduled, prev_done: r.prev_done, this_period: r.this_period, stored: r.stored, amount: r2(r.this_period + r.stored) }),
  );
}

/** Lines that changed on the way in (a percent typed as "50%", a dollar amount, empty) become numbers. */
export function rowsFromInput(rows: AiaRow[], input: Record<string, { pct?: string; amount?: string; stored?: string }>): AiaRow[] {
  return withTax(
    rows.map((r) => {
      if (r.tax) return r;
      const i = input[r.key] ?? {};
      const num = (v?: string) => (v === undefined || v.trim() === "" ? null : Number(v.replace(/[$,%\s]/g, "")));
      const pct = num(i.pct);
      const amt = num(i.amount);
      let thisPeriod = r.this_period;
      if (pct !== null && Number.isFinite(pct)) thisPeriod = r2(Math.max(0, (r.scheduled * Math.min(100, pct)) / 100 - r.prev_done));
      else if (amt !== null && Number.isFinite(amt)) thisPeriod = r2(Math.max(0, Math.min(amt, r.scheduled - r.prev_done)));
      const st = num(i.stored);
      return { ...r, this_period: thisPeriod, stored: st !== null && Number.isFinite(st) ? r2(Math.max(0, st)) : r.stored };
    }),
  );
}

// ------------------------------------------------------------------ aging

export type Aging = { current: number; d30: number; d60: number; d90: number; d90p: number };
export function agingOf(rows: Pick<InvoiceRow, "due_date" | "status" | "balance">[], today = todayIso()): Aging {
  const a: Aging = { current: 0, d30: 0, d60: 0, d90: 0, d90p: 0 };
  for (const r of rows) {
    if (!["sent", "partial"].includes(r.status) || r.balance <= 0) continue;
    const d = daysLate(r, today);
    if (d <= 0) a.current += r.balance;
    else if (d <= 30) a.d30 += r.balance;
    else if (d <= 60) a.d60 += r.balance;
    else if (d <= 90) a.d90 += r.balance;
    else a.d90p += r.balance;
  }
  return { current: r2(a.current), d30: r2(a.d30), d60: r2(a.d60), d90: r2(a.d90), d90p: r2(a.d90p) };
}
