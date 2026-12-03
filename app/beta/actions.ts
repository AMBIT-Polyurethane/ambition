"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { PW_RULE_EN, pwOk } from "@/lib/password";
import { createClient } from "@/lib/supabase/server";
import { currentOrigin } from "@/lib/origin";
import { hashToken } from "@/lib/invites";
import { betaContact, betaLookup, ndaSha } from "@/lib/ops/beta";
import { renderNdaPdf } from "@/lib/ops/nda-pdf";
import { NDA_TITLE } from "@/lib/ops/nda";
import { sendEmail, wrapEmail } from "@/lib/email";
import { escapeHtml as h, firstName } from "@/lib/format";

// The AMBIT-OPS beta invite page (/beta/<token>): sign the NDA, then make the login (0131).

export type BetaState = { error?: string; ok?: string; done?: boolean } | null;


const str = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const GONE = "This invite link has expired or was already used. Ask AMBIT to send a new one, or sign in if you've already set up your login.";


async function device() {
  const hd = await headers();
  const ip = (hd.get("x-forwarded-for") ?? "").split(",")[0].trim() || hd.get("x-real-ip") || null;
  return { ip, ua: hd.get("user-agent") };
}

/** Emails the signed copy (PDF) to the signer and to AMBIT's beta contact. Never blocks the flow. */
async function mailSignedCopy(sig: { id: string; company: string; full_name: string; title: string | null; email: string; png: string; ip: string | null; ua: string | null }) {
  try {
    const { version, sha } = ndaSha(sig.company);
    const pdf = await renderNdaPdf({ id: sig.id, company: sig.company, full_name: sig.full_name, title: sig.title, email: sig.email, signed_at: new Date().toISOString(), ip: sig.ip, user_agent: sig.ua, version, sha, signature_png: sig.png });
    const contact = await betaContact();
    const name = `AMBIT-OPS NDA - ${sig.company} - ${sig.full_name}.pdf`.replace(/[\\/:*?"<>|]+/g, " ");
    const html = wrapEmail(
      "AMBIT-OPS private beta",
      `<div style="font-size:20px;font-weight:800;margin-bottom:10px;">Thanks, ${h(firstName(sig.full_name, sig.email))}.</div>
<p style="font-size:15px;line-height:1.5;margin:0 0 12px;">Your signed copy of the ${h(NDA_TITLE)} is attached. Keep it for your records.</p>
<p style="font-size:13px;line-height:1.5;color:#52525b;margin:0;">Reminder: no screenshots, screen recordings or sharing of AMBIT-OPS with anyone, inside or outside ${h(sig.company)}. Anyone else on your team needs their own invite and must sign before they get a login.</p>`,
    );
    await sendEmail({
      to: [sig.email],
      cc: contact.email ? [contact.email] : undefined,
      subject: `Your signed AMBIT-OPS beta agreement (${sig.company})`,
      html,
      text: `Thanks, ${firstName(sig.full_name, sig.email)}. Your signed copy of the ${NDA_TITLE} is attached. No screenshots, recordings or sharing; anyone else on your team needs their own invite and must sign before they get a login.`,
      attachments: [{ filename: name, content: pdf, contentType: "application/pdf" }],
    });
  } catch {
    // The signature is saved either way; the copy can be re-sent from Admin → AMBIT-OPS.
  }
}

/** Sign the NDA from the invite link. */
export async function betaSign(_prev: BetaState, form: FormData): Promise<BetaState> {
  const token = str(form, "token");
  const name = str(form, "full_name");
  const title = str(form, "title");
  const png = String(form.get("signature") ?? "");
  if (form.get("agree") !== "1") return { error: "Check the box to say you've read and agree to the whole agreement." };
  const supabase = await createClient();
  const info = await betaLookup(supabase, token);
  if (!info || info.state !== "open") return { error: GONE };
  const company = info.company_name ?? "the Company";
  const { version, sha } = ndaSha(company);
  const { ip, ua } = await device();
  const { data: id, error } = await supabase.rpc("beta_nda_sign", { p_hash: hashToken(token), p_name: name, p_title: title, p_png: png, p_version: version, p_sha: sha, p_ip: ip, p_ua: ua });
  if (error || !id) return { error: error?.message ?? "Couldn't save your signature. Try again." };
  await mailSignedCopy({ id: id as string, company, full_name: name, title: title || null, email: info.email, png, ip, ua });
  return { done: true };
}

/** Make the login (after signing). */
export async function betaCreate(_prev: BetaState, form: FormData): Promise<BetaState> {
  const token = str(form, "token");
  const full_name = str(form, "full_name");
  const phone = str(form, "phone");
  const password = String(form.get("password") ?? "");
  if (!full_name) return { error: "Type your name." };
  if (!pwOk(password)) return { error: PW_RULE_EN };
  if (password !== String(form.get("password2") ?? "")) return { error: "The two passwords don't match." };
  const supabase = await createClient();
  const info = await betaLookup(supabase, token);
  if (!info || info.state !== "open") return { error: GONE };
  if (!info.nda_signed) return { error: "Sign the agreement first." };
  if (info.has_account) return { error: "You already have an AMBIT login. Reload this page to sign in." };
  const hash = hashToken(token);
  const origin = await currentOrigin();
  const { data, error } = await supabase.auth.signUp({
    email: info.email.toLowerCase(),
    password,
    options: { data: { full_name, phone, invite: hash }, emailRedirectTo: `${origin}/auth/callback?next=/ops/welcome` },
  });
  if (error) {
    if (/registered|exists/i.test(error.message)) return { error: "You already have an AMBIT login. Reload this page to sign in." };
    return { error: error.message };
  }
  if (!data.session) return { ok: "Almost done: we emailed you a link to confirm your address. Tap it, then sign in with your email and new password." };
  await supabase.rpc("accept_invite", { p_hash: hash });
  redirect("/ops/welcome");
}

/** Already have an AMBIT login (they order from AMBIT): sign in to join the beta. */
export async function betaSignIn(_prev: BetaState, form: FormData): Promise<BetaState> {
  const token = str(form, "token");
  const password = String(form.get("password") ?? "");
  if (!password) return { error: "Type your password." };
  const supabase = await createClient();
  const info = await betaLookup(supabase, token);
  if (!info || info.state !== "open") return { error: GONE };
  if (!info.nda_signed) return { error: "Sign the agreement first." };
  const { error } = await supabase.auth.signInWithPassword({ email: info.email.toLowerCase(), password });
  if (error) return { error: "That password doesn't match. Try again, or use Forgot password on the sign-in screen." };
  await supabase.rpc("accept_invite", { p_hash: hashToken(token) });
  redirect("/ops/welcome");
}

/** Someone already on a beta workspace's team signs in the app (the AMBIT-OPS gate). */
export async function opsSignNda(_prev: BetaState, form: FormData): Promise<BetaState> {
  const name = str(form, "full_name");
  const title = str(form, "title");
  const png = String(form.get("signature") ?? "");
  if (form.get("agree") !== "1") return { error: "Check the box to say you've read and agree to the whole agreement." };
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { error: "Sign in first." };
  const { data: me } = await supabase.from("profiles").select("email, company_id").eq("id", auth.user.id).single();
  const { data: co } = me?.company_id
    ? await supabase.from("companies").select("name, ops_settings").eq("id", me.company_id).maybeSingle<{ name: string; ops_settings: { display_name?: string } | null }>()
    : { data: null };
  const company = co?.ops_settings?.display_name || co?.name || "the Company";
  const { version, sha } = ndaSha(company);
  const { ip, ua } = await device();
  const { data: id, error } = await supabase.rpc("ops_nda_sign_me", { p_name: name, p_title: title, p_png: png, p_version: version, p_sha: sha, p_ip: ip, p_ua: ua });
  if (error || !id) return { error: error?.message ?? "Couldn't save your signature. Try again." };
  await mailSignedCopy({ id: id as string, company, full_name: name, title: title || null, email: (me?.email as string) ?? auth.user.email ?? "", png, ip, ua });
  redirect("/ops");
}
