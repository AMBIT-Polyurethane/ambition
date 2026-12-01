"use server";

import crypto from "node:crypto";
import { revalidatePath } from "next/cache";
import { requirePerm } from "@/lib/session";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { sendEmail } from "@/lib/email";
import { prettyPhone, sendSms, smsReady } from "@/lib/sms";
import { usPhone } from "@/lib/sms-text";
import { siteUrl } from "@/lib/env";
import { pickPath, pickText, type PickLang } from "@/lib/parts-link";

// Gun parts link (0126), the rep's side: save the order being built (blank or with items) and send the customer a
// link to pick their gun parts. The parts come back onto this saved order (Order > Saved orders and AI drafts).

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const newToken = () => crypto.randomBytes(18).toString("base64url");
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

export type SaveForLinkInput = {
  draftId?: string | null;
  items: Record<string, number>;
  companyId: string;
  branchId: string;
  delivery: "pickup" | "jobsite" | "dropship" | null;
  address: string;
  po: string;
  neededBy: string;
  notes: string;
};

/** Saves the order on the Order screen as a saved order with a gun parts link (a new one, or the draft it came from). */
export async function saveOrderForLink(input: SaveForLinkInput): Promise<{ id: string } | { error: string }> {
  const { supabase, profile } = await requirePerm("ordering");
  if (!UUID.test(String(input.companyId ?? ""))) return { error: "Pick the customer first, so the link knows who it's for." };
  const ids = Object.entries(input.items ?? {}).filter(([id, q]) => UUID.test(id) && Number(q) > 0).slice(0, 120);
  const { data: prods } = ids.length ? await supabase.from("products").select("id, sku, name").in("id", ids.map(([id]) => id)) : { data: [] };
  const byId = new Map(((prods ?? []) as { id: string; sku: string; name: string }[]).map((p) => [p.id, p]));
  const items = ids
    .filter(([id]) => byId.has(id))
    .map(([id, q]) => ({ raw: `${byId.get(id)!.sku} ${byId.get(id)!.name}`, product_id: id, qty: Math.min(100000, Number(q)), confidence: "high", note: null }));
  const { data: br } = input.branchId ? await supabase.from("branches").select("id").eq("id", input.branchId).maybeSingle() : { data: null };
  const row = {
    company_id: input.companyId,
    branch_id: br ? input.branchId : null,
    delivery_method: input.delivery === "pickup" || input.delivery === "jobsite" || input.delivery === "dropship" ? input.delivery : null,
    ship_address: input.delivery === "pickup" ? null : String(input.address ?? "").slice(0, 500) || null,
    po_number: String(input.po ?? "").slice(0, 100) || null,
    needed_by: /^\d{4}-\d{2}-\d{2}$/.test(input.neededBy ?? "") ? input.neededBy : null,
    notes: String(input.notes ?? "").slice(0, 2000) || null,
    items,
    status: "draft",
    updated_at: new Date().toISOString(),
  };

  // Started from a saved order or an AI draft: keep using that one (and its link).
  if (input.draftId && UUID.test(input.draftId)) {
    const { data: had } = await supabase.from("order_drafts").select("id, status, parts_token").eq("id", input.draftId).maybeSingle<{ id: string; status: string; parts_token: string | null }>();
    if (had && had.status !== "sent") {
      const { error } = await supabase.from("order_drafts").update({ ...row, parts_token: had.parts_token ?? newToken() }).eq("id", had.id);
      if (error) return { error: error.message.includes("parts_token") ? "Run database update 0126 in Supabase first." : "Couldn't save the order." };
      revalidatePath("/order/intake");
      return { id: had.id };
    }
  }
  const { data, error } = await supabase
    .from("order_drafts")
    .insert({ ...row, created_by: profile.id, created_by_name: profile.full_name || profile.email, source_text: "Saved order", parts_token: newToken() })
    .select("id")
    .single<{ id: string }>();
  if (error || !data) return { error: error?.message.includes("parts_token") ? "Run database update 0126 in Supabase first." : "Couldn't save the order." };
  revalidatePath("/order/intake");
  return { id: data.id };
}

export type SendLinkResult = { ok: true; url: string; sent: string[]; problems: string[] } | { ok: false; error: string };

/**
 * Makes sure the saved order has a link (in the customer's language) and sends it: by email, by text, both, or
 * neither (just to copy). A text needs the customer's OK to get texts (on file, or the rep ticks that they agreed).
 */
export async function sendPartsLink(input: { id: string; lang: PickLang; email?: string; phone?: string; agreed?: boolean }): Promise<SendLinkResult> {
  const { supabase, profile } = await requirePerm("ordering");
  if (!UUID.test(input.id)) return { ok: false, error: "Saved order not found." };
  const lang: PickLang = input.lang === "es" ? "es" : "en";
  const { data: d, error } = await supabase
    .from("order_drafts")
    .select("id, status, parts_token, company_id, company:companies(name)")
    .eq("id", input.id)
    .maybeSingle<{ id: string; status: string; parts_token: string | null; company_id: string | null; company: { name: string } | null }>();
  if (error) return { ok: false, error: /parts_token/.test(error.message) ? "Run database update 0126 in Supabase first." : "Couldn't load the saved order." };
  if (!d) return { ok: false, error: "Saved order not found." };
  if (d.status === "sent") return { ok: false, error: "This order was already placed. Start a new one to send another link." };
  if (!d.company_id) return { ok: false, error: "Pick the customer first (below), then save." };
  const token = d.parts_token ?? newToken();
  const url = `${siteUrl()}${pickPath(token)}`;
  const rep = (profile.full_name || "").trim() || "Your AMBIT rep";

  const email = String(input.email ?? "").trim().slice(0, 200);
  const phone = usPhone(input.phone ?? "");
  if (email && !EMAIL_RE.test(email)) return { ok: false, error: "That email address doesn't look right." };
  if (String(input.phone ?? "").trim() && !phone) return { ok: false, error: "The mobile needs a 10-digit US number." };

  const sent: string[] = [];
  const problems: string[] = [];
  if (email) {
    const es = lang === "es";
    const r = await sendEmail({
      to: [email],
      fromName: "AMBIT Polyurethane",
      replyTo: profile.email ?? undefined,
      subject: es ? "Elija las piezas de su pistola - AMBIT" : "Pick your gun parts - AMBIT",
      html: `<div style="font-family:Arial,Helvetica,sans-serif;color:#18181b;max-width:560px;">
<img src="${siteUrl()}/brand/logo-dark.png" alt="AMBIT Polyurethane" style="height:34px;width:auto;margin-bottom:14px;" />
<div style="font-size:20px;font-weight:800;margin-bottom:8px;">${es ? "Elija las piezas de su pistola" : "Pick your gun parts"}</div>
<p style="margin:0 0 12px;font-size:15px;line-height:1.5;">${esc(es
        ? `${rep} le envió este enlace. Toque su pistola (Carlisle ST1, Graco Fusion FX o Fusion PC), luego cada pieza que necesite, y toque Agregar a mi pedido. ${rep} terminará su pedido y le confirmará los precios.`
        : `${rep} sent you this link. Tap your gun (Carlisle ST1, Graco Fusion FX or Fusion PC), then each part you need, and tap Add to my order. ${rep} will finish your order and confirm prices with you.`)}</p>
<p style="margin:18px 0;"><a href="${url}" style="display:inline-block;background:#E33527;color:#ffffff;text-decoration:none;font-weight:700;font-size:15px;padding:13px 20px;border-radius:8px;">${es ? "Elegir mis piezas" : "Pick my parts"}</a></p>
<p style="margin:0;font-size:13px;color:#52525b;">${es ? "¿Preguntas?" : "Questions?"} ${esc(rep)}${profile.phone ? ` · ${esc(profile.phone)}` : ""} · ${esc(profile.email ?? "")}</p>
</div>`,
      text: `${pickText(lang, rep, url)}\n\n${es ? "¿Preguntas?" : "Questions?"} ${rep}${profile.phone ? ` ${profile.phone}` : ""} ${profile.email ?? ""}`,
    });
    if (r.status === "sent") sent.push(`email ${email}`);
    else problems.push(r.status === "not_configured" ? "Email isn't set up, so it wasn't emailed." : `The email didn't go out (${r.error ?? r.status}).`);
  }
  if (phone) {
    if (!smsReady()) problems.push("Texting isn't set up yet, so it wasn't texted. Copy the link and text it from your phone.");
    else {
      const db = serviceClient();
      const { data: ok } = await db.from("sms_consent").select("phone").eq("phone", `+1${phone}`).maybeSingle();
      const { data: ok2 } = ok ? { data: ok } : await db.from("sms_consent").select("phone").eq("phone", phone).maybeSingle();
      if (!ok2 && !input.agreed) return { ok: false, error: "Tick that the customer agreed to get texts from AMBIT (or leave the mobile blank)." };
      if (!ok2 && serviceReady()) {
        await db.from("sms_consent").upsert({ phone: `+1${phone}`, company_id: d.company_id, name: d.company?.name ?? null, source: "staff", by_id: profile.id, by_name: profile.full_name || profile.email }, { onConflict: "phone", ignoreDuplicates: true });
      }
      const r = await sendSms({ to: phone, body: pickText(lang, rep, url), kind: "parts_link", ref: d.id, userId: profile.id });
      if (r.status === "sent") sent.push(`text ${prettyPhone(phone) ?? phone}`);
      else problems.push(r.error ? `The text didn't go out: ${r.error}.` : "The text didn't go out.");
    }
  }

  await supabase
    .from("order_drafts")
    .update({ parts_token: token, parts_lang: lang, ...(sent.length ? { parts_sent_at: new Date().toISOString(), parts_sent_to: sent.join(" · ") } : {}), updated_at: new Date().toISOString() })
    .eq("id", d.id);
  revalidatePath(`/order/intake/${d.id}`);
  revalidatePath("/order/intake");
  return { ok: true, url, sent, problems };
}
