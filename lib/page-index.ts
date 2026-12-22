import { can, canEstimate, seesInventory } from "@/lib/access";
import { canPrice } from "@/lib/prices";
import type { PageLink } from "@/components/page-search";

type Who = Parameters<typeof can>[0];

/**
 * Pages that aren't in the menu but people look for by name (the menu's own pages are added from the menu).
 * Only the ones this person can open. "words" are other ways people say it.
 */
export function extraPages(p: Who & { role: string }): PageLink[] {
  const admin = p.role === "admin";
  const out: (PageLink | false)[] = [
    canEstimate(p) && { href: "/estimates/new", label: "New estimate", group: "Estimates", words: "quote unofficial" },
    (admin || can(p, "credit_check") || can(p, "estimate_freight")) && { href: "/estimates/tax-rates", label: "Sales tax rates", group: "Estimates", words: "tax avalara zip rate import" },
    (can(p, "price_requests") || admin) && { href: "/price-requests/new", label: "New price request", group: "Price requests", words: "prf quote pricing" },
    canPrice(p) && { href: "/prices/base", label: "Base prices", group: "Customer prices", words: "everyday price list sheet matrix spreadsheet" },
    canPrice(p) && { href: "/prices/dashboard", label: "Pricing dashboard", group: "Customer prices", words: "raise prices bulk" },
    canPrice(p) && { href: "/prices/import", label: "Import foam price sheet", group: "Customer prices", words: "hello kitty upload" },
    can(p, "prf_approve") && { href: "/price-requests/rules", label: "Price request rules", group: "Price requests", words: "auto approve floor" },
    { href: "/chat/todos", label: "My to-dos", group: "Chat", words: "todo tasks list" },
    seesInventory(p) && { href: "/inventory/incoming", label: "Receiving", group: "Inventory", words: "receive bol delivery truck inbound" },
    seesInventory(p) && { href: "/inventory/transfers", label: "Transfers", group: "Inventory", words: "move stock" },
    seesInventory(p) && { href: "/inventory/counts", label: "Counts", group: "Inventory", words: "cycle count" },
    (admin || can(p, "order_desk") || can(p, "ordering")) && { href: "/orders/web", label: "ADC web orders", group: "Orders", words: "store online website" },
    can(p, "ordering") && { href: "/order/intake", label: "Saved orders & pasted orders", group: "Orders", words: "drafts paste ai intake" },
    admin && { href: "/admin/status", label: "System status", group: "Admin", words: "health down email claude key" },
    admin && { href: "/commissions/statement?rep=all", label: "Commission statements", group: "Commissions", words: "print checks" },
    admin && { href: "/admin/users", label: "Accounts", group: "Admin", words: "users people sign in access" },
    admin && { href: "/admin/email-alerts", label: "Email alerts", group: "Admin" },
    admin && { href: "/admin/texting", label: "Texting", group: "Admin", words: "sms twilio" },
    admin && { href: "/admin/branches", label: "Branches", group: "Admin", words: "locations" },
    admin && { href: "/admin/holidays", label: "Holidays", group: "Admin", words: "closed days" },
    admin && { href: "/admin/companies", label: "Customers (admin)", group: "Admin", words: "companies sales rep" },
    admin && { href: "/admin/products", label: "Products & pricing", group: "Admin", words: "catalog sku photos" },
    admin && { href: "/admin/sales-goals", label: "Sales goals", group: "Admin", words: "targets" },
    admin && { href: "/admin/promos", label: "Home banner", group: "Admin", words: "promo slides" },
    admin && { href: "/admin/sale", label: "Black Friday sale", group: "Admin", words: "sale prices adc" },
    admin && { href: "/admin/merch", label: "Merch", group: "Admin", words: "shirts hats" },
    admin && { href: "/admin/partners", label: "Distributor stores", group: "Admin", words: "cfs contractors foam supply" },
    admin && { href: "/admin/inventory", label: "Inventory spreadsheet", group: "Admin", words: "sheet sync" },
    admin && { href: "/admin/data-check", label: "Data check", group: "Admin" },
    admin && { href: "/admin/expenses", label: "Expense reports (admin)", group: "Admin", words: "chase statement approvals" },
    admin && { href: "/forms?t=review", label: "Form approvals", group: "Admin", words: "approve travel time off credit apps account setups rma returns forms" },
    admin && { href: "/admin/forms", label: "Jotform archive", group: "Admin", words: "old jotform submissions forms hub" },
    admin && { href: "/admin/ops", label: "AMBIT-OPS workspaces", group: "Admin" },
    admin && { href: "/admin/pro-serv", label: "Pro Serv (prices, billing)", group: "Admin", words: "rescheck manual j energy hvac design" },
    admin && { href: "/admin/assistant", label: "Teach Ask AMBIT", group: "Admin", words: "assistant ai" },
    admin && { href: "/admin/docs", label: "Docs & bulletins", group: "Admin", words: "tsb tds sds" },
    admin && { href: "/admin/academy", label: "Academy courses", group: "Admin", words: "lessons videos" },
    admin && { href: "/admin/links", label: "Home screen links", group: "Admin" },
  ];
  return out.filter(Boolean) as PageLink[];
}
