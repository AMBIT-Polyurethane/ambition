"use client";

import Link from "next/link";
import { useState } from "react";
import { ChevronRight, FileStack, Plus, Receipt, Settings2, X } from "lucide-react";
import { KIND_LABEL, pillOf, type BillingSummary, type InvKind, type InvStatus } from "@/lib/ops/billing";
import { createJobInvoice, createPayApp, saveJobBilling, type BillingInput } from "@/app/(app)/ops/invoices/actions";
import { PayAppForm, type PayAppBase } from "./pay-app-form";

// The money side of one job: what it sold for, what's billed and paid, and the buttons for the next invoice.

const money = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });

export type JobInvoice = { id: string; number: number; kind: InvKind; status: InvStatus; total: number; balance: number; due_date: string | null; app_no: number | null; issue_date: string };
type Billing = { aia: boolean; retainage_pct: number; project_name: string | null; project_no: string | null; owner_name: string | null; owner_address: string | null; architect: string | null; contract_for: string | null; contract_date: string | null; po: string | null };

export function JobBilling({
  jobId,
  jobTitle,
  contract,
  summary,
  invoices,
  billing,
  payApp,
  depositPct,
}: {
  jobId: string;
  jobTitle: string | null;
  contract: { subtotal: number; tax: number; total: number };
  summary: BillingSummary;
  invoices: JobInvoice[];
  billing: Billing;
  payApp: PayAppBase | null;
  depositPct: number | null;
}) {
  const [open, setOpen] = useState<null | "deposit" | "progress" | "final" | "app" | "setup">(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const draftApp = invoices.find((i) => i.kind === "aia" && i.status === "draft");
  const live = invoices.filter((i) => i.status !== "void");
  const nothingLeft = summary.left <= 0.004 && live.length > 0;
  const go = (id?: string) => {
    if (id) window.location.href = `/ops/invoices/${id}`;
  };
  const run = async (fn: () => Promise<{ ok: boolean; error?: string; id?: string }>) => {
    setBusy(true);
    setErr(null);
    const r = await fn();
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "That didn't save.");
    if (r.id) go(r.id);
    else {
      setOpen(null);
      window.location.reload();
    }
  };

  return (
    <section className="card col jb" style={{ gap: 10 }} aria-label="Billing">
      <div className="row between" style={{ gap: 8 }}>
        <b><Receipt size={17} style={{ verticalAlign: -3, marginRight: 6 }} />Billing</b>
        <button type="button" className="iconbtn" onClick={() => setOpen(open === "setup" ? null : "setup")} aria-label="How this job bills" title="How this job bills"><Settings2 size={16} /></button>
      </div>
      <div className="jb-bar" role="img" aria-label={`${money(summary.paid)} paid, ${money(summary.open)} owed, of ${money(summary.contract)}`}>
        <span className="paid" style={{ width: `${pctOf(summary.paid, summary.contract)}%` }} />
        <span className="open" style={{ width: `${pctOf(summary.open, summary.contract)}%` }} />
      </div>
      <div className="jb-nums">
        <span><i>Job total</i>{money(summary.contract)}</span>
        <span><i>Billed</i>{money(summary.billed)}</span>
        <span><i>Paid</i>{money(summary.paid)}</span>
        <span className={summary.open > 0 ? "warn" : undefined}><i>Owed now</i>{money(summary.open)}</span>
        {billing.aia && summary.retainage > 0 ? <span><i>Retainage held</i>{money(summary.retainage)}</span> : null}
        <span><i>{billing.aia ? "Work left to bill" : "Not billed yet"}</i>{money(summary.left)}</span>
      </div>
      {contract.tax > 0 ? <span className="tiny faint">Job total includes {money(contract.tax)} sales tax. Each invoice carries its share.</span> : null}

      {invoices.length ? (
        <div className="col" style={{ gap: 2 }}>
          {invoices.map((i) => {
            const p = pillOf(i);
            return (
              <Link key={i.id} href={`/ops/invoices/${i.id}`} className="row between small jb-inv">
                <span className="ellipsis">#{i.number} {i.kind === "aia" ? `Pay app ${i.app_no ?? ""}` : KIND_LABEL[i.kind]}</span>
                <span className="row" style={{ gap: 6, flex: "none" }}>
                  <b>{money(i.total)}</b>
                  <span className={p.cls}>{p.label}</span>
                  <ChevronRight size={14} className="faint" />
                </span>
              </Link>
            );
          })}
        </div>
      ) : <span className="small muted">Nothing billed yet.</span>}

      {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}

      {billing.aia ? (
        draftApp ? (
          <Link className="btn sm" href={`/ops/invoices/${draftApp.id}`}><FileStack size={15} /> Finish pay application #{draftApp.app_no}</Link>
        ) : payApp && (summary.left > 0.004 || summary.retainage > 0.004 || !live.length) ? (
          <button type="button" className="btn sm" onClick={() => setOpen("app")}><FileStack size={15} /> New pay application (#{payApp.appNo})</button>
        ) : <span className="tiny ok-text">The whole job is billed, retainage too.</span>
      ) : nothingLeft ? (
        <span className="tiny ok-text">The whole job is billed.</span>
      ) : (
        <div className="row wrap" style={{ gap: 8 }}>
          {!live.length ? <button type="button" className="btn sm" onClick={() => setOpen("deposit")}><Plus size={15} /> Deposit</button> : null}
          <button type="button" className="btn sm dark" onClick={() => setOpen("progress")}><Plus size={15} /> Progress bill</button>
          <button type="button" className={`btn sm${live.length ? "" : " dark"}`} onClick={() => setOpen("final")}><Plus size={15} /> {live.length ? "Bill the rest" : "Bill it all"}</button>
        </div>
      )}

      {open === "deposit" || open === "progress" ? (
        <AmountDialog
          kind={open}
          contract={contract}
          left={summary.left}
          depositPct={depositPct}
          busy={busy}
          onClose={() => setOpen(null)}
          onGo={(v) => void run(() => createJobInvoice(jobId, { kind: open, ...v }))}
        />
      ) : null}
      {open === "final" ? (
        <Dialog title={live.length ? "Bill the rest of the job" : "Bill the whole job"} onClose={() => setOpen(null)}>
          <span className="small muted">
            {live.length
              ? `This makes the final invoice: every line of ${jobTitle ? `"${jobTitle}"` : "the job"}, less what earlier invoices billed. It comes to ${money(summary.left)}.`
              : `One invoice for every line of the job: ${money(contract.total)}.`}{" "}
            It starts as a draft, so you can look it over before it goes out.
          </span>
          <button type="button" className="btn" disabled={busy} onClick={() => void run(() => createJobInvoice(jobId, { kind: "final" }))}>{busy ? "Making it…" : "Make the invoice"}</button>
        </Dialog>
      ) : null}
      {open === "app" && payApp ? (
        <Dialog title={`Pay application #${payApp.appNo}`} onClose={() => setOpen(null)} wide>
          <span className="small muted">Type how far along each line is (percent done to date). The app works out this period, retainage and what&apos;s due, and fills in the summary page and continuation sheet. It starts as a draft.</span>
          <PayAppForm base={payApp} busy={busy} submitLabel="Make the pay application" onCancel={() => setOpen(null)} onSubmit={(v) => void run(() => createPayApp(jobId, v))} />
          {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
        </Dialog>
      ) : null}
      {open === "setup" ? <BillingSetup jobId={jobId} billing={billing} hasApps={invoices.some((i) => i.kind === "aia" && i.status !== "void")} hasOther={live.some((i) => ["deposit", "progress", "final"].includes(i.kind))} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}

const pctOf = (v: number, of: number) => (of > 0 ? Math.max(0, Math.min(100, (v / of) * 100)) : 0);

function Dialog({ title, onClose, children, wide }: { title: string; onClose: () => void; children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label={title} onClick={onClose}>
      <div className={`ops-modal-card col jb-dlg${wide ? " jb-wide" : ""}`} style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between"><b>{title}</b><button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {children}
      </div>
    </div>
  );
}

function AmountDialog({ kind, contract, left, depositPct, busy, onClose, onGo }: { kind: "deposit" | "progress"; contract: { subtotal: number; tax: number; total: number }; left: number; depositPct: number | null; busy: boolean; onClose: () => void; onGo: (v: { pct?: string; amount?: string; note?: string }) => void }) {
  const [by, setBy] = useState<"pct" | "amount">("pct");
  const [pct, setPct] = useState(kind === "deposit" && depositPct ? String(depositPct) : kind === "deposit" ? "50" : "");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const p = Number(pct.replace(/[%\s]/g, "")) || 0;
  const a = Number(amount.replace(/[$,\s]/g, "")) || 0;
  const sub = by === "pct" ? Math.round(contract.subtotal * p) / 100 : a;
  const share = contract.subtotal > 0 ? sub / contract.subtotal : 0;
  const tax = Math.round(contract.tax * share * 100) / 100;
  return (
    <Dialog title={kind === "deposit" ? "Bill a deposit" : "Progress bill"} onClose={onClose}>
      <span className="small muted">
        {kind === "deposit" ? "A share of the job, billed up front. The final invoice takes it off." : "Bill part of the job now (work done so far, a draw, a phase). The final invoice takes it off."} Not billed yet: {money(left)}.
      </span>
      <div className="seg" role="tablist">
        <button type="button" role="tab" aria-selected={by === "pct"} className={by === "pct" ? "on" : ""} onClick={() => setBy("pct")}>Percent of the job</button>
        <button type="button" role="tab" aria-selected={by === "amount"} className={by === "amount" ? "on" : ""} onClick={() => setBy("amount")}>Dollar amount</button>
      </div>
      {by === "pct" ? (
        <label className="field"><span className="label">Percent</span><input className="input" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} placeholder="50" autoFocus /></label>
      ) : (
        <label className="field"><span className="label">Amount before tax</span><input className="input" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="2,500" autoFocus /></label>
      )}
      {kind === "progress" ? <label className="field"><span className="label">What it&apos;s for (optional)</span><input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="Walls and attic done" /></label> : null}
      <div className="pa-sum card">
        <span><i>Amount</i>{money(sub)}</span>
        {tax > 0 ? <span><i>Its share of the tax</i>{money(tax)}</span> : null}
        <span className="big"><i>Invoice total</i>{money(sub + tax)}</span>
      </div>
      <button type="button" className="btn" disabled={busy || sub <= 0} onClick={() => onGo(by === "pct" ? { pct, note } : { amount, note })}>{busy ? "Making it…" : "Make the invoice"}</button>
    </Dialog>
  );
}

function BillingSetup({ jobId, billing, hasApps, hasOther, onClose }: { jobId: string; billing: Billing; hasApps: boolean; hasOther: boolean; onClose: () => void }) {
  const [b, setB] = useState<BillingInput>({
    aia: billing.aia,
    retainage_pct: String(billing.retainage_pct || (billing.aia ? 0 : 10)),
    project_name: billing.project_name ?? "",
    project_no: billing.project_no ?? "",
    owner_name: billing.owner_name ?? "",
    owner_address: billing.owner_address ?? "",
    architect: billing.architect ?? "",
    contract_for: billing.contract_for ?? "",
    contract_date: billing.contract_date ?? "",
    po: billing.po ?? "",
  });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const f = (k: keyof BillingInput) => ({ value: b[k] as string, onChange: (e: React.ChangeEvent<HTMLInputElement>) => setB((x) => ({ ...x, [k]: e.target.value })) });
  const save = async () => {
    setBusy(true);
    setErr(null);
    const r = await saveJobBilling(jobId, b);
    setBusy(false);
    if (!r.ok) return setErr(r.error ?? "That didn't save.");
    onClose();
    window.location.reload();
  };
  return (
    <Dialog title="How this job bills" onClose={onClose}>
      <label className="check">
        <input type="checkbox" checked={b.aia} disabled={hasApps && b.aia} onChange={(e) => setB((x) => ({ ...x, aia: e.target.checked }))} />
        <span><b>AIA pay applications</b><br /><span className="tiny muted">For commercial jobs and GCs: bill by percent complete each month with a summary page (G702 style) and continuation sheet (G703 style), with retainage. Exports to Excel.</span></span>
      </label>
      {hasApps && b.aia ? <span className="tiny faint">This job has pay applications, so it stays on AIA billing.</span> : null}
      {!hasApps && b.aia && hasOther ? <span className="tiny warn-text">This job already has regular invoices. Pay applications start from the full job, so void those first or keep regular invoices.</span> : null}
      <label className="field"><span className="label">Customer PO / job number</span><input className="input sm" maxLength={60} {...f("po")} /></label>
      {b.aia ? (
        <>
          <label className="field"><span className="label">Retainage %</span><input className="input sm" inputMode="decimal" {...f("retainage_pct")} /></label>
          <label className="field"><span className="label">Project name</span><input className="input sm" maxLength={200} {...f("project_name")} placeholder="Riverside Medical Office" /></label>
          <div className="row wrap" style={{ gap: 8 }}>
            <label className="field" style={{ flex: "1 1 140px" }}><span className="label">Project no.</span><input className="input sm" maxLength={60} {...f("project_no")} /></label>
            <label className="field" style={{ flex: "1 1 140px" }}><span className="label">Contract date</span><input className="input sm" type="date" {...f("contract_date")} /></label>
          </div>
          <label className="field"><span className="label">Owner</span><input className="input sm" maxLength={200} {...f("owner_name")} placeholder="Who the GC builds for" /></label>
          <label className="field"><span className="label">Owner address</span><input className="input sm" maxLength={300} {...f("owner_address")} /></label>
          <label className="field"><span className="label">Architect</span><input className="input sm" maxLength={200} {...f("architect")} /></label>
          <label className="field"><span className="label">Contract for</span><input className="input sm" maxLength={200} {...f("contract_for")} placeholder="Spray foam insulation" /></label>
        </>
      ) : null}
      {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
      <button type="button" className="btn" disabled={busy || (!hasApps && b.aia && hasOther)} onClick={() => void save()}>{busy ? "Saving…" : "Save"}</button>
    </Dialog>
  );
}
