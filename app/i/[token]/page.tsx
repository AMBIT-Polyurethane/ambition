import type { Metadata } from "next";
import { CircleAlert, CreditCard, FileDown, FileSpreadsheet } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { logoUrl } from "@/lib/ops/server";
import { docOf } from "@/lib/ops/invoice-doc";
import { InvoiceView } from "@/components/ops/invoices/invoice-view";

// A contractor's invoice for their customer (AMBIT-OPS). No account needed: the link is the key.
export const metadata: Metadata = { title: "Your invoice", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function InvoicePublicPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const ok = /^[\w-]{20,80}$/.test(token);
  const supabase = await createClient();
  const { data } = ok ? await supabase.rpc("ops_invoice_view", { p_token: token, p_count: true }) : { data: null };
  const d = docOf(data);
  const accent = d?.company.color && /^#[0-9a-f]{6}$/i.test(d.company.color) ? d.company.color : "#e33527";
  const owed = d && d.invoice.status !== "paid" && d.invoice.status !== "void" && d.invoice.balance > 0;
  // Only a QuickBooks payment page counts as a pay link (it's the one place card and bank payments go).
  const pay = d?.invoice.pay_link && /^https:\/\/([\w-]+\.)*(intuit\.com|quickbooks\.com)\//i.test(d.invoice.pay_link) ? d.invoice.pay_link : null;
  return (
    <div className="theme-light approve-page lead-page prop-page" style={{ ["--lead-accent" as string]: accent }}>
      <main className="shell no-tabs" style={{ maxWidth: 820 }}>
        {!d ? (
          <div className="alert err"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>This invoice link isn&apos;t valid. Ask the company that sent it for a new link.</span></div>
        ) : (
          <InvoiceView
            d={d}
            logo={logoUrl(d.company.logo_path)}
            actions={
              <div className="row wrap" style={{ gap: 8 }}>
                {owed && pay ? <a className="btn" href={pay} target="_blank" rel="noopener noreferrer"><CreditCard size={16} /> Pay online</a> : null}
                <a className="btn dark" href={`/i/${token}/pdf`} target="_blank" rel="noopener"><FileDown size={16} /> PDF</a>
                {d.invoice.kind === "aia" ? <a className="btn dark" href={`/i/${token}/xlsx`}><FileSpreadsheet size={16} /> Excel</a> : null}
              </div>
            }
          />
        )}
      </main>
    </div>
  );
}
