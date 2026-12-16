import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, CircleAlert, CircleCheck, Download, Ruler } from "lucide-react";
import { requireTakeoff } from "@/lib/takeoff/access";
import { Submit } from "@/components/forms";
import { PrintButton } from "@/components/print-button";
import { STATUS_TEXT } from "@/lib/takeoff/calc";
import { deleteTakeoff, duplicateTakeoff, saveTemplate, updateTakeoff } from "../../actions";
import { reportView } from "@/lib/takeoff/report-view";
import { ReportPaper } from "@/components/takeoff/report-paper";

export const metadata = { title: "Takeoff report" };
export const dynamic = "force-dynamic";

export default async function TakeoffReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireTakeoff();
  const v = await reportView(supabase, id);
  if (!v) notFound();
  const { t, setup } = v;
  // Two reports (Dec 16 2026): everything, or just the colored plan pages with a key and no measurements.
  const view = sp.view === "key" ? "key" : "full";
  return (
    <main className="shell wide to-report">
      <div className="row no-print" style={{ gap: 8, flexWrap: "wrap" }}>
        <Link href={`/takeoff/${t.id}`} className="btn sm dark"><ChevronLeft size={16} /> Back to the plan</Link>
        <div className="seg sm" role="radiogroup" aria-label="Which report">
          <Link href={`/takeoff/${t.id}/report`} role="radio" aria-checked={view === "full"} className={view === "full" ? "on" : ""}>Full report</Link>
          <Link href={`/takeoff/${t.id}/report?view=key`} role="radio" aria-checked={view === "key"} className={view === "key" ? "on" : ""}>Colors and key only</Link>
        </div>
        <span className="grow" />
        <PrintButton label="Print / save PDF" />
        <a href={`/takeoff/${t.id}/report/csv`} className="btn sm dark"><Download size={16} /> Excel</a>
      </div>
      {sp.msg ? <div className="alert ok no-print" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err no-print" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}

      <ReportPaper v={v} mode="internal" measuredBy={profile.full_name} view={view} />

      <details className="card no-print">
        <summary style={{ cursor: "pointer", fontWeight: 800 }}><Ruler size={16} style={{ verticalAlign: -3, marginRight: 6 }} />Job details and notes</summary>
        <form action={updateTakeoff} className="to-new-form">
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="back" value={`/takeoff/${t.id}/report`} />
          <label className="field"><span className="label">Project or job name</span><input className="input" name="name" defaultValue={t.name} required maxLength={120} /></label>
          <label className="field"><span className="label">Customer</span><input className="input" name="customer" defaultValue={t.customer ?? ""} maxLength={120} /></label>
          <label className="field"><span className="label">Job address</span><input className="input" name="address" defaultValue={t.address ?? ""} maxLength={240} /></label>
          <label className="field"><span className="label">Bid due</span><input className="input" type="date" name="due" defaultValue={t.due_date ?? ""} /></label>
          <label className="field">
            <span className="label">Status</span>
            <select className="select" name="status" defaultValue={t.status}>
              {Object.entries(STATUS_TEXT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="field" style={{ gridColumn: "1 / -1" }}><span className="label">Notes (printed on the report)</span><textarea className="textarea" name="notes" defaultValue={t.notes ?? ""} rows={3} maxLength={2000} placeholder="Assumptions, things to check, what's not included" /></label>
          <Submit className="btn sm">Save</Submit>
        </form>
        <form action={saveTemplate} className="row" style={{ gap: 10, marginTop: 18, flexWrap: "wrap", alignItems: "flex-end", borderTop: "1px solid var(--line)", paddingTop: 14 }}>
          <input type="hidden" name="id" value={t.id} />
          <label className="field grow" style={{ minWidth: 220 }}>
            <span className="label">Save as a template (for a plan that&apos;s built over and over)</span>
            <input className="input" name="template_name" defaultValue={t.name} required maxLength={120} placeholder="The plan's name, e.g. Magnolia 2034" />
          </label>
          <Submit className="btn sm dark" pendingText="Saving…">Save as template</Submit>
        </form>
        <form action={duplicateTakeoff} className="row" style={{ gap: 10, marginTop: 18, flexWrap: "wrap", alignItems: "flex-end", borderTop: "1px solid var(--line)", paddingTop: 14 }}>
          <input type="hidden" name="id" value={t.id} />
          <label className="field grow" style={{ minWidth: 220 }}>
            <span className="label">Duplicate this takeoff</span>
            <input className="input" name="dup_name" defaultValue={`${t.name} (copy)`} required maxLength={120} />
          </label>
          <label className="field" style={{ minWidth: 220 }}>
            <span className="label">Copy</span>
            <select className="select" name="what" defaultValue="fresh">
              <option value="fresh">The plans and job answers (read it again with AI)</option>
              <option value="all">Everything (shapes and quantities too)</option>
            </select>
          </label>
          {setup?.attic === "roof_deck" ? (
            <label className="field" style={{ minWidth: 200 }}>
              <span className="label">Garage attic in the copy</span>
              <select className="select" name="garage" defaultValue="keep">
                <option value="keep">Same as this one</option>
                <option value="separate">Left out (demising wall)</option>
                <option value="included">Included (roof line, ceiling, gables)</option>
              </select>
            </label>
          ) : null}
          <Submit className="btn sm dark" pendingText="Copying…">Duplicate</Submit>
        </form>
        <form action={deleteTakeoff} className="row" style={{ gap: 10, marginTop: 18, flexWrap: "wrap", borderTop: "1px solid var(--line)", paddingTop: 14 }}>
          <input type="hidden" name="id" value={t.id} />
          <label className="check"><input type="checkbox" name="confirm" value="yes" required /> Delete this takeoff, its plans and everything measured</label>
          <Submit className="btn sm danger" pendingText="Deleting…">Delete takeoff</Submit>
        </form>
      </details>
    </main>
  );
}
