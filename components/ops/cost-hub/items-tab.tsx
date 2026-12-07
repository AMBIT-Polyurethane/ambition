"use client";

import { useState } from "react";
import { Pencil, Plus } from "lucide-react";
import { LABOR_UNITS, categoryLabel, chartOf, itemMargin, perSqft, priceAt, stockCost, usesChart, type CostBook, type HubProduct } from "@/lib/ops/cost-hub";
import type { ProductCategory, WorkArea } from "@/lib/ops/defaults";
import { ItemDialog } from "./item-dialog";
import { m2, m3, int } from "./shared";

/** What the Air seal, mesh & poly tab lists: every installed product that isn't foam, a batt or a blowing product. */
export const isOtherItem = (p: HubProduct) => p.active && p.item_type === "product" && !p.kind.startsWith("foam") && p.family !== "batt" && p.kind !== "batt" && p.family !== "loose_fg" && p.family !== "loose_cell";
const unitLabel = (u: string | null) => LABOR_UNITS.find((x) => x.key === u)?.label.replace("per ", "") ?? u ?? "unit";

/** A list of items with their costs. `filter` picks which (default: the Air seal, mesh & poly tab's), `addCategory`
 * presets the category of an item added from here. */
export function ItemsTab({ book, canEdit, services, areas, categories = [], filter, title, note, addCategory }: { book: CostBook; canEdit: boolean; services?: boolean; areas?: WorkArea[]; categories?: ProductCategory[]; filter?: (p: HubProduct) => boolean; title?: string; note?: string; addCategory?: string }) {
  const [edit, setEdit] = useState<HubProduct | null | "new">(null);
  const list = book.products.filter((p) => (services ? p.active && p.item_type === "service" : filter ? filter(p) : isOtherItem(p)));
  const cat = (k: string | null) => categoryLabel(k, categories);
  return (
    <div className="col" style={{ gap: 14 }}>
      {title ? <b>{title}</b> : null}
      <span className="small muted">
        {note ? note : services
          ? "Services are labor plus overhead, per unit (sq ft, hour, job…). They go on quotes and in packages like any product."
          : "Products priced by the sq ft they cover: caulk, can foam, mesh, poly, coatings and supplies. Labor is per sq ft unless you pick another unit."}
      </span>
      <section className="card col" style={{ gap: 10 }}>
        <div className="tbl-wrap">
          <table className="table ch-table tbl-cards">
            <thead>
              {services ? (
                <tr><th>Service</th><th>Per</th><th className="r">Labor</th><th className="r">Overhead</th><th className="r">Cost</th><th className="r">Margin</th><th className="r">Price</th><th aria-label="Edit" /></tr>
              ) : (
                <tr><th>Item</th><th>Category</th><th className="r">Cost</th><th className="r">Coverage</th><th className="r">Labor</th><th className="r">Cost $/sq ft</th><th className="r">Margin</th><th className="r">Price $/sq ft</th><th aria-label="Edit" /></tr>
              )}
            </thead>
            <tbody>
              {list.map((p) => {
                const margin = itemMargin(p);
                if (services) {
                  const cost = (p.labor_rate ?? 0) + (p.overhead ?? 0);
                  return (
                    <tr key={p.id}>
                      <td><b>{p.name}</b>{p.sku ? <div className="tiny faint">{p.sku}</div> : null}</td>
                      <td>{unitLabel(p.labor_unit)}</td>
                      <td className="r">{p.labor_rate !== null ? m3(p.labor_rate) : <span className="faint">–</span>}</td>
                      <td className="r">{p.overhead !== null ? m3(p.overhead) : <span className="faint">$___</span>}</td>
                      <td className="r">{m3(cost)}</td>
                      <td className="r">{margin}%</td>
                      <td className="r"><b>{m2(priceAt(cost, margin))}</b></td>
                      <td className="r">{canEdit ? <button type="button" className="iconbtn" aria-label={`Edit ${p.name}`} onClick={() => setEdit(p)}><Pencil size={15} /></button> : null}</td>
                    </tr>
                  );
                }
                const chart = usesChart(book, p) ? chartOf(book, p.id) : [];
                const ps = perSqft(book, p, chart.length ? { depth: chart[0].depth_in } : {});
                const cost = stockCost(p);
                const per = ps.material + ps.labor;
                return (
                  <tr key={p.id}>
                    <td><b>{p.name}</b><div className="tiny faint">{[p.sku, p.unit].filter(Boolean).join(" · ")}</div></td>
                    <td className="small">{cat(p.category)}</td>
                    <td className="r">{cost !== null ? `${m2(cost)} / ${p.unit}` : <span className="faint">no cost</span>}</td>
                    <td className="r">{chart.length ? `Chart: ${chart.length} row${chart.length === 1 ? "" : "s"}` : p.sqft_per_unit ? `${int(p.sqft_per_unit)} sq ft / ${p.unit}` : <span className="faint">[your size]</span>}</td>
                    <td className="r">{p.labor_rate ? `${m3(p.labor_rate)} / ${unitLabel(p.labor_unit)}` : <span className="faint">{p.preset === "can_foam" ? "in air seal" : "–"}</span>}</td>
                    <td className="r">{per ? <>{chart.length ? <span className="tiny faint">from </span> : null}{m3(per)}</> : "–"}</td>
                    <td className="r">{margin}%</td>
                    <td className="r"><b>{per ? <>{chart.length ? <span className="tiny faint">from </span> : null}{m3(priceAt(per, margin))}</> : "–"}</b></td>
                    <td className="r">{canEdit ? <button type="button" className="iconbtn" aria-label={`Edit ${p.name}`} onClick={() => setEdit(p)}><Pencil size={15} /></button> : null}</td>
                  </tr>
                );
              })}
              {!list.length ? <tr><td colSpan={9} className="small muted">Nothing here yet.</td></tr> : null}
            </tbody>
          </table>
        </div>
        {canEdit ? (
          <div className="row">
            <button type="button" className="btn sm" onClick={() => setEdit("new")}><Plus size={15} /> {services ? "Add a service" : "Add item"}</button>
          </div>
        ) : null}
      </section>
      {edit ? <ItemDialog item={edit === "new" ? null : edit} type={services ? "service" : "product"} areas={areas} depths={book.depths} categories={categories} startCategory={addCategory} onClose={() => setEdit(null)} /> : null}
    </div>
  );
}
