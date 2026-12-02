import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Eye, Printer, Radio } from "lucide-react";
import { requireEmployee } from "@/lib/session";
import { money } from "@/lib/format";
import { atRisk, buckets, cleanMonth, isSampleMonth, loadCommissions, loadRates, monthName, sampleBuckets, shiftMonth, type CommRow } from "@/lib/commissions";
import { TopBar } from "@/components/ui";
import { CommTable } from "@/components/commissions/comm-table";
import { LiveRefresh } from "@/components/commissions/live";
import { CommRates, CommReps } from "@/components/commissions/comm-settings";

export const metadata = { title: "Commissions" };
export const dynamic = "force-dynamic";

/**
 * Admins only (0128): every rep's commissions for a month, each order's status with a Fix button, the printable
 * month-end statements for the checks, and the rates.
 */
export default async function CommissionsAdminPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireEmployee();
  if (profile.role !== "admin") redirect("/commissions");
  const m = cleanMonth(sp.m);
  const rep = sp.rep && /^[0-9a-f-]{36}$/i.test(sp.rep) ? sp.rep : null;
  // A month before the plan started (Dec 1, 2026) shows as a sample: that month's orders, never owed (0129).
  const rates = await loadRates(supabase);
  const sample = isSampleMonth(m, rates);
  const [{ rows, error }, { data: reps }, { data: staff }] = await Promise.all([
    loadCommissions(supabase, null, sample ? `${m}-01` : null),
    supabase.from("commission_reps").select("user_id, foam_per_set, active"),
    supabase.from("profiles").select("id, full_name, email, job_role").in("role", ["employee", "admin"]).eq("status", "active").order("full_name"),
  ]);
  if (error) return <main className="shell"><TopBar title="Commissions" /><div className="alert err">{error}</div></main>;

  type Rep = { user_id: string; foam_per_set: number; active: boolean };
  type Staff = { id: string; full_name: string | null; email: string | null; job_role: string | null };
  const people = (staff ?? []) as Staff[];
  const nameOf = (id: string) => people.find((p) => p.id === id)?.full_name ?? people.find((p) => p.id === id)?.email ?? "Former employee";
  const repList = ((reps ?? []) as Rep[]).map((r) => ({ ...r, foam_per_set: Number(r.foam_per_set), name: nameOf(r.user_id) })).sort((a, b) => a.name.localeCompare(b.name));
  const label = monthName(m);
  const B = sample ? sampleBuckets : buckets;
  const byRep = (id: string) => B(rows.filter((r) => r.rep_id === id), m);
  const all = B(rows, m);
  const shown: CommRow[] = rep ? rows.filter((r) => r.rep_id === rep) : rows;
  const sb = B(shown, m);
  const paidHead = sample ? `${label} orders the customer paid` : `Earned in ${label}`;
  const pendHead = sample ? `${label} orders still waiting on the customer` : "Pending";
  const lostHead = sample ? `${label} orders with no commission` : `No commission in ${label}`;
  const q = (extra: Record<string, string | null>) => {
    const u = new URLSearchParams();
    const v = { m, rep, ...extra };
    for (const [k, x] of Object.entries(v)) if (x) u.set(k, x);
    return `/commissions/admin?${u.toString()}`;
  };

  return (
    <main className="shell full crm">
      <LiveRefresh />
      <TopBar title="Commissions" />
      <div className="row between wrap" style={{ gap: 10, alignItems: "center" }}>
        <div className="row" style={{ gap: 6, alignItems: "center" }}>
          <Link className="b2 quiet sm" href={q({ m: shiftMonth(m, -1) })} aria-label="Month before"><ChevronLeft size={16} /></Link>
          <b style={{ fontSize: 17, minWidth: 150, textAlign: "center" }}>{label}</b>
          <Link className="b2 quiet sm" href={q({ m: shiftMonth(m, 1) })} aria-label="Next month"><ChevronRight size={16} /></Link>
          <span className="pill ok" title="Updates on its own every minute"><Radio size={13} aria-hidden="true" /> Live</span>
        </div>
        <Link className="btn sm" href={`/commissions/statement?m=${m}&rep=all`} target="_blank"><Printer size={16} /> Print every statement</Link>
      </div>

      {sample ? (
        <div className="alert info" role="status">
          <span>
            <b>Sample month.</b> Commissions start {monthName(rates.start.slice(0, 7))}, so nothing here is owed. This shows what {label}&apos;s completed orders
            would pay under the plan, and where each stands today (paid, waiting, or past the {rates.late_days}-day cutoff). Reps don&apos;t see this.
          </span>
        </div>
      ) : null}
      <div className="ihub-kpis">
        <div className="ihub-kpi"><span className="l">{paidHead}</span><b>{money(all.earnedT)}</b><span className="s">{sample ? "Commission earned (sample, not owed)" : "To pay with this month's checks"}</span></div>
        <div className="ihub-kpi warn"><span className="l">{sample ? pendHead : "Pending (all reps)"}</span><b>{money(all.pendingT)}</b><span className="s">{all.pending.length} orders waiting on the customer to pay{all.pending.some((r) => atRisk(r, rates)) ? ` · ${all.pending.filter((r) => atRisk(r, rates)).length} over ${rates.warn_days} days past due` : ""}</span></div>
        <div className="ihub-kpi"><span className="l">No commission in {label}</span><b>{money(all.forfeitedT)}</b><span className="s">Paid over {rates.late_days} days past due</span></div>
        {sample ? (
          <div className="ihub-kpi"><span className="l">All {label} orders</span><b>{money(all.earnedT + all.pendingT + all.forfeitedT)}</b><span className="s">{all.earned.length + all.pending.length + all.forfeited.length} orders completed in {label}</span></div>
        ) : (
          <div className="ihub-kpi"><span className="l">Reps on commission</span><b>{repList.filter((r) => r.active).length}</b><span className="s">Rates below</span></div>
        )}
      </div>

      <section className="card col" style={{ gap: 10 }}>
        <b>By rep, {label}</b>
        <div className="cr-wrap">
          <table className="cr-table">
            <thead><tr><th>Rep</th><th>{sample ? "Paid" : "Earned"}</th><th>Pending</th><th>Over {rates.warn_days} days past due</th><th>No commission</th><th>Foam per set</th><th aria-label="Statement" /></tr></thead>
            <tbody>
              {repList.map((r) => {
                const x = byRep(r.user_id);
                return (
                  <tr key={r.user_id} className={rep === r.user_id ? "on" : ""}>
                    <td><Link href={q({ rep: rep === r.user_id ? null : r.user_id })}>{r.name}</Link>{r.active ? null : <span className="tiny faint"> · off</span>}</td>
                    <td className="strong">{money(x.earnedT)}</td>
                    <td>{money(x.pendingT)}</td>
                    {(() => { const r = x.pending.filter((o) => atRisk(o, rates)); return <td className={r.length ? "comm-risk-cell" : undefined}>{r.length ? `${r.length} · ${money(r.reduce((t, o) => t + o.commission, 0))}` : "None"}</td>; })()}
                    <td>{money(x.forfeitedT)}</td>
                    <td>{money(r.foam_per_set)}</td>
                    <td className="row" style={{ gap: 6, justifyContent: "flex-end" }}>
                      {sample ? null : <Link className="b2 quiet sm" href={`/commissions?rep=${r.user_id}&m=${m}`}><Eye size={14} /> Their view</Link>}
                      <Link className="b2 quiet sm" href={`/commissions/statement?m=${m}&rep=${r.user_id}`} target="_blank"><Printer size={14} /> Statement</Link>
                    </td>
                  </tr>
                );
              })}
              {!repList.length ? <tr><td colSpan={7} className="muted">No reps on commission yet. Add them below.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card col" style={{ gap: 10 }}>
        <div className="row between wrap" style={{ gap: 8 }}>
          <b>{rep ? `${nameOf(rep)}: ` : ""}{pendHead}</b>
          {rep ? <Link className="small" href={q({ rep: null })}>Show every rep</Link> : null}
        </div>
        <CommTable rows={sb.pending} rates={rates} admin showRep={!rep} empty="Nothing pending." />
      </section>
      <section className="card col" style={{ gap: 10 }}>
        <b>{rep ? `${nameOf(rep)}: ` : ""}{paidHead}</b>
        <CommTable rows={sb.earned} rates={rates} admin showRep={!rep} empty={`Nothing paid in ${label}.`} />
      </section>
      <section className="card col" style={{ gap: 10 }}>
        <b>{rep ? `${nameOf(rep)}: ` : ""}{lostHead}</b>
        <CommTable rows={sb.forfeited} rates={rates} admin showRep={!rep} empty="None." />
      </section>

      <section className="card col" style={{ gap: 12 }}>
        <b>Reps on commission</b>
        <CommReps reps={repList} staff={people.map((p) => ({ id: p.id, name: p.full_name || p.email || "?", rep: p.job_role === "sales_rep" }))} />
      </section>
      <section className="card col" style={{ gap: 12 }}>
        <b>Rates</b>
        <CommRates rates={rates} />
        <p className="tiny faint" style={{ margin: 0 }}>
          How the paid date is found: prepaid and COD orders are paid at the order. Otherwise it&apos;s the QuickBooks invoice (the order&apos;s Invoice #) closing
          in an A/R import, or the invoice was entered before the last A/R import but wasn&apos;t open in it. Import the A/R Aging often so paid dates stay close,
          and use Fix to type the real date when you know it.
        </p>
      </section>
    </main>
  );
}
