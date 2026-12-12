import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanQuick, type QuickBid } from "@/lib/takeoff/quick";

/**
 * The Quick-Bid behind a quote, for its cover (the 3D building and the cutouts): only when the quote was made from
 * one of the contractor's own Quick-Bid takeoffs and it's set to go on the front. Before database update 0164 there
 * is no Quick-Bid, so there's no cover.
 */
export async function quickCover(db: SupabaseClient, by: { quoteId?: string; token?: string }): Promise<QuickBid | null> {
  let qq = db.from("ops_quotes").select("company_id, takeoff_id");
  qq = by.token ? qq.eq("public_token", by.token) : qq.eq("id", by.quoteId ?? "");
  const { data: q } = await qq.maybeSingle<{ company_id: string; takeoff_id: string | null }>();
  if (!q?.takeoff_id) return null;
  const { data: t, error } = await db.from("takeoffs").select("quick, ops_company_id").eq("id", q.takeoff_id).maybeSingle<{ quick: unknown; ops_company_id: string | null }>();
  if (error || !t?.quick || t.ops_company_id !== q.company_id) return null;
  const quick = cleanQuick(t.quick);
  return quick.cover ? quick : null;
}
