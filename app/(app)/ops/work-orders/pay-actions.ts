"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { tripPiecePay, type PieceShare } from "@/lib/ops/pay-server";

// Piece-rate pay on a trip (0134): the scheduler splits it between the piece-rate installers; each
// installer sees only their own share in the field app.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function savePaySplit(f: FormData) {
  const { supabase } = await requireOps(opsCan.dispatch);
  const trip = String(f.get("trip") ?? "");
  const back = String(f.get("back") ?? "/ops/work-orders");
  const safeBack = /^\/ops\//.test(back) ? back : "/ops/work-orders";
  if (!UUID.test(trip)) redirect(`${safeBack}?err=${encodeURIComponent("Trip not found.")}`);
  const split: Record<string, number | null> = {};
  let sum = 0;
  for (const [k, v] of f.entries()) {
    if (!k.startsWith("pct_")) continue;
    const id = k.slice(4);
    if (!UUID.test(id)) continue;
    const t = String(v).replace(/[%\s]/g, "");
    const n = t === "" ? null : Number(t);
    if (n !== null && (!Number.isFinite(n) || n < 0 || n > 100)) redirect(`${safeBack}?err=${encodeURIComponent("Each split is a percent from 0 to 100.")}`);
    split[id] = n;
    sum += n ?? 0;
  }
  if (Object.values(split).every((x) => x !== null) && Math.abs(sum - 100) > 0.5) redirect(`${safeBack}?err=${encodeURIComponent(`The splits add up to ${sum}%. Make them add up to 100%.`)}`);
  const { error } = await supabase.rpc("ops_trip_pay_split", { p_trip: trip, p_split: split });
  if (error) redirect(`${safeBack}?err=${encodeURIComponent(/function|ops_trip_pay_split/.test(error.message) ? "Pay splits need database update 0134 first." : error.message)}`);
  revalidatePath(safeBack);
  redirect(`${safeBack}?msg=${encodeURIComponent("Piece-rate split saved.")}`);
}

/** The signed-in installer's own piece pay on a trip (null when they're hourly or not on it). */
export async function myTripPay(tripId: string): Promise<{ share: PieceShare; basis: string } | null> {
  const { supabase, profile, ws } = await requireOps();
  if (!UUID.test(tripId)) return null;
  const { data: me } = await supabase.from("ops_crew").select("id").eq("company_id", ws.company.id).eq("profile_id", profile.id).maybeSingle<{ id: string }>();
  if (!me) return null;
  const pay = await tripPiecePay(supabase, tripId);
  const share = pay?.shares.find((s) => s.crew_id === me.id);
  return share ? { share, basis: pay!.basis } : null;
}
