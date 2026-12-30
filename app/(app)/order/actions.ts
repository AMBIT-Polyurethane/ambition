"use server";

import { revalidatePath } from "next/cache";
import { getSession, isEmployee } from "@/lib/session";
import { approvalsEnabled, creditEmailList, sendApprovalRequest, sendOrderEmail } from "@/lib/order-send";
import { can } from "@/lib/access";
import { sendEmail, wrapEmail } from "@/lib/email";
import { ACCOUNTING_EMAIL } from "@/lib/env";
import { currentOrigin } from "@/lib/origin";
import { escapeHtml as h } from "@/lib/format";
import { ORDER_CUSTOMER_COLUMNS, type OrderCustomer } from "@/lib/customers";
import { kickSync } from "@/lib/inventory/sync";
import { carriedAt } from "@/lib/inventory/carried";
import { serviceClient, serviceReady } from "@/lib/supabase/service";
import { notifyPayables } from "@/lib/payables";

export type NewCustomerInput = {
  name: string;
  contact: string;
  phone: string;
  email: string;
  billAddress: string;
  shipAddress: string; // blank = same as billing
  branchId: string;
};
export type NewCustomerResult = { ok: true; customer: OrderCustomer; message: string; existing?: boolean } | { ok: false; error: string };

const clip = (v: unknown, max = 300) => String(v ?? "").trim().slice(0, max);

/** AMBIT staff add a customer from the order screen. Usable right away; accounting is emailed to set it up in QuickBooks. */
/** Staff picked a customer on the order screen: their address, email and phone (the list itself is kept short). */
export async function customerDetails(id: string): Promise<OrderCustomer | null> {
  const s = await getSession();
  if (!s?.profile || !isEmployee(s.profile) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data } = await s.supabase.from("companies").select(ORDER_CUSTOMER_COLUMNS).eq("id", id).maybeSingle();
  return (data as OrderCustomer | null) ?? null;
}

/** Staff picked a customer on the order screen: who gets credit for their orders (prefills the Sales rep box). */
export async function customerRep(id: string): Promise<{ rep: string | null; house: boolean } | null> {
  const s = await getSession();
  if (!s?.profile || !isEmployee(s.profile) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  const { data, error } = await s.supabase.from("companies").select("sales_rep_id, house_account").eq("id", id).maybeSingle<{ sales_rep_id: string | null; house_account: boolean | null }>();
  if (error) {
    // Update 0060 not run yet: no House Account column.
    const { data: old } = await s.supabase.from("companies").select("sales_rep_id").eq("id", id).maybeSingle<{ sales_rep_id: string | null }>();
    return { rep: old?.sales_rep_id ?? null, house: false };
  }
  return { rep: data?.sales_rep_id ?? null, house: Boolean(data?.house_account) && !data?.sales_rep_id };
}

/** Staff picked a customer: the items they order most (last 90 days; their last year if nothing that recent). */
export type Favorite = { id: string; qty: number; orders: number; last: string };
export async function customerFavorites(id: string): Promise<{ days: number; items: Favorite[] } | null> {
  const s = await getSession();
  if (!s?.profile || !isEmployee(s.profile) || !/^[0-9a-f-]{36}$/i.test(id)) return null;
  for (const days of [90, 365]) {
    const since = new Date(Date.now() - days * 86400_000).toISOString();
    const { data, error } = await s.supabase
      .from("order_items")
      .select("product_id, qty, order:orders!inner(id, company_id, status, created_at)")
      .eq("order.company_id", id)
      .neq("order.status", "cancelled")
      .gte("order.created_at", since)
      .not("product_id", "is", null)
      .range(0, 4999);
    if (error) return null;
    const by = new Map<string, Favorite & { ids: Set<string> }>();
    for (const r of (data ?? []) as unknown as { product_id: string; qty: number; order: { id: string; created_at: string } }[]) {
      const f = by.get(r.product_id) ?? { id: r.product_id, qty: 0, orders: 0, last: "", ids: new Set<string>() };
      f.qty += Number(r.qty);
      f.ids.add(r.order.id);
      if (r.order.created_at > f.last) f.last = r.order.created_at;
      by.set(r.product_id, f);
    }
    const items = [...by.values()]
      .map(({ ids, ...f }) => ({ ...f, orders: ids.size, qty: Math.round(f.qty * 100) / 100 }))
      .sort((a, b) => b.orders - a.orders || b.qty - a.qty)
      .slice(0, 10);
    if (items.length) return { days, items };
  }
  return { days: 90, items: [] };
}

export type CustomerRequestResult = { ok: true; message: string } | { ok: false; error: string };

/** Staff who can't add customers: the details go to the credit team, who vet them and add the customer. */
export async function requestCustomer(input: NewCustomerInput & { note?: string }): Promise<CustomerRequestResult> {
  const s = await getSession();
  if (!s || !s.profile) return { ok: false, error: "Please sign in again." };
  if (!isEmployee(s.profile)) return { ok: false, error: "Only AMBIT staff can request customers." };
  const name = clip(input.name, 120).replace(/\s+/g, " ");
  if (name.length < 2) return { ok: false, error: "Type the customer's company name." };
  const email = clip(input.email, 120);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "That email address doesn't look right." };
  const pattern = name.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data: same } = await s.supabase.from("companies").select("name").ilike("name", pattern).eq("active", true).limit(1);
  if (same && same.length) return { ok: false, error: `${(same[0] as { name: string }).name} is already a customer. Search for them instead.` };

  const team = await creditEmailList(s.supabase);
  const to = team.length ? team.map((p) => p.email) : [ACCOUNTING_EMAIL];
  const who = s.profile.full_name || s.profile.email;
  const origin = await currentOrigin();
  const fields: [string, string][] = [
    ["Company", name],
    ["Contact", clip(input.contact, 120) || "-"],
    ["Phone", clip(input.phone, 40) || "-"],
    ["Email", email || "-"],
    ["Billing address", clip(input.billAddress, 400) || "-"],
    ["Shipping address", clip(input.shipAddress, 400) || "Same as billing"],
    ["Home branch", (input.branchId || "-").toUpperCase()],
    ["Note", clip(input.note ?? "", 500) || "-"],
    ["Requested by", `${who} (${s.profile.email})`],
  ];
  const rows = fields
    .map(([k, v]) => `<tr><td style="padding:6px 12px 6px 0;width:150px;color:#71717a;font-size:13px;vertical-align:top;">${h(k)}</td><td style="padding:6px 0;font-size:14px;white-space:pre-line;">${h(v)}</td></tr>`)
    .join("");
  const sent = await sendEmail({
    to,
    replyTo: s.profile.email,
    subject: `New customer request · ${name} · from ${who}`,
    html: wrapEmail(
      "New customer request",
      `<div style="font-size:12px;font-weight:800;letter-spacing:2px;color:#E33527;">NEW CUSTOMER REQUEST</div>
<div style="font-size:22px;font-weight:800;margin:4px 0 8px;">${h(name)}</div>
<p style="margin:0 0 16px;color:#52525b;font-size:14px;">${h(who)} would like to order for a new customer. Vet them (credit application and credit approval), then add them in the app so ${h(who)} can pick them. Reply to this email to reach ${h(who)}.</p>
<table role="presentation" cellpadding="0" cellspacing="0">${rows}</table>
<p style="margin:20px 0 0;"><a href="${h(origin)}/admin/companies" style="display:inline-block;background:#E33527;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:8px;">Open customers</a></p>`,
    ),
    text: `New customer request from ${who}.\n\n${fields.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\nVet them (credit application and credit approval), then add them in the app.\n${origin}/admin/companies`,
  });
  if (sent.status !== "sent") return { ok: false, error: `The request didn't go out (${sent.error ?? sent.status}). Call or email the credit team instead.` };
  return { ok: true, message: `Sent to the credit team (${team.length ? team.map((p) => p.name).join(", ") : "accounting"}). Once ${name} is approved and added, you'll find them here.` };
}

export async function addCustomer(input: NewCustomerInput): Promise<NewCustomerResult> {
  const s = await getSession();
  if (!s || !s.profile) return { ok: false, error: "Please sign in again." };
  if (!isEmployee(s.profile)) return { ok: false, error: "Only AMBIT staff can add customers." };
  // New customers are vetted first (credit application, credit approval): only admins and people with
  // "Add new customers" create them. Everyone else sends a request (requestCustomer).
  if (!can(s.profile, "add_customers")) {
    return { ok: false, error: "New customers are added by the credit team after a credit application. Use Request a new customer." };
  }

  const name = clip(input.name, 120).replace(/\s+/g, " ");
  if (name.length < 2) return { ok: false, error: "Type the customer's company name." };
  const email = clip(input.email, 120);
  if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, error: "That email address doesn't look right." };
  const bill = clip(input.billAddress, 400);
  const ship = clip(input.shipAddress, 400) || bill;

  // Already in the list (same name, any capitalization)? Use that one instead of making a duplicate.
  const pattern = name.replace(/[\\%_]/g, (c) => `\\${c}`);
  const { data: same } = await s.supabase.from("companies").select(ORDER_CUSTOMER_COLUMNS).ilike("name", pattern).eq("active", true).limit(1);
  if (same && same.length) {
    return { ok: true, existing: true, customer: same[0] as OrderCustomer, message: `${same[0].name} is already in the list, so it's selected.` };
  }

  const { data: branch } = input.branchId
    ? await s.supabase.from("branches").select("id").eq("id", input.branchId).maybeSingle()
    : { data: null };
  const { data: created, error } = await s.supabase
    .from("companies")
    .insert({
      name,
      contact_name: clip(input.contact, 120) || null,
      phone: clip(input.phone, 40) || null,
      email: email || null,
      bill_address: bill || null,
      ship_address: ship || null,
      default_branch_id: branch?.id ?? null,
      source: "app",
      needs_qb_setup: true,
      created_by: s.user.id,
    })
    .select(ORDER_CUSTOMER_COLUMNS)
    .single();
  if (error || !created) return { ok: false, error: error?.message ?? "Couldn't save the customer. Please try again." };

  const origin = await currentOrigin();
  const who = s.profile.full_name || s.profile.email;
  const rows = [
    ["Company", name],
    ["Contact", created.contact_name ?? "-"],
    ["Phone", created.phone ?? "-"],
    ["Email", created.email ?? "-"],
    ["Billing address", created.bill_address ?? "-"],
    ["Shipping address", created.ship_address ?? "-"],
    ["Home branch", created.default_branch_id?.toUpperCase() ?? "-"],
    ["Added by", `${who} (${s.profile.email})`],
  ]
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px 6px 0;width:150px;color:#71717a;font-size:13px;vertical-align:top;">${h(k)}</td><td style="padding:6px 0;font-size:14px;white-space:pre-line;">${h(v)}</td></tr>`,
    )
    .join("");
  const sent = await sendEmail({
    to: [ACCOUNTING_EMAIL],
    replyTo: s.profile.email,
    subject: `New customer to set up in QuickBooks · ${name}`,
    html: wrapEmail(
      "New customer",
      `<div style="font-size:22px;font-weight:800;margin-bottom:6px;">New customer added in AMBIT Intelligence</div>
<p style="margin:0 0 16px;color:#52525b;font-size:14px;">${h(who)} added this customer while placing an order. Please set them up in QuickBooks, then add the QuickBooks account number in the app.</p>
<table role="presentation" cellpadding="0" cellspacing="0">${rows}</table>
<p style="margin:20px 0 0;"><a href="${h(origin)}/admin/companies?needs=1" style="display:inline-block;background:#E33527;color:#fff;text-decoration:none;font-weight:700;font-size:14px;padding:11px 18px;border-radius:8px;">Open new customers</a></p>`,
    ),
    text: `New customer added in AMBIT Intelligence by ${who}. Please set them up in QuickBooks.\n\n${[
      ["Company", name],
      ["Contact", created.contact_name ?? "-"],
      ["Phone", created.phone ?? "-"],
      ["Email", created.email ?? "-"],
      ["Billing address", created.bill_address ?? "-"],
      ["Shipping address", created.ship_address ?? "-"],
    ]
      .map(([k, v]) => `${k}: ${v}`)
      .join("\n")}\n\n${origin}/admin/companies?needs=1`,
  });

  revalidatePath("/admin/companies");
  return {
    ok: true,
    customer: created as OrderCustomer,
    message:
      sent.status === "sent"
        ? `${name} saved and selected. Accounting has been emailed to set them up in QuickBooks.`
        : `${name} saved and selected. It's flagged for accounting under Admin, Customers.`,
  };
}

export type PlaceOrderInput = {
  items: Record<string, number>;
  delivery: "pickup" | "jobsite" | "dropship";
  branchId: string;
  address: string;
  po: string;
  neededBy: string;
  notes: string;
  companyId: string; // employees only; "__other" = not in list
  customerName: string;
  approvalEmail?: string; // employees only: where the customer's approval link goes
  skipApproval?: boolean; // employees only: approved without the customer's email approval
  draftId?: string; // an AI order intake draft this order came from
  /** Employees only: who gets credit for the order: a staff member's id, or "house" (House Account). Required. */
  salesRep?: string;
  /** Employees only: also make that the customer's sales rep (or House Account) for future orders. */
  repToCustomer?: boolean;
  /** Employees only (custom foam order): the exact lots picked, drums per lot. The rest is picked by the app. */
  lots?: { product_id: string; lot_id: number; qty: number }[];
  /** 0118, employees only: the customer mobile for this order's texts, and that they agreed to texts. */
  smsPhone?: string;
  smsAgreed?: boolean;
  /** Employees only: Submit Drop Ship Order. Every item must be drop shipped (gun parts from CFS); branchId is the
   *  location selling it, and delivery is "dropship" (CFS ships to the customer) or "pickup" (to that location). */
  dropShip?: boolean;
  /** Admins only (0175): custom prices typed on the order screen, product id -> price per the item's unit. */
  prices?: Record<string, number>;
  /** Staff, delivery "Drop ship" on a regular order (0176): the supplier that ships it ("AFCAT"). Required. */
  dropShipVendor?: string;
};

/** sent = went to orders@ (or saved, if email is off); approval = emailed to the customer to approve first. */
export type PlaceOrderResult =
  | { ok: true; id: string; mode: "sent" | "approval"; warning?: string; repError?: string }
  | { ok: false; error: string };

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
  const s = await getSession();
  if (!s || !s.profile) return { ok: false, error: "Please sign in again." };
  const emp = isEmployee(s.profile);

  const items = Object.entries(input.items ?? {})
    .filter(([id, q]) => UUID.test(id) && Number(q) > 0)
    .map(([product_id, qty]) => ({ product_id, qty: Math.min(Number(qty), 100000) }));
  if (items.length === 0) return { ok: false, error: "Your order is empty." };

  if (emp && !input.companyId) return { ok: false, error: "Choose who this order is for." };
  if (emp && input.companyId === "__other" && !input.customerName.trim()) {
    return { ok: false, error: "Type the customer's name." };
  }
  // Staff: every order names who gets the sales credit (a sales rep, anyone on staff, or House Account).
  const repRaw = String(input.salesRep ?? "").trim();
  const house = repRaw === "house";
  const repId = UUID.test(repRaw) ? repRaw : null;
  if (emp && !house && !repId) return { ok: false, error: "Pick the sales rep for this order (or House Account if no sales rep gets credit)." };
  if (emp && repId) {
    const { data: p } = await s.supabase.from("profiles").select("role, status").eq("id", repId).maybeSingle<{ role: string; status: string }>();
    if (!p || (p.role !== "employee" && p.role !== "admin") || p.status !== "active") return { ok: false, error: "Pick a sales rep who is on AMBIT staff." };
  }
  if (emp && input.delivery !== "dropship" && !input.branchId) {
    return { ok: false, error: "Pick the AMBIT location this order is picked up or shipped from." };
  }
  // Submit Drop Ship Order: the location selling it, and only drop-shipped items (in stock or not).
  const dropShip = emp && Boolean(input.dropShip);
  if (input.dropShip && !emp) return { ok: false, error: "Only AMBIT staff can submit drop ship orders." };
  if (dropShip) {
    if (input.delivery !== "dropship" && input.delivery !== "pickup") return { ok: false, error: "Pick where CFS ships it." };
    if (!input.branchId) return { ok: false, error: "Pick the AMBIT location that's selling this drop ship order." };
    const { data: br } = await s.supabase.from("branches").select("id").eq("id", input.branchId).maybeSingle();
    if (!br) return { ok: false, error: "Pick the AMBIT location that's selling this drop ship order." };
    const { data: prods } = await s.supabase.from("products").select("id, name, drop_ship_partner").in("id", items.map((i) => i.product_id));
    const ds = new Map(((prods ?? []) as { id: string; name: string; drop_ship_partner: string | null }[]).map((p) => [p.id, p]));
    const off = items.map((i) => ds.get(i.product_id)).filter((p) => !p?.drop_ship_partner);
    if (off.length) {
      const list = off.map((p) => p?.name ?? "an item no longer in the catalog").join(" · ");
      return { ok: false, error: `Only drop-ship items can go on a drop ship order. Take ${off.length > 1 ? "these" : "this"} off: ${list}.` };
    }
  }
  // A location only sells what's on its own inventory spreadsheet.
  if (input.delivery !== "dropship" && input.branchId) {
    const here = await carriedAt(s.supabase, input.branchId);
    const off = here ? items.filter((i) => !here.has(i.product_id)).map((i) => i.product_id) : [];
    if (off.length) {
      const [{ data: names }, { data: br }] = await Promise.all([
        s.supabase.from("products").select("name").in("id", off),
        s.supabase.from("branches").select("name").eq("id", input.branchId).maybeSingle(),
      ]);
      const list = ((names ?? []) as { name: string }[]).map((p) => p.name).join(" · ") || `${off.length} item${off.length > 1 ? "s" : ""}`;
      return { ok: false, error: `Not on the ${(br as { name: string } | null)?.name ?? "location's"} list: ${list}. Take ${off.length > 1 ? "them" : "it"} off the order or pick a location that carries ${off.length > 1 ? "them" : "it"}.` };
    }
  }
  // 0176: a regular drop ship names the supplier, so payables knows who will bill us.
  const dropShipVendor = emp && input.delivery === "dropship" && !dropShip ? String(input.dropShipVendor ?? "").replace(/\s+/g, " ").trim().slice(0, 80) : "";
  if (emp && input.delivery === "dropship" && !dropShip && !dropShipVendor) return { ok: false, error: "Type the supplier that ships this drop ship (like AFCAT)." };
  // 0175: custom prices, admins only, and only for items on this order.
  const customPrices = Object.entries(input.prices ?? {})
    .filter(([pid]) => items.some((i) => i.product_id === pid))
    .map(([product_id, price]) => ({ product_id, price: Number(price) }));
  if (customPrices.length && s.profile.role !== "admin") return { ok: false, error: "Only an admin can put a custom price on an order." };
  const badPrice = customPrices.find((c) => !Number.isFinite(c.price) || c.price < 0 || c.price > 1000000);
  if (badPrice) return { ok: false, error: "A custom price isn't right. Type it like 45.68." };
  const neededBy = /^\d{4}-\d{2}-\d{2}$/.test(input.neededBy) ? input.neededBy : null;
  const skip = emp && Boolean(input.skipApproval);
  const needsApproval = emp && approvalsEnabled() && !skip;
  const approvalEmail = String(input.approvalEmail ?? "").trim().slice(0, 200);
  if (needsApproval && !EMAIL_RE.test(approvalEmail)) {
    return { ok: false, error: "Enter the customer's email so they can approve the order." };
  }
  // 0118: a mobile for texts needs 10 digits and the customer's OK.
  const smsTyped = emp ? String(input.smsPhone ?? "").trim() : "";
  if (smsTyped && String(smsTyped).replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "").length !== 10) return { ok: false, error: "The mobile for texts needs a 10-digit US number." };
  if (smsTyped && !input.smsAgreed) return { ok: false, error: "Tick that the customer agreed to texts (or leave the mobile blank)." };

  // Staff picked exact lots (custom foam order): only for items on this order, from an AMBIT location.
  const lots = emp && input.delivery !== "dropship"
    ? (Array.isArray(input.lots) ? input.lots : [])
        .filter((l) => l && UUID.test(String(l.product_id)) && Number.isInteger(Number(l.lot_id)) && Number(l.qty) > 0 && items.some((i) => i.product_id === l.product_id))
        .slice(0, 200)
        .map((l) => ({ product_id: String(l.product_id), lot_id: Number(l.lot_id), qty: Math.min(Number(l.qty), 100000) }))
    : [];

  const args: Record<string, unknown> = {
    p_items: items,
    p_delivery_method: input.delivery,
    // Deliveries to the contractor ship from a branch too. Staff drop ships keep the location that sold them (0125).
    p_branch_id: input.delivery !== "dropship" || emp ? input.branchId || null : null,
    p_ship_address: input.delivery === "pickup" ? null : input.address,
    p_po_number: input.po || null,
    p_needed_by: neededBy,
    p_notes: input.notes || null,
    p_company_id: emp && UUID.test(input.companyId) ? input.companyId : null,
    p_customer_name: emp && input.companyId === "__other" ? input.customerName : null,
    ...(lots.length ? { p_lots: lots } : {}),
    // 0156: Submit Drop Ship Order: every line goes to CFS, even what the location has in stock.
    ...(dropShip ? { p_drop_ship: true } : {}),
  };
  let { data: id, error } = await s.supabase.rpc("place_order", args);
  // Before update 0156 runs, place_order has no p_drop_ship (and drop-ship parts never come from stock anyway).
  if (error && dropShip && /p_drop_ship|place_order/i.test(error.message)) {
    const { p_drop_ship: _skip, ...rest } = args;
    void _skip;
    ({ data: id, error } = await s.supabase.rpc("place_order", rest));
  }
  if (error || !id) return { ok: false, error: error?.message ?? "Something went wrong. Please try again." };

  const orderId = id as string;
  // 0175: the admin's custom prices go on before anyone is emailed the order (customer approval or the order desk).
  let priceWarning: string | undefined;
  if (customPrices.length) {
    const { error: pe } = await s.supabase.rpc("order_custom_prices", {
      p_order: orderId,
      p_prices: customPrices.map((c) => ({ product_id: c.product_id, price: Math.round(c.price * 10000) / 10000 })),
    });
    if (pe) {
      priceWarning = /order_custom_prices|function|schema cache/i.test(pe.message)
        ? "The order went in, but the custom price didn't save (the 0175 database update isn't in yet). The order desk can type it in Sales Order # & prices."
        : `The order went in, but the custom price didn't save (${pe.message}). The order desk can type it in Sales Order # & prices.`;
    }
  }
  let repWarning: string | undefined;
  if (emp) repWarning = await saveOrderRep(orderId, UUID.test(input.companyId) ? input.companyId : null, repId, house, Boolean(input.repToCustomer));
  // Shown at the top of the order page, like a sales rep that didn't save.
  if (priceWarning) repWarning = repWarning ? `${repWarning} ${priceWarning}` : priceWarning;
  // 0176: the supplier on a regular drop ship, then payables is emailed about any drop ship right away.
  if (dropShipVendor && serviceReady()) {
    const { error: ve } = await serviceClient().from("orders").update({ drop_ship_vendor: dropShipVendor }).eq("id", orderId);
    if (ve) console.error("drop ship vendor", ve.message);
  }
  // Only orders that can be drop ships are checked: delivery "Drop ship", Submit Drop Ship Order, or CFS gun parts on it.
  let maybeDs = input.delivery === "dropship" || dropShip;
  if (!maybeDs) {
    const { data: dsp } = await s.supabase.from("products").select("id").in("id", items.map((i) => i.product_id)).not("drop_ship_partner", "is", null).limit(1);
    maybeDs = Boolean(dsp?.length);
  }
  const pay = maybeDs ? await notifyPayables(orderId) : { status: "not_drop_ship" as const, error: undefined };
  if (pay.status === "failed" || pay.status === "not_configured") {
    const w = `Payables wasn't emailed about this drop ship (${pay.error ?? pay.status}). Use Email payables on the Drop ships page.`;
    repWarning = repWarning ? `${repWarning} ${w}` : w;
  }
  if (emp && input.draftId && UUID.test(input.draftId)) {
    await s.supabase.from("order_drafts").update({ status: "sent", order_id: orderId, updated_at: new Date().toISOString() }).eq("id", input.draftId);
  }
  revalidatePath("/");
  revalidatePath("/orders");
  // Branches with a live inventory sheet: the order's lines go onto PENDING ORDERS right away.
  if (input.delivery !== "dropship" && !dropShip) kickSync(input.branchId, "order placed");

  // 0118: who gets this order's texts. Staff: the mobile typed, else the customer's number on file that agreed to
  // texts. Contractors: their own number, if they turned texts on in Profile.
  try {
    let phone = smsTyped, agreed = Boolean(input.smsAgreed);
    if (emp && !phone && UUID.test(input.companyId)) {
      const { data: c } = await s.supabase.from("sms_consent").select("phone").eq("company_id", input.companyId).order("consented_at", { ascending: false }).limit(1).maybeSingle<{ phone: string }>();
      if (c?.phone) { phone = c.phone; agreed = true; }
    }
    if (!emp) {
      const { data: me } = await s.supabase.from("profiles").select("sms_phone, sms_on").eq("id", s.profile.id).maybeSingle<{ sms_phone: string | null; sms_on: boolean }>();
      if (me?.sms_on && me.sms_phone) { phone = me.sms_phone; agreed = true; }
    }
    if (phone) await s.supabase.rpc("order_set_sms", { p_order: orderId, p_phone: phone, p_agreed: agreed });
  } catch {
    // texts are extra; the order is placed
  }

  if (needsApproval) {
    const sent = await sendApprovalRequest(s.supabase, orderId, approvalEmail);
    if (sent.setupMissing) {
      // The database update for approvals hasn't been run yet: fall back to the old way.
      await sendOrderEmail(s.supabase, orderId);
      return { ok: true, id: orderId, mode: "sent", repError: repWarning };
    }
    return {
      ok: true,
      id: orderId,
      mode: "approval",
      warning: sent.status === "sent" ? undefined : `The approval email didn't go out (${sent.error ?? sent.status}). Use Resend on the order page.`,
      repError: repWarning,
    };
  }

  if (skip) await s.supabase.rpc("order_approve_without_customer", { p_order: orderId, p_note: null });
  await sendOrderEmail(s.supabase, orderId);
  return { ok: true, id: orderId, mode: "sent", repError: repWarning };
}

/**
 * The sales rep picked on the order screen goes onto the order (staff can't write orders directly, so this runs
 * on the server after the checks above). "Also for future orders" puts it on the customer too, which also credits
 * that rep with the customer's earlier orders that had nobody. Gives back a warning if something didn't save.
 */
async function saveOrderRep(orderId: string, companyId: string | null, rep: string | null, house: boolean, toCustomer: boolean): Promise<string | undefined> {
  if (!serviceReady()) return "The sales rep wasn't saved on the order (SUPABASE_SECRET_KEY isn't set in Vercel). Set it with the Sales rep box on the order page.";
  const db = serviceClient();
  let { error } = await db.from("orders").update({ sales_rep_id: rep, house_account: house }).eq("id", orderId);
  if (error && /house_account/.test(error.message)) {
    // Update 0060 not run yet: save the rep without the House Account mark.
    ({ error } = await db.from("orders").update({ sales_rep_id: rep }).eq("id", orderId));
  }
  if (error) return `The sales rep wasn't saved on the order (${error.message}). Set it with the Sales rep box on the order page.`;
  if (toCustomer && companyId) {
    let { error: e2 } = await db.from("companies").update({ sales_rep_id: rep, house_account: house }).eq("id", companyId);
    if (e2 && /house_account/.test(e2.message)) ({ error: e2 } = await db.from("companies").update({ sales_rep_id: rep }).eq("id", companyId));
    if (e2) return `The sales rep is on the order, but wasn't saved on the customer (${e2.message}).`;
  }
  return undefined;
}
