"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import { currentOrigin } from "@/lib/origin";
import { newToken, type InviteResult } from "@/lib/invites";
import { sendOpsInvite } from "@/lib/ops/invite";
import { starterProducts } from "@/lib/ops/seed";
import { DEFAULT_SETTINGS } from "@/lib/ops/defaults";
import { sendBetaInvite } from "@/lib/ops/beta";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Profile } from "@/lib/types";

// Admin → AMBIT-OPS: turn a contractor's workspace on or off, name its owner, AMBIT demo workspaces,
// and open a workspace to help (only when the owner allows it).

const s = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const back = (kind: "msg" | "err", text: string): never => redirect(`/admin/ops?${kind}=${encodeURIComponent(text)}`);

async function enable(companyId: string, demo: boolean) {
  const { supabase } = await requireAdmin();
  const { data: co } = await supabase.from("companies").select("id, name, phone, email, ops_settings").eq("id", companyId).maybeSingle();
  if (!co) return "That customer isn't in the list anymore.";
  const products = await starterProducts(supabase, companyId);
  const settings = { ...DEFAULT_SETTINGS, display_name: co.name as string, phone: (co.phone as string) ?? "", email: (co.email as string) ?? "" };
  const { error } = await supabase.rpc("admin_ops_enable", { p_company: companyId, p_on: true, p_demo: demo, p_settings: settings, p_products: products });
  return error ? error.message : null;
}

/**
 * AMBIT-OPS private beta (0131): mark the workspace as beta and send the owner a private link that opens on the
 * welcome video, then the NDA, then their login. By email, and by text when there's a cell number.
 */
async function betaInvite(supabase: SupabaseClient, me: Profile, companyId: string, who: { email: string; name: string | null; phone: string | null }): Promise<InviteResult> {
  const email = who.email.toLowerCase();
  const { data: existing } = await supabase.from("profiles").select("id, role, company_id").eq("email", email).maybeSingle();
  if (existing && existing.role !== "customer") return { ok: false, error: "That email belongs to an AMBIT employee account." };
  if (existing && existing.company_id && existing.company_id !== companyId) return { ok: false, error: "That email already belongs to another company's login." };
  const { error: flagErr } = await supabase.from("companies").update({ ops_beta: true }).eq("id", companyId);
  if (flagErr) return { ok: false, error: /ops_beta/.test(flagErr.message) ? "Run database update 0131 first." : flagErr.message };
  const { data: co } = await supabase.from("companies").select("name, ops_settings").eq("id", companyId).single();
  const company = ((co?.ops_settings as { display_name?: string } | null)?.display_name || (co?.name as string)) ?? "your company";
  const { token, hash } = newToken();
  await supabase.from("invites").update({ cancelled_at: new Date().toISOString() }).eq("email", email).is("accepted_at", null).is("cancelled_at", null);
  const { data: inv, error } = await supabase
    .from("invites")
    .insert({ email, full_name: who.name, phone: who.phone, role: "customer", company_id: companyId, ops_role: "owner", ops_beta: true, token_hash: hash, invited_by: me.id, invited_by_name: me.full_name || me.email })
    .select("id")
    .single();
  if (error || !inv) return { ok: false, error: error?.message ?? "Could not save the invite." };
  const link = `${await currentOrigin()}/beta/${token}`;
  const res = await sendBetaInvite({ email, phone: who.phone, name: who.name, company, by: me.full_name || me.email, link });
  await supabase.from("invites").update({ sent_at: new Date().toISOString(), email_status: res.status }).eq("id", inv.id);
  revalidatePath("/admin/ops");
  return {
    ok: true, email, name: who.name, phone: who.phone, existing: false, link, emailStatus: res.status, emailError: res.error, subject: res.subject, text: res.text,
    smsStatus: res.sms?.status ?? (who.phone ? undefined : "no_phone"), smsError: res.sms?.error,
  };
}

/** Who the beta invite goes to: one of the customer's logins, or a typed-in person. */
async function betaWho(supabase: SupabaseClient, form: FormData): Promise<{ email: string; name: string | null; phone: string | null } | string> {
  const ownerId = s(form, "owner_id");
  if (ownerId) {
    const { data: p } = await supabase.from("profiles").select("email, full_name, phone").eq("id", ownerId).single();
    if (!p) return "That login isn't there anymore.";
    return { email: p.email as string, name: (p.full_name as string) ?? null, phone: s(form, "owner_phone") || ((p.phone as string) ?? null) };
  }
  const email = s(form, "owner_email").toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return "Pick the person, or type their email.";
  return { email, name: s(form, "owner_name") || null, phone: s(form, "owner_phone") || null };
}

/** A beta invite for a workspace that's already on (pilots, or a new link for someone whose expired). */
export async function sendBeta(_prev: InviteResult, form: FormData): Promise<InviteResult> {
  const { supabase, profile: me } = await requireAdmin();
  const companyId = s(form, "company_id");
  if (!companyId) return { ok: false, error: "Pick the customer." };
  const who = await betaWho(supabase, form);
  if (typeof who === "string") return { ok: false, error: who };
  return betaInvite(supabase, me, companyId, who);
}

/** Turn AMBIT-OPS on for a customer and name the owner: one of their logins, or invite someone. */
export async function turnOn(_prev: InviteResult, form: FormData): Promise<InviteResult> {
  const { supabase, profile: me } = await requireAdmin();
  const companyId = s(form, "company_id");
  const ownerId = s(form, "owner_id");
  const email = s(form, "owner_email").toLowerCase();
  const name = s(form, "owner_name") || null;
  const phone = s(form, "owner_phone") || null;
  if (!companyId) return { ok: false, error: "Pick the customer." };
  if (!ownerId && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "Pick the owner, or type the owner's email to invite them." };

  const err = await enable(companyId, false);
  if (err) return { ok: false, error: err };
  if (form.get("beta") === "1") {
    const who = await betaWho(supabase, form);
    if (typeof who === "string") return { ok: false, error: who };
    return betaInvite(supabase, me, companyId, who);
  }
  const { data: co } = await supabase.from("companies").select("name").eq("id", companyId).single();
  const company = (co?.name as string) ?? "your company";
  const origin = await currentOrigin();

  if (ownerId) {
    const { error } = await supabase.rpc("admin_ops_set_owner", { p_company: companyId, p_user: ownerId });
    if (error) return { ok: false, error: error.message };
    const { data: p } = await supabase.from("profiles").select("email, full_name, phone").eq("id", ownerId).single();
    const link = `${origin}/ops`;
    const res = await sendOpsInvite({ email: p!.email as string, name: (p!.full_name as string) ?? null, role: "owner", company, by: me.full_name || me.email, link, existing: true });
    revalidatePath("/admin/ops");
    return { ok: true, email: p!.email as string, name: (p!.full_name as string) ?? null, phone: (p!.phone as string) ?? null, existing: true, link, emailStatus: res.status, emailError: res.error, subject: res.subject, text: res.text };
  }

  // Someone new (or a login without a company): a private invite link that makes them the owner.
  const { data: existing } = await supabase.from("profiles").select("id, role, company_id").eq("email", email).maybeSingle();
  if (existing && existing.role !== "customer") return { ok: false, error: "That email belongs to an AMBIT employee account." };
  if (existing && existing.company_id && existing.company_id !== companyId) return { ok: false, error: "That email already belongs to another company's login." };
  if (existing && existing.company_id === companyId) {
    const { error } = await supabase.rpc("admin_ops_set_owner", { p_company: companyId, p_user: existing.id });
    if (error) return { ok: false, error: error.message };
    const link = `${origin}/ops`;
    const res = await sendOpsInvite({ email, name, role: "owner", company, by: me.full_name || me.email, link, existing: true });
    revalidatePath("/admin/ops");
    return { ok: true, email, name, phone, existing: true, link, emailStatus: res.status, emailError: res.error, subject: res.subject, text: res.text };
  }
  const { token, hash } = newToken();
  await supabase.from("invites").update({ cancelled_at: new Date().toISOString() }).eq("email", email).is("accepted_at", null).is("cancelled_at", null);
  const { data: inv, error } = await supabase
    .from("invites")
    .insert({ email, full_name: name, phone, role: "customer", company_id: companyId, ops_role: "owner", token_hash: hash, invited_by: me.id, invited_by_name: me.full_name || me.email })
    .select("id")
    .single();
  if (error || !inv) return { ok: false, error: error?.message ?? "Could not save the invite." };
  const link = `${origin}/join/${token}`;
  const res = await sendOpsInvite({ email, name, role: "owner", company, by: me.full_name || me.email, link });
  await supabase.from("invites").update({ sent_at: new Date().toISOString(), email_status: res.status }).eq("id", inv.id);
  revalidatePath("/admin/ops");
  return { ok: true, email, name, phone, existing: false, link, emailStatus: res.status, emailError: res.error, subject: res.subject, text: res.text };
}

export async function turnOff(form: FormData) {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("admin_ops_enable", { p_company: s(form, "company_id"), p_on: false, p_demo: null, p_settings: null, p_products: null });
  if (error) back("err", error.message);
  revalidatePath("/admin/ops");
  back("msg", "AMBIT-OPS is off for that customer. Nothing was deleted; turn it back on any time.");
}

export async function turnBackOn(form: FormData) {
  const err = await enable(s(form, "company_id"), form.get("demo") === "1");
  if (err) back("err", err);
  revalidatePath("/admin/ops");
  back("msg", "AMBIT-OPS is back on.");
}

/** An AMBIT demo workspace for showing and testing OPS (open to AMBIT admins without asking). */
export async function createDemo(form: FormData) {
  const { supabase } = await requireAdmin();
  const name = s(form, "name") || "AMBIT Demo Insulation";
  const { data: co, error } = await supabase
    .from("companies")
    .insert({ name, active: false, source: "admin", notes: "AMBIT-OPS demo workspace (not a real customer)" })
    .select("id")
    .single();
  if (error || !co) back("err", error?.message ?? "Could not create the demo.");
  const err = await enable(co!.id as string, true);
  if (err) back("err", err);
  const { error: openErr } = await supabase.rpc("ops_open_workspace", { p_company: co!.id });
  if (openErr) back("err", openErr.message);
  redirect("/ops?msg=" + encodeURIComponent(`You're in the "${name}" demo workspace.`));
}

/** Fill an AMBIT demo workspace with a year of sample work (replaces what's in it; demos only). */
export async function fillDemo(form: FormData) {
  const { supabase, profile } = await requireAdmin();
  const { data, error } = await supabase.rpc("admin_ops_demo_fill", { p_company: s(form, "company_id"), p_me: profile.id });
  if (error) back("err", error.message);
  const n = (data ?? {}) as { jobs?: number; leads?: number; costed?: number };
  revalidatePath("/ops", "layout");
  back("msg", `Sample data loaded: ${n.leads ?? 0} leads, ${n.jobs ?? 0} jobs, ${n.costed ?? 0} fully job-costed.`);
}

/** Delete an AMBIT demo workspace and everything in it. */
export async function deleteDemo(form: FormData) {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("admin_ops_demo_delete", { p_company: s(form, "company_id") });
  if (error) back("err", error.message);
  revalidatePath("/ops", "layout");
  back("msg", "Demo workspace deleted.");
}

export async function openWorkspace(form: FormData) {
  const { supabase } = await requireAdmin();
  const { error } = await supabase.rpc("ops_open_workspace", { p_company: s(form, "company_id") });
  if (error) back("err", error.message);
  redirect("/ops");
}

/**
 * 0157: View as contractor. Opens the workspace right away when AMBIT may already be in (a demo, or "Let AMBIT help"
 * is on). Otherwise asks the contractor: a pop-up on their AMBIT-OPS screen, and a waiting screen here.
 */
export async function viewAsContractor(form: FormData) {
  const { supabase } = await requireAdmin();
  const company = s(form, "company_id");
  const { data, error } = await supabase.rpc("ops_view_as", { p_company: company });
  if (error) {
    // Before update 0157: open it the old way (only when the owner allowed it).
    if (/ops_view_as|function/i.test(error.message)) {
      const r = await supabase.rpc("ops_open_workspace", { p_company: company });
      if (r.error) back("err", r.error.message);
      redirect("/ops");
    }
    back("err", error.message);
  }
  const res = data as { state: "open" | "asked"; id?: number };
  if (res.state === "open") redirect("/ops");
  redirect(`/admin/ops/join/${res.id}`);
}

/** The waiting screen: has the contractor answered yet? */
export async function joinCheck(id: number): Promise<{ status: "asked" | "allowed" | "declined" | "ended" | "expired" | "gone"; company?: string; companyId?: string; by?: string | null }> {
  const { supabase } = await requireAdmin();
  const { data } = await supabase.rpc("ops_join_check", { p_id: Number(id) });
  if (!data) return { status: "gone" };
  const d = data as { status: "asked" | "allowed" | "declined" | "ended" | "expired"; company: string; company_id: string; by: string | null };
  return { status: d.status, company: d.company, companyId: d.company_id, by: d.by };
}

/** They let you in: open their workspace. */
export async function enterJoined(companyId: string) {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.rpc("ops_view_as", { p_company: String(companyId ?? "") });
  if (error) back("err", error.message);
  if ((data as { state: string } | null)?.state !== "open") back("err", "They haven't let you in yet.");
  redirect("/ops");
}

export type CustomerHit = { id: string; name: string; account_no: string | null; city: string | null; state: string | null; contact_name: string | null; email: string | null; phone: string | null };

/** The customer search on Admin › AMBIT-OPS: results as the name (or account #) is typed. */
export async function searchOpsCustomers(q: string): Promise<CustomerHit[]> {
  const { supabase } = await requireAdmin();
  const t = String(q ?? "").trim().replace(/[\\%_,()]/g, " ").slice(0, 80);
  if (t.length < 2) return [];
  const { data } = await supabase
    .from("companies")
    .select("id, name, account_no, city, state, contact_name, email, phone")
    .eq("ops_enabled", false)
    .or(`name.ilike.%${t}%,account_no.ilike.%${t}%`)
    .order("name")
    .limit(15);
  return (data ?? []) as CustomerHit[];
}

// ------------------------------------------------------------------ distributor requests (0139)

export type PartnerOpsResult = { ok: true; message: string; link?: string } | { ok: false; error: string };

async function tellDistributor(supabase: SupabaseClient, partnerId: string, company: string, approved: boolean, reason: string | null) {
  const { data: p } = await supabase.from("partners").select("*").eq("id", partnerId).maybeSingle();
  if (!p) return;
  const { data: owner } = await supabase.from("profiles").select("email").eq("partner_id", partnerId).eq("partner_role", "owner").limit(1).maybeSingle<{ email: string }>();
  const to = [owner?.email, (p as { email: string | null }).email].filter((x, i, a): x is string => !!x && a.indexOf(x) === i);
  if (!to.length) return;
  const origin = await currentOrigin();
  const { partnerOpsDecisionEmail } = await import("@/lib/partner-email");
  const { sendEmail } = await import("@/lib/email");
  await sendEmail({
    to,
    subject: approved ? `${company} is on AMBIT-OPS` : `AMBIT-OPS for ${company}`,
    html: partnerOpsDecisionEmail(p as Parameters<typeof partnerOpsDecisionEmail>[0], origin, company, approved, reason),
    text: approved ? `AMBIT approved AMBIT-OPS for ${company} and sent them their invite.` : `AMBIT didn't turn on AMBIT-OPS for ${company} yet.${reason ? ` ${reason}` : ""}`,
  }).catch(() => null);
}

/** Approve a distributor's request: the contractor's workspace, AMBIT-OPS on (beta), and their invite. */
export async function approvePartnerOps(customerId: string): Promise<PartnerOpsResult> {
  const { supabase, profile: me } = await requireAdmin();
  const { data: c } = await supabase.from("partner_customers").select("id, partner_id, company, contact, email, phone, ops_status").eq("id", customerId).maybeSingle<{ id: string; partner_id: string; company: string; contact: string | null; email: string | null; phone: string | null; ops_status: string | null }>();
  if (!c) return { ok: false, error: "That request is gone." };
  if (!c.email) return { ok: false, error: "They need an email for their login. Ask the distributor to add it." };
  const { data: companyId, error } = await supabase.rpc("partner_ops_decide", { p_customer: customerId, p_approve: true, p_reason: null });
  if (error || !companyId) return { ok: false, error: error?.message ?? "That didn't work." };
  const fail = await enable(companyId as string, false);
  if (fail) return { ok: false, error: `Approved, but AMBIT-OPS didn't turn on: ${fail}` };
  const inv = await betaInvite(supabase, me, companyId as string, { email: c.email, name: c.contact, phone: c.phone });
  await tellDistributor(supabase, c.partner_id, c.company, true, null);
  revalidatePath("/admin/ops");
  if (!inv || !inv.ok) return { ok: false, error: `AMBIT-OPS is on for ${c.company}, but the invite didn't go${inv && !inv.ok ? `: ${inv.error}` : ""}. Send it from their workspace below.` };
  const how = inv.emailStatus === "sent" ? `emailed to ${inv.email}` : "ready (copy the link and send it)";
  return { ok: true, message: `${c.company} is on AMBIT-OPS. Their beta invite is ${how}.`, link: inv.link };
}

export async function declinePartnerOps(customerId: string, reason: string): Promise<PartnerOpsResult> {
  const { supabase } = await requireAdmin();
  const { data: c } = await supabase.from("partner_customers").select("partner_id, company").eq("id", customerId).maybeSingle<{ partner_id: string; company: string }>();
  if (!c) return { ok: false, error: "That request is gone." };
  const why = reason.trim().slice(0, 500) || null;
  const { error } = await supabase.rpc("partner_ops_decide", { p_customer: customerId, p_approve: false, p_reason: why });
  if (error) return { ok: false, error: error.message };
  await tellDistributor(supabase, c.partner_id, c.company, false, why);
  revalidatePath("/admin/ops");
  return { ok: true, message: `Declined. ${c.company}'s distributor was told.` };
}
