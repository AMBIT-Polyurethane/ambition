"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, LoaderCircle, Search } from "lucide-react";
import { savePo } from "@/app/(app)/inventory/purchasing/actions";

export type BuilderItem = {
  product_id: string; sku: string; name: string; unit: string;
  on_hand: number | null; available: number | null; on_order: number;
  reorder_point: number | null; suggested_rop: number; max_qty: number | null; lead_days: number | null; sold: number;
  low: boolean; suggest: number; cost: number | null;
};
type Row = { on: boolean; qty: string; cost: string };
type Filter = "low" | "all" | "picked";

const q2 = (n: number | null | undefined) => (n == null ? "–" : String(Math.round(n * 100) / 100));
const num = (s: string) => (/^\d+(\.\d{1,4})?$/.test(s.trim()) ? Number(s) : null);
const money = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD" });

/**
 * The PO: everything bought from this vendor for this location. Low stock is ticked with a suggested quantity
 * (back up to Max, or about twice the reorder point); tick or untick anything, change any quantity or cost.
 */
export function PoBuilder({
  vendor, branch, items, poNo, expected, initial, soldDays,
}: {
  vendor: { id: string; name: string };
  branch: { id: string; name: string };
  items: BuilderItem[];
  poNo: string;
  expected: string;
  soldDays: number;
  initial?: { id: number | null; po_no: string | null; expected_on: string | null; note: string | null; internal_note: string | null; reorder_request_id: number | null; lines: { product_id: string; qty: number; cost: number | null }[] };
}) {
  const router = useRouter();
  const [rows, setRows] = useState<Record<string, Row>>(() => {
    const out: Record<string, Row> = {};
    const given = initial?.lines.length ? new Map(initial.lines.map((l) => [l.product_id, l])) : null;
    for (const it of items) {
      const g = given?.get(it.product_id);
      out[it.product_id] = given
        ? { on: Boolean(g), qty: g ? String(g.qty) : "", cost: g?.cost != null ? String(g.cost) : it.cost != null ? String(it.cost) : "" }
        : { on: it.low && it.suggest > 0, qty: it.low && it.suggest > 0 ? String(it.suggest) : "", cost: it.cost != null ? String(it.cost) : "" };
    }
    return out;
  });
  const lowCount = items.filter((i) => i.low).length;
  const [filter, setFilter] = useState<Filter>(initial?.lines.length ? "picked" : lowCount ? "low" : "all");
  const [find, setFind] = useState("");
  const [no, setNo] = useState(initial?.po_no ?? poNo);
  const [day, setDay] = useState(initial?.expected_on ?? expected);
  const [note, setNote] = useState(initial?.note ?? "");
  const [inside, setInside] = useState(initial?.internal_note ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const set = (id: string, patch: Partial<Row>) => setRows((r) => ({ ...r, [id]: { ...r[id], ...patch } }));
  const toggle = (it: BuilderItem) => {
    const r = rows[it.product_id];
    if (r.on) return set(it.product_id, { on: false });
    set(it.product_id, { on: true, qty: r.qty || String(it.suggest || 1) });
  };
  const picked = items.filter((i) => rows[i.product_id]?.on);
  const total = picked.reduce((t, i) => t + (num(rows[i.product_id].cost) ?? 0) * (num(rows[i.product_id].qty) ?? 0), 0);
  const noCost = picked.filter((i) => num(rows[i.product_id].cost) === null).length;
  const shown = useMemo(() => {
    const f = find.trim().toLowerCase();
    return items.filter(
      (i) =>
        (filter === "all" || (filter === "low" ? i.low : rows[i.product_id]?.on)) &&
        (!f || i.sku.toLowerCase().includes(f) || i.name.toLowerCase().includes(f)),
    );
  }, [items, filter, find, rows]);

  const save = async () => {
    setError(null);
    for (const i of picked) {
      const r = rows[i.product_id];
      if (!(num(r.qty)! > 0)) return setError(`Enter how many ${i.sku} to order (or untick it).`);
      if (r.cost.trim() && num(r.cost) === null) return setError(`Check the cost for ${i.sku} (a number like 12.50).`);
    }
    if (!picked.length) return setError("Tick at least one item.");
    setBusy(true);
    const res = await savePo({
      id: initial?.id ?? null,
      vendor_id: vendor.id,
      branch_id: branch.id,
      po_no: no,
      expected_on: day,
      note,
      internal_note: inside,
      reorder_request_id: initial?.reorder_request_id ?? null,
      lines: picked.map((i) => ({ product_id: i.product_id, qty: num(rows[i.product_id].qty)!, cost: rows[i.product_id].cost.trim() ? num(rows[i.product_id].cost) : null })),
    }).catch((e: unknown) => ({ ok: false as const, error: e instanceof Error ? e.message : String(e) }));
    if (!res.ok) {
      setBusy(false);
      return setError(res.error);
    }
    router.push(`/inventory/purchasing/${res.id}`);
  };

  return (
    <div className="col po-b" style={{ gap: 12 }}>
      <section className="card po-head">
        <label className="field">
          <span className="label">PO #</span>
          <input className="input sm" value={no} onChange={(e) => setNo(e.target.value)} placeholder="5176" />
        </label>
        <label className="field">
          <span className="label">Needed by</span>
          <input className="input sm" type="date" value={day} onChange={(e) => setDay(e.target.value)} />
        </label>
        <label className="field po-wide">
          <span className="label">Note to {vendor.name} (on the PO)</span>
          <input className="input sm" value={note} onChange={(e) => setNote(e.target.value)} placeholder="Call before delivery · Dock 2 · Liftgate needed" />
        </label>
        <label className="field po-wide">
          <span className="label">Note for AMBIT only (not on the PO)</span>
          <input className="input sm" value={inside} onChange={(e) => setInside(e.target.value)} placeholder="Quote # from the rep, why we're ordering early…" />
        </label>
      </section>

      <div className="po-tools">
        <div className="seg po-seg" role="tablist">
          <button type="button" className={filter === "low" ? "on" : ""} onClick={() => setFilter("low")}>Low stock · {lowCount}</button>
          <button type="button" className={filter === "all" ? "on" : ""} onClick={() => setFilter("all")}>Everything · {items.length}</button>
          <button type="button" className={filter === "picked" ? "on" : ""} onClick={() => setFilter("picked")}>On this PO · {picked.length}</button>
        </div>
        <label className="po-find">
          <Search size={15} aria-hidden="true" />
          <input className="input sm" placeholder="Find a SKU or item" value={find} onChange={(e) => setFind(e.target.value)} />
        </label>
      </div>

      <div className="po-list" role="table" aria-label={`Items from ${vendor.name} for ${branch.name}`}>
        <div className="po-row po-th" role="row">
          <span />
          <span>Item</span>
          <span className="num">Available</span>
          <span className="num">On order</span>
          <span className="num">Reorder at</span>
          <span className="num">Sold {soldDays}d</span>
          <span className="num">Order</span>
          <span className="num">Unit cost</span>
          <span className="num">Amount</span>
        </div>
        {shown.map((i) => {
          const r = rows[i.product_id];
          const amt = (num(r.cost) ?? 0) * (num(r.qty) ?? 0);
          return (
            <div key={i.product_id} className={`po-row${r.on ? " on" : ""}${i.low ? " low" : ""}`} role="row">
              <span className="po-ck"><input type="checkbox" checked={r.on} onChange={() => toggle(i)} aria-label={`Order ${i.sku}`} /></span>
              <span className="po-item" onClick={() => toggle(i)}>
                <span className="po-sku"><b>{i.sku}</b>{i.low ? <span className="pill warn po-low">Low</span> : null}</span>
                <span className="tiny muted po-name">{i.name}</span>
              </span>
              <span className="num po-c" data-l="Available">{q2(i.available ?? i.on_hand)}</span>
              <span className="num po-c" data-l="On order">{i.on_order ? q2(i.on_order) : "–"}</span>
              <span className="num po-c" data-l="Reorder at" title={i.reorder_point === null ? "Not set: suggested from sales and lead time" : undefined}>
                {i.reorder_point === null ? <i className="faint">~{i.suggested_rop}</i> : q2(i.reorder_point)}
              </span>
              <span className="num po-c" data-l={`Sold ${soldDays}d`}>{q2(i.sold)}</span>
              <span className="num po-in" data-l="Order">
                <input className="input sm" inputMode="decimal" value={r.qty} placeholder={i.suggest ? String(i.suggest) : "0"}
                  onChange={(e) => set(i.product_id, { qty: e.target.value, on: e.target.value.trim() !== "" && Number(e.target.value) > 0 })} aria-label={`How many ${i.sku}`} />
                <span className="tiny faint">{i.unit}</span>
              </span>
              <span className="num po-in" data-l="Unit cost">
                <input className="input sm" inputMode="decimal" value={r.cost} placeholder="$" onChange={(e) => set(i.product_id, { cost: e.target.value })} aria-label={`Cost of each ${i.sku}`} />
              </span>
              <span className="num po-c po-amt" data-l="Amount">{r.on && amt ? money(amt) : ""}</span>
            </div>
          );
        })}
        {!shown.length ? (
          <p className="small muted center" style={{ margin: 12 }}>
            {filter === "low" ? `Nothing from ${vendor.name} is low at ${branch.name}. Use "Everything" to order anyway.` : filter === "picked" ? "Nothing ticked yet." : "Nothing matches that."}
          </p>
        ) : null}
      </div>
      <p className="tiny faint" style={{ margin: 0 }}>
        <b>Low</b> = available plus what&apos;s already on order is at or under the reorder point. A reorder point in <i>~grey</i> isn&apos;t set yet: it&apos;s suggested
        from the last {soldDays} days of orders and the vendor&apos;s lead time. Costs you type are remembered for {vendor.name}.
      </p>

      <div className="po-foot">
        <div className="grow">
          <b>{picked.length} {picked.length === 1 ? "item" : "items"}</b>
          {total ? <span> · {money(total)}</span> : null}
          {picked.length && noCost ? <span className="tiny faint"> · {noCost} without a cost</span> : null}
        </div>
        {error ? <span className="po-err small" role="alert"><CircleAlert size={14} /> {error}</span> : null}
        <button type="button" className="btn" onClick={save} disabled={busy}>
          {busy ? <LoaderCircle size={16} className="spin" /> : null} Save and review
        </button>
      </div>
    </div>
  );
}
