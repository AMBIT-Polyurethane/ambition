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
