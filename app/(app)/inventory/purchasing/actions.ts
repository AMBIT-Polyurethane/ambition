"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { kickSync } from "@/lib/inventory/sync";
import { branchStock } from "@/lib/inventory/view";
import { soldByProduct } from "@/lib/inventory/reorder";
import { PO_COLS, SOLD_DAYS, VENDOR_COLS, emailPo, suggestRopLead, type Po, type PoLine, type Vendor } from "@/lib/purchasing";

// Purchasing (0149). Admins make and send purchase orders and keep the vendor list.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BRANCH = /^[a-z]{2,8}$/;
const NEEDS = "Purchasing needs the 0149 database update first. Ask Jeremiah to run it.";
const missing = (m: string) => /po_save|po_send|vendor_save|purchase_orders|vendors|function|schema cache|does not exist/i.test(m);
const emails = (s: string) => [...new Set(s.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter((x) => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)))];

async function buyer() {
  const s = await getSession();
  if (!s?.profile || s.profile.role !== "admin" || s.profile.status !== "active") return null;
  return { ...s, profile: s.profile };
}
function toPo(id: number | string, kind: "msg" | "err", text: string): never {
  revalidatePath("/inventory", "layout");
  redirect(`/inventory/purchasing/${id}?${kind}=${encodeURIComponent(text)}`);
}

export type PoInput = {
  id: number | null;
  vendor_id: string;
  branch_id: string;
  po_no: string;
  expected_on: string;
  note: string;
  internal_note: string;
  reorder_request_id: number | null;
  lines: { product_id: string; qty: number; cost: number | null }[];
};

/** Save the PO as a draft (it isn't sent yet). Returns its id. */
export async function savePo(input: PoInput): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const s = await buyer();
  if (!s) return { ok: false, error: "Only admins make purchase orders." };
  if (!UUID.test(input.vendor_id)) return { ok: false, error: "Pick the vendor." };
  if (!BRANCH.test(input.branch_id)) return { ok: false, error: "Pick the location." };
  const lines = input.lines
    .filter((l) => UUID.test(l.product_id) && Number(l.qty) > 0)
    .map((l) => ({ product_id: l.product_id, qty: Math.round(Number(l.qty) * 100) / 100, cost: l.cost == null || !Number.isFinite(Number(l.cost)) ? null : Math.round(Number(l.cost) * 10000) / 10000 }));
  if (!lines.length) return { ok: false, error: "Tick at least one item and enter how many." };
  const { data, error } = await s.supabase.rpc("po_save", {
    p_id: input.id,
    p_head: {
      vendor_id: input.vendor_id,
      branch_id: input.branch_id,
      po_no: input.po_no.trim(),
      expected_on: /^\d{4}-\d{2}-\d{2}$/.test(input.expected_on) ? input.expected_on : "",
      note: input.note.trim().slice(0, 1000),
      internal_note: input.internal_note.trim().slice(0, 1000),
      reorder_request_id: input.reorder_request_id ?? "",
    },
    p_lines: lines,
  });
  if (error) return { ok: false, error: missing(error.message) ? NEEDS : error.message };
  revalidatePath("/inventory/purchasing");
  return { ok: true, id: Number(data) };
}

async function loadPo(s: NonNullable<Awaited<ReturnType<typeof buyer>>>, id: number) {
  const [{ data: po }, { data: lines }] = await Promise.all([
    s.supabase.from("purchase_orders").select(PO_COLS).eq("id", id).maybeSingle<Po>(),
    s.supabase.from("purchase_order_lines").select("id, product_id, sku, name, unit, qty, cost, sort").eq("po_id", id).order("sort").order("id"),
  ]);
  if (!po) return null;
  const [{ data: vendor }, { data: br }] = await Promise.all([
    po.vendor_id ? s.supabase.from("vendors").select(VENDOR_COLS).eq("id", po.vendor_id).maybeSingle<Vendor>() : Promise.resolve({ data: null }),
    s.supabase.from("branches").select("name, state, address, phone").eq("id", po.branch_id).maybeSingle<{ name: string; state: string | null; address: string | null; phone: string | null }>(),
  ]);
  return {
    po: { ...po, lines: ((lines ?? []) as PoLine[]).map((l) => ({ ...l, qty: Number(l.qty), cost: l.cost == null ? null : Number(l.cost) })) },
    vendor: (vendor ?? null) as Vendor | null,
    branch: br ?? { name: po.branch_id.toUpperCase(), state: null, address: null, phone: null },
  };
}

/** Send: email it to the vendor (or mark it sent when it was phoned or emailed another way). It's then on Receiving. */
export async function sendPo(form: FormData) {
  const s = await buyer();
  const id = Number(form.get("id"));
  if (!s || !Number.isFinite(id)) return;
  const via = String(form.get("via") ?? "") === "email" ? "email" : "manual";
  const to = emails(String(form.get("to") ?? ""));
  const cc = emails(String(form.get("cc") ?? ""));
  if (via === "email" && !to.length) toPo(id, "err", "Type the vendor's email address (or use \"I sent it myself\").");
  const { error } = await s.supabase.rpc("po_send", { p_id: id, p_via: via, p_email: [...to, ...cc].join(", ") });
  if (error) toPo(id, "err", missing(error.message) ? NEEDS : error.message);
  // A vendor with no email on file: keep the one typed here for next time.
  const got = await loadPo(s, id);
  if (via === "email" && got) {
    if (got.vendor && !got.vendor.email && to[0]) {
      await s.supabase.rpc("vendor_save", { p_id: got.vendor.id, p_v: { ...got.vendor, email: to[0], cc_emails: cc.join(", ") || got.vendor.cc_emails } });
    }
    const res = await emailPo(s.supabase, got.po, { to, cc, branch: got.branch, vendor: got.vendor, by: s.profile.full_name || s.profile.email }).catch((e: unknown) => ({
      status: "failed" as const,
      error: e instanceof Error ? e.message : String(e),
    }));
    await s.supabase.rpc("po_email_result", { p_id: id, p_status: res.status, p_error: res.error ?? null });
    revalidatePath("/inventory", "layout");
    if (res.status !== "sent") toPo(id, "err", `The PO is saved as sent and it's on Receiving, but the email didn't go out (${res.error ?? res.status}). Use "Email it again", or send the printed PO yourself.`);
    toPo(id, "msg", `Emailed to ${to.join(", ")}. It's on ${got.branch.name}'s Receiving as expected.`);
  }
  toPo(id, "msg", `Marked sent. It's on ${got?.branch.name ?? "the location"}'s Receiving as expected.`);
}

/** Email a sent PO again (the email failed, or the vendor asked for it again). */
export async function emailPoAgain(form: FormData) {
  const s = await buyer();
  const id = Number(form.get("id"));
  if (!s || !Number.isFinite(id)) return;
  const to = emails(String(form.get("to") ?? ""));
  if (!to.length) toPo(id, "err", "Type the vendor's email address.");
  const got = await loadPo(s, id);
  if (!got || got.po.status !== "sent") toPo(id, "err", "Only a sent PO can be emailed again.");
  const res = await emailPo(s.supabase, got!.po, { to, cc: [], branch: got!.branch, vendor: got!.vendor, by: s.profile.full_name || s.profile.email }).catch((e: unknown) => ({
    status: "failed" as const,
    error: e instanceof Error ? e.message : String(e),
  }));
  await s.supabase.rpc("po_email_result", { p_id: id, p_status: res.status, p_error: res.error ?? null });
  if (res.status !== "sent") toPo(id, "err", `The email didn't go out (${res.error ?? res.status}).`);
  toPo(id, "msg", `Emailed again to ${to.join(", ")}.`);
}

/** Cancel a draft, or a sent PO nothing has come in on yet (its expected delivery comes off Receiving). */
export async function cancelPo(form: FormData) {
  const s = await buyer();
  const id = Number(form.get("id"));
  if (!s || !Number.isFinite(id)) return;
  const { error } = await s.supabase.rpc("po_cancel", { p_id: id });
  if (error) toPo(id, "err", error.message);
  toPo(id, "msg", "Cancelled. Its expected delivery came off Receiving.");
}

/** Add or change a vendor. */
export async function saveVendor(form: FormData) {
  const s = await buyer();
  if (!s) return;
  const id = String(form.get("id") ?? "");
  const v = Object.fromEntries(["name", "contact_name", "email", "cc_emails", "phone", "address", "terms", "account_no", "notes"].map((k) => [k, String(form.get(k) ?? "")]));
  const { error } = await s.supabase.rpc("vendor_save", { p_id: UUID.test(id) ? id : null, p_v: { ...v, active: form.get("inactive") !== "1" } });
  revalidatePath("/inventory/purchasing", "layout");
  const back = String(form.get("back") ?? "") || "/inventory/purchasing/vendors";
  const safe = back.startsWith("/inventory/purchasing") ? back : "/inventory/purchasing/vendors";
  if (error) redirect(`${safe}${safe.includes("?") ? "&" : "?"}err=${encodeURIComponent(missing(error.message) ? NEEDS : error.message)}`);
  redirect(`${safe}${safe.includes("?") ? "&" : "?"}msg=${encodeURIComponent(`${v.name.trim()} saved.`)}`);
}

/**
 * Reorder points for every item: fill in the ones that are blank with the suggestion (what sells during the vendor's
 * lead time plus two weeks; 0 = reorder when it runs out). Reorder points someone already set aren't changed
 * unless "replace" is ticked.
 */
export async function fillReorderPoints(form: FormData) {
  const s = await buyer();
  if (!s) return;
  const pick = String(form.get("branch") ?? "");
  const replace = form.get("replace") === "1";
  const { data: sheets } = await s.supabase.from("inventory_sheets").select("branch_id").eq("enabled", true);
  const live = ((sheets ?? []) as { branch_id: string }[]).map((x) => x.branch_id);
  const branches = pick === "all" ? live : live.filter((b) => b === pick);
  let n = 0;
  for (const b of branches) {
    const [rows, sold] = await Promise.all([branchStock(s.supabase, b), soldByProduct(s.supabase, b, SOLD_DAYS)]);
    const items = rows
      .filter((r) => replace || r.reorder_point === null)
      .map((r) => ({ product: r.product_id, rop: suggestRopLead(sold.get(r.product_id) ?? 0, r.lead_days) }))
      .filter((r) => replace || r.rop >= 0);
    for (let k = 0; k < items.length; k += 400) {
      const { data, error } = await s.supabase.rpc("inventory_set_rop", { p_branch: b, p_items: items.slice(k, k + 400) });
      if (error) redirect(`/inventory/purchasing/reorder-points?err=${encodeURIComponent(error.message)}`);
      n += Number(data ?? 0);
    }
    kickSync(b, "reorder points");
  }
  revalidatePath("/inventory", "layout");
  redirect(`/inventory/purchasing/reorder-points?msg=${encodeURIComponent(`Set ${n} reorder ${n === 1 ? "point" : "points"}.`)}`);
}
