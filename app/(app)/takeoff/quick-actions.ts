"use server";

import { revalidatePath } from "next/cache";
import { takeoffAccess } from "@/lib/takeoff/access";
import { cleanQuick, quickAreas, quickItems, quickSummary } from "@/lib/takeoff/quick";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v: unknown, n: number) => String(v ?? "").trim().slice(0, n);
const NEEDS = "Quick-Bid needs database update 0164 first (supabase/migrations/0164_quick_bid.sql).";

type Res = { ok: true; id: string } | { ok: false; error: string };

/**
 * Save a Quick-Bid: the takeoff (new, or the Quick-Bid being edited) with its answers, and one takeoff item per
 * foam layer with its square feet worked out (they replace the items it had). Plan takeoffs can't be turned into one.
 */
export async function saveQuickBid(input: {
  id?: string; name: string; customer?: string; address?: string; due?: string; ops?: "0" | "1" | null; lead?: string | null; quick: unknown;
}): Promise<Res> {
  const s = await takeoffAccess();
  if (!s) return { ok: false, error: "Sign in again." };
  const name = clip(input.name, 120);
  if (!name) return { ok: false, error: "Give the takeoff a name (the project or job)." };
  const q = cleanQuick(input.quick);
  const a = quickAreas(q);
  if (!a.ok) return { ok: false, error: a.problems[0] ?? "Check the measurements." };
  const items = quickItems(q);
  if (!items.length) return { ok: false, error: "Turn on foam at the walls, roof or floor." };
  const due = clip(input.due, 10);
  const fields = {
    name,
    customer: clip(input.customer, 120) || null,
    address: clip(input.address, 240) || null,
    due_date: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
    quick: q,
    notes: quickSummary(q),
  };

  let id = input.id && UUID.test(input.id) ? input.id : null;
  if (id) {
    // RLS: only a takeoff this person can open.
    const { data: t, error } = await s.supabase.from("takeoffs").select("id, quick").eq("id", id).maybeSingle<{ id: string; quick: unknown }>();
    if (error) return { ok: false, error: /quick/.test(error.message) ? NEEDS : error.message };
    if (!t) return { ok: false, error: "That takeoff isn't there any more." };
    if (!t.quick) return { ok: false, error: "That's a plan takeoff. Start a new Quick-Bid instead." };
    const { error: e } = await s.supabase.from("takeoffs").update(fields).eq("id", id);
    if (e) return { ok: false, error: e.message };
    const { error: d } = await s.supabase.from("takeoff_items").delete().eq("takeoff_id", id);
    if (d) return { ok: false, error: d.message };
  } else {
    // Same place as a new plan takeoff: a contractor's workspace (or the one AMBIT staff are helping), else AMBIT's.
    const inWs = Boolean(s.ws) && (!s.staff || input.ops !== "0");
    const lead = clip(input.lead, 40);
    const { data, error } = await s.supabase
      .from("takeoffs")
      .insert({
        ...fields,
        created_by: s.user.id,
        created_by_name: s.profile.full_name || s.profile.email,
        ops_company_id: inWs ? s.ws!.company.id : null,
        lead_id: inWs && UUID.test(lead) ? lead : null,
      })
      .select("id")
      .single<{ id: string }>();
    if (error || !data) return { ok: false, error: error && /quick/.test(error.message) ? NEEDS : error?.message ?? "Couldn't save the takeoff." };
    id = data.id;
  }

  const { error: ie } = await s.supabase.from("takeoff_items").insert(
    items.map((it) => ({
      takeoff_id: id, name: it.name, kind: it.kind, color: it.color, material: it.material, thickness_in: it.thickness_in, r_value: null,
      height_ft: null, pitch: null, deduct_sqft: 0, hidden: false, sort: it.sort, area_code: it.area_code, assembly: it.assembly, fixed_sqft: it.fixed_sqft,
    })),
  );
  if (ie) return { ok: false, error: /fixed_sqft/.test(ie.message) ? NEEDS : ie.message };
  revalidatePath("/takeoff");
  revalidatePath(`/takeoff/${id}`);
  return { ok: true, id };
}
