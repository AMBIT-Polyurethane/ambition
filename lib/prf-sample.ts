import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail, wrapEmail } from "@/lib/email";
import { money } from "@/lib/format";
import { estNo, loadEstimate } from "@/lib/estimates";
import { estimateFileName, renderEstimatePdf } from "@/lib/estimate-pdf";

// A new customer's price request (0128): right away, a sample estimate with one of each item at the proposed prices,
// emailed to the customer as a PDF so they have something to review. Replies go to the rep.

export type SampleResult = { ok: true; id: string; estNo: string; sentTo: string | null; problem: string | null } | { ok: false; error: string };

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

export async function sampleEstimateForPrf(
  db: SupabaseClient,
  rep: { full_name: string | null; email: string | null },
  prfId: number,
  to: { email: string; name: string },
): Promise<SampleResult> {
  const { data, error } = await db.rpc("estimate_from_prf", { p_request: prfId });
  if (error) {
    return { ok: false, error: /estimate_from_prf|schema cache|does not exist/i.test(error.message) ? "Run database update 0128 first." : error.message.replace(/^.*?ERROR:\s*/, "") };
  }
  if (!data) return { ok: false, error: "No items on the request could go on an estimate." };
  const id = String(data);
  const d = await loadEstimate(db, id);
  if (!d) return { ok: false, error: "The sample estimate was made but couldn't be opened." };
  const e = d.est;
  const no = estNo(e.est_no);
  const email = to.email.trim();
  if (!EMAIL_RE.test(email)) return { ok: true, id, estNo: no, sentTo: null, problem: "The customer's email doesn't look right, so it wasn't emailed." };
  if (e.sent_at) return { ok: true, id, estNo: no, sentTo: e.sent_to, problem: null };

  const { data: b } = e.branch_id ? await db.from("branches").select("name").eq("id", e.branch_id).maybeSingle<{ name: string }>() : { data: null };
  const pdf = await renderEstimatePdf(e, d.items, b?.name ?? null);
  const who = rep.full_name?.trim() || e.created_by_name || "AMBIT Polyurethane";
  const hi = to.name.trim() ? `Hi ${to.name.trim().split(/\s+/)[0]},` : "Hello,";
  const res = await sendEmail({
    to: [email],
    cc: rep.email ? [rep.email] : undefined,
    replyTo: rep.email ?? undefined,
    fromName: `${who} at AMBIT`,
    subject: `Your AMBIT sample estimate ${no} for ${e.company_name}`,
    text: `${hi}\n\nThanks for the chance to quote ${e.company_name}. Attached is a sample estimate (${no}) with one of each item we're quoting, at the prices we're proposing for you: ${money(e.total ?? e.subtotal)} for one of each. The prices are pending approval and become your prices once your account is set up. It is not an order or an invoice.\n\nReply to this email with any questions.\n\n${who}\nAMBIT Polyurethane`,
    html: wrapEmail(
      "Sample estimate",
      `<p style="margin:0 0 12px;font-size:15px;">${esc(hi)}</p>
<p style="margin:0 0 12px;font-size:15px;">Thanks for the chance to quote <b>${esc(e.company_name)}</b>. Attached is a sample estimate, <b>${no}</b>, with one of each item we're quoting at the prices we're proposing for you.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px;font-size:14px;">
${d.items.map((it) => `<tr><td style="padding:2px 18px 2px 0;">${esc(it.name)}</td><td align="right">${it.unit_price === null ? "Call" : money(it.unit_price)}${it.unit ? ` / ${esc(it.unit)}` : ""}</td></tr>`).join("\n")}
</table>
<p style="margin:0 0 6px;color:#52525b;font-size:13px;">These prices are pending approval and become your prices once your account is set up. This is a sample only, not an order or an invoice.</p>
<p style="margin:0;color:#52525b;font-size:13px;">Reply to this email with any questions.</p>
<p style="margin:16px 0 0;">${esc(who)}<br/>AMBIT Polyurethane</p>`,
    ),
    attachments: [{ filename: estimateFileName(e), content: pdf, contentType: "application/pdf" }],
  });
  if (res.status !== "sent") {
    return { ok: true, id, estNo: no, sentTo: null, problem: res.status === "not_configured" ? "The app's email isn't set up, so it wasn't emailed." : `The email didn't go out (${res.error ?? res.status}).` };
  }
  await db.rpc("estimate_mark_sent", { p_id: id, p_to: email });
  return { ok: true, id, estNo: no, sentTo: email, problem: null };
}
