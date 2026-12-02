import { redirect } from "next/navigation";
import { requireEmployee } from "@/lib/session";
import { dateShort, money } from "@/lib/format";
import { atRisk, buckets, cleanMonth, isSampleMonth, loadCommissions, loadRates, monthName, riskFirst, riskText, sampleBuckets, whatSold, type CommRow } from "@/lib/commissions";
import { PrintButton } from "@/components/print-button";
import { TopBar } from "@/components/ui";

export const metadata = { title: "Commission statement" };
export const dynamic = "force-dynamic";

/**
 * The month-end commission statement Al prints and sends with each rep's check (0128). Admins only.
 * ?m=2026-12&rep=<id>, or rep=all for every rep on commission (one page each).
 */
export default async function CommissionStatementPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireEmployee();
  if (profile.role !== "admin") redirect("/commissions");
  const m = cleanMonth(sp.m);
  const one = sp.rep && /^[0-9a-f-]{36}$/i.test(sp.rep) ? sp.rep : null;
  // A month before the plan started shows as a sample statement: that month's orders, never owed (0129).
  const rates = await loadRates(supabase);
  const sample = isSampleMonth(m, rates);
  const [{ rows, error }, { data: reps }] = await Promise.all([
    loadCommissions(supabase, one, sample ? `${m}-01` : null),
    supabase.from("commission_reps").select("user_id, foam_per_set, active, profile:profiles(full_name, email)"),
  ]);
  if (error) return <main className="shell"><TopBar title="Commission statement" back="/commissions/admin" /><div className="alert err">{error}</div></main>;
  type Rep = { user_id: string; foam_per_set: number; active: boolean; profile: { full_name: string | null; email: string | null } | null };
  const list = ((reps ?? []) as unknown as Rep[])
    .filter((r) => (one ? r.user_id === one : r.active || rows.some((x) => x.rep_id === r.user_id)))
    .map((r) => ({ ...r, name: r.profile?.full_name || r.profile?.email || "Rep" }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const label = monthName(m);
  const printed = new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "America/Chicago" });
  const psf = Object.entries(rates.batt_psf).map(([r, v]) => `R-${r} $${v}`).join(" · ");

  const table = (list: CommRow[], paidCol: boolean) => (
    <div className="paper-table-wrap">
      <table className="paper-table">
        <thead>
          <tr><th>Order</th><th>Customer</th><th>What sold</th><th>Completed</th>{paidCol ? <th>Paid</th> : <th>Due</th>}<th className="r">Commission</th></tr>
        </thead>
        <tbody>
          {riskFirst(list, rates).map((r) => (
            <tr key={r.order_id} className={atRisk(r, rates) ? "comm-risk" : undefined}>
              <td className="strong">#{r.order_no}{r.invoice_no ? <div className="muted">Inv {r.invoice_no}</div> : null}</td>
              <td>{r.company_name}</td>
              <td className="muted">{whatSold(r, money)}{r.status === "forfeited" ? <div>{r.reason}</div> : null}{atRisk(r, rates) ? <div className="comm-risk-note">{riskText(r, rates)}</div> : null}</td>
              <td>{dateShort(r.completed_on)}</td>
              <td>{paidCol ? (r.paid_on ? dateShort(r.paid_on) : "") : dateShort(r.due_on)}</td>
              <td className="r strong">{money(r.commission)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr><td colSpan={5} className="strong">Total</td><td className="r strong">{money(list.reduce((s, r) => s + r.commission, 0))}</td></tr>
        </tfoot>
      </table>
    </div>
  );

  return (
    <main className="shell">
      <div className="row no-print" style={{ gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <TopBar title={`Commission statement${one ? "" : "s"} · ${label}`} back={`/commissions/admin?m=${m}`} />
      </div>
      <div className="row no-print" style={{ gap: 8, alignItems: "center", marginBottom: 12 }}>
        <PrintButton label="Print / save PDF" />
        <span className="small muted">{list.length} {list.length === 1 ? "statement" : "statements"}, one page each.</span>
      </div>
      {list.length === 0 ? <p className="muted">No reps on commission.</p> : null}
      {list.map((rep) => {
        const b = (sample ? sampleBuckets : buckets)(rows.filter((r) => r.rep_id === rep.user_id), m);
        return (
          <article key={rep.user_id} className="paper comm-statement">
            <header className="paper-head">
              <div>
                <div className="paper-brand">AMBIT <span>POLYURETHANE</span> <i>COMMISSION STATEMENT{sample ? " · SAMPLE, NOT OWED" : ""}</i></div>
                <h1>{rep.name}</h1>
                <div className="paper-sub">{label}</div>
              </div>
              <dl className="paper-kv">
                <dt>Month</dt><dd>{label}</dd>
                <dt>Foam rate</dt><dd>{money(rep.foam_per_set)} per set</dd>
                <dt>Printed</dt><dd>{printed}</dd>
              </dl>
            </header>
            {sample ? (
              <p className="paper-warn">
                Sample: commissions start {monthName(rates.start.slice(0, 7))}. This shows what {label}&apos;s completed orders would pay under the plan and where each
                stands today. Nothing on this page is owed.
              </p>
            ) : null}
            <div className="paper-tiles">
              <div><span>{sample ? "Customer paid" : "Commission earned"}</span><b>{money(b.earnedT)}</b><span>{b.earned.length} {b.earned.length === 1 ? "order" : "orders"} {sample ? "paid so far" : `paid in ${label}`}</span></div>
              <div><span>Still pending</span><b>{money(b.pendingT)}</b><span>{b.pending.length} waiting on the customer</span></div>
              <div><span>No commission</span><b>{money(b.forfeitedT)}</b><span>Paid over {rates.late_days} days past due</span></div>
              {sample ? (
                <div><span>All {label} orders</span><b>{money(b.earnedT + b.pendingT + b.forfeitedT)}</b><span>{b.earned.length + b.pending.length + b.forfeited.length} completed in {label}</span></div>
              ) : (
                <div><span>This check</span><b>{money(b.earnedT)}</b><span>Commission earned</span></div>
              )}
            </div>
            <h2>{sample ? `${label} orders the customer paid` : `Earned in ${label}`}</h2>
            {b.earned.length ? table(b.earned, true) : <p className="paper-notes">{sample ? "None paid yet." : `No customer payments in ${label}.`}</p>}
            {b.forfeited.length ? (<><h2>No commission (more than {rates.late_days} days past due)</h2>{table(b.forfeited, true)}</>) : null}
            {b.pending.length ? (
              <>
                <h2>Pending: paid when the customer pays</h2>
                {b.pending.some((r) => atRisk(r, rates)) ? (
                  <p className="paper-warn comm-risk-warn">
                    Orders in red are more than {rates.warn_days} days past due. The commission will be lost if the customer goes {rates.late_days} days past due.
                  </p>
                ) : null}
                {table(b.pending, false)}
              </>
            ) : null}
            <p className="paper-foot">
              Rates: foam {money(rep.foam_per_set)} a set (2 drums; a tote is 5 drums) · batts per sq ft {psf} · blow-in {money(rates.blowin_per_bag)} a bag from{" "}
              {dateShort(rates.blowin_start)} · everything else {rates.other_pct}% of the sale price. Commission is earned when the customer pays, and isn&apos;t paid
              when they pay more than {rates.late_days} days past due (red from {rates.warn_days} days past due). Questions: ask Al.
            </p>
          </article>
        );
      })}
    </main>
  );
}
