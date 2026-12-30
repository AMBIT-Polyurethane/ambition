import Link from "next/link";
import { redirect } from "next/navigation";
import { ChevronLeft, CircleAlert, Mail, MailCheck, Search, Truck } from "lucide-react";
import { requireActive } from "@/lib/session";
import { can } from "@/lib/access";
import { money, orderNo, searchSafe } from "@/lib/format";
import { STAGES } from "@/lib/order-desk";
import { PAYABLES_EMAIL } from "@/lib/env";
import { serviceReady } from "@/lib/supabase/service";
import { listDropShips, type DsRow } from "@/lib/drop-ship-report";
import { Empty } from "@/components/ui";
import { emailPayables, saveNetsuitePo } from "./actions";

export const metadata = { title: "Drop ships" };

const VIEWS = [
  ["po", "Needs a PO"],
  ["open", "Open"],
  ["all", "All"],
] as const;
type View = (typeof VIEWS)[number][0];
const RANGES = [30, 90, 365] as const;

// The stage pills in the new style.
const PILL2: Record<string, string> = { "pill warn": "pill2 warn sm", "pill ok": "pill2 ok sm", pill: "pill2 sm", "pill grey": "pill2 sm" };

const ct = (iso: string, withTime = true) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", ...(withTime ? { hour: "numeric", minute: "2-digit" } : {}) });

const isOpen = (r: DsRow) => r.status !== "completed" && r.status !== "cancelled";
const PARTNER_STATUS: Record<string, string> = { new: "Sent", shipped: "Shipped", done: "Done", cancelled: "Cancelled" };

/**
 * Drop ships (0176), for Al Rearick and payables: every order that ships straight from a supplier to the customer,
 * when payables was emailed, and the NetSuite PO # for the supplier's bill.
 */
export default async function DropShipsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { profile } = await requireActive();
  const admin = profile.role === "admin";
  if (!(admin || can(profile, "credit_check") || can(profile, "order_desk"))) redirect("/");
  const canPo = admin || can(profile, "credit_check");

  const view: View = VIEWS.some(([v]) => v === sp.v) ? (sp.v as View) : "po";
  const days = RANGES.includes(Number(sp.d) as (typeof RANGES)[number]) ? Number(sp.d) : 90;
  const q = searchSafe(sp.q).toLowerCase();

  const all = await listDropShips({ days });
  const live = all.filter((r) => r.status !== "cancelled");
  const needPo = live.filter((r) => !r.netsuitePo);
  const notEmailed = live.filter((r) => !r.payablesAt);
  const monthAgo = new Date(Date.now() - 30 * 86400_000).toISOString();
  const month = live.filter((r) => r.createdAt >= monthAgo);
  const monthTotal = month.reduce((s, r) => s + r.price, 0);

  let rows = view === "po" ? needPo : view === "open" ? all.filter(isOpen) : all;
  if (q) {
    rows = rows.filter((r) =>
      [orderNo(r.orderNo), String(r.orderNo), r.company, r.accountNo, r.supplier, r.netsuitePo, r.customerPo, ...r.partnerOrders.map((p) => p.no), ...r.lines.map((l) => `${l.sku} ${l.name}`)]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(q),
    );
  }

  const href = (o: { v?: View; d?: number; q?: string | null }) => {
    const u = new URLSearchParams();
    const vv = o.v ?? view;
    if (vv !== "po") u.set("v", vv);
    const dd = o.d ?? days;
    if (dd !== 90) u.set("d", String(dd));
    const qq = o.q === undefined ? sp.q ?? "" : o.q ?? "";
    if (qq) u.set("q", qq);
    const x = u.toString();
    return `/orders/drop-ships${x ? `?${x}` : ""}`;
  };
  const ret = href({}).split("?")[1] ?? "";

  const card = (r: DsRow) => {
    const st = r.stage ?? null;
    const done = !isOpen(r);
    return (
      <article key={r.id} className={`card2 ds-card${done ? " done" : ""}`}>
        <div className="ds-top">
          <div className="ds-id">
            <Link href={`/orders/${r.id}`} className="ds-no">{orderNo(r.orderNo)}</Link>
            <span className="faint small">{ct(r.createdAt)}</span>
            {st && STAGES[st] ? <span className={PILL2[STAGES[st].pill] ?? "pill2 sm"}>{STAGES[st].short}</span> : null}
            <span className={`pill2 sm ${r.supplier ? "info" : "warn"}`}><Truck size={13} aria-hidden="true" /> {r.supplier ?? "Supplier not named"}</span>
            {r.kind === "parts" ? <span className="pill2 sm">Gun parts only</span> : null}
          </div>
          <div className="ds-money">
            <b>{money(r.price)}{r.unpriced ? "+" : ""}</b>
            <span className="tiny faint">our price{admin && r.cost !== null ? ` · cost ${money(r.cost)}` : ""}</span>
          </div>
        </div>

        <div className="ds-body">
          <div className="ds-who">
            <b>{r.company}</b>
            <span className="small faint">
              {[r.accountNo, r.customerPo ? `Customer PO ${r.customerPo}` : null, r.branch ? `Sold from ${r.branch.replace(/,\s*[A-Z]{2}$/, "")}` : null].filter(Boolean).join(" · ")}
            </span>
            <span className="small">{r.shipTo ? <>Ship to: {r.shipTo.replace(/\n/g, ", ")}</> : r.branch ? <>Ships to {r.branch} for pickup</> : null}</span>
            <span className="tiny faint">Placed by {r.placedBy ?? "–"}{r.rep ? ` · Rep: ${r.rep}` : ""}</span>
          </div>
          <ul className="ds-lines">
            {r.lines.slice(0, 4).map((l, i) => (
              <li key={i}>
                <span className="ds-q">{l.qty % 1 === 0 ? l.qty : l.qty.toFixed(2)} {l.unit}</span>
                <span className="ds-n">{l.name} <span className="faint">{l.sku}</span></span>
                <span className="ds-p">{l.price === null ? <span className="faint">on invoice</span> : money(l.price)}</span>
              </li>
            ))}
            {r.lines.length > 4 ? <li className="faint small">+ {r.lines.length - 4} more on the order</li> : null}
          </ul>
        </div>

        {r.partnerOrders.length ? (
          <div className="ds-partner small">
            {r.partnerOrders.map((p) => (
              <span key={p.no}>
                <b>{p.no}</b> to {p.partner} · {PARTNER_STATUS[p.status] ?? p.status}
                {p.tracking ? ` · Tracking ${p.tracking}` : ""}
                {p.shipCost !== null ? ` · Shipping ${money(p.shipCost)}` : ""}
              </span>
            ))}
          </div>
        ) : r.kind === "parts" || r.dsOrder ? (
          <div className="ds-partner small faint">Goes to the supplier when the order is released at the credit check.</div>
        ) : null}
        {r.notes ? <div className="ds-notes small"><span className="faint">Notes:</span> {r.notes}</div> : null}

        <div className="ds-bot">
          <form action={emailPayables} className="ds-pay">
            <input type="hidden" name="id" value={r.id} />
            <input type="hidden" name="no" value={r.orderNo} />
            <input type="hidden" name="ret" value={ret} />
            {r.payablesAt ? (
              <span className="ds-ok small"><MailCheck size={16} aria-hidden="true" /> Payables emailed {ct(r.payablesAt)}</span>
            ) : (
              <span className="ds-warn small"><CircleAlert size={16} aria-hidden="true" /> Payables not emailed{r.payablesStatus && r.payablesStatus !== "sent" ? ` (${r.payablesStatus.replace(/_/g, " ")})` : ""}</span>
            )}
            <button type="submit" className="b2 quiet sm"><Mail size={15} aria-hidden="true" /> {r.payablesAt ? "Email again" : "Email payables"}</button>
          </form>
          {canPo ? (
            <form action={saveNetsuitePo} className="ds-po">
              <input type="hidden" name="id" value={r.id} />
              <input type="hidden" name="no" value={r.orderNo} />
              <input type="hidden" name="ret" value={ret} />
              <label className="ds-po-l">
                <span className="tiny faint">NetSuite PO #</span>
                <input className={`input sm${r.netsuitePo || r.status === "cancelled" ? "" : " need"}`} name="po" defaultValue={r.netsuitePo ?? ""} maxLength={40} placeholder="Type the PO #" autoComplete="off" aria-label={`NetSuite PO # for ${orderNo(r.orderNo)}`} />
              </label>
              <button type="submit" className="b2 sm">Save</button>
              {r.netsuitePo && r.netsuitePoAt ? <span className="tiny faint">{r.netsuitePoBy ?? "Saved"} · {ct(r.netsuitePoAt, false)}</span> : null}
            </form>
          ) : (
            <span className="small">{r.netsuitePo ? <>NetSuite PO # <b>{r.netsuitePo}</b></> : <span className="faint">No NetSuite PO # yet</span>}</span>
          )}
        </div>
      </article>
    );
  };

  return (
    <main className="shell wide">
      <div className="o2">
        <div className="o2-head">
          <div className="o2-head-l">
            <Link href="/orders" className="o2-back" aria-label="Back to orders"><ChevronLeft size={22} /></Link>
            <div className="o2-title">
              <h1>Drop ships</h1>
              <span className="o2-sub">Every order that ships straight from a supplier. Each one is emailed to {PAYABLES_EMAIL} the moment it&apos;s placed.</span>
            </div>
          </div>
        </div>

        {sp.msg ? <div className="alert ok small" role="status">{sp.msg}</div> : null}
        {sp.err ? <div className="alert err small" role="alert">{sp.err}</div> : null}
        {!serviceReady() ? <div className="alert err small">SUPABASE_SECRET_KEY isn&apos;t set in Vercel, so drop ships can&apos;t be listed.</div> : null}

        <div className="ds-kpis">
          <Link href={href({ v: "po" })} className={`card2 ds-kpi${needPo.length ? " warn" : ""}`}>
            <span className="tiny faint">Need a NetSuite PO</span>
            <b>{needPo.length}</b>
          </Link>
          <Link href={href({ v: "open" })} className="card2 ds-kpi">
            <span className="tiny faint">Open drop ships</span>
            <b>{live.filter(isOpen).length}</b>
          </Link>
          <div className={`card2 ds-kpi${notEmailed.length ? " warn" : ""}`}>
            <span className="tiny faint">Payables not emailed</span>
            <b>{notEmailed.length}</b>
          </div>
          <div className="card2 ds-kpi">
            <span className="tiny faint">Last 30 days ({month.length})</span>
            <b>{money(monthTotal)}</b>
          </div>
        </div>

        <div className="stk-bar">
          <form className="stk-search" action="/orders/drop-ships" role="search">
            <Search size={18} aria-hidden="true" />
            {view !== "po" ? <input type="hidden" name="v" value={view} /> : null}
            {days !== 90 ? <input type="hidden" name="d" value={days} /> : null}
            <input type="search" name="q" defaultValue={sp.q ?? ""} placeholder="Customer, ORD #, supplier, PO # or item" aria-label="Search drop ships" />
          </form>
          <nav className="seg2" aria-label="Show">
            {VIEWS.map(([id, label]) => (
              <Link key={id} href={href({ v: id })} className={view === id ? "on" : undefined} aria-current={view === id ? "page" : undefined}>{label}</Link>
            ))}
          </nav>
          <nav className="seg2" aria-label="Placed in the last">
            {RANGES.map((d) => (
              <Link key={d} href={href({ d })} className={days === d ? "on" : undefined} aria-current={days === d ? "page" : undefined}>{d === 365 ? "1 year" : `${d} days`}</Link>
            ))}
          </nav>
        </div>

        {rows.length === 0 ? (
          <Empty icon="truck" title={q ? "No drop ships match" : view === "po" ? "Every drop ship has a NetSuite PO #" : "No drop ships yet"}>
            {q ? <Link href={href({ q: null })}>Clear the search</Link> : `Placed in the last ${days === 365 ? "year" : `${days} days`}.`}
          </Empty>
        ) : (
          <div className="ds-list">{rows.map(card)}</div>
        )}
      </div>
    </main>
  );
}
