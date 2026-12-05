import Link from "next/link";
import { CircleAlert, CircleCheck, FileStack, Plus, Receipt, Search, Settings2 } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { addDaysIso, agingOf, daysLate, isOverdue, KIND_LABEL, pillOf, todayIso, type InvKind, type InvStatus } from "@/lib/ops/billing";
import { dateShort } from "@/lib/format";
import { Empty, TopBar } from "@/components/ui";

export const metadata = { title: "Invoices" };
export const dynamic = "force-dynamic";

const FILTERS = [
  { id: "open", label: "Unpaid" },
  { id: "late", label: "Overdue" },
  { id: "draft", label: "Drafts" },
  { id: "paid", label: "Paid" },
  { id: "all", label: "All" },
];

type Row = {
  id: string;
  number: number;
  kind: InvKind;
  status: InvStatus;
  title: string | null;
  issue_date: string;
  due_date: string | null;
  total: number;
  paid: number;
  balance: number;
  app_no: number | null;
  sent_at: string | null;
  viewed_at: string | null;
  qbo_sync: string | null;
  customer: { name: string } | null;
  job: { number: number } | null;
};

const money = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: v >= 10000 ? 0 : 2 });

export default async function InvoicesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.billing);
  const f = FILTERS.some((x) => x.id === sp.f) ? sp.f! : "open";
  const q = (sp.q ?? "").trim().slice(0, 80);
  const today = todayIso();
  const [{ data, error }, { data: pays }] = await Promise.all([
    supabase
      .from("ops_invoices")
      .select("id, number, kind, status, title, issue_date, due_date, total, paid, balance, app_no, sent_at, viewed_at, qbo_sync, customer:ops_customers(name), job:ops_jobs(number)")
      .eq("company_id", ws.company.id)
      .order("number", { ascending: false })
      .limit(1000),
    supabase.from("ops_payments").select("amount").eq("company_id", ws.company.id).gte("received_on", addDaysIso(today, -30)),
  ]);
  const missing = !!error && /does not exist|schema cache/.test(error.message);
  const all = ((data ?? []) as unknown as Row[]).map((r) => ({ ...r, total: Number(r.total), paid: Number(r.paid), balance: Number(r.balance) }));
  const unpaid = all.filter((r) => (r.status === "sent" || r.status === "partial") && r.balance > 0);
  const late = unpaid.filter((r) => isOverdue(r, today));
  const drafts = all.filter((r) => r.status === "draft");
  const aging = agingOf(all, today);
  const owed = unpaid.reduce((s, r) => s + r.balance, 0);
  const lateSum = late.reduce((s, r) => s + r.balance, 0);
  const paid30 = ((pays ?? []) as { amount: number }[]).reduce((s, p) => s + Number(p.amount), 0);

  let rows = f === "open" ? unpaid : f === "late" ? late : f === "draft" ? drafts : f === "paid" ? all.filter((r) => r.status === "paid") : all;
  if (q) {
    const n = Number(q.replace(/^#/, ""));
    const t = q.toLowerCase();
    rows = Number.isInteger(n) && n > 0 ? rows.filter((r) => r.number === n || r.job?.number === n) : rows.filter((r) => (r.customer?.name ?? "").toLowerCase().includes(t) || (r.title ?? "").toLowerCase().includes(t));
  }
  if (f === "open" || f === "late") rows = [...rows].sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? "") || a.number - b.number);
  const buckets = [
    { k: "Not due yet", v: aging.current },
    { k: "1 to 30 days late", v: aging.d30 },
    { k: "31 to 60", v: aging.d60 },
    { k: "61 to 90", v: aging.d90 },
    { k: "Over 90", v: aging.d90p },
  ];
  const maxB = Math.max(1, ...buckets.map((b) => b.v));

  return (
    <main className="shell wide">
      <TopBar
        title="Invoices"
        back="/ops"
        right={
          <span className="row" style={{ gap: 8 }}>
            <Link href="/ops/settings/invoices" className="btn sm dark" aria-label="Invoice settings and QuickBooks"><Settings2 size={15} /><span className="hide-sm"> Settings</span></Link>
            <Link href="/ops/invoices/new" className="btn sm"><Plus size={16} /> New invoice</Link>
          </span>
        }
      />
      {sp.msg ? <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}
      {missing ? <div className="alert warn"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>Invoices need database update 0141. Once it&apos;s run, this page fills in.</span></div> : null}

      <section className="ihub-kpis inv-kpis" aria-label="Money owed and paid">
        <Link href="/ops/invoices?f=open" className="ihub-kpi">
          <span className="l">Owed to you</span>
          <b>{money(owed)}</b>
          <span className="s">{unpaid.length} unpaid invoice{unpaid.length === 1 ? "" : "s"}</span>
        </Link>
        <Link href="/ops/invoices?f=late" className={`ihub-kpi${lateSum > 0 ? " err" : ""}`}>
          <span className="l">Overdue</span>
          <b>{money(lateSum)}</b>
          <span className="s">{late.length ? `${late.length} past the due date` : "Nothing late"}</span>
        </Link>
        <div className="ihub-kpi">
          <span className="l">Paid, last 30 days</span>
          <b>{money(paid30)}</b>
          <span className="s">Payments received</span>
        </div>
        <Link href="/ops/invoices?f=draft" className="ihub-kpi">
          <span className="l">Drafts</span>
          <b>{drafts.length}</b>
          <span className="s">{drafts.length ? `${money(drafts.reduce((s, r) => s + r.total, 0))} not sent yet` : "Nothing waiting"}</span>
        </Link>
      </section>

      {owed > 0 ? (
        <section className="card inv-aging" aria-label="How late the unpaid invoices are">
          {buckets.map((b, k) => (
            <div key={b.k} className={`inv-ag${k > 0 && b.v > 0 ? " late" : ""}`}>
              <span className="tiny muted">{b.k}</span>
              <b>{money(b.v)}</b>
              <span className="inv-ag-bar" aria-hidden="true"><span style={{ width: `${(b.v / maxB) * 100}%` }} /></span>
            </div>
          ))}
        </section>
      ) : null}

      <div className="row wrap" style={{ gap: 10, alignItems: "center" }}>
        <form className="search" action="/ops/invoices" style={{ flex: "1 1 240px" }}>
          <Search size={18} />
          <input className="input" type="search" name="q" defaultValue={q} placeholder="Customer, invoice # or job #" aria-label="Search invoices" />
          <input type="hidden" name="f" value={f} />
        </form>
        <div className="chips scroll-x">
          {FILTERS.map((x) => (
            <Link key={x.id} href={`/ops/invoices?f=${x.id}${q ? `&q=${encodeURIComponent(q)}` : ""}`} className={`chip${x.id === f ? " on" : ""}`}>
              {x.label}{x.id === "late" && late.length ? ` (${late.length})` : x.id === "draft" && drafts.length ? ` (${drafts.length})` : ""}
            </Link>
          ))}
        </div>
      </div>

      {rows.length === 0 ? (
        q || f !== "open" || all.length ? (
          <div className="card muted small center">{f === "open" && !q ? "Nothing unpaid. Nice." : "No invoices match."}</div>
        ) : (
          <Empty icon="docs" title="No invoices yet">
            Bill a job from its page (the Billing card: deposit, progress, the rest, or an AIA pay application), or start one here for extra work.
            <div style={{ marginTop: 12 }}><Link href="/ops/invoices/new" className="btn sm"><Plus size={15} /> New invoice</Link></div>
          </Empty>
        )
      ) : (
        <div className="list">
          {rows.map((r) => {
            const p = pillOf(r);
            const dl = daysLate(r, today);
            return (
              <Link key={r.id} href={`/ops/invoices/${r.id}`} className="item">
                <span className="ops-q-ic" aria-hidden="true">{r.kind === "aia" ? <FileStack size={18} /> : <Receipt size={18} />}</span>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="t ellipsis">{r.customer?.name ?? "Customer"}{r.title ? <span className="faint"> · {r.title}</span> : null}</div>
                  <div className="s ellipsis">
                    #{r.number}{r.kind === "aia" ? ` · pay app ${r.app_no ?? ""}` : r.kind !== "standard" ? ` · ${KIND_LABEL[r.kind].toLowerCase()}` : ""}
                    {r.job ? ` · job #${r.job.number}` : ""}
                    {r.status === "draft" ? ` · made ${dateShort(r.issue_date)}` : dl > 0 ? ` · ${dl} day${dl === 1 ? "" : "s"} late` : r.status === "paid" ? "" : r.due_date ? ` · due ${dateShort(r.due_date)}` : ""}
                    {r.status !== "draft" && r.status !== "void" && r.status !== "paid" ? (r.viewed_at ? " · opened" : " · not opened") : ""}
                    {r.qbo_sync === "error" ? " · QuickBooks problem" : ""}
                  </div>
                </div>
                <span className="col tight" style={{ alignItems: "flex-end", flex: "none" }}>
                  <b>{money(r.status === "partial" ? r.balance : r.total)}</b>
                  <span className="row" style={{ gap: 6 }}>
                    {r.status === "partial" ? <span className="tiny faint">of {money(r.total)}</span> : null}
                    <span className={p.cls}>{p.label}</span>
                  </span>
                </span>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
