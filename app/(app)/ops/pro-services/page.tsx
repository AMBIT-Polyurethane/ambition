import Link from "next/link";
import { ChevronRight, CircleAlert, CircleCheck, DraftingCompass, Lock, Plus, Ruler, Send, Settings2 } from "lucide-react";
import { TopBar } from "@/components/ui";
import { ConfirmSubmit, Submit } from "@/components/forms";
import { dateShort } from "@/lib/format";
import { OFFER_NAMES, STATUSES, money } from "@/lib/proserv/types";
import type { ProjectRow } from "@/lib/proserv/api";
import { OPEN_STATUSES, costOf, monthName, monthOf, requireDesk, type CostRow, type JobRow } from "@/lib/proserv/desk";
import { billProject, createJob, payPartner } from "./actions";

export const metadata = { title: "Pro Services" };
export const dynamic = "force-dynamic";

type P = ProjectRow & { company: { name: string } | null };
type J = JobRow & { company: { name: string } | null };
type T = { id: string; updated_at: string; quick?: unknown; takeoff_sheets: { count: number }[]; takeoff_items: { count: number }[] };

const days = (iso: string) => Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 86400000));
const usd = (n: number) => money(n).replace(/\.00$/, "");

// The Pro Services desk (0168): Jeremiah's own dashboard. Takeoffs AMBIT does for contractors, the design
// partner's open orders, what to invoice, what AMBIT owes the partner, and the money by month.
export default async function ProServicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireDesk();

  const [projQ, costQ, todayQ, jobQ, coQ] = await Promise.all([
    supabase.from("proserv_projects").select("*, company:companies(name)").neq("status", "draft").order("updated_at", { ascending: false }).limit(1000),
    supabase.from("proserv_project_costs").select("*").limit(5000),
    supabase.from("proserv_costs").select("offer, cost"),
    supabase.from("proserv_jobs").select("*, company:companies(name)").order("updated_at", { ascending: false }).limit(300),
    supabase.from("companies").select("id, name, ops_demo").eq("ops_enabled", true).order("name"),
  ]);
  const need0166 = !!projQ.error && /proserv_projects|relation|schema cache/i.test(projQ.error.message);
  const need0168 = !!jobQ.error && /proserv_jobs|relation|schema cache/i.test(jobQ.error.message);
  const projects = (projQ.data ?? []) as P[];
  const saved = new Map(((costQ.data ?? []) as CostRow[]).map((r) => [r.project_id, r]));
  const today = new Map(((todayQ.data ?? []) as { offer: string; cost: number | null }[]).map((r) => [r.offer, r.cost === null ? null : Number(r.cost)]));
  const jobs = (jobQ.data ?? []) as J[];
  const companies = (coQ.data ?? []) as { id: string; name: string; ops_demo: boolean }[];

  // Each job's takeoff: how far along it is.
  const tIds = jobs.map((j) => j.takeoff_id).filter((x): x is string => !!x);
  const { data: tRows } = tIds.length
    ? await supabase.from("takeoffs").select("id, updated_at, quick, takeoff_sheets(count), takeoff_items(count)").in("id", tIds)
    : { data: [] };
  const tk = new Map(((tRows ?? []) as T[]).map((t) => [t.id, t]));

  // ---------------------------------------------------------------- the numbers
  const price = (p: P) => (p.price === null ? null : Number(p.price));
  const cost = (p: P) => costOf(p, saved.get(p.id), today);
  const open = projects.filter((p) => OPEN_STATUSES.includes(p.status));
  const waiting = open.filter((p) => p.open_questions > 0 || p.status === "needs_info").length;
  const delivered = projects.filter((p) => p.status === "delivered");
  const toBill = delivered.filter((p) => !p.billed_at);
  const toBillSum = toBill.reduce((a, p) => a + (price(p) ?? 0), 0);
  const noPrice = toBill.filter((p) => price(p) === null).length;
  const owed = delivered.filter((p) => !saved.get(p.id)?.paid_at);
  const owedSum = owed.reduce((a, p) => a + (cost(p).cost ?? 0), 0);
  const owedUnknown = owed.filter((p) => cost(p).cost === null).length;
  const owedEst = owed.some((p) => cost(p).estimate && cost(p).cost !== null);
  const thisMonth = monthOf(new Date().toISOString());
  const thisYear = thisMonth.slice(0, 4);
  const billed = projects.filter((p) => p.billed_at);
  const billedIn = (pre: string) => billed.filter((p) => monthOf(p.billed_at!).startsWith(pre));
  const sum = (xs: P[], f: (p: P) => number | null) => xs.reduce((a, p) => a + (f(p) ?? 0), 0);
  const revMonth = sum(billedIn(thisMonth), price);
  const revYear = sum(billedIn(thisYear), price);
  const costYear = sum(billedIn(thisYear), (p) => cost(p).cost);
  const profitYear = revYear - costYear;
  const marginYear = revYear > 0 ? (profitYear / revYear) * 100 : null;

  // The last six months, newest first.
  const months: string[] = [];
  for (let i = 0; i < 6; i++) {
    const d = new Date();
    d.setUTCDate(15);
    d.setUTCMonth(d.getUTCMonth() - i);
    months.push(d.toISOString().slice(0, 7));
  }
  const byMonth = months.map((m) => {
    const ordered = projects.filter((p) => p.status !== "cancelled" && monthOf(p.created_at) === m);
    const inv = billedIn(m);
    const rev = sum(inv, price);
    const c = sum(inv, (p) => cost(p).cost);
    const tkSent = jobs.filter((j) => j.sent_at && monthOf(j.sent_at) === m).length;
    return { m, orders: ordered.length, booked: sum(ordered, price), rev, cost: c, profit: rev - c, tkSent };
  });

  const openJobs = jobs.filter((j) => j.status === "open");
  const sentJobs = jobs.filter((j) => j.status === "sent").slice(0, 12);
  const names = (p: P) => p.offers.map((k) => p.price_detail.find((d) => d.offer === k)?.name ?? OFFER_NAMES[k] ?? k).join(" + ");
  const progress = (j: J) => {
    const t = j.takeoff_id ? tk.get(j.takeoff_id) : null;
    if (!t) return "Takeoff deleted";
    if (t.quick) return `Quick-Bid · updated ${dateShort(t.updated_at)}`;
    const sh = t.takeoff_sheets?.[0]?.count ?? 0;
    const it = t.takeoff_items?.[0]?.count ?? 0;
    return sh ? `${sh} sheet${sh === 1 ? "" : "s"} · ${it} item${it === 1 ? "" : "s"} · updated ${dateShort(t.updated_at)}` : "No plans yet";
  };

  return (
    <main className="shell wide">
      <TopBar title="Pro Services" back="/ops" right={<Link href="/admin/pro-serv" className="btn sm dark" title="Prices, Pro-Rate's costs and the connection"><Settings2 size={15} /> Prices</Link>} />
      <p className="tiny faint row" style={{ gap: 6, alignItems: "center", margin: 0 }}><Lock size={13} /> Only you see this desk.</p>
      {sp.msg ? <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}
      {need0166 ? <div className="alert warn small"><span>Pro Serv orders show here after database update 0166 (supabase/migrations/0166_pro_serv.sql).</span></div> : null}
      {need0168 ? <div className="alert warn small"><span>Takeoff jobs and the partner&apos;s costs need database update 0168 (supabase/migrations/0168_pro_desk.sql). Run it after 0166.</span></div> : null}

      <section className="ihub-kpis jc-kpis" aria-label="Pro Services totals">
        <a href="#open" className="ihub-kpi">
          <span className="l">Open orders</span>
          <b>{open.length + openJobs.length}</b>
          <span className="s">{open.length} with Pro-Rate{waiting ? ` (${waiting} waiting on the contractor)` : ""} · {openJobs.length} takeoff{openJobs.length === 1 ? "" : "s"}</span>
        </a>
        <a href="#invoice" className={`ihub-kpi${toBill.length ? " warn" : ""}`}>
          <span className="l">Needs invoiced</span>
          <b>{usd(toBillSum)}</b>
          <span className="s">{toBill.length} delivered{noPrice ? ` · ${noPrice} with no price` : ""}</span>
        </a>
        <a href="#owed" className="ihub-kpi">
          <span className="l">Owed to Pro-Rate</span>
          <b>{usd(owedSum)}</b>
          <span className="s">{owed.length} delivered{owedEst ? " · some at today's cost" : ""}{owedUnknown ? ` · ${owedUnknown} with no cost set` : ""}</span>
        </a>
        <a href="#months" className="ihub-kpi">
          <span className="l">Invoiced this month</span>
          <b>{usd(revMonth)}</b>
          <span className="s">{usd(revYear)} this year{marginYear !== null ? ` · ${usd(profitYear)} profit (${marginYear.toFixed(0)}%)` : ""}</span>
        </a>
      </section>

      {/* ---------------------------------------------------------------- takeoffs for customers */}
      <section className="col" style={{ gap: 10 }} id="takeoffs">
        <div className="eyebrow row" style={{ gap: 6, alignItems: "center" }}><Ruler size={14} /> Takeoffs for customers</div>
        <details className="card to-new" open={!openJobs.length && !sentJobs.length}>
          <summary>
            <span className="to-new-ic" aria-hidden="true"><Plus size={20} /></span>
            <span className="grow col tight">
              <b>New takeoff job</b>
              <span className="tiny faint">Pick the customer, then do the whole takeoff in Takeoff. Send it to their AMBIT-OPS when it&apos;s done.</span>
            </span>
          </summary>
          <form action={createJob} className="to-new-form">
            <label className="field">
              <span className="label">Customer (on AMBIT-OPS)</span>
              <select className="select" name="company_id" required defaultValue="">
                <option value="" disabled>Pick the customer</option>
                {companies.map((c) => <option key={c.id} value={c.id}>{c.name}{c.ops_demo ? " (demo)" : ""}</option>)}
              </select>
            </label>
            <label className="field">
              <span className="label">Job or plan name</span>
              <input className="input" name="name" required maxLength={120} placeholder="Smith Residence" autoComplete="off" />
            </label>
            <label className="field">
              <span className="label">Their customer</span>
              <input className="input" name="end_customer" maxLength={120} placeholder="Builder or homeowner (optional)" autoComplete="off" />
            </label>
            <label className="field">
              <span className="label">Job address</span>
              <input className="input" name="address" maxLength={240} placeholder="Optional" autoComplete="off" />
            </label>
            <label className="field">
              <span className="label">They need it by</span>
              <input className="input" type="date" name="due" />
            </label>
            <label className="field">
              <span className="label">Notes</span>
              <input className="input" name="notes" maxLength={2000} placeholder="What they asked for (optional)" autoComplete="off" />
            </label>
            <Submit className="btn" pendingText="Starting…">Create and open the takeoff</Submit>
          </form>
        </details>

        {openJobs.length ? (
          <div className="list" id="open-takeoffs">
            {openJobs.map((j) => (
              <div key={j.id} className="item" style={{ flexWrap: "wrap" }}>
                <div className="ic"><Ruler size={18} /></div>
                <Link href={`/ops/pro-services/jobs/${j.id}`} className="grow" style={{ flex: "1 1 220px", minWidth: 0, color: "inherit", textDecoration: "none" }}>
                  <div className="t ellipsis">{j.company?.name ?? "Customer"} · {j.name}</div>
                  <div className="s ellipsis">{progress(j)}{j.due_date ? ` · needed ${dateShort(j.due_date)}` : ""}{j.end_customer ? ` · for ${j.end_customer}` : ""}</div>
                </Link>
                {j.takeoff_id ? <Link href={`/takeoff/${j.takeoff_id}`} className="btn sm dark">Open takeoff</Link> : null}
                <Link href={`/ops/pro-services/jobs/${j.id}`} className="btn sm"><Send size={14} /> Send</Link>
              </div>
            ))}
          </div>
        ) : !need0168 ? (
          <div className="card small muted">No takeoffs in progress.</div>
        ) : null}

        {sentJobs.length ? (
          <details className="card col" style={{ gap: 8 }}>
            <summary className="small"><b>Sent</b> <span className="faint">· the last {sentJobs.length}</span></summary>
            <div className="list">
              {sentJobs.map((j) => (
                <Link key={j.id} href={`/ops/pro-services/jobs/${j.id}`} className="item">
                  <div className="grow" style={{ minWidth: 0 }}>
                    <div className="t ellipsis">{j.company?.name ?? "Customer"} · {j.name}</div>
                    <div className="s ellipsis">Sent {dateShort(j.sent_at)}{j.sends > 1 ? ` (${j.sends} times)` : ""}{j.sent_by_name ? ` by ${j.sent_by_name}` : ""}</div>
                  </div>
                  <ChevronRight size={18} className="chev" />
                </Link>
              ))}
            </div>
          </details>
        ) : null}
      </section>

      {/* ---------------------------------------------------------------- Pro-Rate's open orders */}
      <section className="col" style={{ gap: 10 }} id="open">
        <div className="eyebrow row" style={{ gap: 6, alignItems: "center" }}><DraftingCompass size={14} /> Open orders with Pro-Rate · {open.length}</div>
        {open.length ? (
          <div className="list">
            {open.map((p) => (
              <div key={p.id} className="item">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row between" style={{ gap: 8 }}>
                    <span className="t ellipsis">{p.company?.name ?? "Contractor"} · {p.plan_name || p.address}</span>
                    <span className={p.open_questions || p.status === "needs_info" ? "pill pv-pill-ask" : "pill warn"}>{p.open_questions ? "Waiting on contractor" : STATUSES[p.status]?.label ?? p.status}</span>
                  </div>
                  <div className="s ellipsis">
                    {names(p)}{price(p) !== null ? ` · ${money(price(p))}` : ""} · {days(p.created_at)} day{days(p.created_at) === 1 ? "" : "s"} open
                    {p.needed_by ? ` · needed ${dateShort(p.needed_by)}` : ""}{p.created_by_name ? ` · ${p.created_by_name}` : ""}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="card small muted">No open orders. They show here once contractors order through Pro Serv.</div>
        )}
      </section>

      {/* ---------------------------------------------------------------- to invoice */}
      <section className="col" style={{ gap: 10 }} id="invoice">
        <div className="eyebrow">Needs invoiced · {toBill.length}{toBillSum ? ` · ${money(toBillSum)}` : ""}</div>
        {toBill.length ? (
          <div className="list">
            {toBill.map((p) => (
              <div key={p.id} className="item" style={{ flexWrap: "wrap" }}>
                <div className="grow" style={{ flex: "1 1 240px", minWidth: 0 }}>
                  <div className="row between" style={{ gap: 8 }}><span className="t ellipsis">{p.company?.name ?? "Contractor"} · {p.plan_name || p.address}</span><b>{price(p) === null ? "No price" : money(price(p))}</b></div>
                  <div className="s ellipsis">{names(p)} · delivered {dateShort(p.delivered_at ?? p.updated_at)}{p.created_by_name ? ` · ordered by ${p.created_by_name}` : ""}</div>
                </div>
                <form action={billProject} className="row" style={{ gap: 6 }}>
                  <input type="hidden" name="id" value={p.id} />
                  <input className="input sm" name="note" placeholder="Invoice #" aria-label="Invoice number" style={{ width: 110 }} />
                  <Submit className="btn sm" pendingText="…">Invoiced</Submit>
                </form>
              </div>
            ))}
          </div>
        ) : (
          <div className="card small muted">Nothing delivered is waiting to be invoiced. Takeoffs AMBIT does are free for now, so they don&apos;t show here.</div>
        )}
      </section>

      {/* ---------------------------------------------------------------- owed to Pro-Rate */}
      <section className="col" style={{ gap: 10 }} id="owed">
        <div className="row between" style={{ gap: 8, alignItems: "center" }}>
          <div className="eyebrow">Owed to Pro-Rate · {owed.length}{owedSum ? ` · ${money(owedSum)}` : ""}</div>
          {owed.length > 1 ? (
            <form action={payPartner}>
              <input type="hidden" name="all" value="1" />
              <ConfirmSubmit className="linkbtn small" confirm={`Mark all ${owed.length} delivered projects paid to Pro-Rate (${money(owedSum)})?`}>Mark all paid</ConfirmSubmit>
            </form>
          ) : null}
        </div>
        {owed.length ? (
          <div className="list">
            {owed.map((p) => {
              const c = cost(p);
              return (
                <div key={p.id} className="item" style={{ flexWrap: "wrap" }}>
                  <div className="grow" style={{ flex: "1 1 240px", minWidth: 0 }}>
                    <div className="row between" style={{ gap: 8 }}>
                      <span className="t ellipsis">{p.company?.name ?? "Contractor"} · {p.plan_name || p.address}</span>
                      <b>{c.cost === null ? "No cost set" : money(c.cost)}</b>
                    </div>
                    <div className="s ellipsis">{names(p)} · delivered {dateShort(p.delivered_at ?? p.updated_at)}{c.estimate && c.cost !== null ? " · at today's cost" : ""}</div>
                  </div>
                  <form action={payPartner} className="row" style={{ gap: 6 }}>
                    <input type="hidden" name="id" value={p.id} />
                    <Submit className="btn sm" pendingText="…">Paid</Submit>
                  </form>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="card small muted">Nothing owed. Set Pro-Rate&apos;s cost for each service in <Link href="/admin/pro-serv">Prices &amp; connection</Link>.</div>
        )}
      </section>

      {/* ---------------------------------------------------------------- by month */}
      <section className="card col" style={{ gap: 8 }} id="months">
        <b>By month</b>
        <span className="tiny faint">Ordered: Pro Serv projects started that month. Invoiced and profit: by the month you marked them invoiced.</span>
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th scope="col">Month</th>
                <th scope="col" className="num">Orders</th>
                <th scope="col" className="num">Ordered</th>
                <th scope="col" className="num">Invoiced</th>
                <th scope="col" className="num">Pro-Rate cost</th>
                <th scope="col" className="num">Profit</th>
                <th scope="col" className="num">Takeoffs sent</th>
              </tr>
            </thead>
            <tbody>
              {byMonth.map((r) => (
                <tr key={r.m}>
                  <td style={{ whiteSpace: "nowrap" }}><b>{monthName(r.m)}</b></td>
                  <td className="num">{r.orders}</td>
                  <td className="num">{usd(r.booked)}</td>
                  <td className="num">{usd(r.rev)}</td>
                  <td className="num">{usd(r.cost)}</td>
                  <td className="num"><b>{usd(r.profit)}</b></td>
                  <td className="num">{r.tkSent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </main>
  );
}
