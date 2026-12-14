import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleAlert, CircleCheck } from "lucide-react";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { TopBar } from "@/components/ui";
import { dateShort } from "@/lib/format";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { getForm, getOrder, syncOne, type ProjectRow } from "@/lib/proserv/api";
import { ProjectView } from "@/components/ops/proserv/project-view";
import { OFFER_NAMES, money, sectionsFor, type Order, type Section } from "@/lib/proserv/types";

export const metadata = { title: "Pro Serv project" };
export const dynamic = "force-dynamic";

export default async function ProServProjectPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, ws } = await requireOps(opsCan.proServ);
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { data: row } = await supabase.from("proserv_projects").select("*").eq("id", id).eq("company_id", ws.company.id).maybeSingle<ProjectRow>();
  if (!row) notFound();
  const title = row.plan_name || row.address || "Project";
  const names = row.offers.map((k) => row.price_detail.find((d) => d.offer === k)?.name ?? OFFER_NAMES[k] ?? k);
  let order: Order | null = null;
  let sections: Section[] = [];
  let problem = "";
  if (!row.order_id) problem = "This project wasn't sent. Start it again from Create New Project.";
  else {
    try {
      order = await getOrder(row.order_id);
      // Only this contractor's own order, ever.
      if (order.customer?.id && order.customer.id !== ws.company.id) notFound();
      if (serviceReady()) await syncOne(serviceClient(), row, order);
      sections = sectionsFor(await getForm(), row.offers);
    } catch (e) {
      if (e && typeof e === "object" && "digest" in e) throw e; // notFound()
      problem = e instanceof Error ? e.message : "Pro Serv couldn't be reached. Try again in a minute.";
    }
  }
  return (
    <main className="shell">
      <TopBar title={title} back="/ops/pro-serv" right={order ? <span className={order.status.key === "delivered" ? "pill ok" : order.openQuestions ? "pill pv-pill-ask" : "pill warn"}>{order.openQuestions ? "Needs your answer" : order.status.label}</span> : null} />
      {sp.msg ? <div className="alert ok small" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      <p className="small muted" style={{ margin: 0 }}>
        {names.join(" + ")}
        {row.address && row.plan_name ? ` · ${row.address}` : ""}
        {row.city ? ` · ${row.city}` : ""}
        {row.needed_by ? ` · needed by ${dateShort(row.needed_by)}` : ""}
        {order?.dueDate ? ` · due ${dateShort(order.dueDate)}` : ""}
        {` · started ${dateShort(row.created_at)}${row.created_by_name ? ` by ${row.created_by_name}` : ""}`}
        {row.price !== null && opsCan.manage(ws.role) ? ` · ${money(Number(row.price))}` : ""}
      </p>
      {problem ? (
        <div className="alert warn" role="status"><CircleAlert size={18} style={{ flex: "none" }} /><span>{problem} {!row.order_id ? <Link href="/ops/pro-serv/new">Create New Project</Link> : null}</span></div>
      ) : order ? (
        <ProjectView projectId={row.id} order={order} sections={sections} canAct={opsCan.proServOrder(ws.role)} />
      ) : null}
    </main>
  );
}
