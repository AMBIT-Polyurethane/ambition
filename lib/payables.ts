import "server-only";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { sendEmail, wrapEmail } from "@/lib/email";
import { ORDERS_EMAIL, PAYABLES_EMAIL, siteUrl } from "@/lib/env";
import { STAGES } from "@/lib/order-desk";
import { dropShipRow, type DsRow } from "@/lib/drop-ship-report";

// 0176, Al Rearick (CFO): "whenever a drop-ship order is placed thru the A.I. app, notify me immediately by sending
// an email to payables@ambitpu.com", so he can set up a PO in NetSuite before the supplier bills us. It goes once
// per order (payables_notified_at); the Drop ships dashboard can send it again. Never throws: placing or releasing
// an order must go through whether or not the email does.

const usd = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }) + " CT";

/** Where the order is, in words, for the email. */
function statusText(r: DsRow): string {
  if (r.approval === "pending" || r.approval === "changes_requested") return "Waiting for the customer to approve it (they can still change it)";
  if (r.stage && STAGES[r.stage]) return STAGES[r.stage].label;
  return r.status;
}

export type PayablesResult = { status: "sent" | "skipped" | "failed" | "not_configured" | "not_drop_ship"; error?: string; to?: string };

/** Emails payables@ about a drop-ship order. Skips orders already emailed unless force is set. */
export async function notifyPayables(orderId: string, opts: { force?: boolean; by?: string } = {}): Promise<PayablesResult> {
  if (!serviceReady()) return { status: "failed", error: "SUPABASE_SECRET_KEY isn't set in Vercel." };
  try {
    const r = await dropShipRow(orderId);
    if (!r) return { status: "not_drop_ship" };
    if (r.payablesAt && !opts.force) return { status: "skipped" };
    const origin = siteUrl();
    const ord = `ORD-${r.orderNo}`;
    const supplier = r.supplier ?? "Not named on the order yet";
    const anyCost = r.lines.some((l) => l.cost !== null);
    const rows = r.lines
      .map(
        (l) =>
          `<tr><td style="padding:6px 8px;border-bottom:1px solid #eee;font-family:monospace;font-size:12px;">${esc(l.sku)}</td><td style="padding:6px 8px;border-bottom:1px solid #eee;">${esc(l.name)}</td><td align="right" style="padding:6px 8px;border-bottom:1px solid #eee;white-space:nowrap;">${l.qty} ${esc(l.unit)}</td><td align="right" style="padding:6px 8px;border-bottom:1px solid #eee;">${l.price === null ? "on invoice" : usd(l.price)}</td>${anyCost ? `<td align="right" style="padding:6px 8px;border-bottom:1px solid #eee;">${l.cost === null ? "-" : usd(l.cost * l.qty)}</td>` : ""}</tr>`,
      )
      .join("");
    const facts: [string, string][] = [
      ["Order", ord],
      ["Placed", when(r.createdAt)],
      ["Supplier (ships it)", supplier],
      ["Customer", [r.company, r.accountNo].filter(Boolean).join(" · ")],
      ["Ship to", r.shipTo ?? (r.branch ? `${r.branch} (the customer picks up there)` : "-")],
      ["Sold from", r.branch ?? "-"],
      ["Customer PO", r.customerPo ?? "-"],
      ["Placed by", r.placedBy ?? "-"],
      ["Sales rep", r.rep ?? "-"],
      ["Where it is", statusText(r)],
    ];
    if (r.partnerOrders.length) facts.push(["Sent to the supplier", r.partnerOrders.map((p) => `${p.no} (${p.partner})`).join(", ")]);
    if (r.netsuitePo) facts.push(["NetSuite PO #", r.netsuitePo]);
    if (r.notes) facts.push(["Notes on the order", r.notes]);
    const what = r.kind === "whole" ? "The whole order ships straight from the supplier to the customer." : "These gun parts go to Contractors Foam Supply, who ship them to the customer (the rest of the order comes from our location).";
    const inner = `<div style="font-size:20px;font-weight:800;margin-bottom:6px;">Drop ship ${ord}: ${esc(r.company)}</div>
<p style="margin:0 0 14px;font-size:14px;line-height:1.5;">${esc(what)} Please set up the NetSuite PO. The supplier's invoice will show <b>${ord}</b>.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;border-collapse:collapse;margin-bottom:14px;">${facts
      .map(([k, v]) => `<tr><td style="padding:5px 8px 5px 0;color:#52525b;vertical-align:top;white-space:nowrap;">${esc(k)}</td><td style="padding:5px 0;vertical-align:top;"><b>${esc(v).replace(/\n/g, "<br>")}</b></td></tr>`)
      .join("")}</table>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="font-size:13px;border-collapse:collapse;"><tr style="background:#f4f4f2;"><th align="left" style="padding:6px 8px;">SKU</th><th align="left" style="padding:6px 8px;">Item</th><th align="right" style="padding:6px 8px;">Qty</th><th align="right" style="padding:6px 8px;">Our price</th>${anyCost ? `<th align="right" style="padding:6px 8px;">Our cost</th>` : ""}</tr>${rows}</table>
<p style="margin:12px 0 0;font-size:14px;"><b>Our price:</b> ${usd(r.price)}${r.unpriced ? " + items priced on the invoice" : ""}${r.cost !== null ? ` · <b>Our cost:</b> ${usd(r.cost)} + the supplier's shipping` : ""}. Tax and freight are on the invoice.</p>
<p style="margin:18px 0 0;"><a href="${origin}/orders/drop-ships" style="display:inline-block;background:#E33527;color:#ffffff;text-decoration:none;font-weight:700;font-size:14px;padding:12px 18px;border-radius:8px;">Open Drop ships (save the NetSuite PO #)</a>
&nbsp; <a href="${origin}/orders/${r.id}" style="font-size:14px;color:#18181b;">Open ${ord}</a></p>
<p style="margin:14px 0 0;font-size:12px;color:#71717a;">Sent by AMBIT Intelligence when the order was placed${opts.by ? ` (sent again by ${esc(opts.by)})` : ""}.</p>`;
    const text = [
      `Drop ship ${ord}: ${r.company}. ${what}`,
      ...facts.map(([k, v]) => `${k}: ${v.replace(/\n/g, ", ")}`),
      ...r.lines.map((l) => `${l.qty} ${l.unit} ${l.sku} ${l.name}${l.price === null ? "" : ` ${usd(l.price)}`}`),
      `Our price: ${usd(r.price)}${r.cost !== null ? `. Our cost: ${usd(r.cost)}` : ""}.`,
      `Drop ships: ${origin}/orders/drop-ships`,
    ].join("\n");
    const sent = await sendEmail({
      to: [PAYABLES_EMAIL],
      fromName: "AMBIT Intelligence",
      replyTo: ORDERS_EMAIL,
      subject: `Drop ship ${ord}: ${r.company} · from ${supplier} · ${usd(r.price)}${r.unpriced ? "+" : ""}`,
      html: wrapEmail(`Drop ship ${ord}`, inner),
      text,
    });
    await serviceClient()
      .from("orders")
      .update({ payables_notified_at: sent.status === "sent" ? new Date().toISOString() : r.payablesAt, payables_email_status: sent.status.slice(0, 20) })
      .eq("id", orderId);
    return { status: sent.status === "sent" ? "sent" : sent.status === "not_configured" ? "not_configured" : "failed", error: sent.error, to: PAYABLES_EMAIL };
  } catch (e) {
    console.error("payables email", e);
    return { status: "failed", error: (e as Error).message };
  }
}
