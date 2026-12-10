import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Eye } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { reportView } from "@/lib/takeoff/report-view";
import { ReportPaper } from "@/components/takeoff/report-paper";
import { PrintButton } from "@/components/print-button";

export const metadata = { title: "Takeoff report (customer view)" };
export const dynamic = "force-dynamic";

/** The takeoff report attached to a quote (0162), exactly as the customer sees it. */
export default async function QuoteReportPreview({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, ws } = await requireOps(opsCan.crm);
  const { data: q } = await supabase.from("ops_quotes").select("id, number, report_takeoff_id, report_measures").eq("id", id).maybeSingle<{ id: string; number: number; report_takeoff_id: string | null; report_measures: boolean | null }>();
  if (!q?.report_takeoff_id) notFound();
  const v = await reportView(supabase, q.report_takeoff_id);
  if (!v) notFound();
  return (
    <main className="shell wide to-report">
      <div className="row no-print" style={{ gap: 8, flexWrap: "wrap" }}>
        <Link href={`/ops/quotes/${q.id}`} className="btn sm dark"><ChevronLeft size={16} /> Back to quote #{q.number}</Link>
        <span className="grow" />
        <PrintButton label="Print / save PDF" />
      </div>
      <div className="alert info small no-print" role="status"><Eye size={16} style={{ flex: "none", marginTop: 2 }} /><span>This is the report your customer opens from their proposal.</span></div>
      <ReportPaper v={v} mode="customer" brand={{ name: ws.brand, logo: ws.logoUrl }} measures={q.report_measures !== false} />
    </main>
  );
}
