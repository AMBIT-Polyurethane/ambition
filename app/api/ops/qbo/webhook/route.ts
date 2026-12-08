import { NextResponse, type NextRequest } from "next/server";
import { after } from "next/server";
import { webhookOk } from "@/lib/ops/qbo";
import { pullAll } from "@/lib/ops/qbo-sync";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** Intuit tells us something changed in a connected QuickBooks company (a payment came in): go get the payments. */
export async function POST(req: NextRequest) {
  const raw = await req.text();
  if (!webhookOk(raw, req.headers.get("intuit-signature"))) return NextResponse.json({ ok: false }, { status: 401 });
  if (!serviceReady()) return NextResponse.json({ ok: true });
  let realms: string[] = [];
  try {
    const j = JSON.parse(raw) as { eventNotifications?: { realmId?: string; dataChangeEvent?: { entities?: { name?: string }[] } }[] };
    realms = [...new Set((j.eventNotifications ?? []).filter((n) => (n.dataChangeEvent?.entities ?? []).some((e) => ["Payment", "Invoice", "Customer", "Item"].includes(e.name ?? ""))).map((n) => String(n.realmId ?? "")).filter((r) => /^\d+$/.test(r)))];
  } catch {
    return NextResponse.json({ ok: true });
  }
  // Answer Intuit right away (it wants a reply within seconds); the work happens after.
  if (realms.length) {
    after(async () => {
      const db = serviceClient();
      const { data } = await db.from("ops_qbo_links").select("company_id").in("realm_id", realms).not("refresh_enc", "is", null);
      for (const l of data ?? []) {
        try {
          await pullAll(db, l.company_id as string);
        } catch (e) {
          console.error("qbo webhook", e);
        }
      }
    });
  }
  return NextResponse.json({ ok: true });
}
