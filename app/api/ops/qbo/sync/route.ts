import { NextResponse, type NextRequest } from "next/server";
import { qboReady } from "@/lib/ops/qbo";
import { syncAll } from "@/lib/ops/qbo-sync";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

// Hourly (vercel.json "crons"): for every workspace connected to QuickBooks, send whatever is waiting (an invoice
// sent while QuickBooks was down) and bring back payments the webhook missed. Vercel sends "Authorization: Bearer <CRON_SECRET>".
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!serviceReady() || !qboReady()) return NextResponse.json({ ok: true, skipped: "QuickBooks not set up" });
  const db = serviceClient();
  const { data } = await db.from("ops_qbo_links").select("company_id").not("refresh_enc", "is", null).limit(500);
  const out: { company: string; ok: boolean; added?: number; error?: string }[] = [];
  for (const l of data ?? []) {
    try {
      const r = await syncAll(db, l.company_id as string);
      out.push({ company: l.company_id as string, ok: r.ok, added: r.added, error: r.error });
    } catch (e) {
      out.push({ company: l.company_id as string, ok: false, error: e instanceof Error ? e.message : String(e) });
    }
  }
  return NextResponse.json({ ok: true, companies: out.length, problems: out.filter((o) => !o.ok).length });
}
