"use server";

import { redirect } from "next/navigation";
import { requireActive } from "@/lib/session";
import { betaContact } from "@/lib/ops/beta";
import { sendEmail, wrapEmail } from "@/lib/email";
import { escapeHtml as h } from "@/lib/format";
import { loadWorkspace } from "@/lib/ops/server";

/** A beta contractor asks AMBIT to schedule their onboarding: a to-do and an email for AMBIT's beta contact (0131). */
export async function requestOnboarding() {
  const { supabase, profile } = await requireActive();
  const ws = await loadWorkspace(supabase, profile);
  if (!ws) redirect("/");
  const { error } = await supabase.rpc("ops_beta_onboarding_request");
  if (error) redirect(`/ops?err=${encodeURIComponent(error.message)}`);
  const contact = await betaContact();
  if (contact.email) {
    const who = profile.full_name || profile.email;
    const line = `${who} at ${ws.brand} wants to schedule AMBIT-OPS onboarding.`;
    await sendEmail({
      to: [contact.email],
      replyTo: profile.email,
      subject: `Schedule AMBIT-OPS onboarding: ${ws.brand}`,
      html: wrapEmail(
        "AMBIT-OPS private beta",
        `<p style="font-size:15px;line-height:1.5;margin:0 0 12px;"><b>${h(line)}</b></p>
<p style="font-size:14px;line-height:1.6;margin:0;">${h(who)}<br>${h(profile.email)}${profile.phone ? `<br>${h(profile.phone)}` : ""}</p>`,
      ),
      text: `${line}\n${who}\n${profile.email}${profile.phone ? `\n${profile.phone}` : ""}`,
    }).catch(() => null);
  }
  redirect(`/ops?msg=${encodeURIComponent(`${contact.first} has your request and will reach out to set up your onboarding.`)}`);
}

/** The December challenge: a beta contractor logs a post they made about AMBIT-OPS (a link to it). */
export async function logBetaPost(url: string): Promise<{ ok: boolean; error?: string; count?: number }> {
  const { supabase, profile } = await requireActive();
  const ws = await loadWorkspace(supabase, profile);
  if (!ws) return { ok: false, error: "Not in a workspace." };
  if (!["owner", "office"].includes(ws.role)) return { ok: false, error: "The owner or office logs posts." };
  const u = String(url ?? "").trim().slice(0, 500);
  if (!/^https?:\/\/\S+$/i.test(u)) return { ok: false, error: "Paste the link to your post (it starts with https://)." };
  const cur = (((ws.company.ops_settings ?? {}) as { beta_posts?: { url: string; at: string; by: string | null }[] }).beta_posts ?? []).slice(-40);
  if (cur.some((p) => p.url === u)) return { ok: false, error: "That post is already logged." };
  const posts = [...cur, { url: u, at: new Date().toISOString(), by: profile.full_name || profile.email }];
  const { error } = await supabase.rpc("ops_save_settings", { p_patch: { beta_posts: posts } });
  if (error) return { ok: false, error: error.message };
  return { ok: true, count: posts.filter((p) => p.at.slice(0, 7) === new Date().toISOString().slice(0, 7)).length };
}
