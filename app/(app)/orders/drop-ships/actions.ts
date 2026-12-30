"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { can } from "@/lib/access";
import { notifyPayables } from "@/lib/payables";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Back to the Drop ships page with the same filters, and a message. */
function back(form: FormData, kind: "msg" | "err", text: string): never {
  const ret = String(form.get("ret") ?? "");
  const keep = /^[a-z0-9=&%+._-]*$/i.test(ret) ? ret.split("&").filter((p) => p && !/^(msg|err)=/.test(p)).join("&") : "";
  revalidatePath("/orders/drop-ships");
  redirect(`/orders/drop-ships?${keep ? `${keep}&` : ""}${kind}=${encodeURIComponent(text)}`);
}

/** Accounting or an admin: save (or clear) the NetSuite PO # for a drop-ship order. */
export async function saveNetsuitePo(form: FormData) {
  const s = await getSession();
  if (!s?.profile) return;
  const id = String(form.get("id") ?? "");
  const no = String(form.get("no") ?? "");
  if (!UUID.test(id)) back(form, "err", "That order wasn't found. Reload the page and try again.");
  if (!(s.profile.role === "admin" || can(s.profile, "credit_check"))) back(form, "err", "Only accounting or an admin can save the NetSuite PO #.");
  const po = String(form.get("po") ?? "").trim().slice(0, 40);
  const { error } = await s.supabase.rpc("order_set_netsuite_po", { p_order: id, p_po: po });
  if (error) back(form, "err", /order_set_netsuite_po|function|schema cache/i.test(error.message) ? "Saving the NetSuite PO # needs the 0176 database update first." : error.message);
  revalidatePath(`/orders/${id}`);
  back(form, "msg", po ? `NetSuite PO # ${po} saved on ORD-${no}.` : `NetSuite PO # cleared on ORD-${no}.`);
}

/** Send (or resend) the payables email for a drop-ship order. */
export async function emailPayables(form: FormData) {
  const s = await getSession();
  if (!s?.profile) return;
  const id = String(form.get("id") ?? "");
  const no = String(form.get("no") ?? "");
  if (!UUID.test(id)) back(form, "err", "That order wasn't found. Reload the page and try again.");
  if (!(s.profile.role === "admin" || can(s.profile, "credit_check") || can(s.profile, "order_desk"))) back(form, "err", "Only accounting, the order desk or an admin can email payables.");
  const r = await notifyPayables(id, { force: true, by: s.profile.full_name || s.profile.email });
  if (r.status === "sent") back(form, "msg", `ORD-${no} emailed to ${r.to ?? "payables"}.`);
  if (r.status === "not_drop_ship") back(form, "err", `ORD-${no} isn't a drop ship anymore, so payables wasn't emailed.`);
  back(form, "err", r.status === "not_configured" ? "Email isn't set up on the server, so payables wasn't emailed." : `Payables wasn't emailed: ${r.error ?? r.status}.`);
}
