import { NextResponse, type NextRequest } from "next/server";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { prettyPhone, sendSms, smsReady } from "@/lib/sms";
import { addDays, todayCentral } from "@/lib/ops/schedule";
import { reminderText } from "@/lib/ops/trip-text";

// Daily at 3 PM Central (vercel.json "crons"): AMBIT OPS customers whose trip starts tomorrow get a reminder text,
// once (0123). Only trips the customer was texted about (they have a texting number and were asked or confirmed),
// and not the ones the office ticked off. Vercel sends "Authorization: Bearer <CRON_SECRET>".
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Row = {
  id: string; start_date: string; days: number; start_time: string | null; arrive_minutes: number | null; confirm_state: string; confirm_phone: string | null;
  company: { name: string; phone: string | null } | null;
  job: { customer: { name: string; first_name: string | null } | null } | null;
};

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET?.trim();
  if (secret && req.headers.get("authorization") !== `Bearer ${secret}`) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  if (!serviceReady()) return NextResponse.json({ ok: true, skipped: "SUPABASE_SECRET_KEY not set" });
  if (!smsReady()) return NextResponse.json({ ok: true, skipped: "texting not set up" });
  const db = serviceClient();
  const tomorrow = addDays(todayCentral(), 1);
  const { data, error } = await db
    .from("ops_trips")
    .select("id, start_date, days, start_time, arrive_minutes, confirm_state, confirm_phone, company:companies(name, phone), job:ops_jobs!inner(customer:ops_customers(name, first_name))")
    .eq("start_date", tomorrow)
    .in("status", ["scheduled", "in_progress"])
    .in("confirm_state", ["asked", "yes"])
    .not("confirm_phone", "is", null)
    .is("remind_sent_at", null)
    .limit(500);
  if (error) return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  let sent = 0;
  for (const t of (data ?? []) as unknown as Row[]) {
    const body = reminderText({
      company: t.company?.name ?? "Your installer",
      customer: t.job?.customer?.first_name || t.job?.customer?.name || null,
      start: t.start_date, days: Number(t.days) || 1, time: t.start_time, minutes: t.arrive_minutes ?? 30,
      phone: prettyPhone(t.company?.phone) ?? t.company?.phone ?? null,
      confirmed: t.confirm_state === "yes",
    });
    const r = await sendSms({ to: t.confirm_phone!, body, kind: "ops_reminder", ref: t.id });
    // Mark it either way so a number that can't be texted isn't tried every day.
    await db.from("ops_trips").update({ remind_sent_at: new Date().toISOString() }).eq("id", t.id);
    if (r.status === "sent") sent++;
  }
  return NextResponse.json({ ok: true, due: (data ?? []).length, sent });
}
