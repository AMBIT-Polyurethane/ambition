import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail, wrapEmail } from "@/lib/email";
import { money } from "@/lib/format";
import { estNo, loadEstimate } from "@/lib/estimates";
import { estimateFileName, renderEstimatePdf } from "@/lib/estimate-pdf";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

// A new customer's price request: a sample estimate with one of each item, emailed to the customer as a PDF so they have
// something to review. Replies go to the rep.
// Dec 18 2026 (0172): it goes out only once the request is approved (all of it or part of it), with only the approved
// items, at the APPROVED prices. Before, it went out the moment the rep sent the request, at the prices the rep asked for.

export type SampleResult = { ok: true; id: string; estNo: string; sentTo: string | null; problem: string | null } | { ok: false; error: string };

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

type Req = { id: number; company_id: string | null; status: string; created_by: string | null; rep_name: string | null; valid_until: string | null; customer: Record<string, unknown> | null };

/**
 * After a decision on a price request (by a manager, the rules or the score rule): when it's a new customer's request
 * and some or all of it is approved, make the sample estimate at the approved prices and email it to the customer.
 * Returns null when there's nothing to do (an existing customer, still waiting, or all of it declined). Never throws.
 */
export async function sendApprovedSample(db: SupabaseClient, prfId: number): Promise<SampleResult | null> {
  try {
    // The app's own key when it's set: the approver may not be able to read the rep's profile or mark the estimate sent.
    const sdb = serviceReady() ? serviceClient() : db;
    const { data: r } = await sdb.from("price_requests").select("id, company_id, status, created_by, rep_name, valid_until, customer").eq("id", prfId).maybeSingle<Req>();
    if (!r || r.company_id || !["approved", "partly"].includes(r.status)) return null;

    const { data, error } = await sdb.rpc("estimate_from_prf_approved", { p_request: prfId });
    if (error) {
      return { ok: false, error: /estimate_from_prf_approved|schema cache|does not exist/i.test(error.message) ? "Run database update 0172 first." : error.message.replace(/^.*?ERROR:\s*/, "") };
    }
    if (!data) return null; // nothing approved could go on an estimate
    const id = String(data);
    const d = await loadEstimate(sdb, id);
    if (!d) return { ok: false, error: "The sample estimate was made but couldn't be opened." };
    const e = d.est;
    const no = estNo(e.est_no);
    if (e.sent_at) return { ok: true, id, estNo: no, sentTo: e.sent_to, problem: null };

    const c = r.customer ?? {};
    const email = String(c.email ?? "").trim();
    const first = String(c.contact_first ?? "").trim();
    if (!EMAIL_RE.test(email)) return { ok: true, id, estNo: no, sentTo: null, problem: "The customer's email doesn't look right, so it wasn't emailed." };

    const { data: rep } = r.created_by ? await sdb.from("profiles").select("full_name, email").eq("id", r.created_by).maybeSingle<{ full_name: string | null; email: string | null }>() : { data: null };
    const { data: b } = e.branch_id ? await sdb.from("branches").select("name").eq("id", e.branch_id).maybeSingle<{ name: string }>() : { data: null };
    const pdf = await renderEstimatePdf(e, d.items, b?.name ?? null);
    const who = rep?.full_name?.trim() || r.rep_name || e.created_by_name || "AMBIT Polyurethane";
    const hi = first ? `Hi ${first.split(/\s+/)[0]},` : "Hello,";
    const good = r.valid_until ? ` They're good through ${r.valid_until}.` : "";
    const res = await sendEmail({
      to: [email],
      cc: rep?.email ? [rep.email] : undefined,
      replyTo: rep?.email ?? undefined,
      fromName: `${who} at AMBIT`,
      subject: `Your AMBIT estimate ${no} for ${e.company_name}`,
      text: `${hi}\n\nThanks for the chance to quote ${e.company_name}. Your prices are approved. Attached is a sample estimate (${no}) with one of each item at your approved prices: ${money(e.total ?? e.subtotal)} for one of each.${good} It is not an order or an invoice.\n\nReply to this email with any questions.\n\n${who}\nAMBIT Polyurethane`,
      html: wrapEmail(
        "Your estimate",
        `<p style="margin:0 0 12px;font-size:15px;">${esc(hi)}</p>
<p style="margin:0 0 12px;font-size:15px;">Thanks for the chance to quote <b>${esc(e.company_name)}</b>. Your prices are approved. Attached is a sample estimate, <b>${no}</b>, with one of each item at your approved prices.</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 14px;font-size:14px;">
${d.items.map((it) => `<tr><td style="padding:2px 18px 2px 0;">${esc(it.name)}</td><td align="right">${it.unit_price === null ? "Call" : money(it.unit_price)}${it.unit ? ` / ${esc(it.unit)}` : ""}</td></tr>`).join("\n")}
</table>
<p style="margin:0 0 6px;color:#52525b;font-size:13px;">These are the prices approved for you.${esc(good)} This is a sample only, not an order or an invoice.</p>
<p style="margin:0;color:#52525b;font-size:13px;">Reply to this email with any questions.</p>
<p style="margin:16px 0 0;">${esc(who)}<br/>AMBIT Polyurethane</p>`,
      ),
      attachments: [{ filename: estimateFileName(e), content: pdf, contentType: "application/pdf" }],
    });
    if (res.status !== "sent") {
      return { ok: true, id, estNo: no, sentTo: null, problem: res.status === "not_configured" ? "The app's email isn't set up, so it wasn't emailed." : `The email didn't go out (${res.error ?? res.status}).` };
    }
    const { error: me } = await sdb.rpc("estimate_mark_sent", { p_id: id, p_to: email });
    if (me) await sdb.from("estimates").update({ status: "sent", sent_at: new Date().toISOString(), sent_to: email.slice(0, 300), sent_by_name: who, updated_at: new Date().toISOString() }).eq("id", id);
    return { ok: true, id, estNo: no, sentTo: email, problem: null };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "The sample estimate didn't work." };
  }
}
