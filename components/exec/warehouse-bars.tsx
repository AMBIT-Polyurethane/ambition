"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";

// Executive reports › Sales by Warehouse Location: one bar per warehouse (its sales for the dates picked), with its
// share of all sales and the change from before. Hover a warehouse for the details; click it to see its top
// customers and products. Plain SVG-free bars: one color (one series, so no legend), values written beside them.

export type BarRow = { id: string; name: string; sales: number; orders: number; customers: number; prev: number | null; ly: number | null };

const money0 = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });

/** The change from an earlier amount, as a chip with an arrow (never color alone). */
export function Change({ now, then, label }: { now: number; then: number | null; label?: string }) {
  if (then === null) return <span className="ex-chg na" title={label ? `No A.I. orders for ${label}` : "No A.I. orders that far back"}>No data</span>;
  if (then === 0) return now > 0 ? <span className="ex-chg up"><ArrowUpRight size={12} aria-hidden="true" />New</span> : <span className="ex-chg na"><Minus size={12} aria-hidden="true" />0%</span>;
  const p = ((now - then) / then) * 100;
  const txt = `${p > 0 ? "+" : ""}${Math.abs(p) >= 100 ? Math.round(p) : p.toFixed(1)}%`;
  if (Math.abs(p) < 0.05) return <span className="ex-chg na"><Minus size={12} aria-hidden="true" />0%</span>;
  return p > 0
    ? <span className="ex-chg up" aria-label={`Up ${txt}${label ? ` from ${label}` : ""}`}><ArrowUpRight size={12} aria-hidden="true" />{txt}</span>
    : <span className="ex-chg down" aria-label={`Down ${txt}${label ? ` from ${label}` : ""}`}><ArrowDownRight size={12} aria-hidden="true" />{txt}</span>;
}

export function WarehouseBars({ rows, total, hrefs, picked, prevLabel, lyLabel }: {
  rows: BarRow[];
  total: number;
  /** The link that picks each warehouse (and one for "all"). */
  hrefs: Record<string, string>;
  picked: string | null;
  prevLabel: string | null;
  lyLabel: string | null;
}) {
  const [hover, setHover] = useState<string | null>(null);
  const max = Math.max(1, ...rows.map((r) => r.sales));
  return (
    <ol className="ex-bars" aria-label="Sales by warehouse">
      {rows.map((r) => {
        const share = total > 0 ? (r.sales / total) * 100 : 0;
        const on = picked === r.id;
        return (
          <li key={r.id} className={`ex-bar${on ? " on" : ""}`} onMouseEnter={() => setHover(r.id)} onMouseLeave={() => setHover((h) => (h === r.id ? null : h))}>
            <Link href={on ? hrefs.all : hrefs[r.id]} scroll={false} className="ex-bar-row" aria-current={on ? "true" : undefined}
              aria-label={`${r.name}: ${money0(r.sales)}, ${share.toFixed(1)}% of sales. ${on ? "Showing its top customers and products; click for all warehouses." : "Click for its top customers and products."}`}>
              <span className="ex-bar-name">{r.name}</span>
              <span className="ex-bar-track" aria-hidden="true">
                <i style={{ width: `${r.sales > 0 ? Math.max(0.6, (r.sales / max) * 100) : 0}%` }} />
              </span>
              <span className="ex-bar-val">{money0(r.sales)}</span>
              <span className="ex-bar-share">{share.toFixed(1)}%</span>
              <span className="ex-bar-chg"><Change now={r.sales} then={r.prev} label={prevLabel ?? undefined} /></span>
            </Link>
            {hover === r.id ? (
              <div className="ex-tip" role="tooltip">
                <b>{r.name}</b>
                <span><i>Sales</i>{money0(r.sales)}</span>
                <span><i>Share of all sales</i>{share.toFixed(1)}%</span>
                <span><i>Orders</i>{r.orders.toLocaleString("en-US")}</span>
                <span><i>Average order</i>{r.orders ? money0(r.sales / r.orders) : "—"}</span>
                <span><i>Customers</i>{r.customers.toLocaleString("en-US")}</span>
                <span><i>{prevLabel ? `Before (${prevLabel})` : "Before"}</i>{r.prev === null ? "No A.I. orders yet" : money0(r.prev)}</span>
                <span><i>{lyLabel ? `Last year (${lyLabel})` : "Last year"}</i>{r.ly === null ? "No A.I. orders yet" : money0(r.ly)}</span>
              </div>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
