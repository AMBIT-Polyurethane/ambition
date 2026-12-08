import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { branchStock } from "@/lib/inventory/view";
import { soldByProduct } from "@/lib/inventory/reorder";
import { sendEmail, wrapEmail, type SendResult } from "@/lib/email";
import { escapeHtml as h } from "@/lib/format";
import { purchasingContact } from "@/lib/inventory/reorder";

// Purchasing (0149): vendors, purchase orders, and the reorder points that drive them.
// A PO: pick the vendor, then the location. Everything bought from that vendor for that location is listed (the
// vendor set on each item at each location in Stock › item settings), low stock ticked with a suggested quantity.
// Sending it makes the expected delivery on Receiving, so the truck is already filled in when it shows up.

export type Vendor = {
  id: string; name: string; contact_name: string | null; email: string | null; cc_emails: string | null; phone: string | null;
  address: string | null; terms: string | null; account_no: string | null; notes: string | null; active: boolean;
};
export const VENDOR_COLS = "id, name, contact_name, email, cc_emails, phone, address, terms, account_no, notes, active";

export async function vendorsList(db: SupabaseClient): Promise<Vendor[]> {
  const { data } = await db.from("vendors").select(VENDOR_COLS).order("name");
  return (data ?? []) as Vendor[];
}

const key = (s: string | null | undefined) => (s ?? "").trim().toLowerCase();
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Sales days the suggestions look back over. */
export const SOLD_DAYS = 90;
/** Days of cover on top of the vendor's lead time. */
export const SAFETY_DAYS = 14;
/** Lead time when an item has none set. */
export const DEFAULT_LEAD = 14;

/** A reorder point: what sells during the vendor's lead time plus two weeks (0 when nothing sold: reorder when it's out). */
export const suggestRopLead = (sold: number, leadDays: number | null | undefined) =>
  sold > 0 ? Math.max(1, Math.ceil((sold / SOLD_DAYS) * ((leadDays && leadDays > 0 ? leadDays : DEFAULT_LEAD) + SAFETY_DAYS))) : 0;

/** How many to order: back up to Max when it's set, else to twice the reorder point (at least a month of sales). */
export function suggestOrder(r: { have: number; rop: number; max: number | null; sold: number }) {
  const month = Math.ceil((r.sold / SOLD_DAYS) * 30);
  const target = r.max && r.max > 0 ? r.max : Math.max(r.rop * 2, month, 1);
  return Math.max(0, Math.ceil(target - r.have));
}

export type PoItem = {
  product_id: string; sku: string; name: string; unit: string;
  on_hand: number | null; available: number | null; on_order: number;
  reorder_point: number | null; suggested_rop: number; max_qty: number | null; lead_days: number | null; sold: number;
  /** At or under the reorder point (the set one, or the suggested one when none is set), counting what's on order. */
  low: boolean; suggest: number; cost: number | null;
};

/** What's already coming to a location (expected deliveries not received yet), by product. */
export async function onOrder(db: SupabaseClient, branch: string): Promise<Map<string, number>> {
  const out = new Map<string, number>();
  const { data } = await db
    .from("inbound_lines")
    .select("product_id, qty, delivery:inbound_deliveries!inner(branch_id, status)")
    .eq("delivery.branch_id", branch)
    .eq("delivery.status", "expected")
    .range(0, 9999);
  for (const r of (data ?? []) as unknown as { product_id: string; qty: number }[]) out.set(r.product_id, (out.get(r.product_id) ?? 0) + Number(r.qty));
  return out;
}

/** Everything bought from this vendor for this location, with stock, sales and a suggested order. */
export async function vendorItems(db: SupabaseClient, vendor: Vendor, branch: string): Promise<PoItem[]> {
  const [stock, sold, coming, { data: costRows }] = await Promise.all([
    branchStock(db, branch),
    soldByProduct(db, branch, SOLD_DAYS),
    onOrder(db, branch),
    db.from("purchase_costs").select("product_id, cost").eq("vendor_id", vendor.id).range(0, 4999),
  ]);
  const cost = new Map(((costRows ?? []) as { product_id: string; cost: number }[]).map((c) => [c.product_id, Number(c.cost)]));
  return stock
    .filter((r) => key(r.vendor) === key(vendor.name))
    .map((r) => {
      const s = sold.get(r.product_id) ?? 0;
      const sug = suggestRopLead(s, r.lead_days);
      const rop = r.reorder_point ?? sug;
      const on = coming.get(r.product_id) ?? 0;
      const have = (r.net ?? r.on_hand ?? 0) + on;
      const low = have <= rop && !(rop === 0 && s === 0 && have > 0);
      return {
        product_id: r.product_id, sku: r.sku, name: r.name, unit: r.unit,
        on_hand: r.on_hand, available: r.net, on_order: r2(on),
        reorder_point: r.reorder_point, suggested_rop: sug, max_qty: r.max_qty, lead_days: r.lead_days ?? null, sold: r2(s),
        low, suggest: low ? Math.max(1, suggestOrder({ have, rop, max: r.max_qty, sold: s })) : 0,
        cost: cost.get(r.product_id) ?? null,
      };
    })
    .sort((a, b) => Number(b.low) - Number(a.low) || a.sku.localeCompare(b.sku));
}

/** How many items each vendor supplies at each location (for the pickers). */
export async function vendorCounts(db: SupabaseClient): Promise<Map<string, Map<string, number>>> {
  const out = new Map<string, Map<string, number>>();
  for (let from = 0; from < 20000; from += 1000) {
    const { data } = await db.from("inventory").select("branch_id, vendor").not("vendor", "is", null).order("branch_id").order("product_id").range(from, from + 999);
    for (const r of (data ?? []) as { branch_id: string; vendor: string }[]) {
      const k = key(r.vendor);
      if (!k) continue;
      if (!out.has(k)) out.set(k, new Map());
      const m = out.get(k)!;
      m.set(r.branch_id, (m.get(r.branch_id) ?? 0) + 1);
    }
    if ((data ?? []).length < 1000) break;
  }
  return out;
}
export const vendorKey = key;

/** The next PO number: one past the highest number AMBIT has used (on POs here or typed on Receiving). */
export async function nextPoNo(db: SupabaseClient): Promise<string> {
  const [{ data: a }, { data: b }] = await Promise.all([
    db.from("purchase_orders").select("po_no").not("po_no", "is", null).order("created_at", { ascending: false }).limit(500),
    db.from("inbound_deliveries").select("po_no").not("po_no", "is", null).order("created_at", { ascending: false }).limit(500),
  ]);
  let max = 0;
  for (const r of [...((a ?? []) as { po_no: string }[]), ...((b ?? []) as { po_no: string }[])]) {
    const t = (r.po_no ?? "").trim();
    if (/^\d{3,6}$/.test(t)) max = Math.max(max, Number(t));
  }
  return max ? String(max + 1) : "1001";
}

export type PoLine = { id: number; product_id: string; sku: string; name: string | null; unit: string | null; qty: number; cost: number | null; sort: number };
export type Po = {
  id: number; po_no: string | null; vendor_id: string | null; vendor_name: string; branch_id: string; status: "draft" | "sent" | "cancelled";
  expected_on: string | null; note: string | null; internal_note: string | null; created_by_name: string | null; created_at: string;
  sent_at: string | null; sent_by_name: string | null; sent_via: string | null; email_to: string | null; email_status: string | null; email_error: string | null;
  delivery_id: number | null; reorder_request_id: number | null; cancelled_at: string | null; cancelled_by_name: string | null;
};
export const PO_COLS =
  "id, po_no, vendor_id, vendor_name, branch_id, status, expected_on, note, internal_note, created_by_name, created_at, sent_at, sent_by_name, sent_via, email_to, email_status, email_error, delivery_id, reorder_request_id, cancelled_at, cancelled_by_name";

export type PoDelivery = { id: number; status: string; expected_on: string; received_at: string | null; rest_of: number | null; lines: { product_id: string; qty: number; received_qty: number | null; damaged_qty: number | null }[] };

/** Where a sent PO stands: what came in (good), what's still coming, per item. */
export function poProgress(lines: PoLine[], deliveries: PoDelivery[]) {
  const got = new Map<string, number>();
  const coming = new Map<string, number>();
  let waiting = false;
  for (const d of deliveries) {
    if (d.status === "received" || d.status === "submitted") {
      for (const l of d.lines) got.set(l.product_id, (got.get(l.product_id) ?? 0) + Math.max(0, Number(l.received_qty ?? 0) - Number(l.damaged_qty ?? 0)));
      if (d.status === "submitted") waiting = true;
    } else if (d.status === "expected") {
      for (const l of d.lines) coming.set(l.product_id, (coming.get(l.product_id) ?? 0) + Number(l.qty));
    }
  }
  const anyIn = deliveries.some((d) => d.status === "received" || d.status === "submitted");
  const anyOpen = deliveries.some((d) => d.status === "expected");
  const state: "waiting" | "partial" | "received" | "none" = !deliveries.length ? "none" : !anyIn ? "waiting" : anyOpen ? "partial" : "received";
  return { got, coming, state, approving: waiting };
}

export function poStatus(po: Pick<Po, "status">, state: ReturnType<typeof poProgress>["state"]) {
  if (po.status === "draft") return { text: "Draft", tone: "grey" };
  if (po.status === "cancelled") return { text: "Cancelled", tone: "grey" };
  if (state === "received") return { text: "Received", tone: "ok" };
  if (state === "partial") return { text: "Partly received · back order", tone: "warn" };
  return { text: "Sent · on the way", tone: "info" };
}

export const poTotal = (lines: Pick<PoLine, "qty" | "cost">[]) => r2(lines.reduce((t, l) => t + (l.cost ?? 0) * l.qty, 0));
export const money = (n: number | null | undefined) => (n == null ? "" : n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2 }));
const qtyText = (n: number) => String(Math.round(n * 100) / 100);

/** Email the PO to the vendor (copying purchasing). */
export async function emailPo(
  db: SupabaseClient,
  po: Po & { lines: PoLine[] },
  input: { to: string[]; cc: string[]; branch: { name: string; state: string | null; address: string | null; phone: string | null }; vendor: Vendor | null; by: string },
): Promise<SendResult> {
  const buyer = await purchasingContact(db);
  const total = poTotal(po.lines);
  const hasCost = po.lines.some((l) => l.cost != null);
  const subject = `AMBIT Polyurethane PO ${po.po_no} · ${input.branch.name}${input.branch.state ? `, ${input.branch.state}` : ""}`;
  const rows = po.lines
    .map(
      (l) => `<tr>
<td style="padding:8px 10px;border-bottom:1px solid #e4e4e7;"><b>${h(l.sku)}</b><br><span style="color:#52525b;font-size:12px;">${h(l.name ?? "")}</span></td>
<td style="padding:8px 10px;border-bottom:1px solid #e4e4e7;text-align:right;white-space:nowrap;"><b>${h(qtyText(l.qty))}</b> <span style="color:#71717a;font-size:12px;">${h(l.unit ?? "")}</span></td>
${hasCost ? `<td style="padding:8px 10px;border-bottom:1px solid #e4e4e7;text-align:right;white-space:nowrap;">${h(l.cost != null ? money(l.cost) : "")}</td>
<td style="padding:8px 10px;border-bottom:1px solid #e4e4e7;text-align:right;white-space:nowrap;">${h(l.cost != null ? money(l.cost * l.qty) : "")}</td>` : ""}
</tr>`,
    )
    .join("");
  const shipTo = [input.branch.address, input.branch.phone].filter(Boolean).join("<br>");
  const inner = `
<div style="font-size:12px;font-weight:800;letter-spacing:2px;color:#E33527;">PURCHASE ORDER</div>
<div style="font-size:26px;font-weight:800;margin:4px 0 14px;">PO ${h(po.po_no ?? "")}</div>
<table style="width:100%;font-size:14px;border-collapse:collapse;margin-bottom:14px;"><tr>
<td style="vertical-align:top;padding:0 12px 0 0;width:50%;"><div style="color:#71717a;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Vendor</div><b>${h(po.vendor_name)}</b>${input.vendor?.account_no ? `<br><span style="color:#52525b;">Our account # ${h(input.vendor.account_no)}</span>` : ""}</td>
<td style="vertical-align:top;width:50%;"><div style="color:#71717a;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">Ship to</div><b>AMBIT Polyurethane · ${h(input.branch.name)}</b>${shipTo ? `<br>${shipTo}` : ""}</td>
</tr></table>
<p style="font-size:14px;margin:0 0 12px;">${po.expected_on ? `Needed by <b>${h(new Date(`${po.expected_on}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }))}</b>. ` : ""}${input.vendor?.terms ? `Terms: ${h(input.vendor.terms)}.` : ""}</p>
${po.note ? `<p style="font-size:14px;margin:0 0 12px;padding:10px 12px;background:#f4f4f5;border-radius:8px;"><b>Note:</b> ${h(po.note)}</p>` : ""}
<table style="width:100%;font-size:14px;border-collapse:collapse;">
<tr style="color:#71717a;font-size:11px;text-transform:uppercase;letter-spacing:.5px;">
<th style="text-align:left;padding:6px 10px;">Item</th><th style="text-align:right;padding:6px 10px;">Qty</th>${hasCost ? `<th style="text-align:right;padding:6px 10px;">Unit cost</th><th style="text-align:right;padding:6px 10px;">Amount</th>` : ""}
</tr>
${rows}
${hasCost ? `<tr><td colspan="3" style="padding:10px;text-align:right;font-weight:800;">Total</td><td style="padding:10px;text-align:right;font-weight:800;white-space:nowrap;">${h(money(total))}</td></tr>` : ""}
</table>
<p style="font-size:14px;margin:18px 0 0;line-height:1.5;">Please confirm this order and the ship date by replying to this email. Put <b>PO ${h(po.po_no ?? "")}</b> on the BOL and the packing list.</p>
<p style="font-size:14px;margin:12px 0 0;">Thank you,<br>${h(input.by)}<br>AMBIT Polyurethane${buyer.email ? ` · ${h(buyer.email)}` : ""}</p>`;
  const text = [
    `PURCHASE ORDER ${po.po_no}`,
    `Vendor: ${po.vendor_name}`,
    `Ship to: AMBIT Polyurethane · ${input.branch.name}${input.branch.address ? `, ${input.branch.address}` : ""}`,
    po.expected_on ? `Needed by: ${po.expected_on}` : "",
    po.note ? `Note: ${po.note}` : "",
    "",
    ...po.lines.map((l) => `${qtyText(l.qty)} ${l.unit ?? ""} · ${l.sku} · ${l.name ?? ""}${l.cost != null ? ` · ${money(l.cost)}` : ""}`),
    hasCost ? `Total: ${money(total)}` : "",
    "",
    `Please confirm this order and the ship date by replying. Put PO ${po.po_no} on the BOL and the packing list.`,
  ].filter((x) => x !== "").join("\n");
  return sendEmail({ to: input.to, cc: [...input.cc, buyer.email].filter(Boolean), replyTo: buyer.email || undefined, subject, html: wrapEmail(`PO ${po.po_no}`, inner), text });
}
