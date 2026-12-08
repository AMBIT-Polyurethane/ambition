"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Download, MapPin } from "lucide-react";
import { Submit } from "@/components/forms";
import type { Kind, Row, Summary } from "@/lib/qbo-ambit-match";

type Check = { id: number; ran_by_name: string | null; env: string | null; summary: Summary; rows: Row[] };
type Tab = "stock" | "customers" | "invoices";

/** What each kind of difference is called, which tab it's on, and the one line that explains it. */
const KINDS: Record<Kind, { tab: Tab; title: string; note: string }> = {
  qty: { tab: "stock", title: "Stock doesn't match", note: "On hand in A.I. vs. quantity on hand in QuickBooks." },
  price: { tab: "stock", title: "Price doesn't match", note: "A.I.'s location price (or list price) vs. QuickBooks' sales price. Customer-priced products are skipped." },
  ai_only: { tab: "stock", title: "In A.I., not in QuickBooks", note: "A.I. stocks it at this location, but QuickBooks has no item for it there." },
  qb_only: { tab: "stock", title: "In QuickBooks, not stocked in A.I.", note: "QuickBooks has an item for this location, but A.I. doesn't stock it there." },
  qb_unknown: { tab: "stock", title: "QuickBooks items A.I. couldn't match", note: "The name doesn't start with an A.I. SKU, or its location ending isn't set above." },
  cust_missing: { tab: "customers", title: "QuickBooks ID not found", note: "The QuickBooks ID on this A.I. customer isn't in QuickBooks." },
  cust_inactive: { tab: "customers", title: "Inactive in QuickBooks", note: "Active in A.I., marked inactive in QuickBooks." },
  cust_unlinked: { tab: "customers", title: "No QuickBooks link in A.I.", note: "This A.I. customer has no QuickBooks ID. A same-name match is suggested when there's exactly one." },
  cust_balance: { tab: "customers", title: "Balance doesn't match", note: "A.I.'s last A/R import vs. QuickBooks' balance right now." },
  cust_qb_only: { tab: "customers", title: "In QuickBooks, not in A.I.", note: "Active QuickBooks customers no A.I. customer is linked to." },
  inv_missing: { tab: "invoices", title: "Invoice # not found in QuickBooks", note: "The Invoice # typed on the order isn't a QuickBooks invoice number." },
  inv_total: { tab: "invoices", title: "Total doesn't match", note: "The invoiced total typed in A.I. vs. the QuickBooks invoice total." },
  inv_customer: { tab: "invoices", title: "Different customer in QuickBooks", note: "The QuickBooks invoice is under a different customer than the order." },
};
const ORDER: Kind[] = ["qty", "price", "ai_only", "qb_only", "qb_unknown", "cust_balance", "cust_missing", "cust_inactive", "cust_unlinked", "cust_qb_only", "inv_missing", "inv_total", "inv_customer"];
const TABS: { key: Tab; label: string }[] = [
  { key: "stock", label: "Stock & prices" },
  { key: "customers", label: "Customers" },
  { key: "invoices", label: "Invoices" },
];

const n = (v: number | null | undefined, money = false) =>
  v == null ? "—" : money ? v.toLocaleString("en-US", { style: "currency", currency: "USD" }) : v.toLocaleString("en-US", { maximumFractionDigits: 3 });
const isMoney = (k: Kind) => k === "price" || k === "cust_balance" || k === "cust_qb_only" || k === "inv_total";

export function QboReport({ check, branches, ranAt, saveLocations }: {
  check: Check; branches: { id: string; name: string }[]; ranAt: string; saveLocations: (f: FormData) => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>("stock");
  const [loc, setLoc] = useState("");
  const [find, setFind] = useState("");
  const [open, setOpen] = useState<Partial<Record<Kind, boolean>>>({});
  const s = check.summary;
  const place = (b?: string) => (b === "*" ? "All locations" : branches.find((x) => x.id === b)?.name ?? b ?? "");

  const shown = useMemo(() => {
    const f = find.trim().toLowerCase();
    return check.rows.filter((r) => {
      if (KINDS[r.k]?.tab !== tab) return false;
      if (loc && tab === "stock" && r.branch !== loc && r.k !== "qb_unknown") return false;
      if (!f) return true;
      return [r.sku, r.name, r.qb_name, r.invoice_no, r.order_no, r.qb_id].some((x) => x && String(x).toLowerCase().includes(f));
    });
  }, [check.rows, tab, loc, find]);
  const tabCount = (t: Tab) => check.rows.filter((r) => KINDS[r.k]?.tab === t).length;

  const csv = () => {
    const head = ["What", "Location", "SKU", "Name", "A.I.", "QuickBooks", "QuickBooks name", "QuickBooks ID", "Order", "Invoice #"];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [head.map(esc).join(",")].concat(
      shown.map((r) => [KINDS[r.k].title, place(r.branch), r.sku, r.name, r.ai, r.qb, r.qb_name, r.qb_id ?? r.suggest_id, r.order_no, r.invoice_no].map(esc).join(",")),
    );
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `quickbooks-check-${tab}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="col qb-r" style={{ gap: 14 }}>
      <div className="qb-r-meta small muted">
        Last check {ranAt}{check.ran_by_name ? ` by ${check.ran_by_name}` : ""}{check.env === "sandbox" ? " · practice company" : ""} · {n(s.qb_items)} QuickBooks items,{" "}
        {n(s.matched_items)} matched to A.I. · {n(s.customers_checked)} customers · {n(s.orders_checked)} {s.orders_checked === 1 ? "order" : "orders"} with an Invoice #
      </div>

      {s.suffixes.length ? (
        <form action={saveLocations} className="card col qb-r-locs">
          <div className="row" style={{ gap: 8, alignItems: "center" }}>
            <MapPin size={16} />
            <b className="grow">Which location is each QuickBooks ending?</b>
          </div>
          <p className="small muted" style={{ margin: 0 }}>
            QuickBooks keeps one item per product per location (like &ldquo;DC315 OKC&rdquo;). Check each ending below. Ones marked <i>guess</i> were filled in
            from the name; fix any that are wrong, then Save.
          </p>
          <div className="qb-r-grid">
            {s.suffixes.map((x) => (
              <label key={x.suffix} className="qb-r-loc">
                <span><b>{x.suffix}</b> <span className="tiny faint">{x.items} {x.items === 1 ? "item" : "items"}{x.guessed ? " · guess" : ""}</span></span>
                <select name={`sfx_${x.suffix}`} defaultValue={x.branch ?? (x.guessed ? "?" : "-")} className="input sm">
                  <option value="?">Not sure yet</option>
                  {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                  <option value="-">Not a location</option>
                </select>
              </label>
            ))}
          </div>
          <Submit className="btn sm" pendingText="Saving and checking again…">Save and check again</Submit>
        </form>
      ) : null}

      <div className="seg" role="tablist">
        {TABS.map((t) => (
          <button key={t.key} type="button" role="tab" aria-selected={tab === t.key} className={tab === t.key ? "on" : ""} onClick={() => setTab(t.key)}>
            {t.label} · {tabCount(t.key)}
          </button>
        ))}
      </div>

      <div className="qb-r-tools">
        <input className="input" placeholder={tab === "invoices" ? "Find an order, invoice # or customer" : tab === "customers" ? "Find a customer" : "Find a SKU or product"} value={find} onChange={(e) => setFind(e.target.value)} />
        {tab === "stock" ? (
          <select className="input" value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="Location">
            <option value="">Every location</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            <option value="*">All-location items</option>
          </select>
        ) : null}
        <button type="button" className="btn dark sm" onClick={csv} disabled={!shown.length}><Download size={14} /> CSV</button>
      </div>

      {tab === "stock" && (s.not_tracked || s.customer_priced) ? (
        <p className="tiny faint" style={{ margin: 0 }}>
          {s.not_tracked ? `${s.not_tracked} matched QuickBooks items don't track quantity, so their stock isn't compared. ` : ""}
          {s.customer_priced ? `${s.customer_priced} are customer-priced, so their price isn't compared.` : ""}
        </p>
      ) : null}

      {ORDER.filter((k) => KINDS[k].tab === tab).map((k) => {
        const list = shown.filter((r) => r.k === k);
        if (!list.length) return null;
        const max = open[k] ? list.length : 50;
        return (
          <section key={k} className="card col qb-r-sec">
            <div className="row" style={{ alignItems: "baseline", gap: 8 }}>
              <b className="grow">{KINDS[k].title}</b>
              <span className="pill warn">{list.length}</span>
            </div>
            <p className="tiny faint" style={{ margin: 0 }}>{KINDS[k].note}</p>
            <div className="tbl-wrap">
              <table className="tbl">
                <thead><tr>{cols(k).map((c) => <th key={c.h} className={c.num ? "num" : ""}>{c.h}</th>)}</tr></thead>
                <tbody>
                  {list.slice(0, max).map((r, i) => (
                    <tr key={i}>{cols(k).map((c) => <td key={c.h} className={c.num ? "num" : ""}>{c.v(r, place)}</td>)}</tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.length > max ? <button type="button" className="linkbtn small" onClick={() => setOpen((o) => ({ ...o, [k]: true }))}>Show all {list.length}</button> : null}
          </section>
        );
      })}
      {!shown.length ? <p className="small muted center" style={{ margin: 0 }}>{check.rows.some((r) => KINDS[r.k]?.tab === tab) ? "Nothing matches that." : "Everything here matches."}</p> : null}
    </section>
  );
}

type Col = { h: string; num?: boolean; v: (r: Row, place: (b?: string) => string) => React.ReactNode };
const cust = (r: Row) => (r.company_id ? <Link href={`/customers/${r.company_id}`}>{r.name}</Link> : r.name);
const order = (r: Row) => (r.order_id ? <Link href={`/orders/${r.order_id}`}>#{r.order_no}</Link> : r.order_no);
function cols(k: Kind): Col[] {
  const m = isMoney(k);
  switch (k) {
    case "qty":
    case "price":
      return [
        { h: "Location", v: (r, p) => p(r.branch) },
        { h: "SKU", v: (r) => r.sku },
        { h: "Product", v: (r) => r.name },
        { h: "A.I.", num: true, v: (r) => n(r.ai, m) },
        { h: "QuickBooks", num: true, v: (r) => n(r.qb, m) },
        ...(k === "qty" ? [{ h: "Diff", num: true, v: (r: Row) => n((r.ai ?? 0) - (r.qb ?? 0)) }] : []),
      ];
    case "ai_only":
      return [{ h: "Location", v: (r, p) => p(r.branch) }, { h: "SKU", v: (r) => r.sku }, { h: "Product", v: (r) => r.name }, { h: "A.I. on hand", num: true, v: (r) => n(r.ai) }];
    case "qb_only":
      return [{ h: "Location", v: (r, p) => p(r.branch) }, { h: "QuickBooks item", v: (r) => r.qb_name }, { h: "Product", v: (r) => r.name }, { h: "QuickBooks qty", num: true, v: (r) => n(r.qb) }];
    case "qb_unknown":
      return [{ h: "QuickBooks item", v: (r) => r.qb_name }, { h: "Type", v: (r) => r.type }, { h: "Ending", v: (r) => r.suffix ?? "" }, { h: "Qty", num: true, v: (r) => n(r.qb) }];
    case "cust_missing":
      return [{ h: "Customer", v: cust }, { h: "QuickBooks ID", v: (r) => r.qb_id }];
    case "cust_inactive":
      return [{ h: "Customer", v: cust }, { h: "In QuickBooks", v: (r) => r.qb_name }];
    case "cust_unlinked":
      return [{ h: "Customer", v: cust }, { h: "Suggested QuickBooks match", v: (r) => (r.suggest_name ? `${r.suggest_name} (ID ${r.suggest_id})` : "—") }];
    case "cust_balance":
      return [
        { h: "Customer", v: cust },
        { h: "A.I.", num: true, v: (r) => n(r.ai, true) },
        { h: "QuickBooks", num: true, v: (r) => n(r.qb, true) },
        { h: "A.I. as of", v: (r) => (r.as_of ? new Date(r.as_of).toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—") },
      ];
    case "cust_qb_only":
      return [{ h: "QuickBooks customer", v: (r) => r.qb_name }, { h: "ID", v: (r) => r.qb_id }, { h: "Balance", num: true, v: (r) => n(r.qb, true) }];
    case "inv_missing":
      return [{ h: "Order", v: order }, { h: "Customer", v: (r) => r.name }, { h: "Invoice #", v: (r) => r.invoice_no }];
    case "inv_total":
      return [{ h: "Order", v: order }, { h: "Customer", v: (r) => r.name }, { h: "Invoice #", v: (r) => r.invoice_no }, { h: "A.I.", num: true, v: (r) => n(r.ai, true) }, { h: "QuickBooks", num: true, v: (r) => n(r.qb, true) }];
    case "inv_customer":
      return [{ h: "Order", v: order }, { h: "A.I. customer", v: (r) => r.name }, { h: "Invoice #", v: (r) => r.invoice_no }, { h: "QuickBooks customer", v: (r) => r.qb_name }];
  }
}
