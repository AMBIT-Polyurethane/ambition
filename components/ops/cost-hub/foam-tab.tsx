"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { FOAM_COMMON, FOAM_LABOR_SET, buyCost, foamLaborSqft, itemMargin, priceAt, stockCost, type CostBook, type HubProduct } from "@/lib/ops/cost-hub";
import { addDepth, removeDepth, saveDepthLabor, saveFoam } from "@/app/(app)/ops/cost-hub/actions";
import type { ProductCategory, WorkArea } from "@/lib/ops/defaults";
import { EditItem } from "./edit-item";
import { AreaTextsCard } from "./area-texts";
import { Note, NumIn, inch, int, m2, m3, num, s, useSave } from "./shared";

const KIND = { foam_oc: "OPEN CELL", foam_cc: "CLOSED CELL", foam_roof: "ROOFING" } as Record<string, string>;

/** Spray foam: each master product with its cost, yield and labor, and every depth priced per sq ft. */
export function FoamTab({ book, canEdit, areas = [], categories = [] }: { book: CostBook; canEdit: boolean; areas?: WorkArea[]; categories?: ProductCategory[] }) {
  const foams = book.products.filter((p) => p.active && p.kind.startsWith("foam_"));
  const [open, setOpen] = useState<string | null>(foams[0]?.id ?? null);
  if (!foams.length) return <div className="card small muted">No spray foam products yet. Add one with Add item (category Spray foam).</div>;
  return (
    <div className="col" style={{ gap: 14 }}>
      {foams.map((p) => (
        <FoamCard key={p.id} p={p} book={book} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} canEdit={canEdit} areas={areas} categories={categories} />
      ))}
    </div>
  );
}

function FoamCard({ p, book, open, onToggle, canEdit, areas, categories }: { p: HubProduct; book: CostBook; open: boolean; onToggle: () => void; canEdit: boolean; areas: WorkArea[]; categories: ProductCategory[] }) {
  const { pending, msg, run } = useSave();
  const unit0 = p.labor_unit === "bf" || p.labor_unit === "sqft" ? p.labor_unit : "set";
  const setRate = p.labor_rate ?? FOAM_LABOR_SET;
  const [f, setF] = useState({
    buy_unit: p.buy_unit ?? "lb",
    buy_cost: s(p.buy_per_stock ? buyCost(p) : p.cost !== null && p.lb_per_set ? Math.round((p.cost / p.lb_per_set) * 10000) / 10000 : p.buy_cost),
    lb_per_set: s(p.buy_per_stock ?? p.lb_per_set ?? 1000),
    yield_bf: s(p.yield_bf),
    waste_pct: s(p.waste_pct ?? 10),
    margin_pct: s(itemMargin(p)),
    labor_unit: unit0,
    labor_value: s(unit0 === "bf" && p.yield_bf ? Math.round((setRate / p.yield_bf) * 10000) / 10000 : setRate),
  });
  const depths = book.depths.filter((d) => d.product_id === p.id).sort((a, b) => a.depth_in - b.depth_in);
  const [own, setOwn] = useState<Record<string, string>>(() => Object.fromEntries(depths.map((d) => [d.id, s(d.labor_sqft)])));
  const [newDepth, setNewDepth] = useState("");
  // A depth's labor comes from the labor per set and the yield; ✎ opens a box to give one depth its own.
  const [editing, setEditing] = useState<Record<string, boolean>>({});
  const [all, setAll] = useState(false);

  // Live: the product as typed (so the table moves while you type).
  const live = useMemo(() => {
    const y = num(f.yield_bf) ?? 0;
    const per = f.buy_unit === "set" ? 1 : num(f.lb_per_set) ?? 0;
    const lv = num(f.labor_value);
    const rate = f.labor_unit === "set" ? lv ?? setRate : f.labor_unit === "bf" ? (lv ?? 0) * y : setRate;
    const bc = num(f.buy_cost);
    const lp: HubProduct = { ...p, yield_bf: y, cost: bc !== null && per ? bc * per : null, buy_cost: bc, buy_per_stock: per, waste_pct: num(f.waste_pct) ?? 0, labor_rate: rate };
    return { lp, y, rate, margin: num(f.margin_pct) ?? itemMargin(p), cost: stockCost(lp) };
  }, [f, p, setRate]);
  const set = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));

  const rows = depths.map((d) => {
    const typed = num(own[d.id] ?? "");
    const def = live.y ? (live.rate * d.depth_in) / live.y : 0;
    const labor = typed ?? def;
    const perSet = live.y ? live.y / d.depth_in : 0;
    const material = perSet && live.cost !== null ? (live.cost / perSet) * (1 + (live.lp.waste_pct ?? 0) / 100) : 0;
    const cost = material + labor;
    return { d, typed, def, labor, perSet, material, cost, price: priceAt(cost, live.margin) };
  });
  // The depths most bid (the rest open with Show all), plus any depth with its own labor.
  // Roofing foam's chart is its coverage chart: square feet per set (and sets per 1,000 sq ft) at each thickness.
  const roof = p.kind === "foam_roof";
  const common = p.kind === "foam_oc" ? FOAM_COMMON.oc : p.kind === "foam_roof" ? FOAM_COMMON.roof : FOAM_COMMON.cc;
  const shown = all ? rows : rows.filter((r) => common.some((d) => Math.abs(d - r.d.depth_in) < 0.001) || r.typed !== null);
  const sample = foamLaborSqft({ depths: [] }, live.lp, 3.5);
  const changed = depths.filter((d) => (own[d.id] ?? "") !== s(d.labor_sqft));

  return (
    <section className="card col ch-card" style={{ gap: 14 }}>
      <div className="row" style={{ gap: 8, alignItems: "flex-start" }}>
      <button type="button" className="ch-card-head grow" onClick={onToggle} aria-expanded={open}>
        <span className="col" style={{ gap: 2, minWidth: 0, textAlign: "left" }}>
          <span className="ch-kicker">{KIND[p.kind] ?? "SPRAY FOAM"}</span>
          <b className="ch-title">{p.name}</b>
          <span className="tiny faint">
            {p.yield_bf ? `${int(p.yield_bf)} board ft per set` : "No yield yet"}
          </span>
        </span>
        {open ? <ChevronDown size={20} /> : <ChevronRight size={20} />}
      </button>
      {canEdit ? <EditItem item={p} book={book} areas={areas} categories={categories} /> : null}
      </div>
      {open ? (
        <>
          <div className="ch-grid">
            <label className="field">
              <span className="label">Purchased in</span>
              <select className="select sm" value={f.buy_unit} onChange={(e) => set("buy_unit")(e.target.value)} disabled={!canEdit}>
                <option value="lb">Lb</option>
                <option value="set">Set</option>
                <option value="drum">Drum</option>
              </select>
            </label>
            <label className="field">
              <span className="label">Cost per {f.buy_unit}</span>
              <NumIn value={f.buy_cost} onChange={set("buy_cost")} label={`Cost per ${f.buy_unit}`} pre="$" placeholder="–" disabled={!canEdit} />
            </label>
            {f.buy_unit !== "set" ? (
              <label className="field">
                <span className="label">{f.buy_unit === "lb" ? "Lb" : "Drums"} in one set</span>
                <NumIn value={f.lb_per_set} onChange={set("lb_per_set")} label="Bought units in one set" disabled={!canEdit} />
              </label>
            ) : null}
            <label className="field">
              <span className="label">Yield per set (board ft)</span>
              <NumIn value={f.yield_bf} onChange={set("yield_bf")} label="Yield per set" width={104} disabled={!canEdit} />
            </label>
            <label className="field">
              <span className="label">Waste</span>
              <NumIn value={f.waste_pct} onChange={set("waste_pct")} label="Waste %" post="%" width={64} disabled={!canEdit} />
            </label>
            <label className="field">
              <span className="label">Margin</span>
              <NumIn value={f.margin_pct} onChange={set("margin_pct")} label="Margin %" post="%" width={64} disabled={!canEdit} />
            </label>
          </div>
          <div className="row wrap" style={{ gap: 12, alignItems: "flex-end" }}>
            <div className="field">
              <span className="label">Labor rate in</span>
              <div className="seg" role="radiogroup" aria-label="Labor rate in" style={{ minWidth: 300 }}>
                {[["sqft", "$ per sq ft"], ["bf", "$ per board ft"], ["set", "$ per set"]].map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    role="radio"
                    aria-checked={f.labor_unit === k}
                    className={f.labor_unit === k ? "on" : ""}
                    disabled={!canEdit}
                    onClick={() =>
                      setF((x) => ({ ...x, labor_unit: k, labor_value: k === "set" ? s(Math.round(live.rate * 100) / 100) : k === "bf" && live.y ? s(Math.round((live.rate / live.y) * 10000) / 10000) : x.labor_value }))
                    }
                  >
                    {l}
                  </button>
                ))}
              </div>
            </div>
            {f.labor_unit !== "sqft" ? (
              <label className="field">
                <span className="label">Labor per {f.labor_unit === "set" ? "set" : "board ft"}</span>
                <NumIn value={f.labor_value} onChange={set("labor_value")} label="Labor rate" pre="$" width={96} disabled={!canEdit} />
              </label>
            ) : null}
          </div>
          {canEdit ? (
            <div className="row wrap" style={{ gap: 8 }}>
              <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => saveFoam({ id: p.id, ...f }), `${p.name} saved.`)}>
                {pending ? "Saving…" : "Save this foam"}
              </button>
            </div>
          ) : null}
          <Note msg={msg} />

          <div className="tbl-wrap">
            <table className="table ch-table tbl-cards">
              <thead>
                <tr>
                  <th>Depth</th>
                  <th>R-value</th>
                  <th className="r">Sq ft per set</th>
                  {roof ? <th className="r">Sets per 1,000 sq ft</th> : null}
                  <th className="r">Labor $/sq ft</th>
                  <th className="r">Material $/sq ft (+{f.waste_pct || 0}%)</th>
                  <th className="r">Cost $/sq ft</th>
                  <th className="r">Price at {live.margin}%</th>
                  {canEdit ? <th aria-label="Remove" /> : null}
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.d.id}>
                    <td><b>{inch(r.d.depth_in)}</b></td>
                    <td data-l="R-value">{r.d.r_value !== null ? `R-${r.d.r_value}` : "–"}</td>
                    <td className="r" data-l="Sq ft per set">{r.perSet ? int(r.perSet) : "–"}</td>
                    {roof ? <td className="r" data-l="Sets per 1,000 sq ft">{r.perSet ? (1000 / r.perSet).toFixed(2) : "–"}</td> : null}
                    <td className="r" data-l={r.typed !== null ? "Labor $/sq ft (yours)" : "Labor $/sq ft"}>
                      {canEdit && (r.typed !== null || editing[r.d.id]) ? (
                        <span className="ch-labor">
                          <NumIn value={own[r.d.id] ?? ""} onChange={(v) => setOwn((x) => ({ ...x, [r.d.id]: v }))} label={`Your labor per sq ft at ${inch(r.d.depth_in)}`} pre="$" width={78} placeholder={r.def ? r.def.toFixed(3) : "–"} />
                          <button
                            type="button"
                            className="iconbtn"
                            title="Use the labor per set again"
                            aria-label={`Use the labor per set at ${inch(r.d.depth_in)}`}
                            onClick={() => { setOwn((x) => ({ ...x, [r.d.id]: "" })); setEditing((x) => ({ ...x, [r.d.id]: false })); }}
                          >
                            <RotateCcw size={14} />
                          </button>
                        </span>
                      ) : (
                        <span className="ch-labor">
                          <span className="ch-auto">{r.def ? m3(r.labor) : "–"}</span>
                          {canEdit ? (
                            <button type="button" className="iconbtn" title="Give this depth its own labor" aria-label={`Set your own labor at ${inch(r.d.depth_in)}`} onClick={() => { setOwn((x) => ({ ...x, [r.d.id]: r.def ? r.def.toFixed(3) : "" })); setEditing((x) => ({ ...x, [r.d.id]: true })); }}>
                              <Pencil size={13} />
                            </button>
                          ) : null}
                        </span>
                      )}
                    </td>
                    <td className="r" data-l="Material $/sq ft">{r.material ? m3(r.material) : "–"}</td>
                    <td className="r" data-l="Cost $/sq ft">{r.cost ? m3(r.cost) : "–"}</td>
                    <td className="r" data-l={`Price at ${live.margin}%`}><b>{r.cost ? m2(r.price) : "–"}</b></td>
                    {canEdit ? (
                      <td>
                        <button type="button" className="iconbtn" aria-label={`Remove ${inch(r.d.depth_in)}`} onClick={() => run(() => removeDepth(r.d.id), "Depth removed.")}>
                          <Trash2 size={15} />
                        </button>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <span className="tiny faint">
            {f.labor_unit === "sqft"
              ? "With $ per sq ft, tap ✎ on each depth you bid and type its labor per sq ft, then Save depth labor. A depth left alone uses the old rate per set."
              : live.y
              ? `Labor per sq ft at each depth comes from your labor (${m2(live.rate)} a set) and yield (${int(live.y)} board ft a set): ${m2(live.rate)} × depth ÷ ${int(live.y)}. It changes as you type; Save this foam keeps it.`
              : "Type the yield per set and the labor, and labor per sq ft fills in for every depth."}
            {canEdit && f.labor_unit !== "sqft" ? " Tap ✎ to give one depth its own labor, ↺ to go back." : ""}
          </span>
          <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
            {rows.length > shown.length || all ? (
              <button type="button" className="btn sm dark" onClick={() => setAll(!all)}>
                {all ? "Show fewer depths" : `Show all ${rows.length} depths`}
              </button>
            ) : null}
            {canEdit ? (
              <>
                <button type="button" className="btn sm" disabled={pending || !changed.length} onClick={() => run(() => saveDepthLabor(changed.map((d) => ({ id: d.id, labor_sqft: own[d.id] ?? "" }))), "Depth labor saved.")}>
                  Save depth labor{changed.length ? ` (${changed.length})` : ""}
                </button>
                <span className="row" style={{ gap: 6, alignItems: "center" }}>
                  <NumIn value={newDepth} onChange={setNewDepth} label="New depth in inches" post="in" width={70} placeholder="15.5" />
                  <button type="button" className="btn sm dark" disabled={pending || !num(newDepth)} onClick={() => run(() => addDepth(p.id, newDepth, ""), "Depth added.", (r) => r.ok && setNewDepth(""))}>
                    <Plus size={15} /> Add a depth
                  </button>
                </span>
              </>
            ) : null}
          </div>
          {areas.length ? (
            <div className="ch-at-box">
              <AreaTextsCard p={p} areas={areas} canEdit={canEdit} />
            </div>
          ) : null}
        </>
      ) : null}
    </section>
  );
}
