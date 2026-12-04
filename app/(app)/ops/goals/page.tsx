import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { TopBar } from "@/components/ui";
import { GoalsBoard } from "@/components/ops/goals-board";
import { GOAL_METRICS, isMetric, monthEnd, monthName, monthStart, shiftMonth, type Actuals, type GoalMetric } from "@/lib/ops/goals";

export const metadata = { title: "Goals" };
export const dynamic = "force-dynamic";

// Sales and production goals for the month or the year, against what really got done.
export default async function GoalsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.crm);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const yearView = sp.view === "year";
  const month = /^\d{4}-\d{2}$/.test(sp.m ?? "") ? (sp.m as string) : today.slice(0, 7);
  const year = /^\d{4}$/.test(sp.y ?? "") ? (sp.y as string) : (yearView ? today.slice(0, 4) : month.slice(0, 4));
  const from = yearView ? `${year}-01-01` : monthStart(month);
  const to = yearView ? `${year}-12-31` : monthEnd(month);

  const [{ data: goalRows, error }, { data: act }, { data: monthly }] = await Promise.all([
    supabase.from("ops_goals").select("metric, target").eq("company_id", ws.company.id).eq("period", yearView ? "year" : "month").eq("starts_on", from),
    supabase.rpc("ops_goal_actuals", { p_from: from, p_to: to }),
    // For the year: what the monthly goals add up to (when there's no year goal).
    yearView ? supabase.from("ops_goals").select("metric, target").eq("company_id", ws.company.id).eq("period", "month").gte("starts_on", from).lte("starts_on", to) : Promise.resolve({ data: [] }),
  ]);
  const missing = error && /ops_goals|relation|schema cache/i.test(error.message);
  const targets: Partial<Record<GoalMetric, number>> = {};
  for (const g of (goalRows ?? []) as { metric: string; target: number }[]) if (isMetric(g.metric)) targets[g.metric] = Number(g.target);
  const fromMonths: Partial<Record<GoalMetric, number>> = {};
  for (const g of (monthly ?? []) as { metric: string; target: number }[]) if (isMetric(g.metric)) fromMonths[g.metric] = (fromMonths[g.metric] ?? 0) + Number(g.target);
  const a = (act ?? {}) as Partial<Actuals>;
  const actuals = Object.fromEntries(GOAL_METRICS.map((m) => [m.key, Number(a[m.key] ?? 0)])) as Actuals;

  const tabs = (
    <nav className="row wrap" style={{ gap: 6, alignItems: "center" }} aria-label="Period">
      {yearView ? (
        <>
          <Link className="iconbtn" href={`/ops/goals?view=year&y=${Number(year) - 1}`} aria-label="Last year" scroll={false}><ChevronLeft size={18} /></Link>
          <b className="gl-period">{year}</b>
          <Link className="iconbtn" href={`/ops/goals?view=year&y=${Number(year) + 1}`} aria-label="Next year" scroll={false}><ChevronRight size={18} /></Link>
        </>
      ) : (
        <>
          <Link className="iconbtn" href={`/ops/goals?m=${shiftMonth(month, -1)}`} aria-label="Last month" scroll={false}><ChevronLeft size={18} /></Link>
          <b className="gl-period">{monthName(month)}</b>
          <Link className="iconbtn" href={`/ops/goals?m=${shiftMonth(month, 1)}`} aria-label="Next month" scroll={false}><ChevronRight size={18} /></Link>
        </>
      )}
      <span style={{ width: 8 }} />
      <Link href={`/ops/goals?m=${yearView ? `${year}-${today.slice(5, 7)}` : month}`} className={`chip sm${yearView ? "" : " on"}`} scroll={false}>Month</Link>
      <Link href={`/ops/goals?view=year&y=${year}`} className={`chip sm${yearView ? " on" : ""}`} scroll={false}>Year</Link>
    </nav>
  );

  return (
    <main className="shell">
      <TopBar title="Goals" back="/ops" />
      {missing ? (
        <div className="alert err" role="alert"><span>Goals need database update 0138. Run it in Supabase, then refresh.</span></div>
      ) : (
        <GoalsBoard
          key={`${from}-${yearView}`}
          tabs={tabs}
          period={yearView ? "year" : "month"}
          from={from}
          to={to}
          month={month}
          today={today}
          label={yearView ? year : monthName(month)}
          targets={targets}
          fromMonths={yearView ? fromMonths : {}}
          actuals={actuals}
          canEdit={opsCan.manage(ws.role)}
        />
      )}
    </main>
  );
}
