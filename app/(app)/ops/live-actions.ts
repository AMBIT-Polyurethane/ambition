"use server";

import { createClient } from "@/lib/supabase/server";

// AMBIT-OPS live (0157): every open AMBIT-OPS screen asks every few seconds "who's here, and did anything change?",
// and the contractor's owner or office manager answers AMBIT's "View as contractor" pop-up. Quiet before 0157.

export type LivePerson = { id: string; name: string; ambit: boolean; path: string | null };
export type LiveVisit = { id: number; name: string; since: string };
export type LiveAsk = { id: number; name: string; at: string };
export type LiveState =
  | { gone: true }
  | { gone?: false; me: string; changed_at: string | null; changed_by: string | null; changed_by_name: string | null; people: LivePerson[]; visits: LiveVisit[]; asking: LiveAsk[] };

export async function opsLive(path: string): Promise<LiveState | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ops_live_state", { p_path: String(path ?? "").slice(0, 200) });
  if (error || !data) return null;
  return data as LiveState;
}

/** The contractor's owner or office manager: let AMBIT in for this call, or not now. */
export async function opsJoinAnswer(id: number, allow: boolean): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_join_answer", { p_id: Number(id), p_allow: Boolean(allow) });
  return error ? { ok: false, error: error.message } : { ok: true };
}

/** End an AMBIT visit (either side). */
export async function opsJoinEnd(id: number): Promise<{ ok: boolean; error?: string }> {
  const supabase = await createClient();
  const { error } = await supabase.rpc("ops_join_end", { p_id: Number(id) });
  return error ? { ok: false, error: error.message } : { ok: true };
}
