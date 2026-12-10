import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, CircleAlert } from "lucide-react";
import { logoUrl } from "@/lib/ops/server";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { reportView } from "@/lib/takeoff/report-view";
import { ReportPaper } from "@/components/takeoff/report-paper";
import { PrintButton } from "@/components/print-button";

// The color-coded takeoff report a contractor attached to a proposal (0162). No account needed: the proposal's
// link is the key, and only the takeoff that contractor attached (one of their own) is shown.
export const metadata: Metadata = { title: "Takeoff report", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

type Q = { id: string; company_id: string; report_takeoff_id: string | null; report_measures: boolean | null };

export default async function ProposalReportPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const bad = (
    <div className="theme-light approve-page lead-page prop-page">
      <main className="shell no-tabs" style={{ maxWidth: 760 }}>
        <div className="alert err"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>This report isn&apos;t available. Ask the company that sent your proposal for a new link.</span></div>
      </main>
    </div>
  );
  if (!serviceReady() || !/^[A-Za-z0-9_-]{32,}$/.test(token)) return bad;
  const db = serviceClient();
  const { data: q } = await db.from("ops_quotes").select("id, company_id, report_takeoff_id, report_measures").eq("public_token", token).maybeSingle<Q>();
  if (!q?.report_takeoff_id) return bad;
  const [{ data: co }, { data: tk }] = await Promise.all([
    db.from("companies").select("name, ops_enabled, ops_settings, ops_logo_path").eq("id", q.company_id).maybeSingle<{ name: string; ops_enabled: boolean; ops_settings: Record<string, unknown> | null; ops_logo_path: string | null }>(),
    db.from("takeoffs").select("id, ops_company_id").eq("id", q.report_takeoff_id).maybeSingle<{ id: string; ops_company_id: string | null }>(),
  ]);
  // Only the contractor's own takeoff, from a company that still has AMBIT-OPS.
  if (!co?.ops_enabled || !tk || tk.ops_company_id !== q.company_id) return bad;
  const v = await reportView(db, tk.id);
  if (!v) return bad;
  const st = co.ops_settings ?? {};
  const name = (typeof st.display_name === "string" && st.display_name.trim()) || co.name;
  const accent = typeof st.color === "string" && /^#[0-9a-f]{6}$/i.test(st.color) ? st.color : "#e33527";
  return (
    <div className="theme-light approve-page prop-page" style={{ ["--lead-accent" as string]: accent }}>
      <main className="shell wide to-report no-tabs">
        <div className="row no-print" style={{ gap: 8, flexWrap: "wrap" }}>
          <Link href={`/p/${token}`} className="btn sm dark"><ChevronLeft size={16} /> Back to the proposal</Link>
          <span className="grow" />
          <PrintButton label="Print / save PDF" />
        </div>
        <ReportPaper v={v} mode="customer" brand={{ name, logo: logoUrl(co.ops_logo_path) }} measures={q.report_measures !== false} />
      </main>
    </div>
  );
}
