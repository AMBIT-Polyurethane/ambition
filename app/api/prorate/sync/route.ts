import { NextResponse, type NextRequest } from "next/server";
import { listOrders, proservReady, syncOne, type ProjectRow } from "@/lib/proserv/api";
import { notifyProject } from "@/lib/proserv/notify";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

// Every 5 minutes (vercel.json "crons"): catch up on Pro Serv orders that changed since the last look, in case a
// webhook was missed (they aren't retried). Vercel sends "Authorization: Bearer <CRON_SECRET>".
export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!serviceReady() || !proservReady()) return NextResponse.json({ ok: true, skipped: "Pro Serv not set up" });
  const db = serviceClient();
  const { data: last } = await db.from("proserv_projects").select("partner_updated").not("partner_updated", "is", null).order("partner_updated", { ascending: false }).limit(1).maybeSingle<{ partner_updated: string }>();
  // A little overlap so nothing falls between two looks.
  const since = last?.partner_updated ? new Date(Date.parse(last.partner_updated) - 10 * 60_000).toISOString() : new Date(Date.now() - 7 * 86400_000).toISOString();
  let changed = 0;
  try {
    const orders = await listOrders({ updatedSince: since, limit: 200 });
    if (!orders.length) return NextResponse.json({ ok: true, changed: 0 });
    const { data: rows } = await db.from("proserv_projects").select("*").in("order_id", orders.map((o) => o.id));
    const byId = new Map(((rows ?? []) as ProjectRow[]).map((r) => [r.order_id, r]));
    for (const o of orders) {
      const r = byId.get(o.id);
      if (!r || (o.customer?.id && o.customer.id !== r.company_id)) continue;
      const ch = await syncOne(db, r, o);
      if (ch.newQuestion) await notifyProject(db, r, "question");
      else if (ch.delivered) await notifyProject(db, r, "reports");
      if (ch.newQuestion || ch.delivered || ch.status.key !== r.status) changed++;
    }
  } catch (e) {
    return NextResponse.json({ ok: false, error: e instanceof Error ? e.message : String(e) });
  }
  return NextResponse.json({ ok: true, changed });
}
