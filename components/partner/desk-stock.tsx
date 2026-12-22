"use client";

import { useMemo, useState } from "react";
import { Search, Warehouse } from "lucide-react";

export type StockBranch = { id: string; name: string; updated: string | null };
export type StockItem = { id: string; sku: string; name: string; unit: string | null; at: Record<string, { onHand: number; held: number }> };

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "America/Chicago" }) : "-");
const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/** AMBIT's stock of the store's drop-ship items (gun parts) at each AMBIT location. Available = on hand minus what open orders hold for pickup. */
export function DeskStock({ store, branches, items }: { store: string; branches: StockBranch[]; items: StockItem[] }) {
  const [q, setQ] = useState("");
  const [loc, setLoc] = useState("all");
  const [outOnly, setOutOnly] = useState(false);
  const avail = (i: StockItem, b: string) => {
    const s = i.at[b];
    return s ? s.onHand - s.held : null;
  };
  const shown = loc === "all" ? branches : branches.filter((b) => b.id === loc);
  const list = useMemo(() => {
    const t = q.trim().toLowerCase();
    return items.filter((i) => {
      if (t && !`${i.sku} ${i.name}`.toLowerCase().includes(t)) return false;
      if (outOnly && !shown.some((b) => { const a = avail(i, b.id); return a !== null && a <= 0; })) return false;
      return true;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, q, loc, outOnly]);

  return (
    <div className="adc-stack-s">
      <div className="ptn-desk-h">
        <span>
          <h1 className="adc-h1">AMBIT stock</h1>
          <span className="adc-muted">
            The {store} parts AMBIT keeps on the shelf at each location, so you can keep them stocked. Available is what&apos;s on the shelf minus what
            open orders are holding for pickup. Each location&apos;s count updates from its inventory sheet.
          </span>
        </span>
      </div>

      <div className="ptn-stock-tiles">
        {branches.map((b) => {
          const carried = items.filter((i) => i.at[b.id]);
          const inStock = carried.filter((i) => (avail(i, b.id) ?? 0) > 0).length;
          const pieces = carried.reduce((s, i) => s + Math.max(0, avail(i, b.id) ?? 0), 0);
          return (
            <button key={b.id} type="button" className={`ptn-stock-tile${loc === b.id ? " on" : ""}${inStock ? "" : " nostock"}`} onClick={() => setLoc(loc === b.id ? "all" : b.id)} aria-pressed={loc === b.id}>
              <b>{b.name}</b>
              <span className="ptn-stock-big">{inStock}<small> / {carried.length}</small></span>
              <span className="small">parts in stock</span>
              <span className="adc-muted small">{fmt(pieces)} pieces available · updated {day(b.updated)}</span>
            </button>
          );
        })}
      </div>

      <div className="ptn-stock-bar">
        <label className="adc-search light"><Search size={18} aria-hidden="true" /><input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a part: SKU or name" aria-label="Find a part" /></label>
        <label className="adc-f ptn-stock-loc">
          <span className="sr-only">Location</span>
          <select value={loc} onChange={(e) => setLoc(e.target.value)} aria-label="Location">
            <option value="all">All locations</option>
            {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
          </select>
        </label>
        <label className="ptn-toggle"><input type="checkbox" checked={outOnly} onChange={(e) => setOutOnly(e.target.checked)} /> Only parts that are out{loc === "all" ? " somewhere" : ""}</label>
      </div>

      {items.length === 0 ? (
        <div className="ptn-card"><span className="ptn-card-h"><Warehouse size={18} aria-hidden="true" /> No parts yet</span><span className="adc-muted">None of your items are stocked at an AMBIT location yet.</span></div>
      ) : (
        <div className="ptn-stock-wrap">
          <table className="ptn-stock-table">
            <thead>
              <tr>
                <th scope="col">Part</th>
                {shown.map((b) => <th key={b.id} scope="col" className="num">{b.name}</th>)}
                {shown.length > 1 ? <th scope="col" className="num">All</th> : null}
              </tr>
            </thead>
            <tbody>
              {list.map((i) => {
                const total = shown.reduce((s, b) => s + Math.max(0, avail(i, b.id) ?? 0), 0);
                return (
                  <tr key={i.id}>
                    <th scope="row"><b>{i.sku}</b><span>{i.name}</span></th>
                    {shown.map((b) => {
                      const s = i.at[b.id];
                      if (!s) return <td key={b.id} className="num none" title="Not stocked here">-</td>;
                      const a = s.onHand - s.held;
                      return (
                        <td key={b.id} className={`num${a <= 0 ? " out" : ""}`}>
                          {fmt(Math.max(0, a))}
                          {s.held ? <small>{fmt(s.held)} held</small> : null}
                        </td>
                      );
                    })}
                    {shown.length > 1 ? <td className="num tot">{fmt(total)}</td> : null}
                  </tr>
                );
              })}
              {!list.length ? (
                <tr><td colSpan={shown.length + 2} className="adc-muted">No parts match.</td></tr>
              ) : null}
            </tbody>
          </table>
        </div>
      )}
      <span className="adc-muted small">{list.length} of {items.length} parts. Prices and costs never show here.</span>
    </div>
  );
}
