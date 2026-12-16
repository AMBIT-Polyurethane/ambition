"use client";

import { useState } from "react";
import { Eye, EyeOff, Plus, Trash2 } from "lucide-react";
import { BATT_MAKERS, battMaker, battMakerLabel, itemMargin, priceAt, stockCost, type BattMaker, type CostBook, type HubProduct } from "@/lib/ops/cost-hub";
import { addRate, removeRate, saveQuick, saveRates, setBattMaker } from "@/app/(app)/ops/cost-hub/actions";
import type { ProductCategory, WorkArea } from "@/lib/ops/defaults";
import { EditItem } from "./edit-item";
import { Note, NumIn, m2, m3, num, s, useSave } from "./shared";

// The batt's size from its name: 3.5" x 15" x 93" (thickness x width x length), or 15" x 93".
const size = (name: string) => /(\d+(?:\.\d+)?)"\s*x\s*(\d+(?:\.\d+)?)"(?:\s*x\s*(\d+(?:\.\d+)?)")?/i.exec(name)?.slice(1, 4).filter(Boolean).join('" x ') ?? null;

/** Batts: labor once per R-value (friction fit, plus face staple on kraft-faced), and every SKU priced per sq ft. */
export function BattsTab({ book, canEdit, areas = [], categories = [] }: { book: CostBook; canEdit: boolean; areas?: WorkArea[]; categories?: ProductCategory[] }) {
  const rates = book.rates.filter((r) => r.family === "batt").sort((a, b) => a.r_value - b.r_value);
  const allBatts = book.products.filter((p) => p.family === "batt" || p.kind === "batt");
  const batts = allBatts.filter((p) => p.active);
  // Each manufacturer on its own (Dec 16 2026): the four makers, then any batts with no maker in their name.
  const makers = ([...BATT_MAKERS.map((m) => m.key), "other"] as BattMaker[])
    .map((k) => ({ k, all: allBatts.filter((b) => battMaker(b.name) === k), on: batts.filter((b) => battMaker(b.name) === k) }))
    .filter((m) => m.all.length);
  const brand = useSave();
  const skus = (r: number) => batts.filter((b) => Number(b.r_value) === r);
  const save = useSave();
  // Material $/sq ft per R-value (Dec 16 2026): kraft-faced (KFT) and unfaced (UNF). Typed once, it fills every SKU's
  // cost per bag from its sq ft per bag. Shown as the price the SKUs already share (blank when they differ).
  const atR = (r: number, faced: boolean) => allBatts.filter((b) => Number(b.r_value) === r && (b.facing === "faced") === faced);
  const psfOf = (list: HubProduct[]) => {
    const v = list.map((b) => { const c = stockCost(b); return c !== null && b.sqft_per_unit ? c / b.sqft_per_unit : null; }).filter((x): x is number => x !== null);
    if (!v.length) return "";
    const lo = Math.min(...v);
    const hi = Math.max(...v);
    return hi - lo < 0.0015 ? String(Math.round(((lo + hi) / 2) * 10000) / 10000) : "";
  };
  type Row = { l: string; st: string; kft: string; unf: string };
  const start = (r: (typeof rates)[number]): Row => ({ l: s(r.labor_sqft), st: s(r.staple_sqft), kft: psfOf(atR(r.r_value, true)), unf: psfOf(atR(r.r_value, false)) });
  const [lab, setLab] = useState<Record<string, Row>>(() => Object.fromEntries(rates.map((r) => [r.id, start(r)])));
  const setCell = (id: string, k: keyof Row, v: string) => setLab((x) => ({ ...x, [id]: { ...x[id], [k]: v } }));
  const [newR, setNewR] = useState("");
  const firstWith = rates.find((r) => skus(r.r_value).length)?.r_value ?? rates[0]?.r_value ?? null;
  const [pick, setPick] = useState<number | null>(firstWith);
  const changed = rates.filter((r) => lab[r.id] && (lab[r.id].l !== s(r.labor_sqft) || lab[r.id].st !== s(r.staple_sqft)));
  const matChanged = rates.filter((r) => lab[r.id] && (lab[r.id].kft !== start(r).kft || lab[r.id].unf !== start(r).unf));
  const anyChange = changed.length + matChanged.length;
  /** Labor rows, then every SKU's cost per bag = its material $/sq ft x its sq ft per bag. */
  const saveAll = async () => {
    if (changed.length) {
      const r = await saveRates(changed.map((x) => ({ id: x.id, labor_sqft: lab[x.id].l, staple_sqft: lab[x.id].st })));
      if (!r.ok) return r;
    }
    const rows: { id: string; cost: string; buy_cost: string }[] = [];
    let filled = 0;
    for (const x of matChanged) {
      for (const [faced, typed] of [[true, lab[x.id].kft], [false, lab[x.id].unf]] as const) {
        const psf = num(typed);
        if (psf === null || typed === start(x)[faced ? "kft" : "unf"]) continue;
        for (const b of atR(x.r_value, faced)) {
          if (!b.sqft_per_unit) continue;
          const cost = String(Math.round(psf * b.sqft_per_unit * 100) / 100);
          rows.push({ id: b.id, cost, buy_cost: cost });
          filled++;
        }
      }
    }
    for (let i = 0; i < rows.length; i += 200) {
      const r = await saveQuick(rows.slice(i, i + 200));
      if (!r.ok) return r;
    }
    return { ok: true as const, note: `Saved.${filled ? ` ${filled} SKU${filled === 1 ? "" : "s"} got a cost per bag from your price per sq ft.` : ""}` };
  };
  const orphan = batts.filter((b) => !rates.some((r) => r.r_value === Number(b.r_value)));

  return (
    <div className="col" style={{ gap: 14 }}>
      {makers.length ? (
        <section className="card col" style={{ gap: 10 }}>
          <div className="col" style={{ gap: 2 }}>
            <b>Manufacturers</b>
            <span className="tiny faint">Hide the makers you don&apos;t buy from: their SKUs leave this tab, your quotes and your takeoffs. Show them again anytime.</span>
          </div>
          <div className="ch-makers">
            {makers.map((m) => {
              const showing = m.on.length > 0;
              return (
                <div key={m.k} className={`ch-maker${showing ? "" : " off"}`}>
                  <span className="col tight grow" style={{ minWidth: 0 }}>
                    <b>{battMakerLabel(m.k)}</b>
                    <span className="tiny faint">{m.all.length} SKU{m.all.length === 1 ? "" : "s"} · {showing ? (m.on.length < m.all.length ? `${m.on.length} showing` : "showing") : "hidden"}</span>
                  </span>
                  {canEdit ? (
                    <button type="button" className={`btn sm${showing ? " dark" : ""}`} disabled={brand.pending} onClick={() => brand.run(() => setBattMaker(m.k, !showing), "")}>
                      {showing ? <><EyeOff size={14} /> Hide</> : <><Eye size={14} /> Show</>}
                    </button>
                  ) : null}
                </div>
              );
            })}
          </div>
          <Note msg={brand.msg} />
        </section>
      ) : null}
      <section className="card col" style={{ gap: 10 }}>
        <div className="col" style={{ gap: 2 }}>
          <b>Batt prices by R-value</b>
          <span className="tiny faint">Type your material price per square foot for kraft-faced (KFT) and unfaced (UNF) batts, your labor per square foot, and the face-staple add (kraft-faced only). Save, and every SKU&apos;s cost per bag fills in from its square feet per bag. You can still change any one SKU below.</span>
        </div>
        <div className="tbl-wrap">
          <table className="table ch-table tbl-cards">
            <thead>
              <tr>
                <th>R-value</th>
                <th className="r">KFT material $/sq ft</th>
                <th className="r">UNF material $/sq ft</th>
                <th className="r">Labor $/sq ft</th>
                <th className="r">Face staple add (KFT only)</th>
                <th className="r">SKUs</th>
                <th aria-label="Open" />
              </tr>
            </thead>
            <tbody>
              {rates.map((r) => {
                const n = skus(r.r_value).length;
                return (
                  <tr key={r.id} className={pick === r.r_value ? "on" : ""}>
                    <td><b>R-{r.r_value}</b></td>
                    <td className="r" data-l="KFT material $/sq ft">{canEdit ? <NumIn value={lab[r.id]?.kft ?? ""} onChange={(v) => setCell(r.id, "kft", v)} label={`R-${r.r_value} kraft-faced material per sq ft`} pre="$" width={80} placeholder={atR(r.r_value, true).length ? "–" : "no KFT"} disabled={!atR(r.r_value, true).length} /> : lab[r.id]?.kft ? `$${lab[r.id].kft}` : "–"}</td>
                    <td className="r" data-l="UNF material $/sq ft">{canEdit ? <NumIn value={lab[r.id]?.unf ?? ""} onChange={(v) => setCell(r.id, "unf", v)} label={`R-${r.r_value} unfaced material per sq ft`} pre="$" width={80} placeholder={atR(r.r_value, false).length ? "–" : "no UNF"} disabled={!atR(r.r_value, false).length} /> : lab[r.id]?.unf ? `$${lab[r.id].unf}` : "–"}</td>
                    <td className="r" data-l="Labor $/sq ft">{canEdit ? <NumIn value={lab[r.id]?.l ?? ""} onChange={(v) => setCell(r.id, "l", v)} label={`R-${r.r_value} labor per sq ft`} pre="$" width={72} placeholder="–" /> : r.labor_sqft !== null ? m2(r.labor_sqft) : "–"}</td>
                    <td className="r" data-l="Face staple add (KFT only)">{canEdit ? <NumIn value={lab[r.id]?.st ?? ""} onChange={(v) => setCell(r.id, "st", v)} label={`R-${r.r_value} face staple add per sq ft, kraft-faced only`} pre="+$" width={72} placeholder="–" /> : r.staple_sqft !== null ? `+${m2(r.staple_sqft)}` : "–"}</td>
                    <td className="r">{n || <span className="faint">add yours</span>}</td>
                    <td className="r">
                      <span className="row" style={{ gap: 4, justifyContent: "flex-end" }}>
                        {n ? <button type="button" className={`chip sm${pick === r.r_value ? " on" : ""}`} onClick={() => setPick(r.r_value)}>SKUs</button> : null}
                        {canEdit && !n ? (
                          <button type="button" className="iconbtn" aria-label={`Remove R-${r.r_value}`} onClick={() => save.run(() => removeRate(r.id), "R-value removed.")}>
                            <Trash2 size={15} />
                          </button>
                        ) : null}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {canEdit ? (
          <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
            <button type="button" className="btn sm" disabled={save.pending || !anyChange} onClick={() => save.run(saveAll, "Saved.")}>
              {save.pending ? "Saving…" : `Save batt prices${anyChange ? ` (${new Set([...changed, ...matChanged].map((x) => x.id)).size} R-value${new Set([...changed, ...matChanged].map((x) => x.id)).size === 1 ? "" : "s"})` : ""}`}
            </button>
            <span className="row" style={{ gap: 6, alignItems: "center" }}>
              <NumIn value={newR} onChange={setNewR} label="New R-value" pre="R-" width={56} placeholder="25" />
              <button type="button" className="btn sm dark" disabled={save.pending || !num(newR)} onClick={() => save.run(() => addRate("batt", newR, ""), "R-value added.", (r) => r.ok && setNewR(""))}>
                <Plus size={15} /> Add an R-value
              </button>
            </span>
          </div>
        ) : null}
        <Note msg={save.msg} />
      </section>
      {pick !== null
        ? makers
            .filter((m) => m.on.some((b) => Number(b.r_value) === pick))
            .map((m) => {
              const list = skus(pick).filter((b) => battMaker(b.name) === m.k);
              return <SkuTable key={`${pick}-${m.k}-${list.map((b) => `${b.id}:${stockCost(b)}:${b.sqft_per_unit}`).join()}`} r={pick} maker={battMakerLabel(m.k)} items={list} book={book} canEdit={canEdit} areas={areas} categories={categories} />;
            })
        : null}
      {orphan.length ? (
        <div className="alert err small" role="alert">
          <span>{orphan.length} batt{orphan.length === 1 ? " has an R-value" : "s have R-values"} with no labor row ({[...new Set(orphan.map((b) => `R-${b.r_value ?? "?"}`))].join(", ")}). Add the R-value above so they get labor.</span>
        </div>
      ) : null}
    </div>
  );
}

function SkuTable({ r, maker, items, book, canEdit, areas, categories }: { r: number; maker?: string; items: HubProduct[]; book: CostBook; canEdit: boolean; areas: WorkArea[]; categories: ProductCategory[] }) {
  const save = useSave();
  const rate = book.rates.find((x) => x.family === "batt" && x.r_value === r) ?? null;
  const [v, setV] = useState<Record<string, { cost: string; sq: string; margin: string }>>(() =>
    Object.fromEntries(items.map((p) => [p.id, { cost: s(stockCost(p)), sq: s(p.sqft_per_unit), margin: s(itemMargin(p)) }])),
  );
  const changed = items.filter((p) => v[p.id] && (v[p.id].cost !== s(stockCost(p)) || v[p.id].sq !== s(p.sqft_per_unit) || v[p.id].margin !== s(itemMargin(p))));
  return (
    <section className="card col" style={{ gap: 10 }}>
      <div className="col" style={{ gap: 2 }}>
        <b>{maker ? `${maker} · ` : ""}R-{r} · {items.length} SKU{items.length === 1 ? "" : "s"}</b>
        <span className="tiny faint">Labor filled in from the R-{r} row · bought by the bag</span>
      </div>
      <div className="tbl-wrap">
        <table className="table ch-table tbl-cards">
          <thead>
            <tr>
              <th>SKU</th>
              <th>Facing</th>
              <th>Size</th>
              <th className="r">Sq ft / bag</th>
              <th className="r">Cost / bag</th>
              <th className="r">Material $/sq ft</th>
              <th className="r">Labor $/sq ft</th>
              <th className="r">Cost $/sq ft</th>
              <th className="r">Margin</th>
              <th className="r">Price</th>
              {canEdit ? <th aria-label="Edit" /> : null}
            </tr>
          </thead>
          <tbody>
            {items.map((p) => {
              const x = v[p.id] ?? { cost: "", sq: "", margin: "" };
              const cost = num(x.cost);
              const sq = num(x.sq);
              const material = cost !== null && sq ? (cost / sq) * (1 + (p.waste_pct ?? 10) / 100) : null;
              const fit = rate?.labor_sqft ?? 0;
              const st = p.facing === "faced" ? rate?.staple_sqft ?? 0 : 0;
              const all = material !== null ? material + fit + st : null;
              const margin = num(x.margin) ?? itemMargin(p);
              return (
                <tr key={p.id}>
                  <td><b>{p.sku ?? "–"}</b></td>
                  <td>{p.facing === "faced" ? "Kraft faced" : p.facing === "unfaced" ? "Unfaced" : "–"}</td>
                  <td className="small">{size(p.name) ? `${size(p.name)}"` : "–"}</td>
                  <td className="r">{canEdit ? <NumIn value={x.sq} onChange={(nv) => setV((o) => ({ ...o, [p.id]: { ...x, sq: nv } }))} label={`${p.sku} sq ft per bag`} width={76} /> : x.sq}</td>
                  <td className="r">{canEdit ? <NumIn value={x.cost} onChange={(nv) => setV((o) => ({ ...o, [p.id]: { ...x, cost: nv } }))} label={`${p.sku} cost per bag`} pre="$" width={76} placeholder="–" /> : cost !== null ? m2(cost) : "–"}</td>
                  <td className="r">{material !== null ? m3(material) : "–"}</td>
                  <td className="r">{m2(fit)}{st ? ` + ${m2(st)}` : ""}</td>
                  <td className="r">{all !== null ? m3(all) : "–"}</td>
                  <td className="r">{canEdit ? <NumIn value={x.margin} onChange={(nv) => setV((o) => ({ ...o, [p.id]: { ...x, margin: nv } }))} label={`${p.sku} margin`} post="%" width={52} /> : `${margin}%`}</td>
                  <td className="r"><b>{all !== null ? m2(priceAt(all, margin)) : "–"}</b></td>
                  {canEdit ? <td className="r"><EditItem item={p} book={book} areas={areas} categories={categories} /></td> : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canEdit ? (
        <div className="row" style={{ gap: 8 }}>
          <button type="button" className="btn sm" disabled={save.pending || !changed.length} onClick={() => save.run(() => saveQuick(changed.map((p) => ({ id: p.id, cost: v[p.id].cost, sqft_per_unit: v[p.id].sq, margin_pct: v[p.id].margin }))), `R-${r} batts saved.`)}>
            Save {maker ? `${maker} ` : ""}R-{r} batts{changed.length ? ` (${changed.length})` : ""}
          </button>
        </div>
      ) : null}
      <Note msg={save.msg} />
    </section>
  );
}
