"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import { serviceClient } from "@/lib/supabase/service";

// Admin > Pro Serv: AMBIT's price for each service, and marking projects billed.

const back = (kind: "msg" | "err", text: string): never => {
  revalidatePath("/admin/pro-serv");
  redirect(`/admin/pro-serv?${kind}=${encodeURIComponent(text)}`);
};

export async function savePrices(form: FormData) {
  const { supabase, profile } = await requireAdmin();
  const rows: { offer: string; name: string | null; price: number | null; updated_at: string; updated_by: string }[] = [];
  for (const [k, v] of form.entries()) {
    const m = /^price:([a-z0-9_]{1,40})$/.exec(k);
    if (!m) continue;
    const raw = String(v).replace(/[$,\s]/g, "");
    if (raw && !/^\d+(\.\d{1,2})?$/.test(raw)) back("err", `"${String(v)}" isn't a price. Type it like 250 or 250.00.`);
    rows.push({ offer: m[1], name: String(form.get(`name:${m[1]}`) ?? "").slice(0, 80) || null, price: raw ? Number(raw) : null, updated_at: new Date().toISOString(), updated_by: profile.full_name ?? profile.email });
  }
  if (!rows.length) back("err", "Nothing to save.");
  const { error } = await supabase.from("proserv_prices").upsert(rows, { onConflict: "offer" });
  if (error) back("err", /proserv_prices|relation|schema cache/i.test(error.message) ? "Pro Serv needs database update 0166 first." : error.message);
  back("msg", "Prices saved. Contractors see them when they pick services; projects keep the price they were ordered at.");
}

export async function markBilled(form: FormData) {
  const { profile } = await requireAdmin();
  const id = String(form.get("id") ?? "");
  const undo = form.get("undo") === "1";
  if (!/^[0-9a-f-]{36}$/i.test(id)) back("err", "Project not found.");
  const note = String(form.get("note") ?? "").trim().slice(0, 300) || null;
  const { error } = await serviceClient()
    .from("proserv_projects")
    .update(undo ? { billed_at: null, billed_by_name: null, bill_note: null } : { billed_at: new Date().toISOString(), billed_by_name: profile.full_name ?? profile.email, bill_note: note })
    .eq("id", id);
  if (error) back("err", error.message);
  back("msg", undo ? "Moved back to To bill." : "Marked billed.");
}
