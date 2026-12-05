"use client";

import Link from "next/link";
import { useState } from "react";
import {
  Ban,
  CircleCheck,
  Copy,
  ExternalLink,
  FileDown,
  FileSpreadsheet,
  HandCoins,
  MessageSquare,
  Plus,
  RefreshCw,
  Send,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { KIND_LABEL, METHODS, pillOf, r2, termsText, todayIso, type InvKind, type InvLine, type InvStatus, type LineKind } from "@/lib/ops/billing";
import { PayAppForm, type PayAppBase } from "@/components/ops/invoices/pay-app-form";
import { deleteDraft, recordPayment, removePayment, retryQbo, saveDraft, savePayApp, sendInvoice, voidInvoice } from "../actions";

const money = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });
const day = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" }) : "");
const METHOD_LABEL: Record<string, string> = Object.fromEntries(METHODS.map((m) => [m.key, m.label]));

type Inv = {
  id: string;
  number: number;
  kind: InvKind;
  status: InvStatus;
  title: string | null;
  issue_date: string;
  due_date: string | null;
  terms_days: number | null;
  po: string | null;
  memo: string | null;
  subtotal: number;
  tax: number;
  tax_note: string | null;
  total: number;
  paid: number;
  balance: number;
  app_no: number | null;
  sent_at: string | null;
  sent_to: string | null;
  viewed_at: string | null;
  voided_at: string | null;
  void_reason: string | null;
  qbo_id: string | null;
  qbo_sync: string | null;
  qbo_error: string | null;
  created_at: string;
};
type Pay = { id: string; amount: number; method: string; reference: string | null; received_on: string; note: string | null; source: string; qbo_sync: string | null; qbo_error: string | null; created_by_name: string | null };
type Customer = { id: string; name: string; email: string | null; phone: string | null } | null;

export function InvoiceScreen({
  inv,
  lines,
  payments,
  customer,
  job,
  link,
  emailReady,
  taxRate,
  qbo,
  payApp,
  preview,
}: {
  inv: Inv;
  lines: InvLine[];
  payments: Pay[];
  customer: Customer;
  job: { id: string; number: number; title: string | null } | null;
  link: string | null;
  emailReady: boolean;
  taxRate: number | null;
  qbo: boolean;
  payApp: PayAppBase | null;
  preview: React.ReactNode;
}) {
  const [dialog, setDialog] = useState<null | "send" | "pay" | "void" | "delete">(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const draft = inv.status === "draft";
  const pill = pillOf(inv);
  const aia = inv.kind === "aia";
  const open = inv.status === "sent" || inv.status === "partial";
  const reload = (msg?: string) => {
    const u = new URL(window.location.href);
    u.searchParams.delete("err");
    if (msg) u.searchParams.set("msg", msg);
    else u.searchParams.delete("msg");
    window.location.href = u.toString();
  };
  const run = async (fn: () => Promise<{ ok: boolean; error?: string; message?: string }>, after?: (m?: string) => void) => {
    setBusy(true);
    setNote(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) return setNote({ ok: false, text: r.error ?? "That didn't work." });
    if (after) after(r.message);
    else reload(r.message);
  };

  return (
    <div className="job-grid inv-grid">
      <div className="col" style={{ gap: 14, minWidth: 0 }}>
        {draft && !aia ? <DraftEditor inv={inv} lines={lines} taxRate={taxRate} onSaved={(m) => reload(m)} /> : null}
        {draft && aia && payApp ? (
          <section className="card col" style={{ gap: 10 }}>
            <b>Change the pay application</b>
            <PayAppForm base={payApp} busy={busy} submitLabel="Save changes" onSubmit={(v) => void run(() => savePayApp(inv.id, v))} />
          </section>
        ) : null}
        <div className="col" style={{ gap: 6 }}>
          <span className="eyebrow">{draft ? "What the customer will see (after you save)" : "What the customer sees"}</span>
          {preview}
        </div>
      </div>

      <aside className="col" style={{ gap: 14, minWidth: 0 }}>
        <section className="card col" style={{ gap: 10 }}>
          <div className="row between" style={{ gap: 8 }}>
            <span className="col tight" style={{ minWidth: 0 }}>
              <span className="eyebrow">{aia ? `Pay app #${inv.app_no} · invoice #${inv.number}` : `${KIND_LABEL[inv.kind]} #${inv.number}`}</span>
              <b className="ellipsis">{customer?.name ?? "Customer"}</b>
            </span>
            <span className={pill.cls}>{pill.label}</span>
          </div>
          <div className="inv-side-amt">
            <span className="tiny faint">{inv.status === "paid" ? "Paid" : inv.status === "void" ? "Void" : draft ? "Total" : "Still owed"}</span>
            <b>{money(draft || inv.status === "paid" ? inv.total : inv.status === "void" ? 0 : inv.balance)}</b>
            {inv.paid > 0 && inv.status !== "paid" ? <span className="tiny muted">{money(inv.paid)} of {money(inv.total)} paid</span> : null}
          </div>
          <span className="tiny muted">
            {draft ? "Draft: only your team can see it." : inv.status === "void" ? `Voided ${day(inv.voided_at)}${inv.void_reason ? `: ${inv.void_reason}` : ""}` : `Sent ${day(inv.sent_at)}${inv.sent_to ? ` to ${inv.sent_to}` : ""}${inv.viewed_at ? ` · opened ${day(inv.viewed_at)}` : " · not opened yet"}`}
            {inv.due_date && !draft && inv.status !== "void" && inv.status !== "paid" ? ` · ${inv.due_date === inv.issue_date ? "due on receipt" : `due ${day(inv.due_date)}`}` : ""}
          </span>
          {job ? <Link className="small" href={`/ops/jobs/${job.id}`}>Job #{job.number}{job.title ? ` · ${job.title}` : ""}</Link> : null}

          {note ? <div className={`alert ${note.ok ? "ok" : "err"} small`} role={note.ok ? "status" : "alert"}><span>{note.text}</span></div> : null}

          <div className="col" style={{ gap: 8 }}>
            {draft ? <button type="button" className="btn" onClick={() => setDialog("send")}><Send size={16} /> Send it</button> : null}
            {open ? <button type="button" className="btn" onClick={() => setDialog("pay")}><HandCoins size={16} /> Record a payment</button> : null}
            {!draft && inv.status !== "void" ? <button type="button" className="btn dark" onClick={() => setDialog("send")}><Send size={15} /> Send again</button> : null}
            <div className="row wrap" style={{ gap: 8 }}>
              <a className="btn sm dark" href={`/ops/invoices/${inv.id}/pdf`} target="_blank" rel="noopener"><FileDown size={15} /> PDF</a>
              {aia ? <a className="btn sm dark" href={`/ops/invoices/${inv.id}/xlsx`}><FileSpreadsheet size={15} /> Excel</a> : null}
              {link ? <a className="btn sm dark" href={link} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Their link</a> : null}
            </div>
            {link && !draft ? (
              <div className="q-link">
                <input className="input sm" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Invoice link" />
                <button type="button" className="btn sm dark" onClick={() => void navigator.clipboard?.writeText(link)} aria-label="Copy link"><Copy size={14} /></button>
              </div>
            ) : null}
          </div>
        </section>

        {!draft ? (
          <section className="card col" style={{ gap: 8 }}>
            <b>Payments</b>
            {payments.length ? payments.map((p) => (
              <div key={p.id} className="row between small inv-pay" style={{ gap: 8 }}>
                <span className="col tight" style={{ minWidth: 0 }}>
                  <span>{day(p.received_on)} · {METHOD_LABEL[p.method] ?? "Payment"}{p.reference ? ` #${p.reference}` : ""}</span>
                  <span className="tiny faint">{p.source === "quickbooks" ? "From QuickBooks" : `Recorded by ${p.created_by_name ?? "your team"}`}{p.note ? ` · ${p.note}` : ""}{qbo && p.source === "ops" ? (p.qbo_sync === "synced" ? " · in QuickBooks" : p.qbo_sync === "error" ? " · QuickBooks problem" : p.qbo_sync === "off" ? " · not in QuickBooks" : " · QuickBooks: waiting") : ""}</span>
                </span>
                <span className="row" style={{ gap: 6, flex: "none" }}>
                  <b>{money(p.amount)}</b>
                  {p.source === "ops" ? <button type="button" className="iconbtn" disabled={busy} aria-label="Remove this payment" title="Remove this payment" onClick={() => { if (window.confirm(`Remove the ${money(p.amount)} payment from ${day(p.received_on)}?`)) void run(() => removePayment(p.id)); }}><Trash2 size={14} /></button> : null}
                </span>
              </div>
            )) : <span className="small muted">None yet.</span>}
          </section>
        ) : null}

        <QboCard inv={inv} qbo={qbo} busy={busy} onRetry={() => void run(() => retryQbo(inv.id))} />

        {draft ? (
          <button type="button" className="btn sm ghost danger-text" onClick={() => setDialog("delete")}><Trash2 size={14} /> Delete this draft</button>
        ) : inv.status !== "void" && !payments.length ? (
          <button type="button" className="btn sm ghost danger-text" onClick={() => setDialog("void")}><Ban size={14} /> Void this invoice</button>
        ) : null}
      </aside>

      {dialog === "send" ? <SendDialog inv={inv} customer={customer} emailReady={emailReady} onClose={() => (inv.status === "draft" ? setDialog(null) : setDialog(null))} onDone={() => reload()} /> : null}
      {dialog === "pay" ? <PayDialog inv={inv} onClose={() => setDialog(null)} onDone={(m) => reload(m)} /> : null}
      {dialog === "void" ? (
        <VoidDialog inv={inv} busy={busy} onClose={() => setDialog(null)} onGo={(reason) => void run(() => voidInvoice(inv.id, reason))} />
      ) : null}
      {dialog === "delete" ? (
        <Dialog title={`Delete draft #${inv.number}?`} onClose={() => setDialog(null)}>
          <span className="small muted">It was never sent, so nobody else has seen it. This can&apos;t be undone (you can make it again from the job).</span>
          <button type="button" className="btn danger" disabled={busy} onClick={() => void run(() => deleteDraft(inv.id), () => { window.location.href = job ? `/ops/jobs/${job.id}` : "/ops/invoices"; })}>{busy ? "Deleting…" : "Delete it"}</button>
        </Dialog>
      ) : null}
    </div>
  );
}

function QboCard({ inv, qbo, busy, onRetry }: { inv: Inv; qbo: boolean; busy: boolean; onRetry: () => void }) {
  if (!qbo) {
    return <span className="tiny faint">QuickBooks isn&apos;t connected. <Link href="/ops/settings/invoices">Connect it</Link> and sent invoices go over on their own.</span>;
  }
  if (inv.status === "draft") return <span className="tiny faint">Goes to QuickBooks when you send it.</span>;
  const s = inv.qbo_sync;
  return (
    <section className="card col" style={{ gap: 6 }}>
      <b className="small">QuickBooks</b>
      {s === "synced" ? (
        <span className="small ok-text"><CircleCheck size={14} style={{ verticalAlign: -2 }} /> {inv.status === "void" ? "Voided in QuickBooks too." : "In QuickBooks. Payments there come back here on their own."}</span>
      ) : s === "error" ? (
        <>
          <span className="small warn-text"><TriangleAlert size={14} style={{ verticalAlign: -2 }} /> QuickBooks didn&apos;t take it.</span>
          {inv.qbo_error ? <span className="tiny muted">{inv.qbo_error}</span> : null}
          <button type="button" className="btn sm dark" disabled={busy} onClick={onRetry}><RefreshCw size={14} /> Try again</button>
        </>
      ) : s === "off" ? (
        <>
          <span className="small muted">Not in QuickBooks: it was sent before QuickBooks was connected. If it isn&apos;t in QuickBooks already, send it now.</span>
          <button type="button" className="btn sm dark" disabled={busy} onClick={onRetry}><RefreshCw size={14} /> Send it to QuickBooks</button>
        </>
      ) : (
        <>
          <span className="small muted">On its way (it goes within a minute or two).</span>
          <button type="button" className="btn sm dark" disabled={busy} onClick={onRetry}><RefreshCw size={14} /> Send now</button>
        </>
      )}
    </section>
  );
}

function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className="ops-modal-card col jb-dlg" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between"><b>{title}</b><button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ the draft editor

type EditLine = { key: string; kind: LineKind; job_line_id: string | null; sov_key: string | null; name: string; detail: string; qty: string; unit: string; rate: string; amount: string };
const numOf = (v: string) => {
  const t = v.replace(/[$,\s]/g, "");
  if (!t) return null;
  const x = Number(t);
  return Number.isFinite(x) ? x : null;
};
let seq = 0;
const toEdit = (l: InvLine): EditLine => ({
  key: `l${seq++}`,
  kind: l.kind,
  job_line_id: l.job_line_id,
  sov_key: l.sov_key,
  name: l.name,
  detail: l.detail ?? "",
  qty: l.qty !== null && l.rate !== null ? String(l.qty) : "",
  unit: l.qty !== null && l.rate !== null ? l.unit ?? "" : "",
  rate: l.qty !== null && l.rate !== null ? String(l.rate) : "",
  amount: l.qty !== null && l.rate !== null ? "" : l.amount.toFixed(2),
});
const amountOf = (l: EditLine) => {
  const q = numOf(l.qty);
  const r = numOf(l.rate);
  if (q !== null && r !== null && !l.amount.trim()) return r2(q * r);
  return r2(numOf(l.amount) ?? (q !== null && r !== null ? q * r : 0));
};

function DraftEditor({ inv, lines, taxRate, onSaved }: { inv: Inv; lines: InvLine[]; taxRate: number | null; onSaved: (m?: string) => void }) {
  const [rows, setRows] = useState<EditLine[]>(() => (lines.length ? lines.map(toEdit) : [toEdit({ kind: "item", job_line_id: null, sov_key: null, name: "", detail: null, qty: null, unit: null, rate: null, amount: 0 })]));
  const [title, setTitle] = useState(inv.title ?? "");
  const [issue, setIssue] = useState(inv.issue_date);
  const [terms, setTerms] = useState(String(inv.terms_days ?? 0));
  const [po, setPo] = useState(inv.po ?? "");
  const [memo, setMemo] = useState(inv.memo ?? "");
  const [tax, setTax] = useState(inv.tax ? inv.tax.toFixed(2) : "");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const subtotal = r2(rows.reduce((s, l) => s + amountOf(l), 0));
  const taxNum = numOf(tax) ?? 0;
  const set = (key: string, k: keyof EditLine, v: string) => setRows((p) => p.map((l) => (l.key === key ? { ...l, [k]: v } : l)));
  const termOpts = [0, 10, 15, 30, 45, 60];
  const save = async () => {
    setBusy(true);
    setErr(null);
    const r = await saveDraft(inv.id, { title, issue_date: issue, terms_days: terms, po, memo, tax, lines: rows.map(({ key: _k, ...l }) => { void _k; return l; }) });
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "That didn't save.");
    onSaved("Saved.");
  };
  return (
    <section className="card col inv-edit" style={{ gap: 12 }}>
      <div className="row between" style={{ gap: 8 }}><b>Draft</b><span className="tiny faint">Change anything, then Save. Send it when it looks right.</span></div>
      <label className="field"><span className="label">Title</span><input className="input sm" value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} /></label>
      <div className="row wrap" style={{ gap: 10 }}>
        <label className="field" style={{ flex: "1 1 140px" }}><span className="label">Invoice date</span><input className="input sm" type="date" value={issue} onChange={(e) => setIssue(e.target.value)} /></label>
        <label className="field" style={{ flex: "1 1 140px" }}>
          <span className="label">Terms</span>
          <select className="input sm" value={terms} onChange={(e) => setTerms(e.target.value)}>
            {[...new Set([...termOpts, Number(terms) || 0])].sort((a, b) => a - b).map((d) => <option key={d} value={d}>{termsText(d)}</option>)}
          </select>
        </label>
        <label className="field" style={{ flex: "1 1 140px" }}><span className="label">PO (optional)</span><input className="input sm" value={po} maxLength={60} onChange={(e) => setPo(e.target.value)} /></label>
      </div>

      <div className="col inv-elines" style={{ gap: 8 }}>
        {rows.map((l) => (
          <div key={l.key} className={`inv-eline${l.kind === "less" ? " less" : ""}`}>
            <div className="row" style={{ gap: 6 }}>
              <input className="input sm grow" value={l.name} placeholder="What it's for" maxLength={300} onChange={(e) => set(l.key, "name", e.target.value)} aria-label="Line description" />
              <button type="button" className="iconbtn" aria-label="Remove this line" onClick={() => setRows((p) => p.filter((x) => x.key !== l.key))}><X size={15} /></button>
            </div>
            <input className="input sm" value={l.detail} placeholder="Details (optional)" maxLength={600} onChange={(e) => set(l.key, "detail", e.target.value)} aria-label="Line details" />
            <div className="row wrap" style={{ gap: 6, alignItems: "center" }}>
              {l.kind === "item" ? (
                <>
                  <input className="input sm inv-n" inputMode="decimal" value={l.qty} placeholder="Qty" onChange={(e) => set(l.key, "qty", e.target.value)} aria-label="Quantity" />
                  <input className="input sm inv-u" value={l.unit} placeholder="Unit" maxLength={20} onChange={(e) => set(l.key, "unit", e.target.value)} aria-label="Unit" />
                  <span className="faint small">×</span>
                  <input className="input sm inv-n" inputMode="decimal" value={l.rate} placeholder="Rate" onChange={(e) => set(l.key, "rate", e.target.value)} aria-label="Rate" />
                  <span className="faint small">or</span>
                </>
              ) : null}
              <input className="input sm inv-n" inputMode="decimal" value={l.amount} placeholder={numOf(l.qty) !== null && numOf(l.rate) !== null ? money(amountOf(l)) : "Amount"} onChange={(e) => set(l.key, "amount", e.target.value)} aria-label="Amount" />
              <b className="inv-eamt">{money(amountOf(l))}</b>
            </div>
          </div>
        ))}
        <button type="button" className="btn sm dark" style={{ alignSelf: "flex-start" }} onClick={() => setRows((p) => [...p, toEdit({ kind: "item", job_line_id: null, sov_key: null, name: "", detail: null, qty: null, unit: null, rate: null, amount: 0 })])}><Plus size={14} /> Add a line</button>
      </div>

      <div className="pa-sum card">
        <span><i>Subtotal</i>{money(subtotal)}</span>
        <span>
          <i>Sales tax{inv.tax_note ? ` (${inv.tax_note})` : ""}</i>
          <span className="row" style={{ gap: 6, alignItems: "center" }}>
            {taxRate && !taxNum ? <button type="button" className="btn sm dark" onClick={() => setTax(r2((subtotal * taxRate) / 100).toFixed(2))}>Add {taxRate}%</button> : null}
            <input className="input sm inv-n" inputMode="decimal" value={tax} placeholder="$0" onChange={(e) => setTax(e.target.value)} aria-label="Sales tax" />
          </span>
        </span>
        <span className="big"><i>Total</i>{money(r2(subtotal + taxNum))}</span>
      </div>
      <label className="field"><span className="label">Note to the customer (optional)</span><textarea className="textarea" rows={2} maxLength={1500} value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="Thank you for your business!" /></label>
      {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
      <button type="button" className="btn" disabled={busy} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
    </section>
  );
}

// ------------------------------------------------------------------ send, pay, void

function SendDialog({ inv, customer, emailReady, onClose, onDone }: { inv: Inv; customer: Customer; emailReady: boolean; onClose: () => void; onDone: () => void }) {
  const [to, setTo] = useState(inv.sent_to ?? customer?.email ?? "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; error?: string; link?: string; emailed?: string | null; note?: string | null; message?: string } | null>(null);
  const go = async (email: boolean) => {
    setBusy(true);
    const r = await sendInvoice(inv.id, { email, to: to || null, message: msg || null });
    setBusy(false);
    setRes(r);
  };
  const smsBody = (l: string) => `Here's ${inv.kind === "aia" ? `pay application #${inv.app_no}` : `invoice #${inv.number}`}: ${l}`;
  return (
    <Dialog title={inv.status === "draft" ? `Send ${inv.kind === "aia" ? "the pay application" : "the invoice"}` : "Send it again"} onClose={res?.ok ? onDone : onClose}>
      {res?.ok ? (
        <>
          <div className="alert ok small">
            <CircleCheck size={16} style={{ flex: "none", marginTop: 1 }} />
            <span>{res.emailed ? `Emailed to ${res.emailed}, with the PDF attached.` : res.message ?? "Ready to share."}</span>
          </div>
          {res.note ? <div className="alert warn small"><span>{res.note}</span></div> : null}
          {res.link ? (
            <>
              <div className="q-link">
                <input className="input sm" readOnly value={res.link} onFocus={(e) => e.currentTarget.select()} aria-label="Invoice link" />
                <button type="button" className="btn sm dark" onClick={() => void navigator.clipboard?.writeText(res.link!)}><Copy size={14} /> Copy</button>
              </div>
              <div className="row wrap" style={{ gap: 8 }}>
                {customer?.phone ? <a className="btn sm" href={`sms:${customer.phone}?&body=${encodeURIComponent(smsBody(res.link))}`}><MessageSquare size={14} /> Text it</a> : null}
                <a className="btn sm dark" href={res.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> See what they see</a>
              </div>
            </>
          ) : null}
          <button type="button" className="btn sm dark" onClick={onDone}>Done</button>
        </>
      ) : (
        <>
          <span className="small muted">
            {customer?.name ?? "The customer"} gets a private link to {inv.kind === "aia" ? "the pay application (with the Excel file)" : "the invoice"}, and the PDF by email. You&apos;ll see when they open it.
            {inv.status === "draft" ? " Once it's sent it can't be changed (you can void it and make a new one)." : ""}
          </span>
          <label className="field">
            <span className="label">Email</span>
            <input className="input sm" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="customer@email.com" />
          </label>
          <label className="field">
            <span className="label">Message (optional)</span>
            <textarea className="textarea" rows={3} maxLength={1500} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Thanks for choosing us. Here's the invoice for the work we finished today." />
          </label>
          {!emailReady ? <span className="tiny warn-text">Email from the app isn&apos;t set up yet. Use &quot;Just get the link&quot; and text or email it yourself.</span> : null}
          {res && !res.ok ? <div className="alert err small"><span>{res.error}</span></div> : null}
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn sm" disabled={busy || !to || !emailReady} onClick={() => void go(true)}><Send size={14} /> {busy ? "Sending…" : "Email it"}</button>
            <button type="button" className="btn sm dark" disabled={busy} onClick={() => void go(false)}>{inv.status === "draft" ? "Mark sent, just get the link" : "Just get the link"}</button>
          </div>
        </>
      )}
    </Dialog>
  );
}

function PayDialog({ inv, onClose, onDone }: { inv: Inv; onClose: () => void; onDone: (m?: string) => void }) {
  const [amount, setAmount] = useState(String(inv.balance));
  const [method, setMethod] = useState("check");
  const [ref, setRef] = useState("");
  const [date, setDate] = useState(todayIso());
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const a = numOf(amount) ?? 0;
  const go = async () => {
    setBusy(true);
    setErr(null);
    const r = await recordPayment(inv.id, { amount, method, reference: ref, received_on: date, note });
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "That payment didn't save.");
    onDone(r.message);
  };
  return (
    <Dialog title={`Payment on #${inv.number}`} onClose={onClose}>
      <span className="small muted">Owed: <b>{money(inv.balance)}</b>. A part payment is fine: the rest stays open.</span>
      <label className="field"><span className="label">Amount received</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus /></label>
      <div className="row wrap" style={{ gap: 8 }}>
        <label className="field" style={{ flex: "1 1 150px" }}>
          <span className="label">How they paid</span>
          <select className="input sm" value={method} onChange={(e) => setMethod(e.target.value)}>{METHODS.map((m) => <option key={m.key} value={m.key}>{m.label}</option>)}</select>
        </label>
        <label className="field" style={{ flex: "1 1 120px" }}><span className="label">{method === "check" ? "Check #" : "Reference"}</span><input className="input sm" value={ref} maxLength={60} onChange={(e) => setRef(e.target.value)} /></label>
      </div>
      <label className="field"><span className="label">Date received</span><input className="input sm" type="date" value={date} onChange={(e) => setDate(e.target.value)} /></label>
      <label className="field"><span className="label">Note (optional)</span><input className="input sm" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} /></label>
      {a > inv.balance + 0.005 ? <span className="tiny warn-text">That&apos;s more than what&apos;s owed.</span> : null}
      {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
      <button type="button" className="btn" disabled={busy || a <= 0 || a > inv.balance + 0.005} onClick={() => void go()}><HandCoins size={16} /> {busy ? "Saving…" : a >= inv.balance - 0.005 ? "Save: paid in full" : `Save ${money(a)} payment`}</button>
    </Dialog>
  );
}

function VoidDialog({ inv, busy, onClose, onGo }: { inv: Inv; busy: boolean; onClose: () => void; onGo: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Dialog title={`Void #${inv.number}?`} onClose={onClose}>
      <span className="small muted">Voiding keeps it on the books at $0 (the customer&apos;s link will say it was cancelled). {inv.qbo_id ? "It's voided in QuickBooks too." : ""} To bill again, make a new invoice from the job.</span>
      <label className="field"><span className="label">Why (optional)</span><input className="input sm" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="Wrong amount, sent a new one" /></label>
      <button type="button" className="btn danger" disabled={busy} onClick={() => onGo(reason)}><Ban size={15} /> {busy ? "Voiding…" : "Void it"}</button>
    </Dialog>
  );
}
