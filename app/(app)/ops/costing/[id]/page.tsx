import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleAlert, CircleCheck, Clock, Hammer, Plus, RotateCcw, Trash2, TriangleAlert } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { money } from "@/lib/ops/quote-calc";
import { todayCentral } from "@/lib/ops/schedule";
import { COST_STATUS, EXTRA_KINDS, extraLabel, marginTone, pts } from "@/lib/ops/costing";
import { loadJobCosts } from "@/lib/ops/costing-server";
import { dateShort, dateTime } from "@/lib/format";
import { Submit } from "@/components/forms";
import { TopBar } from "@/components/ui";
import { addJobCost, deleteJobCost, setCosted } from "../actions";

export const metadata = { title: "Job costing" };
export const dynamic = "force-dynamic";

const qty = (n: number | null) => (n === null ? "–" : n.toLocaleString("en-US", { maximumFractionDigits: 2 }));
const diffMoney = (d: number) => `${d > 0 ? "+" : d < 0 ? "−" : ""}${money(Math.abs(d), false)}`;

export default async function JobCostPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.costing);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  let jc;
  try {
    [jc] = await loadJobCosts(supabase, ws.company.id, { labor: ws.settings.labor, burden_pct: ws.settings.burden_pct }, id);
  } catch (e) {
    const m = e instanceof Error ? e.message : String(e);
    return (
      <main className="shell">
        <TopBar title="Job costing" back="/ops/costing" />
        <div className="alert err" role="alert"><span>{/ops_job_costs|costed_at|unit_cost/.test(m) ? "Job costing needs database update 0132 first." : m}</span></div>
      </main>
    );
  }
  if (!jc) notFound();
  const target = ws.settings.target_margin ?? 40;
  const floor = ws.settings.floor_margin ?? 25;
  const j = jc.job;
  const st = COST_STATUS[jc.status];
  const live = jc.status === "in_progress";
  const vsBid = !live && jc.margin !== null && jc.bidMargin !== null ? jc.margin - jc.bidMargin : null;
  const top = Math.max(jc.revenue, jc.cost, jc.bidCost ?? 0, 1);
  const bar = (v: number) => `${Math.max(0, Math.min(100, (v / top) * 100))}%`;
  const parts = [
    { label: "Material", bid: jc.bidMaterial || null, actual: jc.materialCost },
    { label: jc.burdenPct ? `Labor (with ${jc.burdenPct}% burden)` : "Labor", bid: jc.bidLabor || null, actual: jc.laborCost },
    { label: "Other costs", bid: null as number | null, actual: jc.extraCost },
  ];

  return (
    <main className="shell wide">
      <TopBar title={`Job costing · #${j.number}`} back="/ops/costing" />
      {sp.msg ? <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}

      <section className="card col jc-head" style={{ gap: 10 }}>
        <div className="row between" style={{ gap: 12, alignItems: "flex-start", flexWrap: "wrap" }}>
          <span className="col tight" style={{ minWidth: 0 }}>
            <span className="eyebrow">{j.title || "Job"}</span>
            <b style={{ fontSize: 20 }}>{j.customer}</b>
            <span className="small muted">
              {jc.status === "costed" && j.costed_at
                ? `Costed ${dateTime(j.costed_at)}${j.costed_by_name ? ` by ${j.costed_by_name}` : ""}`
                : jc.finishedOn
                  ? `Finished ${dateShort(jc.finishedOn)}`
                  : jc.status === "in_progress"
                    ? "Work is still going. Numbers so far."
                    : "No work orders yet. Showing the bid."}
            </span>
          </span>
          <span className={`pill lg ${st.pill}`}>{st.label}</span>
        </div>
        {j.cost_note ? <p className="small" style={{ margin: 0 }}><b>Note:</b> {j.cost_note}</p> : null}
        <div className="row" style={{ gap: 8, flexWrap: "wrap", alignItems: "flex-end" }}>
          <Link className="btn sm dark" href={`/ops/jobs/${j.id}`}><Hammer size={15} /> Open job</Link>
          {jc.status === "costed" ? (
            <form action={setCosted}>
              <input type="hidden" name="job_id" value={j.id} />
              <input type="hidden" name="on" value="0" />
              <Submit className="btn sm dark" pendingText="Reopening…"><RotateCcw size={15} /> Reopen</Submit>
            </form>
          ) : jc.status !== "not_started" ? (
            <form action={setCosted} className="row jc-costed" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input type="hidden" name="job_id" value={j.id} />
              <input type="hidden" name="on" value="1" />
              <input className="input sm" name="note" maxLength={300} placeholder="Note (optional)" aria-label="Note" defaultValue={j.cost_note ?? ""} />
              <Submit className="btn sm" pendingText="Saving…"><CircleCheck size={15} /> Mark costed</Submit>
            </form>
          ) : null}
        </div>
        {jc.status === "in_progress" ? <p className="tiny faint" style={{ margin: 0 }}>Not every work order on this job is done yet. You can still mark it costed if you know it&apos;s finished.</p> : null}
      </section>

      {jc.warnings.length ? (
        <div className="alert warn small" role="status">
          <TriangleAlert size={17} style={{ flex: "none", marginTop: 1 }} />
          <ul className="jc-warn">{jc.warnings.map((w) => <li key={w}>{w}</li>)}</ul>
        </div>
      ) : null}

      <section className="card jc-hero">
        <div className="col tight jc-hero-l">
          <span className="label">{live ? "Gross profit so far" : "Gross profit"}</span>
          <b className={`jc-gp ${jc.gp < 0 ? "neg" : ""}`}>{money(jc.gp, false)}</b>
          <span className="row" style={{ gap: 8, flexWrap: "wrap" }}>
            {jc.margin !== null ? <span className={`oh-chip ${marginTone(jc.margin, target, floor)}`}>{jc.margin.toFixed(1)}% margin</span> : null}
            {live ? <span className="small faint">So far. Work is still going.</span> : vsBid !== null ? <span className={`small ${vsBid >= 0 ? "jc-up" : "jc-down"}`}>{pts(vsBid)} vs bid ({jc.bidMargin!.toFixed(1)}%)</span> : <span className="small faint">No bid to compare</span>}
          </span>
          <span className="tiny faint">Target {target}% · floor {floor}%</span>
        </div>
        <div className="jc-bars" role="img" aria-label={`Sold ${money(jc.revenue, false)}, bid cost ${money(jc.bidCost, false)}, actual cost ${money(jc.cost, false)}`}>
          <div className="jc-bar">
            <span className="jc-bl" title="Before sales tax">Sold</span>
            <span className="jc-track"><i className="sold" style={{ width: bar(jc.revenue) }} /></span>
            <b>{money(jc.revenue, false)}</b>
          </div>
          <div className="jc-bar">
            <span className="jc-bl">Bid cost</span>
            <span className="jc-track"><i className="bid" style={{ width: bar(jc.bidCost ?? 0) }} /></span>
            <b>{money(jc.bidCost, false)}</b>
          </div>
          <div className="jc-bar">
            <span className="jc-bl">Actual cost</span>
            <span className="jc-track">
              <i className="mat" style={{ width: bar(jc.materialCost) }} title="Material" />
              <i className="lab" style={{ width: bar(jc.laborCost) }} title="Labor" />
              <i className="oth" style={{ width: bar(jc.extraCost) }} title="Other" />
            </span>
            <b>{money(jc.cost, false)}</b>
          </div>
          <div className="jc-legend tiny">
            <span><i className="mat" /> Material</span>
            <span><i className="lab" /> Labor</span>
            <span><i className="oth" /> Other</span>
            {jc.variance !== null ? <span className={`grow ${jc.variance <= 0 ? "jc-up" : "jc-down"}`} style={{ textAlign: "right" }}>{jc.variance <= 0 ? `${money(-jc.variance, false)} under bid` : `${money(jc.variance, false)} over bid`}</span> : null}
          </div>
        </div>
      </section>

      <div className="jc-grid">
        <section className="card col" style={{ gap: 10 }}>
          <b>Where the money went</b>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th /><th className="num">Bid</th><th className="num">Actual</th><th className="num">Difference</th></tr></thead>
              <tbody>
                {parts.map((p) => (
                  <tr key={p.label}>
                    <td>{p.label}</td>
                    <td className="num">{p.bid === null ? "–" : money(p.bid, false)}</td>
                    <td className="num">{money(p.actual, false)}</td>
                    <td className={`num ${p.bid === null ? "" : p.actual <= p.bid ? "jc-up" : "jc-down"}`}>{p.bid === null ? "–" : diffMoney(p.actual - p.bid)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td>Total cost</td>
                  <td className="num">{money(jc.bidCost, false)}</td>
                  <td className="num">{money(jc.cost, false)}</td>
                  <td className={`num ${jc.variance === null ? "" : jc.variance <= 0 ? "jc-up" : "jc-down"}`}>{jc.variance === null ? "–" : diffMoney(jc.variance)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </section>

        <section className="card col" style={{ gap: 10 }}>
          <b>Yield</b>
          {jc.yields.length ? (
            jc.yields.map((y) => (
              <div key={y.kind} className="jc-yield">
                <div className="row between" style={{ gap: 8 }}>
                  <span><b>{y.name}</b> <span className="small muted">· {qty(y.sets)} set{y.sets === 1 ? "" : "s"} used{y.estSets ? ` of ${qty(y.estSets)} planned` : ""}</span></span>
                  {y.pct !== null ? <span className={`oh-chip ${y.pct >= 95 ? "ok" : y.pct >= 85 ? "warn" : "bad"}`}>{y.pct}% of target</span> : null}
                </div>
                <div className="small muted">
                  {y.yieldBf !== null ? `${y.yieldBf.toLocaleString("en-US")} bd ft per set` : "The crew didn't log board feet, so yield can't be worked out"}
                  {y.target ? ` · target ${y.target.toLocaleString("en-US")}` : ""}
                  {y.bf !== null ? ` · ${y.bf.toLocaleString("en-US")} bd ft sprayed` : ""}
                </div>
                {y.pct !== null ? <span className="jc-track thin"><i className={y.pct >= 95 ? "good" : y.pct >= 85 ? "mid" : "low"} style={{ width: `${Math.min(100, y.pct)}%` }} /></span> : null}
                {y.extraSets > 0.05 ? <div className="small jc-down">About {qty(y.extraSets)} extra set{y.extraSets === 1 ? "" : "s"} over what the sold board feet needed (~{money(y.extraCost, false)}).</div> : null}
              </div>
            ))
          ) : (
            <p className="small muted" style={{ margin: 0 }}>No foam on this job.</p>
          )}
        </section>

        <section className="card col wide" style={{ gap: 10 }}>
          <b>Material</b>
          {jc.materials.length ? (
            <div className="tbl-wrap">
              <table className="tbl">
                <thead><tr><th>Product</th><th className="num">Planned</th><th className="num">Used</th><th className="num">Difference</th><th className="num">Cost each</th><th className="num">Cost</th></tr></thead>
                <tbody>
                  {jc.materials.map((m) => {
                    const d = m.est === null ? null : m.used - m.est;
                    return (
                      <tr key={m.key} className={m.noCost ? "hl" : undefined}>
                        <td>{m.name}</td>
                        <td className="num">{m.est === null ? "–" : `${qty(m.est)} ${m.unit}`}</td>
                        <td className="num">{qty(m.used)} {m.unit}</td>
                        <td className={`num ${d === null || Math.abs(d) < 0.005 ? "" : d < 0 ? "jc-up" : "jc-down"}`}>{d === null ? "–" : `${d > 0 ? "+" : d < 0 ? "−" : ""}${qty(Math.abs(d))}`}</td>
                        <td className="num">{m.noCost ? "No cost" : money(m.unitCost)}</td>
                        <td className="num">{money(m.cost, false)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot><tr><td colSpan={5}>Material</td><td className="num">{money(jc.materialCost, false)}</td></tr></tfoot>
              </table>
            </div>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>No material logged on this job&apos;s work orders yet.</p>
          )}
        </section>

        <section className="card col wide" style={{ gap: 10 }}>
          <b>Labor</b>
          {jc.labor.length ? (
            <div className="tbl-wrap">
              <table className="tbl">
                <thead><tr><th>Labor</th><th>What was done</th><th className="num">Bid</th><th className="num">Actual</th></tr></thead>
                <tbody>
                  {jc.labor.map((l) => (
                    <tr key={l.key}>
                      <td>{l.name}</td>
                      <td className="small">{l.basis || "–"}</td>
                      <td className="num">{l.est ? money(l.est, false) : "–"}</td>
                      <td className="num">{money(l.amount, false)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><td colSpan={2}>Labor{jc.burdenPct ? ` (with ${jc.burdenPct}% burden)` : ""}</td><td className="num">{money(jc.bidLabor, false)}</td><td className="num">{money(jc.laborCost, false)}</td></tr></tfoot>
              </table>
            </div>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>No labor on this job.</p>
          )}
          <p className="tiny faint" style={{ margin: 0 }}>Labor uses your rates in Settings on what the crew really did: sets sprayed, square feet installed, or hours on the clock.</p>
        </section>

        <section className="card col" style={{ gap: 10 }}>
          <b className="row" style={{ gap: 6 }}><Clock size={16} /> Crew hours</b>
          {jc.crew.length ? (
            <>
              {jc.crew.map((c) => (
                <div key={c.crew_id} className="row between small">
                  <span>{c.name}</span>
                  <span className="muted">{c.site.toFixed(1)} hr on site{c.drive ? ` · ${c.drive.toFixed(1)} hr driving` : ""}</span>
                </div>
              ))}
              <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                <b>Total</b>
                <span>
                  <b>{jc.crewHours.toFixed(1)} hr</b>
                  {jc.estHours ? <span className={`small ${jc.crewHours <= jc.estHours ? "jc-up" : "jc-down"}`}> · {jc.estHours.toFixed(1)} hr planned</span> : null}
                </span>
              </div>
            </>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>Nobody has clocked in on this job yet.</p>
          )}
        </section>

        <section className="card col" style={{ gap: 10 }}>
          <b>Other costs</b>
          {/* One delete form for every cost; each remove button names the cost it removes. */}
          <form id="jc-del-form" action={deleteJobCost} hidden>
            <input type="hidden" name="job_id" value={j.id} />
          </form>
          {jc.extras.length ? (
            <div className="col" style={{ gap: 6 }}>
              {jc.extras.map((x) => (
                <div key={x.id} className="row jc-extra" style={{ gap: 8, alignItems: "center" }}>
                  <span className="grow col tight" style={{ minWidth: 0 }}>
                    <span className="ellipsis">{x.description}</span>
                    <span className="tiny faint">{extraLabel(x.kind)}{x.spent_on ? ` · ${dateShort(x.spent_on)}` : ""}{x.created_by_name ? ` · ${x.created_by_name}` : ""}</span>
                  </span>
                  <b>{money(x.amount)}</b>
                  <button type="submit" form="jc-del-form" name="id" value={x.id} className="jc-del" aria-label={`Remove ${x.description}`} title="Remove"><Trash2 size={15} /></button>
                </div>
              ))}
              <div className="row between" style={{ borderTop: "1px solid var(--line)", paddingTop: 8 }}>
                <b>Total</b>
                <b>{money(jc.extraCost)}</b>
              </div>
            </div>
          ) : (
            <p className="small muted" style={{ margin: 0 }}>Equipment rental, disposal, permits, fuel, subs: anything this job cost that isn&apos;t material or crew labor.</p>
          )}
          <form action={addJobCost} className="jc-add">
            <input type="hidden" name="job_id" value={j.id} />
            <label className="field">
              <span className="label">What for</span>
              <input className="input" name="description" required maxLength={200} placeholder="Lift rental, 2 days" />
            </label>
            <div className="jc-add-row">
              <label className="field">
                <span className="label">Kind</span>
                <select className="select" name="kind" defaultValue="equipment">
                  {EXTRA_KINDS.map((k) => <option key={k.key} value={k.key}>{k.label}</option>)}
                </select>
              </label>
              <label className="field">
                <span className="label">Amount</span>
                <input className="input" name="amount" required inputMode="decimal" placeholder="$0.00" />
              </label>
              <label className="field">
                <span className="label">Date</span>
                <input className="input" type="date" name="spent_on" defaultValue={jc.finishedOn ?? todayCentral()} />
              </label>
            </div>
            <Submit className="btn sm" pendingText="Adding…"><Plus size={15} /> Add cost</Submit>
          </form>
        </section>
      </div>
    </main>
  );
}
