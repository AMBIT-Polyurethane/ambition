"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { FAMILY_LABEL, itemMargin, priceAt, stockCost, type CostBook, type Family, type HubProduct, type HubRate } from "@/lib/ops/cost-hub";
import { addRate, removeRate, saveQuick, saveRates } from "@/app/(app)/ops/cost-hub/actions";
import { Note, NumIn, m2, m3, num, s, useSave } from "./shared";

// Which product a family's rows are priced with: attic fiberglass and dense-pack fiberglass use the loose-fill
// fiberglass product (Jet Stream ULTRA), cellulose rows the cellulose one.
const productFor = (book: CostBook, f: Family): HubProduct | null => {
  const want = f === "loose_fg" || f === "dense_fg" ? "loose_fg" : "loose_cell";
  const list = book.products.filter((p) => p.active && p.family === want);
  return list.find((p) => p.preset === "jetstream" || p.preset === "cell") ?? list[0] ?? null;
};

/** Blown-in (attic, by R-value) or net & blow (dense pack and wet spray, by framing). */
export function BlownTab({ book, canEdit, families, intro }: { book: CostBook; canEdit: boolean; families: Family[]; intro: string }) {
  // Every blowing product (attic tab); the ones the rows are priced with (net & blow tab).
  const attic = families.includes("loose_fg") || families.includes("loose_cell");
  const products = attic
    ? book.products.filter((p) => p.active && (p.family === "loose_fg" || p.family === "loose_cell"))
    : [...new Set(families.map((f) => productFor(book, f)).filter(Boolean) as HubProduct[])];
  return (
    <div className="col" style={{ gap: 14 }}>
      <span className="small muted">{intro}</span>
      {products.length ? <ProductCosts products={products} canEdit={canEdit} /> : null}
      {families.map((f) => (
        <RateTable key={f} family={f} book={book} product={productFor(book, f)} canEdit={canEdit} />
      ))}
    </div>
  );
}

function ProductCosts({ products, canEdit }: { products: HubProduct[]; canEdit: boolean }) {
  const save = useSave();
  const [v, setV] = useState<Record<string, { cost: string; waste: string; margin: string }>>(() =>
    Object.fromEntries(products.map((p) => [p.id, { cost: s(stockCost(p)), waste: s(p.waste_pct ?? 10), margin: s(itemMargin(p)) }])),
  );
  const changed = products.filter((p) => v[p.id] && (v[p.id].cost !== s(stockCost(p)) || v[p.id].waste !== s(p.waste_pct ?? 10) || v[p.id].margin !== s(itemMargin(p))));
  return (
    <section className="card col" style={{ gap: 10 }}>
      <b>Blowing products</b>
      <div className="col" style={{ gap: 8 }}>
        {products.map((p) => {
          const x = v[p.id];
          return (
            <div key={p.id} className="row wrap ch-prod" style={{ gap: 10, alignItems: "center" }}>
              <span className="grow col" style={{ gap: 2, minWidth: 180 }}>
                <b>{p.name}</b>
                <span className="tiny faint">{[p.sku, `bought by the ${p.buy_unit ?? p.unit}`].filter(Boolean).join(" · ")}</span>
              </span>
              <label className="row" style={{ gap: 6, alignItems: "center" }}><span className="tiny faint">Cost / {p.unit}</span><NumIn value={x.cost} onChange={(nv) => setV((o) => ({ ...o, [p.id]: { ...x, cost: nv } }))} label={`${p.name} cost per ${p.unit}`} pre="$" width={80} placeholder="–" disabled={!canEdit} /></label>
              <label className="row" style={{ gap: 6, alignItems: "center" }}><span className="tiny faint">Waste</span><NumIn value={x.waste} onChange={(nv) => setV((o) => ({ ...o, [p.id]: { ...x, waste: nv } }))} label={`${p.name} waste`} post="%" width={52} disabled={!canEdit} /></label>
              <label className="row" style={{ gap: 6, alignItems: "center" }}><span className="tiny faint">Margin</span><NumIn value={x.margin} onChange={(nv) => setV((o) => ({ ...o, [p.id]: { ...x, margin: nv } }))} label={`${p.name} margin`} post="%" width={52} disabled={!canEdit} /></label>
            </div>
          );
        })}
      </div>
      {canEdit ? (
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn sm" disabled={save.pending || !changed.length} onClick={() => save.run(() => saveQuick(changed.map((p) => ({ id: p.id, cost: v[p.id].cost, waste_pct: v[p.id].waste, margin_pct: v[p.id].margin }))), "Saved.")}>
            Save costs{changed.length ? ` (${changed.length})` : ""}
          </button>
        </div>
      ) : null}
      <Note msg={save.msg} />
    </section>
  );
}

function RateTable({ family, book, product, canEdit }: { family: Family; book: CostBook; product: HubProduct | null; canEdit: boolean }) {
  const save = useSave();
  const walls = family !== "loose_fg" && family !== "loose_cell";
  const rows = book.rates.filter((r) => r.family === family).sort((a, b) => a.r_value - b.r_value);
  const val = (r: HubRate) => ({ l: s(r.labor_sqft), c: s(r.coverage_sqft), d: s(r.depth_in) });
  const [v, setV] = useState<Record<string, { l: string; c: string; d: string }>>(() => Object.fromEntries(rows.map((r) => [r.id, val(r)])));
  const [add, setAdd] = useState({ r: "", framing: "" });
  const changed = rows.filter((r) => v[r.id] && JSON.stringify(v[r.id]) !== JSON.stringify(val(r)));
  const cost = product ? stockCost(product) : null;
  const waste = (product?.waste_pct ?? 10) / 100;
  const margin = product ? itemMargin(product) : 40;
  return (
    <section className="card col" style={{ gap: 10 }}>
      <div className="col" style={{ gap: 2 }}>
        <b>{FAMILY_LABEL[family]}</b>
        <span className="tiny faint">{product ? `Priced with ${product.name}${cost !== null ? ` at ${m2(cost)} a ${product.unit}` : " (no cost yet)"} · price at ${margin}%` : "Add a blowing product for these rows (Add item, labor from: attic loose-fill)."}</span>
      </div>
      <div className="tbl-wrap">
        <table className="table ch-table">
          <thead>
            <tr>
              {walls ? <th>Framing</th> : null}
              <th>R-value</th>
              <th className="r">{walls ? "Cavity depth" : "Settled depth"}</th>
              <th className="r">Sq ft / bag</th>
              <th className="r">Labor $/sq ft</th>
              <th className="r">Material $/sq ft</th>
              <th className="r">Cost $/sq ft</th>
              <th className="r">Price</th>
              {canEdit ? <th aria-label="Remove" /> : null}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const x = v[r.id] ?? val(r);
              const cov = num(x.c);
              const lab = num(x.l) ?? 0;
              const material = cov && cost !== null ? (cost / cov) * (1 + waste) : null;
              const all = material !== null ? material + lab : null;
              return (
                <tr key={r.id}>
                  {walls ? <td><b>{r.framing}</b></td> : null}
                  <td>{walls ? `R-${r.r_value}` : <b>R-{r.r_value}</b>}</td>
                  <td className="r">{canEdit ? <NumIn value={x.d} onChange={(nv) => setV((o) => ({ ...o, [r.id]: { ...x, d: nv } }))} label={`R-${r.r_value} depth`} post="in" width={64} /> : x.d ? `${x.d}"` : "–"}</td>
                  <td className="r">{canEdit ? <NumIn value={x.c} onChange={(nv) => setV((o) => ({ ...o, [r.id]: { ...x, c: nv } }))} label={`R-${r.r_value} sq ft per bag`} width={70} /> : x.c || "–"}</td>
                  <td className="r">{canEdit ? <NumIn value={x.l} onChange={(nv) => setV((o) => ({ ...o, [r.id]: { ...x, l: nv } }))} label={`R-${r.r_value} labor per sq ft`} pre="$" width={70} placeholder="–" /> : r.labor_sqft !== null ? m3(r.labor_sqft) : "–"}</td>
                  <td className="r">{material !== null ? m3(material) : "–"}</td>
                  <td className="r">{all !== null ? m3(all) : "–"}</td>
                  <td className="r"><b>{all !== null ? m2(priceAt(all, margin)) : "–"}</b></td>
                  {canEdit ? (
                    <td>
                      <button type="button" className="iconbtn" aria-label={`Remove R-${r.r_value}`} onClick={() => save.run(() => removeRate(r.id), "Removed.")}>
                        <Trash2 size={15} />
                      </button>
                    </td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canEdit ? (
        <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
          <button type="button" className="btn sm" disabled={save.pending || !changed.length} onClick={() => save.run(() => saveRates(changed.map((r) => ({ id: r.id, labor_sqft: v[r.id].l, coverage_sqft: v[r.id].c, depth_in: v[r.id].d }))), "Saved.")}>
            Save{changed.length ? ` (${changed.length})` : ""}
          </button>
          <span className="row" style={{ gap: 6, alignItems: "center" }}>
            {walls ? <input className="input sm" style={{ width: 70 }} value={add.framing} onChange={(e) => setAdd({ ...add, framing: e.target.value })} placeholder="2x6" aria-label="Framing" /> : null}
            <NumIn value={add.r} onChange={(nv) => setAdd({ ...add, r: nv })} label="New R-value" pre="R-" width={56} placeholder="25" />
            <button type="button" className="btn sm dark" disabled={save.pending || !num(add.r)} onClick={() => save.run(() => addRate(family, add.r, add.framing), "Added.", (r) => r.ok && setAdd({ r: "", framing: "" }))}>
              <Plus size={15} /> Add {walls ? "a row" : "an R-value"}
            </button>
          </span>
        </div>
      ) : null}
      <Note msg={save.msg} />
    </section>
  );
}
