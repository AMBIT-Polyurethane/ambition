import "server-only";
import { createHash } from "crypto";
import { escapeHtml as h, firstName } from "@/lib/format";
import { sendEmail, wrapEmail, type SendResult } from "@/lib/email";
import { sendSms, type SmsResult } from "@/lib/sms";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { NDA_VERSION, ndaText } from "@/lib/ops/nda";
import { hashToken } from "@/lib/invites";
import type { SupabaseClient } from "@supabase/supabase-js";

// AMBIT-OPS private beta (0131): the invite (a text and an email with a private link that opens on the welcome video),
// who contractors contact to schedule onboarding, and the fingerprint of the NDA they sign.

export type BetaLetter = {
  email: string;
  phone: string | null;
  name: string | null;
  company: string;
  /** Who's inviting: "Jeremiah Bryant" (AMBIT) or "Cory Boehs" (the contractor's owner adding their team). */
  by: string;
  link: string;
  /** A teammate added by the contractor's owner or office (not the first invite from AMBIT). */
  team?: boolean;
};

/** The text message (the STOP line is added when it's sent). Short enough to arrive as one or two texts. */
export function betaSmsText(l: BetaLetter): string {
  const hi = firstName(l.name, l.email);
  return l.team
    ? `Hi ${hi}, ${l.by} invited you to the AMBIT-OPS private beta for ${l.company}. Turn your sound up and tap to start: ${l.link} (private link just for you, good for 30 days; please don't forward it).`
    : `Hi ${hi}, it's ${l.by} with AMBIT. ${l.company} is invited to the private beta of AMBIT-OPS. Turn your sound up and tap to start: ${l.link} (private link just for you, good for 30 days; please don't forward it).`;
}

export function betaEmail(l: BetaLetter): { subject: string; html: string; text: string } {
  const hi = firstName(l.name, l.email);
  const subject = l.team ? `${l.by} invited you to the AMBIT-OPS private beta` : `You're invited: the AMBIT-OPS private beta for ${l.company}`;
  const lead = l.team
    ? `${l.by} invited you to join ${l.company} on AMBIT-OPS, AMBIT's new operations software for spray foam and insulation contractors. It's in a private beta, so it isn't public yet.`
    : `${l.company} is one of a handful of contractors invited to use AMBIT-OPS before anyone else. AMBIT-OPS runs your whole operation in one place: leads, takeoffs, quotes, scheduling, crews and job costing, built for spray foam and insulation.`;
  const html = wrapEmail(
    "AMBIT-OPS private beta",
    `<div style="font-size:22px;font-weight:800;margin-bottom:10px;">Hi ${h(hi)},</div>
<p style="font-size:15px;line-height:1.5;margin:0 0 14px;">${h(lead)}</p>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px;">Turn your sound up and tap the button. You'll see a short video, then the confidentiality agreement to sign, then you'll set up your login.</p>
<p style="margin:0 0 16px;"><a href="${h(l.link)}" style="display:inline-block;background:#E33527;color:#fff;text-decoration:none;font-weight:700;font-size:13px;letter-spacing:1px;padding:13px 20px;border-radius:8px;">WATCH AND GET STARTED</a></p>
<p style="font-size:13px;line-height:1.5;color:#52525b;margin:0 0 8px;">This link is private, just for ${h(l.email)}, and works for 30 days. Please don't forward it: everyone needs their own invite.</p>
<p style="font-size:11px;color:#a1a1aa;margin:16px 0 0;word-break:break-all;">Button not working? Copy this into your browser: ${h(l.link)}</p>`,
  );
  return { subject, html, text: [`Hi ${hi},`, lead, "Turn your sound up and open this private link to start (just for you, good for 30 days; please don't forward it):", l.link].join("\n\n") };
}

export type BetaSent = SendResult & { subject: string; text: string; sms: SmsResult | null };

/** Sends the invite by email, and by text when there's a cell number. */
export async function sendBetaInvite(l: BetaLetter): Promise<BetaSent> {
  const mail = betaEmail(l);
  const sms = betaSmsText(l);
  const [res, txt] = await Promise.all([
    sendEmail({ to: [l.email], subject: mail.subject, html: mail.html, text: mail.text }),
    l.phone ? sendSms({ to: l.phone, body: sms, kind: "ops_beta" }) : Promise.resolve(null),
  ]);
  return { ...res, subject: mail.subject, text: sms, sms: txt };
}

export type BetaContact = { id: string | null; name: string; first: string; phone: string | null; email: string | null };

/** Who contractors contact to schedule onboarding (app_settings ops_beta.contact_id; Jeremiah). */
export async function betaContact(): Promise<BetaContact> {
  const fallback: BetaContact = { id: null, name: "AMBIT", first: "AMBIT", phone: null, email: null };
  if (!serviceReady()) return fallback;
  const db = serviceClient();
  const { data: s } = await db.from("app_settings").select("value").eq("key", "ops_beta").maybeSingle<{ value: { contact_id?: string } }>();
  const id = s?.value?.contact_id;
  if (!id) return fallback;
  const { data: p } = await db.from("profiles").select("id, full_name, email, phone").eq("id", id).maybeSingle<{ id: string; full_name: string | null; email: string; phone: string | null }>();
  if (!p) return fallback;
  return { id: p.id, name: p.full_name || p.email, first: firstName(p.full_name, p.email), phone: p.phone, email: p.email };
}

/** The fingerprint saved with a signature: SHA-256 of the exact agreement text shown for this company. */
export function ndaSha(company: string): { version: string; sha: string } {
  return { version: NDA_VERSION, sha: createHash("sha256").update(ndaText(company), "utf8").digest("hex") };
}

export type BetaInfo = {
  invite_id: string;
  email: string;
  full_name: string | null;
  phone: string | null;
  company_id: string | null;
  company_name: string | null;
  ops_role: string | null;
  invited_by_name: string | null;
  state: string;
  has_account: boolean;
  beta: boolean;
  nda_signed: boolean;
};

/** The beta invite behind a link (any state), or null. */
export async function betaLookup(supabase: SupabaseClient, token: string): Promise<BetaInfo | null> {
  const { data } = await supabase.rpc("beta_invite_lookup", { p_hash: hashToken(token) });
  const info = (Array.isArray(data) ? data[0] : data) as BetaInfo | undefined;
  return info ?? null;
}
