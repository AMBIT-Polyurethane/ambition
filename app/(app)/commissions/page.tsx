import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, ChevronRight, Radio } from "lucide-react";
import { requireEmployee } from "@/lib/session";
import { dateShort, money } from "@/lib/format";
import { atRisk, buckets, cleanMonth, loadCommissions, loadRates, monthName, shiftMonth, thisMonth } from "@/lib/commissions";
import { Empty, TopBar } from "@/components/ui";
import { CommTable } from "@/components/commissions/comm-table";
import { LiveRefresh } from "@/components/commissions/live";

export const metadata = { title: "My commissions" };
export const dynamic = "force-dynamic";

/**
 * A sales rep's own commissions (0128), live: pending (orders complete, the customer hasn't paid), earned (paid,
 * counts in the month they paid) and no commission (paid more than 90 days past due; red from 60). Nobody else's ever shows here.
 */
export default async function MyCommissionsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireEmployee();
  // Admins can preview exactly what one rep sees (?rep=<id>). Otherwise they land on the hub with every rep
  // (they can still open their own here with ?me=1).
  const asRep = profile.role === "admin" && /^[0-9a-f-]{36}$/i.test(sp.rep ?? "") ? sp.rep! : null;
  if (profile.role === "admin" && !sp.me && !asRep) redirect(`/commissions/admin${sp.m ? `?m=${sp.m}` : ""}`);
  const who = asRep ?? profile.id;
  const m = cleanMonth(sp.m);
  const [{ data: me }, rates, { rows, error }, { data: whoP }] = await Promise.all([
    supabase.from("commission_reps").select("foam_per_set, active").eq("user_id", who).maybeSingle<{ foam_per_set: number; active: boolean }>(),
    loadRates(supabase),
    loadCommissions(supabase, who),
    asRep ? supabase.from("profiles").select("full_name, email").eq("id", asRep).maybeSingle<{ full_name: string | null; email: string | null }>() : Promise.resolve({ data: null }),
  ]);
  const keep = asRep ? `&rep=${asRep}` : sp.me ? "&me=1" : "";

  if (error) return <main className="shell"><TopBar title="My commissions" /><div className="alert err">{error}</div></main>;
  if (!me?.active) {
    return (
      <main className="shell">
        <TopBar title="My commissions" />
        <Empty icon="tag" title={asRep ? "This person isn't on commissions" : "You're not set up for commissions"}>{asRep ? "Add them on the Commissions page (Reps on commission)." : "Ask an admin to add you on the Commissions page."}</Empty>
      </main>
    );
  }
  const b = buckets(rows, m);
  const risky = b.pending.filter((r) => atRisk(r, rates));
  const now = thisMonth();
  const label = monthName(m);
  const psf = Object.entries(rates.batt_psf).map(([r, v]) => `R-${r} $${v}`).join(", ");

  return (
    <main className="shell full crm">
      <LiveRefresh />
      <TopBar title={asRep ? `${whoP?.full_name || whoP?.email || "Rep"}: commissions` : "My commissions"} back={asRep ? `/commissions/admin?m=${m}` : undefined} />
      {asRep ? (
        <div className="alert info small" role="status">
          Preview: this is exactly what {whoP?.full_name || "this rep"} sees on their My commissions page. Only admins can open someone else&apos;s.
        </div>
      ) : null}
      <div className="row between wrap" style={{ gap: 10, alignItems: "center" }}>
        <div className="row" style={{ gap: 6, alignItems: "center" }}>
          <Link className="b2 quiet sm" href={`/commissions?m=${shiftMonth(m, -1)}${keep}`} aria-label="Month before"><ChevronLeft size={16} /></Link>
          <b style={{ fontSize: 17, minWidth: 150, textAlign: "center" }}>{label}</b>
          <Link className="b2 quiet sm" href={`/commissions?m=${shiftMonth(m, 1)}${keep}`} aria-label="Next month" aria-disabled={m >= now}><ChevronRight size={16} /></Link>
        </div>
        <span className="pill ok" title="Updates on its own every minute"><Radio size={13} aria-hidden="true" /> Live</span>
      </div>

      <div className="ihub-kpis">
        <div className="ihub-kpi"><span className="l">Earned in {label}</span><b>{money(b.earnedT)}</b><span className="s">{b.earned.length} {b.earned.length === 1 ? "order" : "orders"} the customer paid</span></div>
        <div className="ihub-kpi warn"><span className="l">Pending</span><b>{money(b.pendingT)}</b><span className="s">{b.pending.length} complete, waiting on the customer to pay{risky.length ? ` · ${risky.length} over ${rates.warn_days} days past due` : ""}</span></div>
        <div className="ihub-kpi"><span className="l">No commission in {label}</span><b>{money(b.forfeitedT)}</b><span className="s">Paid more than {rates.late_days} days past due</span></div>
        <div className="ihub-kpi"><span className="l">Your foam rate</span><b>{money(me.foam_per_set)}</b><span className="s">per set (2 drums; a tote is 5 drums)</span></div>
      </div>

      <section className="card col" style={{ gap: 10 }}>
        <div className="row between"><b>Pending</b><span className="small faint">Earned when the customer pays, if it&apos;s no more than {rates.late_days} days past due</span></div>
        {risky.length ? (
          <div className="alert err small" role="alert">
            {risky.length} {risky.length === 1 ? "order is" : "orders are"} over {rates.warn_days} days past due (in red). The commission is lost if the customer goes {rates.late_days} days past due, so follow up with them.
          </div>
        ) : null}
        <CommTable rows={b.pending} rates={rates} empty="Nothing pending. Completed orders show here until the customer pays." />
      </section>
      <section className="card col" style={{ gap: 10 }}>
        <b>Earned in {label}</b>
        <CommTable rows={b.earned} rates={rates} empty={`Nothing paid in ${label} yet.`} />
      </section>
      {b.forfeited.length ? (
        <section className="card col" style={{ gap: 10 }}>
          <b>No commission in {label}</b>
          <CommTable rows={b.forfeited} rates={rates} empty="" />
        </section>
      ) : null}

      <details className="card small">
        <summary><b>How it&apos;s worked out</b></summary>
        <ul className="comm-how">
          <li>Foam: {money(me.foam_per_set)} a set. A set is 2 drums (drums ÷ 2); a tote counts as 5 drums.</li>
          <li>Fiberglass batts, per sq ft by R-value: {psf}.</li>
          <li>Blow-in: {money(rates.blowin_per_bag)} a bag, on orders completed from {dateShort(rates.blowin_start)}.</li>
          <li>Everything else: {rates.other_pct}% of the sale price.</li>
          <li>Orders count once they&apos;re completed (from {dateShort(rates.start)}). The commission is earned in the month the customer pays. Over {rates.warn_days} days past due it shows in red; if they pay more than {rates.late_days} days past the due date, there&apos;s no commission.</li>
        </ul>
      </details>
    </main>
  );
}
