import { NextResponse, type NextRequest } from "next/server";
import { getWorkspace } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { getOrder } from "@/lib/proserv/api";

export const dynamic = "force-dynamic";

// A plan, report or attachment on a Pro Serv project: the download links only last a few hours, so this always asks
// for a fresh one (and only for the contractor's own project).
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const { id, fileId } = await params;
  const s = await getWorkspace();
  if (!s || !opsCan.proServ(s.ws.role) || !serviceReady() || !/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const { data: p } = await serviceClient().from("proserv_projects").select("order_id, company_id").eq("id", id).eq("company_id", s.ws.company.id).maybeSingle<{ order_id: string | null; company_id: string }>();
  if (!p?.order_id) return new NextResponse("Not found", { status: 404 });
  try {
    const o = await getOrder(p.order_id);
    if (o.customer?.id && o.customer.id !== p.company_id) return new NextResponse("Not found", { status: 404 });
    const all = [...o.files.reports, ...o.files.plans, ...o.messages.map((m) => m.file).filter((f): f is NonNullable<typeof f> => !!f)];
    const f = all.find((x) => x.id === fileId);
    if (!f?.url) return new NextResponse("That file isn't there anymore.", { status: 404 });
    return NextResponse.redirect(f.url, 302);
  } catch {
    return new NextResponse("Couldn't get the file just now. Try again in a minute.", { status: 502 });
  }
}
