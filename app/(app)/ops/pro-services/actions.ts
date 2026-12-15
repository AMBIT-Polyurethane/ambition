"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { deskOrNull } from "@/lib/proserv/desk";
import { serviceClient } from "@/lib/supabase/service";
import { copyTakeoff } from "@/lib/takeoff/copy";
import { sendEmail, wrapEmail } from "@/lib/email";
import { sendPush } from "@/lib/push";
import { siteUrl } from "@/lib/env";

// The Pro Services desk (0168): takeoff jobs AMBIT does for a contractor, sending the finished takeoff to their
// AMBIT-OPS, and the money side of Pro Serv (billing contractors, paying the design partner).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const clip = (v: FormDataEntryValue | null, n: number) => String(v ?? "").trim().slice(0, n);
const h = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

const go = (path: string, kind: "msg" | "err", text: string): never => {
  revalidatePath("/ops/pro-services");
  redirect(`${path}${path.includes("?") ? "&" : "?"}${kind}=${encodeURIComponent(text)}`);
};
const needsDb = (m: string) => /proserv_jobs|proserv_project_costs|proserv_costs|proserv_desk|relation|schema cache/i.test(m);
const DB = "The Pro Services desk needs database update 0168 first (Supabase > SQL Editor).";

async function desk() {
  const s = await deskOrNull();
  if (!s) redirect("/ops");
  return s;
}

// ------------------------------------------------------------------ takeoff jobs

/** A new takeoff job: AMBIT's own takeoff to work in, linked to the contractor it's for. Opens the takeoff. */
export async function createJob(form: FormData) {
  const { supabase, profile } = await desk();
  const company = clip(form.get("company_id"), 40);
  const name = clip(form.get("name"), 120);
  const end = clip(form.get("end_customer"), 120) || null;
  const address = clip(form.get("address"), 240) || null;
  const due = clip(form.get("due"), 10);
  const notes = clip(form.get("notes"), 2000) || null;
  if (!UUID.test(company)) go("/ops/pro-services", "err", "Pick the customer the takeoff is for.");
  if (!name) go("/ops/pro-services", "err", "Name the job (the project or plan name).");
  const { data: co } = await supabase.from("companies").select("id, name, ops_enabled").eq("id", company).maybeSingle<{ id: string; name: string; ops_enabled: boolean }>();
  if (!co) go("/ops/pro-services", "err", "That customer wasn't found.");
  const by = profile.full_name || profile.email;
  const { data: t, error: te } = await supabase
    .from("takeoffs")
    .insert({
      name,
      customer: co!.name,
      address,
      due_date: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
      notes: `AMBIT Pro Services takeoff for ${co!.name}${end ? ` (their customer: ${end})` : ""}.`,
      created_by: profile.id,
      created_by_name: by,
      ops_company_id: null,
    })
    .select("id")
    .single<{ id: string }>();
  if (te || !t) go("/ops/pro-services", "err", te?.message ?? "The takeoff didn't start.");
  const { data: job, error } = await supabase
    .from("proserv_jobs")
    .insert({ kind: "takeoff", company_id: co!.id, name, end_customer: end, address, due_date: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null, notes, takeoff_id: t!.id, created_by: profile.id, created_by_name: by })
    .select("id")
    .single<{ id: string }>();
  if (error || !job) {
    await supabase.from("takeoffs").delete().eq("id", t!.id);
    go("/ops/pro-services", "err", error && needsDb(error.message) ? DB : error?.message ?? "The job didn't save.");
  }
  revalidatePath("/ops/pro-services");
  // Straight into the takeoff: "Add plans" to start; "Send to <customer>" at the top when it's done.
  redirect(`/takeoff/${t!.id}`);
}

export async function saveJob(form: FormData) {
  const { supabase } = await desk();
  const id = clip(form.get("id"), 40);
  if (!UUID.test(id)) go("/ops/pro-services", "err", "Job not found.");
  const back = `/ops/pro-services/jobs/${id}`;
  const name = clip(form.get("name"), 120);
  if (!name) go(back, "err", "The job needs a name.");
  const due = clip(form.get("due"), 10);
  const { error } = await supabase
    .from("proserv_jobs")
    .update({
      name,
      end_customer: clip(form.get("end_customer"), 120) || null,
      address: clip(form.get("address"), 240) || null,
      due_date: /^\d{4}-\d{2}-\d{2}$/.test(due) ? due : null,
      notes: clip(form.get("notes"), 2000) || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id);
  if (error) go(back, "err", error.message);
  go(back, "msg", "Saved.");
}

/** Cancel a job, or open it again. The takeoff itself stays in AMBIT's Takeoffs. */
export async function setJobStatus(form: FormData) {
  const { supabase } = await desk();
  const id = clip(form.get("id"), 40);
  const to = clip(form.get("to"), 12);
  if (!UUID.test(id) || !["open", "cancelled"].includes(to)) go("/ops/pro-services", "err", "Job not found.");
  const { data: j } = await supabase.from("proserv_jobs").select("sent_at").eq("id", id).maybeSingle<{ sent_at: string | null }>();
  if (!j) go("/ops/pro-services", "err", "Job not found.");
  const status = to === "open" && j!.sent_at ? "sent" : to;
  const { error } = await supabase.from("proserv_jobs").update({ status, updated_at: new Date().toISOString() }).eq("id", id);
  if (error) go(`/ops/pro-services/jobs/${id}`, "err", error.message);
  go(`/ops/pro-services/jobs/${id}`, "msg", to === "cancelled" ? "Job cancelled. Its takeoff is still in AMBIT's Takeoffs." : "Job is open again.");
}

/** Send the finished takeoff to the contractor: a full copy (plans, shapes, quantities, job answers) in their
 *  AMBIT-OPS Takeoffs, priced from their own products and labor. Sending again sends a new copy. */
export async function sendJob(form: FormData) {
  const { supabase, profile } = await desk();
  const id = clip(form.get("id"), 40);
  if (!UUID.test(id)) go("/ops/pro-services", "err", "Job not found.");
  const back = `/ops/pro-services/jobs/${id}`;
  const { data: j } = await supabase
    .from("proserv_jobs")
    .select("id, name, end_customer, address, due_date, takeoff_id, sends, status, company:companies(id, name, ops_enabled)")
    .eq("id", id)
    .maybeSingle<{ id: string; name: string; end_customer: string | null; address: string | null; due_date: string | null; takeoff_id: string | null; sends: number; status: string; company: { id: string; name: string; ops_enabled: boolean } | null }>();
  if (!j || !j.company) go("/ops/pro-services", "err", "Job not found.");
  const co = j!.company!;
  if (j!.status === "cancelled") go(back, "err", "This job is cancelled. Open it again first.");
  if (!co.ops_enabled) go(back, "err", `AMBIT-OPS is off for ${co.name}, so there's no Takeoffs list to send it to. Turn it on in Admin > AMBIT-OPS first.`);
  if (!j!.takeoff_id) go(back, "err", "This job's takeoff was deleted. Start a new job.");
  const { count: sheets } = await supabase.from("takeoff_sheets").select("id", { count: "exact", head: true }).eq("takeoff_id", j!.takeoff_id!);
  const { data: tk } = await supabase.from("takeoffs").select("quick").eq("id", j!.takeoff_id!).maybeSingle<{ quick?: unknown }>();
  if (!sheets && !tk?.quick) go(back, "err", "The takeoff has no plans yet. Open it and add the plans first.");

  const db = serviceClient();
  const n = (j!.sends ?? 0) + 1;
  const made = await copyTakeoff(
    db,
    j!.takeoff_id!,
    {
      name: n > 1 ? `${j!.name} (update ${n})` : j!.name,
      customer: j!.end_customer,
      address: j!.address,
      due_date: j!.due_date,
      is_template: false,
      ops_company_id: co.id,
      lead_id: null,
      ops_customer_id: null,
      created_by: profile.id,
      created_by_name: "AMBIT Pro Services",
    },
    { dropPricing: true },
  );
  if ("error" in made) go(back, "err", `It didn't send: ${made.error}`);
  const sentId = (made as { id: string }).id;
  await db.from("takeoffs").update({ status: "in_progress", notes: `Done for you by AMBIT Pro Services (${profile.full_name || profile.email}).` }).eq("id", sentId);
  const { error } = await supabase
    .from("proserv_jobs")
    .update({ status: "sent", sent_takeoff_id: sentId, sent_at: new Date().toISOString(), sent_by_name: profile.full_name || profile.email, sends: n, updated_at: new Date().toISOString() })
    .eq("id", id);
  if (error) go(back, "err", `Sent, but the job didn't update: ${error.message}`);
  await tellContractor(co.id, co.name, sentId, n > 1 ? `${j!.name} (update ${n})` : j!.name, n > 1).catch(() => 0);
  revalidatePath("/takeoff");
  go(back, "msg", `Sent. It's in ${co.name}'s Takeoffs in AMBIT-OPS, and their owner and office were told.`);
}

/** The contractor's owner and office: a phone notification and an email with the link. */
async function tellContractor(companyId: string, company: string, takeoffId: string, name: string, update: boolean) {
  const db = serviceClient();
  const { data: people } = await db
    .from("profiles")
    .select("id, email, ops_role")
    .eq("company_id", companyId)
    .eq("role", "customer")
    .eq("status", "active");
  const to = ((people ?? []) as { id: string; email: string | null; ops_role: string | null }[]).filter((x) => x.ops_role === "owner" || x.ops_role === "office");
  if (!to.length) return;
  const url = `/takeoff/${takeoffId}`;
  const title = update ? `Updated takeoff from AMBIT: ${name}` : `Your takeoff is ready: ${name}`;
  const body = "AMBIT Pro Services finished it. It's in your Takeoffs, ready to check and quote.";
  await sendPush(to.map((x) => x.id), { title, body, url, tag: `prodesk-${takeoffId}` }).catch(() => 0);
  const emails = to.map((x) => x.email).filter((e): e is string => !!e);
  if (!emails.length) return;
  const link = `${siteUrl()}${url}`;
  const inner = `<div style="font-size:12px;font-weight:800;letter-spacing:2px;color:#E33527;">AMBIT PRO SERVICES</div>
<h2 style="margin:6px 0 10px;font-size:20px;">${h(title)}</h2>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px;">${h(body)} Open it in AMBIT-OPS (${h(company)}), check it, and use "Quote it" to price it with your own products and labor.</p>
<a href="${h(link)}" style="display:inline-block;background:#E33527;color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:8px;">Open the takeoff</a>`;
  await sendEmail({ to: emails, subject: title, html: wrapEmail("AMBIT Pro Services", inner), text: `${title}\n\n${body}\n\n${link}` }).catch(() => null);
}

// ------------------------------------------------------------------ Pro Serv money

/** A delivered project was invoiced to the contractor (or undo). */
export async function billProject(form: FormData) {
  const { profile } = await desk();
  const id = clip(form.get("id"), 40);
  if (!UUID.test(id)) go("/ops/pro-services", "err", "Project not found.");
  const undo = form.get("undo") === "1";
  const note = clip(form.get("note"), 300) || null;
  const { error } = await serviceClient()
    .from("proserv_projects")
    .update(undo ? { billed_at: null, billed_by_name: null, bill_note: null } : { billed_at: new Date().toISOString(), billed_by_name: profile.full_name ?? profile.email, bill_note: note })
    .eq("id", id);
  if (error) go("/ops/pro-services", "err", error.message);
  revalidatePath("/admin/pro-serv");
  go("/ops/pro-services", "msg", undo ? "Moved back to Needs invoiced." : "Marked invoiced.");
}

/** AMBIT paid the design partner for one project (or all delivered ones still owed), or undo one. A project
 *  ordered before its cost was set keeps today's cost for each service as what was paid. */
export async function payPartner(form: FormData) {
  const { supabase, profile } = await desk();
  const all = form.get("all") === "1";
  const undo = form.get("undo") === "1";
  const note = clip(form.get("note"), 300) || null;
  const now = new Date().toISOString();
  const by = profile.full_name ?? profile.email;
  let projects: { id: string; offers: string[] }[] = [];
  if (all) {
    const { data } = await supabase.from("proserv_projects").select("id, offers").eq("status", "delivered").limit(2000);
    projects = (data ?? []) as { id: string; offers: string[] }[];
  } else {
    const id = clip(form.get("id"), 40);
    if (!UUID.test(id)) go("/ops/pro-services", "err", "Project not found.");
    const { data } = await supabase.from("proserv_projects").select("id, offers").eq("id", id).maybeSingle<{ id: string; offers: string[] }>();
    if (!data) go("/ops/pro-services", "err", "Project not found.");
    projects = [data!];
  }
  const { data: saved, error: se } = await supabase.from("proserv_project_costs").select("project_id, cost, cost_detail, paid_at").in("project_id", projects.length ? projects.map((p) => p.id) : ["00000000-0000-0000-0000-000000000000"]);
  if (se) go("/ops/pro-services", "err", needsDb(se.message) ? DB : se.message);
  const have = new Map(((saved ?? []) as { project_id: string; cost: number | null; cost_detail: unknown; paid_at: string | null }[]).map((r) => [r.project_id, r]));
  if (all) projects = projects.filter((p) => !have.get(p.id)?.paid_at);
  if (!projects.length) go("/ops/pro-services", "msg", "Nothing is owed right now.");
  const { data: costRows } = await supabase.from("proserv_costs").select("offer, cost");
  const today = new Map(((costRows ?? []) as { offer: string; cost: number | null }[]).map((r) => [r.offer, r.cost === null ? null : Number(r.cost)]));
  // Every row carries every column (a bulk upsert sets the same columns on each row).
  const rows = projects.map((p) => {
    const keep = have.get(p.id);
    let cost = keep?.cost === null || keep?.cost === undefined ? null : Number(keep.cost);
    let cost_detail = keep?.cost_detail ?? [];
    if (!undo && cost === null) {
      const detail = p.offers.map((k) => ({ offer: k, cost: today.get(k) ?? null }));
      cost = detail.every((d) => d.cost !== null) ? detail.reduce((a, d) => a + (d.cost ?? 0), 0) : null;
      cost_detail = detail;
    }
    return undo
      ? { project_id: p.id, cost, cost_detail, paid_at: null, paid_by_name: null, paid_note: null, updated_at: now }
      : { project_id: p.id, cost, cost_detail, paid_at: now, paid_by_name: by, paid_note: note, updated_at: now };
  });
  const { error } = await supabase.from("proserv_project_costs").upsert(rows, { onConflict: "project_id" });
  if (error) go("/ops/pro-services", "err", needsDb(error.message) ? DB : error.message);
  go("/ops/pro-services", "msg", undo ? "Moved back to Owed." : rows.length === 1 ? "Marked paid to the design partner." : `${rows.length} projects marked paid to the design partner.`);
}
