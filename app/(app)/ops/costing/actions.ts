"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { EXTRA_KINDS } from "@/lib/ops/costing";

// Job costing (0132): other costs on a job, and marking a job costed (or reopening it).

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (job: string, kind: "msg" | "err", text: string): never => redirect(`/ops/costing/${job}?${kind}=${encodeURIComponent(text)}`);

export async function addJobCost(f: FormData) {
  const { supabase, profile, ws } = await requireOps(opsCan.costing);
  const job = s(f, "job_id");
  const kind = EXTRA_KINDS.some((x) => x.key === s(f, "kind")) ? s(f, "kind") : "other";
  const description = s(f, "description");
  const amount = Number(s(f, "amount").replace(/[$,\s]/g, ""));
  const spent_on = /^\d{4}-\d{2}-\d{2}$/.test(s(f, "spent_on")) ? s(f, "spent_on") : null;
  if (!description) back(job, "err", "Say what the cost was for.");
  if (!Number.isFinite(amount) || amount === 0) back(job, "err", "Type the amount.");
  const { error } = await supabase.from("ops_job_costs").insert({ company_id: ws.company.id, job_id: job, kind, description, amount: Math.round(amount * 100) / 100, spent_on, created_by: profile.id, created_by_name: profile.full_name || profile.email });
  if (error) back(job, "err", /ops_job_costs/.test(error.message) ? "Job costing needs database update 0132 first." : error.message);
  revalidatePath(`/ops/costing/${job}`);
  revalidatePath("/ops/costing");
  back(job, "msg", "Cost added.");
}

export async function deleteJobCost(f: FormData) {
  const { supabase } = await requireOps(opsCan.costing);
  const job = s(f, "job_id");
  const { error } = await supabase.from("ops_job_costs").delete().eq("id", s(f, "id"));
  if (error) back(job, "err", error.message);
  revalidatePath(`/ops/costing/${job}`);
  revalidatePath("/ops/costing");
  back(job, "msg", "Cost removed.");
}

export async function setCosted(f: FormData) {
  const { supabase } = await requireOps(opsCan.costing);
  const job = s(f, "job_id");
  const on = s(f, "on") === "1";
  const { error } = await supabase.rpc("ops_job_costed", { p_job: job, p_on: on, p_note: s(f, "note") || null });
  if (error) back(job, "err", /ops_job_costed|function/.test(error.message) ? "Job costing needs database update 0132 first." : error.message);
  revalidatePath(`/ops/costing/${job}`);
  revalidatePath("/ops/costing");
  back(job, "msg", on ? "Marked costed. Its numbers are locked in on the job costing list." : "Reopened.");
}
