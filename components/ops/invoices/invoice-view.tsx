import { Mail, Phone } from "lucide-react";
import { KIND_LABEL, termsText } from "@/lib/ops/billing";
import { docAddress, type InvoiceDoc } from "@/lib/ops/invoice-doc";

// One invoice the way the customer sees it: on their private link, and as the preview on the contractor's screen.
// A pay application shows its summary (lines 1 to 9) and the continuation sheet.

const money = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v.toLocaleString("en-US", { style: "currency", currency: "USD" }));
const day = (d: string | null | undefined) => (d ? new Date(`${d.slice(0, 10)}T12:00:00`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "");
const qtyText = (q: number | null, unit: string | null) => (q === null ? "" : `${q.toLocaleString("en-US", { maximumFractionDigits: 2 })}${unit ? ` ${unit}` : ""}`);
const METHOD: Record<string, string> = { check: "Check", card: "Card", ach: "Bank transfer", cash: "Cash", financing: "Financing", other: "Payment" };

export function InvoiceView({ d, logo, actions, header = true }: { d: InvoiceDoc; logo: string | null; actions?: React.ReactNode; header?: boolean }) {
  const i = d.invoice;
  const aia = i.kind === "aia";
  const where = docAddress(d.property);
  const showQty = d.lines.some((l) => l.qty !== null && l.rate !== null);
  return (
    <div className="inv col" style={{ gap: 16 }}>
      {header ? (
        <header className="prop-head">
          {logo ? <img src={logo} alt={d.company.name} className="lead-logo" /> : <b className="lead-name">{d.company.name}</b>}
          <span className="col tight prop-contact">
            {d.company.phone ? <a href={`tel:${d.company.phone}`}><Phone size={13} /> {d.company.phone}</a> : null}
            {d.company.email ? <a href={`mailto:${d.company.email}`}><Mail size={13} /> {d.company.email}</a> : null}
          </span>
        </header>
      ) : null}

      <section className="inv-top">
        <span className="col tight" style={{ minWidth: 0 }}>
          <span className="eyebrow">{aia ? `Pay application #${i.app_no ?? 1} · Invoice #${i.number}` : `${i.kind === "standard" ? "Invoice" : KIND_LABEL[i.kind]} #${i.number}`}</span>
          <h1 className="h1" style={{ margin: "4px 0" }}>{i.title || KIND_LABEL[i.kind]}</h1>
          <span className="muted small">For {d.customer?.name ?? "you"}{where ? ` · ${where}` : ""}</span>
        </span>
        <span className="inv-due">
          <span className="tiny faint">{i.status === "paid" ? "Paid in full" : i.status === "void" ? "Void" : "Amount due"}</span>
          <b>{money(i.status === "void" ? 0 : i.balance)}</b>
          {i.status !== "paid" && i.status !== "void" && i.due_date ? <span className="tiny muted">{i.due_date === i.issue_date ? "Due on receipt" : `Due ${day(i.due_date)}`}</span> : null}
        </span>
      </section>

      {i.status === "void" ? <div className="alert warn small"><span>This invoice was cancelled{i.voided_at ? ` on ${day(i.voided_at)}` : ""}. Nothing is owed on it.</span></div> : null}
      {i.status === "paid" ? <div className="alert ok small"><span>Paid in full. Thank you!</span></div> : null}

      <section className="inv-facts">
        <span><i>Date</i>{day(i.issue_date)}</span>
        {!aia ? <span><i>Terms</i>{termsText(i.due_date && i.issue_date ? Math.round((Date.parse(i.due_date) - Date.parse(i.issue_date)) / 86400000) : 0)}</span> : null}
        {aia ? <span><i>Period to</i>{day(i.period_to ?? i.issue_date)}</span> : null}
        {d.job ? <span><i>Job</i>#{d.job.number}{d.job.title ? ` ${d.job.title}` : ""}</span> : null}
        {i.po ? <span><i>PO</i>{i.po}</span> : null}
        {aia && d.billing?.project_no ? <span><i>Project no.</i>{d.billing.project_no}</span> : null}
      </section>

      {aia ? <PayApp d={d} /> : (
        <section className="inv-lines card">
          <div className="tbl-wrap">
            <table className="tbl">
              <thead>
                <tr><th>Description</th>{showQty ? <><th className="num">Qty</th><th className="num">Rate</th></> : null}<th className="num">Amount</th></tr>
              </thead>
              <tbody>
                {d.lines.map((l, k) => (
                  <tr key={l.id ?? k} className={l.kind === "less" ? "inv-less" : undefined}>
                    <td><b>{l.name}</b>{l.detail ? <div className="tiny muted prop-desc">{l.detail}</div> : null}</td>
                    {showQty ? <><td className="num">{l.rate !== null ? qtyText(l.qty, l.unit) : ""}</td><td className="num">{l.rate !== null ? money(l.rate) : ""}</td></> : null}
                    <td className="num">{money(l.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="inv-totals">
            {i.tax > 0 || i.subtotal !== i.total ? <span><i>Subtotal</i>{money(i.subtotal)}</span> : null}
            {i.tax > 0 ? <span><i>Sales tax{i.tax_note ? ` (${i.tax_note})` : ""}</i>{money(i.tax)}</span> : null}
            <span className="big"><i>Total</i>{money(i.total)}</span>
            {i.paid > 0 ? <span><i>Paid</i>−{money(i.paid)}</span> : null}
            {i.paid > 0 && i.status !== "void" ? <span className="big"><i>Balance due</i>{money(i.balance)}</span> : null}
          </div>
        </section>
      )}

      {d.payments.length ? (
        <section className="col" style={{ gap: 6 }}>
          <span className="eyebrow">Payments received</span>
          {d.payments.map((p, k) => (
            <div key={k} className="row between small inv-pay"><span>{day(p.received_on)} · {METHOD[p.method] ?? "Payment"}</span><b>{money(p.amount)}</b></div>
          ))}
        </section>
      ) : null}

      {i.memo ? <p className="prop-intro small">{i.memo}</p> : null}
      {d.company.pay_note && i.status !== "paid" && i.status !== "void" ? (
        <section className="inv-paynote"><span className="eyebrow">How to pay</span><span className="small prop-desc">{d.company.pay_note}</span></section>
      ) : null}
      {actions}
      {d.company.address || d.company.license_no || d.company.website ? (
        <footer className="tiny faint center">{[d.company.name, d.company.address, d.company.license_no ? `License ${d.company.license_no}` : null, d.company.website].filter(Boolean).join(" · ")}</footer>
      ) : null}
    </div>
  );
}

function PayApp({ d }: { d: InvoiceDoc }) {
  const i = d.invoice;
  const a = i.aia;
  const b = d.billing;
  const pct = (v: number, of: number) => (of ? `${Math.round((v / of) * 1000) / 10}%` : "0%");
  const rows = d.lines.map((l) => {
    const c = l.scheduled ?? 0;
    const g = (l.prev_done ?? 0) + (l.this_period ?? 0) + (l.stored ?? 0);
    return { l, c, g };
  });
  const tc = rows.reduce((s, r) => s + r.c, 0);
  const tg = rows.reduce((s, r) => s + r.g, 0);
  return (
    <>
      {b && (b.project_name || b.owner_name || b.architect || b.contract_for) ? (
        <section className="inv-facts">
          {b.project_name ? <span><i>Project</i>{b.project_name}</span> : null}
          {b.owner_name ? <span><i>Owner</i>{b.owner_name}</span> : null}
          {b.architect ? <span><i>Architect</i>{b.architect}</span> : null}
          {b.contract_for ? <span><i>Contract for</i>{b.contract_for}</span> : null}
          {b.contract_date ? <span><i>Contract date</i>{day(b.contract_date)}</span> : null}
        </section>
      ) : null}
      {a ? (
        <section className="card inv-g702">
          <span className="eyebrow">Application for payment</span>
          <Row n="1" t="Original contract sum" v={a.contract} />
          <Row n="2" t="Net change by change orders" v={a.changes} />
          <Row n="3" t="Contract sum to date" v={a.contract_to_date} />
          <Row n="4" t="Total completed and stored to date" v={a.completed_to_date} />
          <Row n="5" t={`Retainage (${a.ret_pct}%)`} v={a.ret_total} />
          <Row n="6" t="Total earned less retainage" v={a.earned_less_ret} />
          <Row n="7" t="Less previous certificates for payment" v={a.prev_certs} />
          <Row n="8" t="Current payment due" v={a.due} strong />
          <Row n="9" t="Balance to finish, including retainage" v={a.balance_to_finish} />
        </section>
      ) : null}
      <section className="card col" style={{ gap: 8 }}>
        <span className="eyebrow">Continuation sheet</span>
        <div className="tbl-wrap">
          <table className="tbl inv-g703">
            <thead>
              <tr><th>Work</th><th className="num">Scheduled</th><th className="num">Before</th><th className="num">This period</th><th className="num">Stored</th><th className="num">To date</th><th className="num">%</th><th className="num">Left</th></tr>
            </thead>
            <tbody>
              {rows.map(({ l, c, g }, k) => (
                <tr key={l.id ?? k}>
                  <td><b>{l.name}</b>{l.detail ? <div className="tiny muted">{l.detail}</div> : null}</td>
                  <td className="num">{money(c)}</td>
                  <td className="num">{money(l.prev_done ?? 0)}</td>
                  <td className="num">{money(l.this_period ?? 0)}</td>
                  <td className="num">{money(l.stored ?? 0)}</td>
                  <td className="num">{money(g)}</td>
                  <td className="num">{pct(g, c)}</td>
                  <td className="num">{money(c - g)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr><td>Totals</td><td className="num">{money(tc)}</td><td className="num">{money(rows.reduce((s, r) => s + (r.l.prev_done ?? 0), 0))}</td><td className="num">{money(rows.reduce((s, r) => s + (r.l.this_period ?? 0), 0))}</td><td className="num">{money(rows.reduce((s, r) => s + (r.l.stored ?? 0), 0))}</td><td className="num">{money(tg)}</td><td className="num">{pct(tg, tc)}</td><td className="num">{money(tc - tg)}</td></tr>
            </tfoot>
          </table>
        </div>
      </section>
    </>
  );
}

function Row({ n, t, v, strong }: { n: string; t: string; v: number; strong?: boolean }) {
  return (
    <div className={`inv-g702-row${strong ? " strong" : ""}`}>
      <span className="n">{n}</span>
      <span className="t">{t}</span>
      <span className="v">{money(v)}</span>
    </div>
  );
}
