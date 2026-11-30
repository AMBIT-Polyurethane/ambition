import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { todayCentral } from "@/lib/ops/schedule";
import { tripDates } from "@/lib/ops/trip-text";

// A contractor's customer replied to "Reply YES to confirm" (0123). YES confirms their next trip that's waiting
// on them, NO marks that the dates don't work (the schedule flags it so the office calls). Returns the text to
// send back, or null when this number has no trip waiting on a reply.

export const YES_REPLY = /^\s*(yes|y|yep|yeah|yes please|confirm|confirmed|ok|okay|sounds good)\s*[.!]*\s*$/i;
export const NO_REPLY = /^\s*(no|n|nope|no thanks|can'?t|cannot)\s*[.!]*\s*$/i;

export async function opsTripReply(db: SupabaseClient, from: string, yes: boolean): Promise<string | null> {
  const { data } = await db
    .from("ops_trips")
    .select("id, start_date, days, company:companies(name)")
    .eq("confirm_phone", from)
    .eq("confirm_state", "asked")
    .gte("start_date", todayCentral())
    .order("start_date")
    .limit(1)
    .maybeSingle();
  const t = data as unknown as { id: string; start_date: string; days: number; company: { name: string } | null } | null;
  if (!t) return null;
  const { error } = await db.from("ops_trips").update({ confirm_state: yes ? "yes" : "no", confirm_at: new Date().toISOString() }).eq("id", t.id);
  if (error) return null;
  const co = t.company?.name ?? "Your installer";
  return yes
    ? `${co}: Thanks, you're confirmed for ${tripDates(t.start_date, Number(t.days) || 1)}. See you then!`
    : `${co}: Got it, those dates don't work. We'll call you to pick another day.`;
}
