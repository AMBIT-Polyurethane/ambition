import Link from "next/link";
import { redirect } from "next/navigation";
import { requireActive } from "@/lib/session";
import { canExec } from "@/lib/exec-reports";
import { execSalesByWarehouse, type Period } from "@/lib/exec-sales";
import { dayLabel, salesRange } from "@/lib/sales-range";
import { todayCentral } from "@/lib/sale";
import { dateShort } from "@/lib/format";
import { Empty, TopBar } from "@/components/ui";
import { PrintButton } from "@/components/print-button";
import { RangeFilter } from "@/components/range-filter";
import { ReportTable } from "@/components/inventory/report-table";
import { Change, WarehouseBars } from "@/components/exec/warehouse-bars";

export const metadata = { title: "Sales by Warehouse Location" };
export const dynamic = "force-dynamic";

const money0 = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const periodText = (p: Period | null) => {
  if (!p) return null;
  const sameYear = p.from.slice(0, 4) === p.to.slice(0, 4);
  return p.from === p.to ? dayLabel(p.from) : `${dayLabel(p.from, !sameYear)} – ${dayLabel(p.to)}`;
};

/**
 * Executive reports › Sales by Warehouse Location (Dec 16 2026): the big numbers, each warehouse's sales, share and
 * growth for the dates picked, its top customers and products, and the last 12 months side by side.
 */
export default async function ExecSalesByWarehouse({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireActive();
  if (!canExec(profile)) redirect("/reports");
  const today = todayCentral();
  const base = "/exec/sales-location";
  const range = salesRange(sp, today, "month");
  const d = await execSalesByWarehouse(supabase, profile, today, range.from, range.to, sp.w ?? null);

  // Links keep the dates picked; w = the warehouse picked for the top lists.
  const rangeQs: Record<string, string> = {};
  if (range.key !== "month") {
    if (range.key !== "custom") rangeQs.r = range.key;
    else {
      if (range.from) rangeQs.from = range.from;
      if (range.to) rangeQs.to = range.to;
    }
  }
  const href = (w: string | null) => {
    const q = new URLSearchParams({ ...rangeQs, ...(w ? { w } : {}) });
    return q.size ? `${base}?${q}#top` : `${base}#top`;
  };
  const hrefs: Record<string, string> = { all: href(null), ...Object.fromEntries(d.warehouses.map((w) => [w.id, href(w.id)])) };
  const pickedName = d.picked ? d.warehouses.find((w) => w.id === d.picked)?.name ?? "This warehouse" : "All warehouses";
  const prevText = periodText(d.prevPeriod);
  const lyText = periodText(d.lyPeriod);
  const t = d.total;
  const firstText = d.firstDay ? dateShort(d.firstDay) : null;

  return (
    <main className="shell wide ex-page">
      <TopBar title="Sales by Warehouse Location" back="/exec" right={<span className="no-print"><PrintButton /></span>} />
      <p className="print-only report-print-head"><b>AMBIT</b> · Sales by Warehouse Location · {range.label} · printed {dateShort(today)}</p>
      <div className="row report-controls no-print" style={{ gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <RangeFilter base={base} current={range.key} label={range.label} from={range.from} to={range.to} today={today} keep={d.picked ? { w: d.picked } : {}} start="month" title="Show" />
        <span className="small muted">{prevText ? `Compared with ${prevText}` : "Compared with the period before"}</span>
      </div>

      {/* ---- the big numbers */}
      <section className="ex-kpis" aria-label="Totals">
        <div className="ex-kpi">
          <span className="ex-k-l">Sales</span>
          <span className="ex-k-v">{money0(t.sales)}</span>
          <span className="ex-k-s"><Change now={t.sales} then={t.prev} label={prevText ?? undefined} /> vs before</span>
          <span className="ex-k-s"><Change now={t.sales} then={t.ly} label={lyText ?? undefined} /> vs last year</span>
        </div>
        <div className="ex-kpi">
          <span className="ex-k-l">Orders</span>
          <span className="ex-k-v">{t.orders.toLocaleString("en-US")}</span>
          <span className="ex-k-s">{d.warehouses.filter((w) => w.orders > 0).length} of {d.warehouses.length} warehouses selling</span>
        </div>
        <div className="ex-kpi">
          <span className="ex-k-l">Average order</span>
          <span className="ex-k-v">{t.orders ? money0(t.sales / t.orders) : "—"}</span>
          <span className="ex-k-s">Sales ÷ orders</span>
        </div>
        <div className="ex-kpi">
          <span className="ex-k-l">Customers</span>
          <span className="ex-k-v">{t.customers.toLocaleString("en-US")}</span>
          <span className="ex-k-s">Bought at least once</span>
        </div>
      </section>

      {/* ---- each warehouse */}
      <section className="card ex-card" aria-labelledby="ex-wh">
        <div className="ex-card-h">
          <h2 id="ex-wh">Sales by warehouse</h2>
          <span className="small muted">{range.label}. Click a warehouse to see its top customers and products.</span>
        </div>
        {t.sales > 0 || d.warehouses.some((w) => w.prev) ? (
          <>
            <div className="ex-bar-head" aria-hidden="true">
              <span>Warehouse</span><span /><span>Sales</span><span>Share</span><span>vs before</span>
            </div>
            <WarehouseBars rows={d.warehouses} total={t.sales} hrefs={hrefs} picked={d.picked} prevLabel={prevText} lyLabel={lyText} />
          </>
        ) : (
          <Empty icon="pin" title="No sales in these dates">Try a longer date range, like Last 12 months.</Empty>
        )}
      </section>

      {/* ---- top customers and products for one warehouse (or all) */}
      <section id="top" className="ex-top-sec" aria-label="Top customers and products">
        <div className="chips wrap no-print" aria-label="Warehouse">
          <Link href={hrefs.all} scroll={false} className={`chip sm${d.picked ? "" : " on"}`}>All warehouses</Link>
          {d.warehouses.map((w) => (
            <Link key={w.id} href={hrefs[w.id]} scroll={false} className={`chip sm${d.picked === w.id ? " on" : ""}`}>{w.name}</Link>
          ))}
        </div>
        <div className="ex-two">
          <div className="card ex-card">
            <div className="ex-card-h">
              <h2>Top customers</h2>
              <span className="small muted">{pickedName} · {range.label} · {money0(d.scopeSales)}</span>
            </div>
            {d.topCustomers.length ? (
              <div className="tbl-wrap">
                <table className="tbl ex-tbl">
                  <thead><tr><th className="ex-sm-hide">#</th><th>Customer</th><th className="num">Sales</th><th className="num ex-sm-hide">Share</th><th className="num">Orders</th></tr></thead>
                  <tbody>
                    {d.topCustomers.map((c, i) => (
                      <tr key={c.key}>
                        <td className="faint ex-sm-hide">{i + 1}</td>
                        <td>{c.id ? <Link href={`/customers/${c.id}`}>{c.name}</Link> : c.name}</td>
                        <td className="num">{money0(c.sales)}</td>
                        <td className="num ex-sm-hide">{c.share.toFixed(1)}%</td>
                        <td className="num">{c.orders}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="small muted" style={{ margin: 0 }}>No sales from {pickedName === "All warehouses" ? "any warehouse" : pickedName} in these dates.</p>}
          </div>
          <div className="card ex-card">
            <div className="ex-card-h">
              <h2>Top products</h2>
              <span className="small muted">{pickedName} · {range.label}</span>
            </div>
            {d.topProducts.length ? (
              <div className="tbl-wrap">
                <table className="tbl ex-tbl">
                  <thead><tr><th className="ex-sm-hide">#</th><th>Product</th><th className="num">Sold</th><th className="num">Sales</th><th className="num ex-sm-hide">Share</th></tr></thead>
                  <tbody>
                    {d.topProducts.map((x, i) => (
                      <tr key={x.key}>
                        <td className="faint ex-sm-hide">{i + 1}</td>
                        <td><span className="ex-sku">{x.sku}</span> {x.name}</td>
                        <td className="num">{x.qty.toLocaleString("en-US")}{x.unit ? ` ${x.unit}` : ""}</td>
                        <td className="num">{money0(x.sales)}</td>
                        <td className="num ex-sm-hide">{x.share.toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : <p className="small muted" style={{ margin: 0 }}>Nothing sold in these dates.</p>}
          </div>
        </div>
      </section>

      {/* ---- month by month */}
      <section className="card ex-card" aria-labelledby="ex-mo">
        <div className="ex-card-h">
          <h2 id="ex-mo">Month by month</h2>
          <span className="small muted">The last 12 months{firstText ? ` (A.I. orders start ${firstText})` : ""}, every warehouse side by side.</span>
        </div>
        {d.months.rows.length ? (
          <ReportTable
            head={d.months.head}
            num={d.months.head.map((_, i) => i > 0)}
            money={d.months.head.map((_, i) => i > 0)}
            rows={d.months.rows}
            flag={d.months.rows.map(() => false)}
            total={d.months.total}
            fileName={`sales-by-warehouse-${today}.csv`}
          />
        ) : <p className="small muted" style={{ margin: 0 }}>No sales in the last 12 months yet.</p>}
      </section>

      <p className="tiny faint" style={{ margin: 0 }}>
        Sales are the orders placed in AMBIT A.I., by the warehouse each order ships from, on the day the order was placed (Central time), at the invoice prices entered so far. Cancelled orders and returns don&apos;t count. Sales typed only into QuickBooks aren&apos;t included.
        {firstText ? ` A.I. has orders from ${firstText} on, so a comparison with dates before that shows a dash.` : ""}
      </p>
    </main>
  );
}
