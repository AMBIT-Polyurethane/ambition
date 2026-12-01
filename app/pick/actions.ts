"use server";

import { createClient } from "@/lib/supabase/server";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { sendEmail } from "@/lib/email";
import { textStaff } from "@/lib/sms";
import { siteUrl } from "@/lib/env";
import { PICK_WORDS, type PickLang } from "@/lib/parts-link";

export type PickLine = { product_id: string | null; sku: string; name: string; qty: number };

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/**
 * The customer adds the parts they picked to their rep's saved order (the link is the key: no account needed). The
 * rep is emailed (and texted, if they turned text alerts on) to finish the order.
 */
export async function addPicks(token: string, lines: PickLine[], note: string, lang: PickLang): Promise<{ ok: true } | { ok: false; error: string }> {
  const t = PICK_WORDS[lang === "es" ? "es" : "en"];
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(String(token ?? ""))) return { ok: false, error: t.invalid };
  const items = (Array.isArray(lines) ? lines : [])
    .slice(0, 100)
    .map((l) => ({
      product_id: l && typeof l.product_id === "string" && /^[0-9a-f-]{36}$/i.test(l.product_id) ? l.product_id : null,
      sku: String(l?.sku ?? "").slice(0, 40),
      name: String(l?.name ?? "").slice(0, 160),
      qty: Math.max(0, Math.min(999, Math.floor(Number(l?.qty) || 0))),
    }))
    .filter((l) => l.qty > 0 && l.sku);
  if (!items.length) return { ok: false, error: t.empty };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("parts_link_add", { p_token: token, p_items: items, p_note: String(note ?? "").slice(0, 500) || null });
  if (error || !data) {
    const msg = error?.message ?? "";
    if (/closed/i.test(msg)) return { ok: false, error: t.closed };
    if (/isn't valid/i.test(msg)) return { ok: false, error: t.invalid };
    return { ok: false, error: t.failed };
  }
  const r = data as { draft: string; lines: number; rep_id: string | null; company: string | null };

  // Tell the rep. Never stops the customer's add.
  try {
    if (r.rep_id && serviceReady()) {
      const db = serviceClient();
      const { data: rep } = await db.from("profiles").select("email, full_name").eq("id", r.rep_id).maybeSingle<{ email: string | null; full_name: string | null }>();
      const who = r.company ?? "Your customer";
      const url = `${siteUrl()}/order/intake/${r.draft}`;
      const n = items.reduce((s, l) => s + l.qty, 0);
      const list = items.map((l) => `<tr><td style="padding:5px 8px;border-bottom:1px solid #eee;font-family:monospace;font-size:12px;">${esc(l.sku)}</td><td style="padding:5px 8px;border-bottom:1px solid #eee;">${esc(l.name)}${l.product_id ? "" : " <i>(not in the catalog yet)</i>"}</td><td align="right" style="padding:5px 8px;border-bottom:1px solid #eee;">${l.qty}</td></tr>`).join("");
      if (rep?.email) {
        await sendEmail({
          to: [rep.email],
          fromName: "AMBIT Intelligence",
          subject: `${who} picked ${n} gun ${n === 1 ? "part" : "parts"} for their order`,
          html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#18181b;max-width:560px;">
<div style="font-size:19px;font-weight:800;margin-bottom:6px;">${esc(who)} picked their gun parts</div>
<p style="margin:0 0 12px;font-size:14px;line-height:1.5;">They used the gun parts link you sent. The parts are on your saved order now. Check it, then open it in Order to finish.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;border-collapse:collapse;"><tr style="background:#f4f4f2;"><th align="left" style="padding:5px 8px;">Part #</th><th align="left" style="padding:5px 8px;">Part</th><th align="right" style="padding:5px 8px;">Qty</th></tr>${list}</table>
${note.trim() ? `<p style="margin:12px 0 0;font-size:14px;"><b>Their note:</b> ${esc(note.trim().slice(0, 500))}</p>` : ""}
<p style="margin:18px 0 0;"><a href="${url}" style="display:inline-block;background:#E33527;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:8px;">Open the saved order</a></p>
</div>`,
          text: `${who} picked ${n} gun parts on the link you sent:\n${items.map((l) => `${l.sku} ${l.name} x ${l.qty}`).join("\n")}${note.trim() ? `\nTheir note: ${note.trim()}` : ""}\nOpen the saved order: ${url}`,
        });
      }
      await textStaff([r.rep_id], `AMBIT: ${who} picked ${n} gun ${n === 1 ? "part" : "parts"} on your link. Finish the order: ${url}`, "parts_link", r.draft);
    }
  } catch (e) {
    console.error("parts link: rep notice failed", e);
  }
  return { ok: true };
}
