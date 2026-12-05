import { notFound } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { docFromFull, loadInvoice, loadJobBilling } from "@/lib/ops/billing-server";
import { aiaRows, lastApp, prevCertsOf } from "@/lib/ops/billing";
import { currentOrigin } from "@/lib/origin";
import { canEmailCustomers } from "@/lib/email";
import { getLink, linked, qboReady } from "@/lib/ops/qbo";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { TopBar } from "@/components/ui";
import { InvoiceView } from "@/components/ops/invoices/invoice-view";
import { InvoiceScreen } from "./invoice-screen";

export const metadata = { title: "Invoice" };
export const dynamic = "force-dynamic";

export default async function InvoicePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, ws } = await requireOps(opsCan.billing);
  const f = await loadInvoice(supabase, id);
  if (!f) notFound();
  const i = f.invoice;
  const origin = await currentOrigin();
  const { doc, logo } = docFromFull(f, ws);

  // A draft pay application is changed with its percents: the same form that made it, starting from what it says now.
  let payApp = null;
  if (i.kind === "aia" && i.status === "draft" && i.job_id) {
    const ctx = await loadJobBilling(supabase, ws, i.job_id);
    if (ctx) {
      const prior = ctx.invoices.filter((x) => x.id !== i.id);
      const rows = aiaRows(ctx.contract, prior).map((r) => {
        const mine = f.lines.find((l) => (l.sov_key ?? l.job_line_id) === r.key);
        return mine ? { ...r, this_period: Number(mine.this_period ?? 0), stored: Number(mine.stored ?? 0) } : r;
      });
      payApp = { rows, retPct: i.retainage_pct ?? ctx.billing.retainage_pct, prevCerts: prevCertsOf(prior), prev: lastApp(prior), appNo: i.app_no ?? 1, periodTo: i.period_to ?? i.issue_date };
    }
  }
  const qbo = serviceReady() && qboReady() ? linked(await getLink(serviceClient(), ws.company.id).catch(() => null)) : false;

  return (
    <main className="shell wide">
      <TopBar title={i.kind === "aia" ? `Pay application #${i.app_no ?? 1}` : `Invoice #${i.number}`} back={f.job && sp.from === "job" ? `/ops/jobs/${f.job.id}` : "/ops/invoices"} />
      {sp.msg ? <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}
      <InvoiceScreen
        inv={{
          id: i.id, number: i.number, kind: i.kind, status: i.status, title: i.title, issue_date: i.issue_date, due_date: i.due_date, terms_days: i.terms_days, po: i.po, memo: i.memo,
          subtotal: i.subtotal, tax: i.tax, tax_note: i.tax_note, total: i.total, paid: i.paid, balance: i.balance, app_no: i.app_no,
          sent_at: i.sent_at, sent_to: i.sent_to, viewed_at: i.viewed_at, voided_at: i.voided_at, void_reason: i.void_reason,
          qbo_id: i.qbo_id, qbo_sync: i.qbo_sync, qbo_error: i.qbo_error, created_at: i.created_at,
        }}
        lines={f.lines}
        payments={f.payments}
        customer={f.customer}
        job={f.job}
        link={i.public_token ? `${origin}/i/${i.public_token}` : null}
        emailReady={canEmailCustomers()}
        taxRate={ws.settings.tax_rate}
        qbo={qbo}
        payApp={payApp}
        preview={<div className="theme-light inv-paper"><InvoiceView d={doc} logo={logo} /></div>}
      />
    </main>
  );
}
