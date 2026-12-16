"use client";

import { useState } from "react";
import { BookOpen, Plus, Trash2, X } from "lucide-react";
import { FAMILY_LABEL, itemMargin, priceAt, rateRow, stockCost, type CostBook, type Family, type HubProduct, type HubRate, type ServiceTemplate } from "@/lib/ops/cost-hub";
import { COVERAGE, atticRow, chartFor, chartKeyFor, wallRow, type CoverageChart } from "@/lib/ops/coverage";
import { addRate, removeRate, saveQuick, saveRates, setBlowingBrand, setQuoteBlowing } from "@/app/(app)/ops/cost-hub/actions";
import type { ProductCategory, WorkArea } from "@/lib/ops/defaults";
import { EditItem } from "./edit-item";
import { Note, NumIn, m2, m3, num, s, useSave } from "./shared";

// Which product a family's rows are priced with: attic fiberglass and dense-pack fiberglass use the loose-fill
// fiberglass product (Jet Stream ULTRA), cellulose rows the cellulose one.
const productFor = (book: CostBook, f: Family): HubProduct | null => {
  const want = f === "loose_fg" || f === "dense_fg" ? "loose_fg" : "loose_cell";
  const list = book.products.filter((p) => p.active && p.family === want);
  return list.find((p) => p.preset === "jetstream" || p.preset === "cell") ?? list[0] ?? null;
};

/** The blown fiberglass product new quotes start with (the Blown-In Fiberglass service's), else Jet Stream. */
const quoteFg = (book: CostBook, services: ServiceTemplate[]): HubProduct | null => {
  const id = services.find((x) => x.uses === "loose_fg")?.product_id ?? null;
  return book.products.find((p) => p.id === id && p.active && p.family === "loose_fg") ?? productFor(book, "loose_fg");
};

/** A maker's bags for a rate row: attic by R-value, walls (dense pack) by framing. */
const makerRow = (chart: CoverageChart | null, family: Family, r: HubRate) => {
  if (!chart) return null;
  if (family === "loose_fg") {
    const x = atticRow(chart, r.r_value);
    return x ? { per1000: x.bags_per_1000, sqft: x.sqft_per_bag, depth: x.inches, r: x.r } : null;
  }
  if (family === "dense_fg") {
    const x = wallRow(chart, r.framing, r.r_value);
    return x ? { per1000: x.bags_per_1000, sqft: x.sqft_per_bag, depth: x.depth_in, r: x.r } : null;
  }
  return null;
};

/** Blown-in (attic, by R-value) or net & blow (dense pack and wet spray, by framing). */
export function BlownTab({ book, canEdit, families, services = [], areas = [], categories = [] }: { book: CostBook; canEdit: boolean; families: Family[]; services?: ServiceTemplate[]; areas?: WorkArea[]; categories?: ProductCategory[] }) {
  // Every blowing product (attic tab); the ones the rows are priced with (net & blow tab).
  const attic = families.includes("loose_fg") || families.includes("loose_cell");
  const products = attic
    ? book.products.filter((p) => p.active && (p.family === "loose_fg" || p.family === "loose_cell"))
    : [...new Set(families.map((f) => productFor(book, f)).filter(Boolean) as HubProduct[])];
  const fgPick = quoteFg(book, services);
  return (
    <div className="col" style={{ gap: 14 }}>
      {attic ? <Brands book={book} canEdit={canEdit} quoteId={fgPick?.id ?? null} /> : null}
      {products.length ? <ProductCosts key={products.map((p) => p.id).join()} products={products} canEdit={canEdit} book={book} areas={areas} categories={categories} /> : null}
      {families.map((f) => (
        <RateTable key={f} family={f} book={book} product={f === "loose_fg" || f === "dense_fg" ? fgPick : productFor(book, f)} canEdit={canEdit} />
      ))}
    </div>
  );
}

/**
 * The blown fiberglass brands with their makers' coverage charts built in: turn on the one(s) you blow, pick the
 * one new quotes start with, and see each chart. Bags come from the brand's chart; labor from the R-value rows below.
 */
function Brands({ book, canEdit, quoteId }: { book: CostBook; canEdit: boolean; quoteId: string | null }) {
  const save = useSave();
  const [open, setOpen] = useState<string | null>(null);
  // A brand's product: its chart key, or (older libraries) its name, like "Knauf Jet Stream ULTRA".
  const onFor = (key: string) => book.products.find((p) => p.active && p.family === "loose_fg" && (p.coverage_key ?? chartKeyFor(p.name)) === key) ?? null;
  const shown = open ? chartFor(open) : null;
  return (
    <section className="card col" style={{ gap: 10 }}>
      <div className="col" style={{ gap: 2 }}>
        <b>Blown fiberglass brands</b>
        <span className="tiny faint">Each maker&apos;s own coverage chart is built in. Turn on the brands you blow: quotes count bags from that brand&apos;s chart and labor from the R-value rows below.</span>
      </div>
      <div className="col" style={{ gap: 8 }}>
        {COVERAGE.map((c) => {
          const p = onFor(c.key);
          return (
            <div key={c.key} className="row wrap ch-prod" style={{ gap: 10, alignItems: "center" }}>
              <span className="grow col" style={{ gap: 2, minWidth: 200 }}>
                <b>{c.maker} {c.product}</b>
                <span className="tiny faint">{p ? (quoteId === p.id ? "On · new quotes start with this one" : "On") : "Off"} · {c.bag_lbs} lb bag</span>
              </span>
              <button type="button" className="btn sm dark" onClick={() => setOpen(c.key)}><BookOpen size={15} /> Coverage chart</button>
              {canEdit ? (
                p ? (
                  <>
                    {quoteId !== p.id ? <button type="button" className="btn sm dark" disabled={save.pending} onClick={() => save.run(() => setQuoteBlowing(p.id))}>Start quotes with it</button> : null}
                    <button type="button" className="btn sm ghost" disabled={save.pending} onClick={() => save.run(() => setBlowingBrand(c.key, false))}>Turn off</button>
                  </>
                ) : (
                  <button type="button" className="btn sm" disabled={save.pending} onClick={() => save.run(() => setBlowingBrand(c.key, true))}><Plus size={15} /> Turn on</button>
                )
              ) : null}
            </div>
          );
        })}
      </div>
      <Note msg={save.msg} />
      {shown ? <MakerChart chart={shown} book={book} product={onFor(shown.key)} onClose={() => setOpen(null)} /> : null}
    </section>
  );
}

/** One maker's coverage chart as printed on its data sheet, with what it prices at (when the brand has a cost). */
function MakerChart({ chart, book, product, onClose }: { chart: CoverageChart; book: CostBook; product: HubProduct | null; onClose: () => void }) {
  const cost = product ? stockCost(product) : null;
  const waste = (product?.waste_pct ?? 10) / 100;
  const margin = product ? itemMargin(product) : null;
  const priced = (per1000: number, family: Family, r: number, framing?: string) => {
    const lab = rateRow(book, family, r, framing)?.labor_sqft ?? null;
    if (cost === null) return null;
    const c = (per1000 / 1000) * cost * (1 + waste) + (lab ?? 0);
    return { c, p: priceAt(c, margin), noLabor: lab === null };
  };
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label={`${chart.maker} ${chart.product} coverage chart`} onClick={onClose}>
      <div className="ops-modal-card col ch-chart" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <b>{chart.maker} {chart.product}: coverage chart</b>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <span className="tiny faint">From {chart.source}. {chart.bag_lbs} lb bags. A quote uses the row at or above the R-value asked for, so a job is never short.{cost === null ? " Turn the brand on and type its cost per bag to see prices." : ""}</span>
        <div className="tbl-wrap">
          <table className="table ch-table">
            <thead>
              <tr><th>Attic R-value</th><th className="r">Settled depth</th><th className="r">Bags / 1,000 sq ft</th><th className="r">Sq ft / bag</th><th className="r">Cost / price per sq ft</th></tr>
            </thead>
            <tbody>
              {chart.attic.map((x) => {
                const m = priced(x.bags_per_1000, "loose_fg", x.r);
                return (
                  <tr key={x.r}>
                    <td><b>R-{x.r}</b></td>
                    <td className="r">{x.inches}&quot;</td>
                    <td className="r">{x.bags_per_1000}</td>
                    <td className="r">{x.sqft_per_bag}</td>
                    <td className="r">{m ? <>{m3(m.c)} · <b>{m2(m.p)}</b>{m.noLabor ? <span className="tiny faint"> (no labor)</span> : null}</> : "–"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {chart.walls.length ? (
          <div className="tbl-wrap">
            <table className="table ch-table">
              <thead>
                <tr><th>Dense pack</th><th>R-value</th><th className="r">Density</th><th className="r">Sq ft / bag</th><th className="r">Cost / price per sq ft</th></tr>
              </thead>
              <tbody>
                {chart.walls.map((x) => {
                  const m = priced(x.bags_per_1000, "dense_fg", x.r, x.framing);
                  return (
                    <tr key={`${x.framing}-${x.r}-${x.pcf}`}>
                      <td><b>{x.framing}</b></td>
                      <td>R-{x.r}</td>
                      <td className="r">{x.pcf} lb/ft³</td>
                      <td className="r">{x.sqft_per_bag}</td>
                      <td className="r">{m ? <>{m3(m.c)} · <b>{m2(m.p)}</b>{m.noLabor ? <span className="tiny faint"> (no labor)</span> : null}</> : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : null}
        {chart.note ? <span className="tiny faint">{chart.note}</span> : null}
        <div className="row"><button type="button" className="btn" onClick={onClose}>Close</button></div>
      </div>
    </div>
  );
}

function ProductCosts({ products, canEdit, book, areas, categories }: { products: HubProduct[]; canEdit: boolean; book: CostBook; areas: WorkArea[]; categories: ProductCategory[] }) {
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
              {canEdit ? <EditItem item={p} book={book} areas={areas} categories={categories} /> : null}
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
  // A brand with its maker's chart: bags and depth come from that chart (read-only here); labor is yours.
  const chart = product && (family === "loose_fg" || family === "dense_fg") ? chartFor(product.coverage_key) : null;
  return (
    <section className="card col" style={{ gap: 10 }}>
      <div className="col" style={{ gap: 2 }}>
        <b>{FAMILY_LABEL[family]}</b>
        {product ? <span className="tiny faint">{chart ? `Priced with ${product.name}: bags and depth from ${chart.maker}'s chart, labor from you.` : product.name}</span> : null}
      </div>
      <div className="tbl-wrap">
        <table className="table ch-table tbl-cards">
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
              const mk = makerRow(chart, family, r);
              const cov = mk ? mk.sqft : num(x.c);
              const lab = num(x.l) ?? 0;
              const material = mk ? (cost !== null ? (mk.per1000 / 1000) * cost * (1 + waste) : null) : cov && cost !== null ? (cost / cov) * (1 + waste) : null;
              const all = material !== null ? material + lab : null;
              return (
                <tr key={r.id}>
                  {walls ? <td><b>{r.framing}</b></td> : null}
                  <td>{walls ? `R-${r.r_value}` : <b>R-{r.r_value}</b>}</td>
                  <td className="r">{mk ? <span title={`${chart?.maker} chart, R-${mk.r} row`}>{mk.depth}&quot;</span> : canEdit ? <NumIn value={x.d} onChange={(nv) => setV((o) => ({ ...o, [r.id]: { ...x, d: nv } }))} label={`R-${r.r_value} depth`} post="in" width={64} /> : x.d ? `${x.d}"` : "–"}</td>
                  <td className="r">{mk ? <span title={`${chart?.maker} chart, R-${mk.r} row`}>{mk.sqft}</span> : canEdit ? <NumIn value={x.c} onChange={(nv) => setV((o) => ({ ...o, [r.id]: { ...x, c: nv } }))} label={`R-${r.r_value} sq ft per bag`} width={70} /> : x.c || "–"}</td>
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
