import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleAlert, CircleCheck, Ruler, Send } from "lucide-react";
import { TopBar } from "@/components/ui";
import { ConfirmSubmit, Submit } from "@/components/forms";
import { dateShort } from "@/lib/format";
import { requireDesk, type JobRow } from "@/lib/proserv/desk";
import { saveJob, sendJob, setJobStatus } from "../../actions";

export const metadata = { title: "Takeoff job" };
export const dynamic = "force-dynamic";

type J = JobRow & { company: { id: string; name: string; ops_enabled: boolean } | null };

// One takeoff job on the Pro Services desk: open the takeoff, send it to the contractor's AMBIT-OPS.
export default async function ProJobPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase } = await requireDesk();
  const { data } = await supabase.from("proserv_jobs").select("*, company:companies(id, name, ops_enabled)").eq("id", id).maybeSingle<J>();
  if (!data) notFound();
  const j = data;
  const co = j.company?.name ?? "the customer";
  const [{ data: t }, { count: sheets }, { count: items }] = await Promise.all([
    j.takeoff_id ? supabase.from("takeoffs").select("id, updated_at, quick, status").eq("id", j.takeoff_id).maybeSingle<{ id: string; updated_at: string; quick?: unknown; status: string }>() : Promise.resolve({ data: null }),
    j.takeoff_id ? supabase.from("takeoff_sheets").select("id", { count: "exact", head: true }).eq("takeoff_id", j.takeoff_id) : Promise.resolve({ count: 0 }),
    j.takeoff_id ? supabase.from("takeoff_items").select("id", { count: "exact", head: true }).eq("takeoff_id", j.takeoff_id) : Promise.resolve({ count: 0 }),
  ]);
  const ready = !!t && (Boolean(t.quick) || (sheets ?? 0) > 0);
  const changedSince = !!t && !!j.sent_at && Date.parse(t.updated_at) > Date.parse(j.sent_at);

  return (
    <main className="shell">
      <TopBar title={j.name} back="/ops/pro-services" />
      {sp.msg ? <div className="alert ok" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}

      <section className="card col" style={{ gap: 10 }}>
        <div className="row between" style={{ gap: 8, alignItems: "center" }}>
          <span className="col tight" style={{ minWidth: 0 }}>
            <span className="eyebrow">Takeoff for</span>
            <b style={{ fontSize: 18 }}>{co}</b>
          </span>
          <span className={j.status === "sent" ? "pill ok" : j.status === "cancelled" ? "pill grey" : "pill warn"}>{j.status === "sent" ? "Sent" : j.status === "cancelled" ? "Cancelled" : "In progress"}</span>
        </div>
        <span className="small muted">
          {t ? (t.quick ? "Quick-Bid" : `${sheets ?? 0} plan sheet${sheets === 1 ? "" : "s"} · ${items ?? 0} item${items === 1 ? "" : "s"} measured`) : "The takeoff was deleted from AMBIT's Takeoffs."}
          {t ? ` · updated ${dateShort(t.updated_at)}` : ""}
        </span>
        {t ? (
          <Link href={`/takeoff/${t.id}`} className="btn dark"><Ruler size={16} /> Open the takeoff</Link>
        ) : null}
      </section>

      {j.status !== "cancelled" ? (
        <section className="card col" style={{ gap: 10 }}>
          <b className="row" style={{ gap: 8, alignItems: "center" }}><Send size={17} /> Send to {co}</b>
          <span className="small muted">
            A full copy goes in {co}&apos;s Takeoffs in AMBIT-OPS: plans, every shape and quantity, and the job answers. It&apos;s priced
            from their own products and labor, so they can check it and use &ldquo;Quote it&rdquo;. Their owner and office get a
            notification and an email.
          </span>
          {j.sent_at ? (
            <span className={`small${changedSince ? " warn-text" : " faint"}`}>
              Sent {dateShort(j.sent_at)}{j.sends > 1 ? ` (${j.sends} times)` : ""}{j.sent_by_name ? ` by ${j.sent_by_name}` : ""}.
              {changedSince ? " The takeoff changed since then. Send again to give them the update (a new copy; theirs stays)." : ""}
            </span>
          ) : null}
          {!j.company?.ops_enabled ? <div className="alert warn small"><span>AMBIT-OPS is off for {co}. Turn it on in Admin &gt; AMBIT-OPS before sending.</span></div> : null}
          {!ready && t ? <div className="alert info small"><span>Add the plans and do the takeoff first.</span></div> : null}
          <form action={sendJob}>
            <input type="hidden" name="id" value={j.id} />
            <ConfirmSubmit
              className="btn"
              pendingText="Sending…"
              confirm={j.sent_at ? `Send an updated copy to ${co}? Their first copy stays in their list.` : `Send this takeoff to ${co}'s AMBIT-OPS now?`}
            >
              {j.sent_at ? "Send again" : "Send the takeoff"}
            </ConfirmSubmit>
          </form>
        </section>
      ) : null}

      <section className="card col" style={{ gap: 10 }}>
        <b>Details</b>
        <form action={saveJob} className="col" style={{ gap: 10 }}>
          <input type="hidden" name="id" value={j.id} />
          <label className="field"><span className="label">Job or plan name</span><input className="input" name="name" required maxLength={120} defaultValue={j.name} /></label>
          <label className="field"><span className="label">Their customer</span><input className="input" name="end_customer" maxLength={120} defaultValue={j.end_customer ?? ""} placeholder="Builder or homeowner (optional)" /></label>
          <label className="field"><span className="label">Job address</span><input className="input" name="address" maxLength={240} defaultValue={j.address ?? ""} /></label>
          <label className="field"><span className="label">They need it by</span><input className="input" type="date" name="due" defaultValue={j.due_date ?? ""} /></label>
          <label className="field"><span className="label">Notes</span><textarea className="input" name="notes" rows={3} maxLength={2000} defaultValue={j.notes ?? ""} /></label>
          <span className="tiny faint">Changes here go on the next copy you send. Started {dateShort(j.created_at)}{j.created_by_name ? ` by ${j.created_by_name}` : ""}.</span>
          <Submit className="btn sm" pendingText="Saving…">Save</Submit>
        </form>
      </section>

      <form action={setJobStatus} className="row" style={{ justifyContent: "center" }}>
        <input type="hidden" name="id" value={j.id} />
        <input type="hidden" name="to" value={j.status === "cancelled" ? "open" : "cancelled"} />
        {j.status === "cancelled" ? (
          <Submit className="linkbtn small" pendingText="…">Open this job again</Submit>
        ) : (
          <ConfirmSubmit className="linkbtn small" confirm="Cancel this job? The takeoff stays in AMBIT's Takeoffs, and anything already sent stays with the customer.">Cancel this job</ConfirmSubmit>
        )}
      </form>
    </main>
  );
}
