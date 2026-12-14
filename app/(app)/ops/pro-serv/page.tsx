import Link from "next/link";
import { CircleAlert, CircleCheck, DraftingCompass, Plus } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { Empty, TopBar } from "@/components/ui";
import { dateShort } from "@/lib/format";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { listOrders, proservReady, syncOne, type ProjectRow } from "@/lib/proserv/api";
import { OFFER_NAMES, STATUSES, statusOf } from "@/lib/proserv/types";

export const metadata = { title: "Pro Serv" };
export const dynamic = "force-dynamic";

const pillOf = (k: string) => (k === "needs_info" ? "pill pv-pill-ask" : k === "delivered" ? "pill ok" : k === "cancelled" ? "pill grey" : "pill warn");

// Pro Serv: energy and HVAC design (REScheck, IECC Energy Performance, Manual J, Manual J, S & D) ordered right here.
export default async function ProServPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.proServ);
  const canOrder = opsCan.proServOrder(ws.role);
  const ready = proservReady();
  const { data, error } = await supabase.from("proserv_projects").select("*").eq("company_id", ws.company.id).neq("status", "draft").order("updated_at", { ascending: false }).limit(200);
  const needsDb = !!error && /proserv_projects|relation|schema cache/i.test(error.message);
  let rows = (data ?? []) as ProjectRow[];
  // Catch up with the designers (in case a webhook was missed): only this contractor's orders.
  let stale = false;
  if (ready && rows.length && serviceReady()) {
    try {
      const orders = await listOrders({ customer: ws.company.id, limit: 200 });
      const db = serviceClient();
      rows = await Promise.all(
        rows.map(async (r) => {
          const o = orders.find((x) => x.id === r.order_id);
          if (!o || (o.customer?.id && o.customer.id !== ws.company.id)) return r;
          const st = statusOf(o.status);
          if (st.key === r.status && Number(o.openQuestions ?? 0) === r.open_questions) return r;
          await syncOne(db, r, o);
          return { ...r, status: st.key, status_step: st.step, open_questions: Number(o.openQuestions ?? 0), updated_at: new Date().toISOString() };
        }),
      );
    } catch {
      stale = true;
    }
  }
  rows.sort((a, b) => (b.open_questions > 0 ? 1 : 0) - (a.open_questions > 0 ? 1 : 0) || Date.parse(b.updated_at) - Date.parse(a.updated_at));
  const asking = rows.filter((r) => r.open_questions > 0).length;
  return (
    <main className="shell">
      <TopBar title="Pro Serv" back="/ops" />
      {sp.msg ? <div className="alert ok small" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      <section className="card row pv-hero" style={{ gap: 14, alignItems: "center" }}>
        <span className="to-new-ic" aria-hidden="true"><DraftingCompass size={22} /></span>
        <span className="grow col tight">
          <b>Energy and HVAC design, done for you</b>
          <span className="small muted">REScheck, IECC Energy Performance, Manual J, or Manual J, S &amp; D. Send the plans and a few answers about the house; the finished reports come back here.</span>
        </span>
        {canOrder && ready && !needsDb ? (
          <Link href="/ops/pro-serv/new" className="btn"><Plus size={16} /> Create New Project</Link>
        ) : null}
      </section>
      {needsDb ? <div className="alert err small" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>Pro Serv needs database update 0166. Ask AMBIT to run it.</span></div> : null}
      {!ready ? <div className="alert info small" role="status"><span>Pro Serv is being set up by AMBIT. You&apos;ll be able to order projects here soon.</span></div> : null}
      {stale ? <div className="alert warn small" role="status"><span>Couldn&apos;t check for updates just now: these are the last known statuses.</span></div> : null}
      {asking ? <div className="pv-banner"><CircleAlert size={18} style={{ flex: "none" }} /><span><b>{asking === 1 ? "A project needs" : `${asking} projects need`} your answer.</b> The designer can&apos;t keep going until you answer.</span></div> : null}
      {rows.length === 0 ? (
        <Empty icon="ruler" title="No projects yet">{canOrder && ready ? <Link href="/ops/pro-serv/new">Create your first project</Link> : null}</Empty>
      ) : (
        <div className="list">
          {rows.map((r) => {
            const st = STATUSES[r.status] ?? STATUSES.submitted;
            const names = r.offers.map((k) => r.price_detail.find((d) => d.offer === k)?.name ?? OFFER_NAMES[k] ?? k);
            return (
              <Link key={r.id} href={`/ops/pro-serv/${r.id}`} className={`item${r.open_questions > 0 ? " pv-ask" : ""}`}>
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row between" style={{ gap: 8 }}>
                    <span className="t ellipsis">{r.plan_name || r.address || "Project"}{r.plan_name && r.address ? ` · ${r.address}` : ""}</span>
                    <span className={pillOf(r.status)}>{r.open_questions > 0 ? "Needs your answer" : st.label}</span>
                  </div>
                  <div className="s ellipsis">{names.join(" + ")}{r.city ? ` · ${r.city}` : ""}</div>
                  <div className="tiny faint">Started {dateShort(r.created_at)}{r.created_by_name ? ` by ${r.created_by_name}` : ""}{r.needed_by ? ` · needed by ${dateShort(r.needed_by)}` : ""}</div>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
