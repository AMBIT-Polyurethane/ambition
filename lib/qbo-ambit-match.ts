// AMBIT's QuickBooks check (0148): the pure matching, no database or QuickBooks calls (so it can be tested alone).
// Read-only by design: this only compares. Nothing here changes A.I. or QuickBooks.
//
// How QuickBooks names AMBIT's stock: one item per product per location, "<SKU> <LOCATION>" (e.g. "DC315 OKC",
// "DC315 FL02"). An item named just "<SKU>" is one item for every location (compared to the total of all locations).

export type QItem = {
  Id: string; Name: string; Sku?: string; Type?: string; Active?: boolean; TrackQtyOnHand?: boolean;
  QtyOnHand?: number; UnitPrice?: number; PurchaseCost?: number; FullyQualifiedName?: string;
};
export type QCustomer = { Id: string; DisplayName?: string; CompanyName?: string; Active?: boolean; Balance?: number; BalanceWithJobs?: number; ParentRef?: { value: string } };
export type QInvoice = { Id: string; DocNumber?: string; TotalAmt?: number; Balance?: number; CustomerRef?: { value: string; name?: string }; TxnDate?: string };

export type Branch = { id: string; name: string; state: string | null };
export type Product = { id: string; sku: string; name: string; list_price: number | null; customer_priced: boolean | null; active: boolean | null };
export type Stock = { branch_id: string; product_id: string; sku: string | null; on_hand: number | null; sell_price: number | null };
export type Company = { id: string; name: string; qb_id: string | null; ar_balance: number | null; ar_as_of: string | null; active: boolean | null };
export type Order = { id: string; order_no: number | string | null; invoice_no: string | null; invoiced_total: number | null; company_id: string | null; company_name: string | null; status: string | null };

/** What kind of difference a row is. */
export type Kind =
  | "qty" | "price" | "ai_only" | "qb_only" | "qb_unknown"
  | "cust_missing" | "cust_inactive" | "cust_unlinked" | "cust_balance" | "cust_qb_only"
  | "inv_missing" | "inv_total" | "inv_customer";

/** One row of the report. Only the fields that kind uses are filled. */
export type Row = {
  k: Kind;
  branch?: string; sku?: string; name?: string;
  ai?: number | null; qb?: number | null; qb_name?: string; type?: string; suffix?: string | null;
  company_id?: string; qb_id?: string; suggest_id?: string; suggest_name?: string; as_of?: string | null;
  order_id?: string; order_no?: string; invoice_no?: string;
};

export type Suffix = { suffix: string; items: number; branch: string | null; guessed: boolean };
export type Summary = {
  counts: Partial<Record<Kind, number>>;
  qb_items: number; qb_customers: number; qb_invoices_found: number;
  ai_stock_rows: number; matched_items: number; not_tracked: number; customer_priced: number;
  orders_checked: number; customers_checked: number;
  suffixes: Suffix[];
};

const up = (s: string | null | undefined) => (s ?? "").trim().toUpperCase();
const num = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? n : n == null || n === "" ? null : Number.isFinite(Number(n)) ? Number(n) : null);
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
export const norm = (s: string | null | undefined) =>
  (s ?? "").toLowerCase().replace(/&/g, " and ").replace(/\b(llc|inc|co|corp|ltd|company|the)\b/g, " ").replace(/[^a-z0-9]+/g, "");

/** "DC315 OKC" → sku DC315, suffix OKC. "DC315" → sku DC315, no suffix. null when no A.I. SKU is in the name. */
export function splitItem(name: string, sku: string | undefined, skus: Set<string>): { sku: string; suffix: string | null } | null {
  const n = name.trim();
  if (skus.has(up(n))) return { sku: up(n), suffix: null };
  // Try each space or hyphen from the right: the left part must be an A.I. SKU, the right part a short location code.
  for (let i = n.length - 1; i > 0; i--) {
    const ch = n[i];
    if (ch !== " " && ch !== "-" && ch !== "_") continue;
    const left = n.slice(0, i).replace(/[\s\-_]+$/, "");
    const right = n.slice(i + 1).trim();
    if (left && skus.has(up(left)) && /^[A-Za-z0-9]{2,6}$/.test(right)) return { sku: up(left), suffix: up(right) };
  }
  // QuickBooks' own SKU field, with the location left over in the name.
  if (sku && skus.has(up(sku))) {
    const rest = n.toUpperCase().replace(up(sku), "").replace(/^[\s\-_]+|[\s\-_]+$/g, "");
    return { sku: up(sku), suffix: /^[A-Z0-9]{2,6}$/.test(rest) ? rest : null };
  }
  return null;
}

const KNOWN: Record<string, string> = { OKC: "okc", OK: "okc", ARL: "atx", ATX: "atx", DFW: "atx", SMX: "smx", SM: "smx", SAN: "smx", JAX: "jax", MOB: "mob" };
/** A best guess at which location a QuickBooks suffix means (the admin confirms it on the screen). */
export function guessBranch(suffix: string, branches: Branch[]): string | null {
  const s = up(suffix);
  const exact = branches.find((b) => up(b.id) === s);
  if (exact) return exact.id;
  const letters = s.replace(/\d+/g, "");
  if (KNOWN[letters] && branches.some((b) => b.id === KNOWN[letters])) return KNOWN[letters];
  const inState = branches.filter((b) => up(b.state) === letters);
  if (inState.length === 1) return inState[0].id;
  const byName = branches.filter((b) => up(b.name).replace(/[^A-Z]/g, "").startsWith(letters) && letters.length >= 3);
  return byName.length === 1 ? byName[0].id : null;
}

/** Stock and prices: A.I.'s inventory (per location) against QuickBooks' items. */
export function compareStock(input: {
  items: QItem[]; products: Product[]; stock: Stock[]; branches: Branch[];
  /** The admin's answers: suffix → location id ("" = not a location). Missing ones are guessed. */
  suffixMap: Record<string, string>;
}): { rows: Row[]; suffixes: Suffix[]; matched: number; notTracked: number; customerPriced: number } {
  const { items, products, stock, branches, suffixMap } = input;
  const bySku = new Map<string, Product>();
  for (const p of products) if (p.sku?.trim()) bySku.set(up(p.sku), p);
  const byId = new Map(products.map((p) => [p.id, p]));
  const skus = new Set(bySku.keys());
  const rows: Row[] = [];

  // Which QuickBooks item is which SKU at which location.
  const parsed = items.filter((i) => i.Type !== "Category" && i.Type !== "Group").map((i) => ({ i, m: splitItem(i.Name ?? "", i.Sku, skus) }));
  const seen = new Map<string, number>();
  for (const { m } of parsed) if (m?.suffix) seen.set(m.suffix, (seen.get(m.suffix) ?? 0) + 1);
  const suffixes: Suffix[] = [...seen.entries()]
    .sort((a, b) => b[1] - a[1])
    .map(([suffix, count]) => {
      const set = Object.prototype.hasOwnProperty.call(suffixMap, suffix);
      return { suffix, items: count, branch: set ? suffixMap[suffix] || null : guessBranch(suffix, branches), guessed: !set };
    });
  const where = new Map(suffixes.map((s) => [s.suffix, s.branch]));

  const qbAt = new Map<string, QItem>(); // "SKU|branch" (branch "*" = one item for every location)
  for (const { i, m } of parsed) {
    if (!m) {
      rows.push({ k: "qb_unknown", qb_name: i.Name, type: i.Type, qb: i.TrackQtyOnHand ? num(i.QtyOnHand) : null, ai: null, suffix: null });
      continue;
    }
    const b = m.suffix ? where.get(m.suffix) ?? null : "*";
    if (!b) {
      rows.push({ k: "qb_unknown", qb_name: i.Name, type: i.Type, sku: m.sku, qb: i.TrackQtyOnHand ? num(i.QtyOnHand) : null, suffix: m.suffix });
      continue;
    }
    qbAt.set(`${m.sku}|${b}`, i);
  }

  // A.I.'s side, by SKU and location.
  const aiAt = new Map<string, { p: Product; qty: number; price: number | null }>();
  const aiTotal = new Map<string, number>();
  for (const s of stock) {
    const p = byId.get(s.product_id);
    if (!p || !p.sku?.trim()) continue;
    const key = up(p.sku);
    aiAt.set(`${key}|${s.branch_id}`, { p, qty: num(s.on_hand) ?? 0, price: num(s.sell_price) ?? num(p.list_price) });
    aiTotal.set(key, (aiTotal.get(key) ?? 0) + (num(s.on_hand) ?? 0));
  }

  let matched = 0, notTracked = 0, customerPriced = 0;
  const compare = (key: string, branch: string, p: Product, aiQty: number, aiPrice: number | null, qi: QItem) => {
    matched++;
    if (qi.Type === "Inventory" || qi.TrackQtyOnHand) {
      const qbQty = num(qi.QtyOnHand) ?? 0;
      if (Math.abs(aiQty - qbQty) > 0.0005) rows.push({ k: "qty", branch, sku: key, name: p.name, ai: r3(aiQty), qb: r3(qbQty), qb_name: qi.Name });
    } else notTracked++;
    if (p.customer_priced) customerPriced++;
    const qbPrice = num(qi.UnitPrice);
    if (!p.customer_priced && aiPrice && aiPrice > 0 && qbPrice && qbPrice > 0 && Math.abs(aiPrice - qbPrice) >= 0.005)
      rows.push({ k: "price", branch, sku: key, name: p.name, ai: r2(aiPrice), qb: r2(qbPrice), qb_name: qi.Name });
  };

  const oneItem = new Set<string>(); // SKUs QuickBooks keeps as one item for every location
  for (const [k, qi] of qbAt) {
    const [sku, b] = k.split("|");
    if (b !== "*") continue;
    oneItem.add(sku);
    const p = bySku.get(sku)!;
    compare(sku, "*", p, aiTotal.get(sku) ?? 0, num(p.list_price), qi);
  }
  for (const [k, a] of aiAt) {
    const [sku, b] = k.split("|");
    if (oneItem.has(sku)) continue;
    const qi = qbAt.get(k);
    if (qi) compare(sku, b, a.p, a.qty, a.price, qi);
    else if (a.p.active !== false) rows.push({ k: "ai_only", branch: b, sku, name: a.p.name, ai: r3(a.qty) });
  }
  for (const [k, qi] of qbAt) {
    const [sku, b] = k.split("|");
    if (b === "*" || aiAt.has(k)) continue;
    rows.push({ k: "qb_only", branch: b, sku, name: bySku.get(sku)?.name, qb_name: qi.Name, qb: qi.TrackQtyOnHand || qi.Type === "Inventory" ? num(qi.QtyOnHand) : null });
  }
  return { rows, suffixes, matched, notTracked, customerPriced };
}

/** Customers: A.I.'s QuickBooks IDs and balances against QuickBooks' customers. */
export function compareCustomers(companies: Company[], customers: QCustomer[]): Row[] {
  const rows: Row[] = [];
  const byId = new Map(customers.map((c) => [String(c.Id), c]));
  const linked = new Set<string>();
  const byName = new Map<string, QCustomer[]>();
  for (const c of customers) {
    if (c.Active === false || c.ParentRef) continue;
    for (const n of new Set([norm(c.DisplayName), norm(c.CompanyName)])) if (n) byName.set(n, [...(byName.get(n) ?? []), c]);
  }
  for (const co of companies) {
    if (co.active === false) continue;
    const id = co.qb_id?.trim();
    if (!id) {
      const hits = byName.get(norm(co.name)) ?? [];
      rows.push({ k: "cust_unlinked", company_id: co.id, name: co.name, ...(hits.length === 1 ? { suggest_id: String(hits[0].Id), suggest_name: hits[0].DisplayName } : {}) });
      continue;
    }
    linked.add(id);
    const c = byId.get(id);
    if (!c) { rows.push({ k: "cust_missing", company_id: co.id, name: co.name, qb_id: id }); continue; }
    if (c.Active === false) rows.push({ k: "cust_inactive", company_id: co.id, name: co.name, qb_id: id, qb_name: c.DisplayName });
    const ai = num(co.ar_balance), qb = num(c.BalanceWithJobs ?? c.Balance);
    if (ai != null && qb != null && Math.abs(ai - qb) >= 0.01) rows.push({ k: "cust_balance", company_id: co.id, name: co.name, qb_id: id, ai: r2(ai), qb: r2(qb), as_of: co.ar_as_of });
  }
  for (const c of customers) {
    if (c.Active === false || c.ParentRef || linked.has(String(c.Id))) continue;
    rows.push({ k: "cust_qb_only", qb_id: String(c.Id), qb_name: c.DisplayName, qb: num(c.BalanceWithJobs ?? c.Balance) });
  }
  return rows;
}

/** The invoice numbers typed on an order ("12345", or several: "12345, 12346"). */
export const invoiceNos = (s: string | null | undefined) => [...new Set((s ?? "").split(/[,;/&\s]+/).map((x) => x.replace(/^#/, "").trim()).filter(Boolean))];

/** Invoices: each A.I. order's typed Invoice # against QuickBooks (found? same total? same customer?). */
export function compareInvoices(orders: Order[], companies: Company[], invoices: QInvoice[], customers: QCustomer[]): Row[] {
  const rows: Row[] = [];
  const byDoc = new Map<string, QInvoice>();
  for (const i of invoices) if (i.DocNumber) byDoc.set(i.DocNumber.trim(), i);
  const qbOf = new Map(companies.map((c) => [c.id, c.qb_id?.trim() || null]));
  const parent = new Map(customers.map((c) => [String(c.Id), c.ParentRef?.value ? String(c.ParentRef.value) : null]));
  const nameOf = new Map(customers.map((c) => [String(c.Id), c.DisplayName ?? ""]));
  const under = (child: string, top: string) => {
    for (let id: string | null = child, n = 0; id && n < 10; id = parent.get(id) ?? null, n++) if (id === top) return true;
    return false;
  };
  for (const o of orders) {
    if (o.status === "cancelled") continue;
    const nos = invoiceNos(o.invoice_no);
    if (!nos.length) continue;
    const base = { order_id: o.id, order_no: String(o.order_no ?? ""), invoice_no: nos.join(", "), name: o.company_name ?? "" };
    const found = nos.map((n) => byDoc.get(n));
    if (found.some((f) => !f)) { rows.push({ k: "inv_missing", ...base, invoice_no: nos.filter((_, i) => !found[i]).join(", ") }); continue; }
    const total = r2(found.reduce((s, f) => s + (num(f!.TotalAmt) ?? 0), 0));
    const ai = num(o.invoiced_total);
    if (ai != null && Math.abs(ai - total) >= 0.01) rows.push({ k: "inv_total", ...base, ai: r2(ai), qb: total });
    const want = o.company_id ? qbOf.get(o.company_id) : null;
    const got = found[0]!.CustomerRef?.value ? String(found[0]!.CustomerRef!.value) : null;
    if (want && got && !under(got, want)) rows.push({ k: "inv_customer", ...base, qb_id: got, qb_name: found[0]!.CustomerRef?.name || nameOf.get(got) || got });
  }
  return rows;
}

export function countKinds(rows: Row[]): Partial<Record<Kind, number>> {
  const c: Partial<Record<Kind, number>> = {};
  for (const r of rows) c[r.k] = (c[r.k] ?? 0) + 1;
  return c;
}
