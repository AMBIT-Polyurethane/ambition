import { NextResponse, after, type NextRequest } from "next/server";
import { getOrder, proservReady, syncOne, webhookOk, type ProjectRow } from "@/lib/proserv/api";
import { notifyProject } from "@/lib/proserv/notify";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

// Pro Serv: the design partner tells us something happened on an order (a question, a note, reports ready, a new
// status). Check the signature, answer right away (it wants a reply within 8 seconds), then read the order and tell
// the contractor. Webhooks aren't retried, so /api/prorate/sync catches up every few minutes too.
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!webhookOk(raw, req.headers.get("x-prorate-signature"))) return NextResponse.json({ ok: false }, { status: 401 });
  let ev: { event?: string; order?: { id?: string; reference?: string; customerId?: string }; to?: string; question?: string } = {};
  try {
    ev = JSON.parse(raw);
  } catch {
    return NextResponse.json({ ok: true });
  }
  const id = String(ev.order?.id ?? "");
  if (!id || !serviceReady() || !proservReady()) return NextResponse.json({ ok: true });
  after(async () => {
    try {
      const db = serviceClient();
      const { data } = await db.from("proserv_projects").select("*").eq("order_id", id).maybeSingle<ProjectRow>();
      if (!data) return;
      // Only ever the order's own customer: the id on the order must be this contractor's.
      const o = await getOrder(id);
      if (o.customer?.id && o.customer.id !== data.company_id) return;
      const ch = await syncOne(db, data, o);
      // One note per change: a status event and a question event for the same question tell them once.
      if (ch.newQuestion) await notifyProject(db, data, "question");
      else if (ch.delivered) await notifyProject(db, data, "reports");
      else if (ev.event === "order.message") {
        const last = [...o.messages].reverse().find((m) => m.from === "designer" && m.kind === "message");
        await notifyProject(db, data, "message", last?.text ?? undefined);
      } else if (ev.event === "order.status_changed" && ch.status.key !== data.status && !["needs_info", "delivered"].includes(ch.status.key)) {
        await notifyProject(db, data, "status", ch.status.label);
      }
    } catch (e) {
      console.error("prorate webhook", e);
    }
  });
  return NextResponse.json({ ok: true });
}
