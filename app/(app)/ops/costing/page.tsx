import Link from "next/link";
import { ChevronRight, Gauge } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { money } from "@/lib/ops/quote-calc";
import { todayCentral } from "@/lib/ops/schedule";
import { COST_STATUS, marginTone, pts, yieldPct, type JobCost } from "@/lib/ops/costing";
import { loadJobCosts } from "@/lib/ops/costing-server";
import { dateShort } from "@/lib/format";
import { Empty, TopBar } from "@/components/ui";

export const metadata = { title: "Job costing" };
export const dynamic = "force-dynamic";

const SHOW = [
  { id: "all", label: "All" },
  { id: "ready", label: "Ready to review" },
  { id: "in_progress", label: "In progress" },
  { id: "costed", label: "Costed" },
];
const PERIODS = [
  { id: "month", label: "This month" },
  { id: "last", label: "Last month" },
  { id: "90", label: "Last 90 days" },
  { id: "year", label: "This year" },
  { id: "ever", label: "All time" },
];

function periodRange(p: string, today: string): [string, string] {
  const [y, m] = today.split("-").map(Number);
  const first = (yy: number, mm: number) => `${yy}-${String(mm).padStart(2, "0")}-01`;
  if (p === "month") return [first(y, m), "9999"];
  if (p === "last") return m === 1 ? [first(y - 1, 12), first(y, 1)] : [first(y, m - 1), first(y, m)];
  if (p === "90") {
    const d = new Date(`${today}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() - 90);
    return [d.toISOString().slice(0, 10), "9999"];
  }
  if (p === "year") return [`${y}-01-01`, "9999"];
  return ["0000", "9999"];
}


export default async function CostingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.costing);
  const show = SHOW.some((x) => x.id === sp.s) ? sp.s! : "all";
  const period = PERIODS.some((x) => x.id === sp.p) ? sp.p! : "90";
  const target = ws.settings.target_margin ?? 40;
  const floor = ws.settings.floor_margin ?? 25;

  let all: JobCost[] = [];
  let err: string | null = null;
  try {
    all = await loadJobCosts(supabase, ws.company.id, { labor: ws.settings.labor, burden_pct: ws.settings.burden_pct });
  } catch (e) {
    err = e instanceof Error ? e.message : String(e);
  }
  const [from, to] = periodRange(period, todayCentral());
  const inPeriod = (j: JobCost) => !!j.finishedOn && j.finishedOn >= from && j.finishedOn < to;
  const finished = all.filter((j) => (j.status === "ready" || j.status === "costed") && inPeriod(j));
  const working = all.filter((j) => j.status === "in_progress");
  const rows =
    show === "in_progress" ? working
    : show === "ready" ? finished.filter((j) => j.status === "ready")
    : show === "costed" ? finished.filter((j) => j.status === "costed")
    : [...working, ...finished];
  rows.sort((a, b) => (a.status === "in_progress") === (b.status === "in_progress") ? ((b.finishedOn ?? "") < (a.finishedOn ?? "") ? -1 : (b.finishedOn ?? "") > (a.finishedOn ?? "") ? 1 : b.job.number - a.job.number) : a.status === "in_progress" ? -1 : 1);

  // Totals: jobs finished in the period.
  const rev = finished.reduce((s, j) => s + j.revenue, 0);
  const cost = finished.reduce((s, j) => s + j.cost, 0);
  const gp = rev - cost;
  const margin = rev > 0 ? (gp / rev) * 100 : null;
  const withBid = finished.filter((j) => j.bidCost !== null && j.revenue > 0);
  const bidRev = withBid.reduce((s, j) => s + j.revenue, 0);
  const bidMargin = bidRev > 0 ? ((bidRev - withBid.reduce((s, j) => s + (j.bidCost ?? 0), 0)) / bidRev) * 100 : null;
  const actMarginOnBid = bidRev > 0 ? ((bidRev - withBid.reduce((s, j) => s + j.cost, 0)) / bidRev) * 100 : null;
  const toReview = all.filter((j) => j.status === "ready").length;
  const pLabel = PERIODS.find((x) => x.id === period)!.label.toLowerCase();
  const href = (s: string, p: string) => `/ops/costing?s=${s}&p=${p}`;

  return (
    <main className="shell wide">
      <TopBar title="Job costing" back="/ops" />
      {err ? <div className="alert err" role="alert"><span>{/ops_job_costs|costed_at|unit_cost/.test(err) ? "Job costing needs database update 0132 first." : err}</span></div> : null}

      <p className="muted small" style={{ margin: 0 }}>
        What each job really cost against what it sold for and what it was bid at. Material is priced at its cost on the day it was used, labor at your rates in Settings
        {ws.settings.burden_pct ? ` plus ${ws.settings.burden_pct}% burden` : ""}.
      </p>

      <section className="ihub-kpis jc-kpis" aria-label={`Totals, ${pLabel}`}>
        <div className="ihub-kpi">
          <span className="l">Sold</span>
          <b>{money(rev, false)}</b>
          <span className="s">{finished.length} job{finished.length === 1 ? "" : "s"} finished {pLabel}</span>
        </div>
        <div className="ihub-kpi">
          <span className="l">Actual cost</span>
          <b>{money(cost, false)}</b>
          <span className="s">Material, labor and other costs</span>
        </div>
        <div className="ihub-kpi">
          <span className="l">Gross profit</span>
          <b>{money(gp, false)}</b>
          <span className="s">{margin !== null ? <span className={`oh-chip ${marginTone(margin, target, floor)}`}>{margin.toFixed(1)}% margin</span> : "–"}</span>
        </div>
        <div className="ihub-kpi">
          <span className="l">Against the bid</span>
          <b>{bidMargin !== null && actMarginOnBid !== null ? pts(actMarginOnBid - bidMargin) : "–"}</b>
          <span className="s">{bidMargin !== null ? `Bid at ${bidMargin.toFixed(1)}% margin` : "No bids to compare yet"}</span>
        </div>
      </section>

      {toReview ? (
        <Link href={href("ready", "ever")} className="alert info small jc-review">
          <Gauge size={17} style={{ flex: "none" }} />
          <span className="grow"><b>{toReview} finished job{toReview === 1 ? " is" : "s are"} ready to review.</b> Check the numbers, add any other costs, then mark each one costed.</span>
          <ChevronRight size={17} />
        </Link>
      ) : null}

      <div className="col" style={{ gap: 8 }}>
        <div className="chips">
          {SHOW.map((x) => <Link key={x.id} href={href(x.id, period)} className={`chip${show === x.id ? " on" : ""}`}>{x.label}</Link>)}
        </div>
        {show !== "in_progress" ? (
          <div className="chips">
            {PERIODS.map((x) => <Link key={x.id} href={href(show, x.id)} className={`chip sm${period === x.id ? " on" : ""}`}>Finished {x.label.toLowerCase()}</Link>)}
          </div>
        ) : null}
      </div>

      {rows.length ? (
        <>
          <div className="tbl-wrap card jc-tbl" style={{ padding: 0 }}>
            <table className="tbl">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Finished</th>
                  <th className="num">Sold</th>
                  <th className="num">Bid cost</th>
                  <th className="num">Actual cost</th>
                  <th className="num">Gross profit</th>
                  <th className="num">Margin</th>
                  <th className="num">vs bid</th>
                  <th className="num">Yield</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((j) => {
                  const live = j.status === "in_progress";
                  const d = !live && j.margin !== null && j.bidMargin !== null ? j.margin - j.bidMargin : null;
                  const y = yieldPct(j);
                  return (
                    <tr key={j.job.id}>
                      <td><Link href={`/ops/costing/${j.job.id}`} className="jc-job" prefetch={false}><b>#{j.job.number}</b> {j.job.customer}</Link></td>
                      <td className="nowrap">{j.finishedOn ? dateShort(j.finishedOn) : "–"}</td>
                      <td className="num">{money(j.revenue, false)}</td>
                      <td className="num">{money(j.bidCost, false)}</td>
                      <td className="num">{money(j.cost, false)}</td>
                      <td className="num"><b>{money(j.gp, false)}</b></td>
                      <td className="num">{j.margin === null ? "–" : live ? <span className="faint">{j.margin.toFixed(1)}%</span> : <span className={`oh-chip ${marginTone(j.margin, target, floor)}`}>{j.margin.toFixed(1)}%</span>}</td>
                      <td className={`num ${d === null ? "" : d >= 0 ? "jc-up" : "jc-down"}`}>{live ? <span className="tiny faint">so far</span> : d === null ? "–" : pts(d)}</td>
                      <td className="num">{y === null ? "–" : `${y}%`}</td>
                      <td><span className={`pill ${COST_STATUS[j.status].pill}`}>{COST_STATUS[j.status].label}</span></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="list jc-cards">
            {rows.map((j) => {
              const live = j.status === "in_progress";
              const d = !live && j.margin !== null && j.bidMargin !== null ? j.margin - j.bidMargin : null;
              return (
                <Link key={j.job.id} href={`/ops/costing/${j.job.id}`} className="item" prefetch={false}>
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="t ellipsis">#{j.job.number} · {j.job.customer}</div>
                    <div className="s ellipsis">
                      {money(j.revenue, false)} sold · {money(j.cost, false)} cost{j.finishedOn ? ` · ${dateShort(j.finishedOn)}` : ""}
                    </div>
                    <div className="row" style={{ gap: 6, marginTop: 5, flexWrap: "wrap" }}>
                      <span className={`pill ${COST_STATUS[j.status].pill}`}>{COST_STATUS[j.status].label}</span>
                      {d !== null ? <span className={`small ${d >= 0 ? "jc-up" : "jc-down"}`}>{pts(d)} vs bid</span> : null}
                    </div>
                  </div>
                  <span className="col tight" style={{ textAlign: "right" }}>
                    <b>{money(j.gp, false)}</b>
                    {j.margin !== null ? <span className={live ? "tiny faint" : `oh-chip ${marginTone(j.margin, target, floor)}`}>{j.margin.toFixed(1)}%{live ? " so far" : ""}</span> : null}
                  </span>
                  <ChevronRight size={18} className="chev" />
                </Link>
              );
            })}
          </div>
        </>
      ) : (
        <Empty title={show === "in_progress" ? "No jobs being worked right now" : `No finished jobs ${pLabel}`}>
          A job shows here once its first work order starts. When every work order on it is done, it&apos;s ready to review.
        </Empty>
      )}
    </main>
  );
}
