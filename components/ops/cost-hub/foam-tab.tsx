"use client";

import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Plus, Trash2 } from "lucide-react";
import { FOAM_COMMON, FOAM_LABOR_SET, buyCost, foamLaborSqft, itemMargin, priceAt, stockCost, type CostBook, type HubProduct } from "@/lib/ops/cost-hub";
import { addDepth, removeDepth, saveDepthLabor, saveFoam } from "@/app/(app)/ops/cost-hub/actions";
import { Note, NumIn, inch, int, m2, m3, num, s, useSave } from "./shared";

const KIND = { foam_oc: "OPEN CELL", foam_cc: "CLOSED CELL", foam_roof: "ROOFING" } as Record<string, string>;
const SOURCE = { foam_oc: "R-values from Intertek CCRR-0393", foam_cc: "R-values from ICC-ES ESR-4427" } as Record<string, string>;

/** Spray foam: each master product with its cost, yield and labor, and every depth priced per sq ft. */
export function FoamTab({ book, canEdit }: { book: CostBook; canEdit: boolean }) {
  const foams = book.products.filter((p) => p.active && p.kind.startsWith("foam_"));
  const [open, setOpen] = useState<string | null>(foams[0]?.id ?? null);
  if (!foams.length) return <div className="card small muted">No spray foam products yet. Add one with Add item (category Spray foam).</div>;
  return (
    <div className="col" style={{ gap: 14 }}>
      {foams.map((p) => (
        <FoamCard key={p.id} p={p} book={book} open={open === p.id} onToggle={() => setOpen(open === p.id ? null : p.id)} canEdit={canEdit} />
      ))}
    </div>
  );
}

function FoamCard({ p, book, open, onToggle, canEdit }: { p: HubProduct; book: CostBook; open: boolean; onToggle: () => void; canEdit: boolean }) {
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
  const common = p.kind === "foam_oc" ? FOAM_COMMON.oc : FOAM_COMMON.cc;
  const shown = all ? rows : rows.filter((r) => common.some((d) => Math.abs(d - r.d.depth_in) < 0.001) || r.typed !== null);
  const sample = foamLaborSqft({ depths: [] }, live.lp, 3.5);
  const changed = depths.filter((d) => (own[d.id] ?? "") !== s(d.labor_sqft));

  return (
    <section className="card col ch-card" style={{ gap: 14 }}>
      <button type="button" className="ch-card-head" onClick={onToggle} aria-expanded={open}>
        <span className="col" style={{ gap: 2, minWidth: 0, textAlign: "left" }}>
          <span className="ch-kicker">MASTER PRODUCT · {KIND[p.kind] ?? "SPRAY FOAM"}</span>
          <b className="ch-title">{p.name}</b>
          <span className="tiny faint">
            {[p.yield_bf ? `Yield ${int(p.yield_bf)} board ft` : "No yield yet", `${depths.length} depths${depths.length ? `, ${inch(depths[0].depth_in)} to ${inch(depths[depths.length - 1].depth_in)}` : ""}`, SOURCE[p.kind]].filter(Boolean).join(" · ")}
          </span>
        </span>
        {open ? <ChevronDown size={20} /> : <ChevronRight size={20} />}
      </button>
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
          <span className="small muted">
            {f.labor_unit === "sqft" ? (
              <>Type your labor per sq ft on each depth below. Depths you leave blank use <b>{m2(live.rate)} a set</b>: {live.y ? m3(sample) : "–"} a sq ft at 3.50&quot;.</>
            ) : (
              <>
                <b>{m2(live.rate)} a set</b>: {live.y ? `$${(live.rate / live.y).toFixed(4)}` : "–"} a board ft at your yield, and per sq ft = {m2(live.rate)} ÷ ({live.y ? int(live.y) : "yield"} ÷ depth). Change any depth to override it.
              </>
            )}
          </span>
          {canEdit ? (
            <div className="row wrap" style={{ gap: 8 }}>
              <button type="button" className="btn sm" disabled={pending} onClick={() => run(() => saveFoam({ id: p.id, ...f }), `${p.name} saved.`)}>
                {pending ? "Saving…" : "Save this foam"}
              </button>
            </div>
          ) : null}
          <Note msg={msg} />

          <div className="tbl-wrap">
            <table className="table ch-table">
              <thead>
                <tr>
                  <th>Depth</th>
                  <th>R-value</th>
                  <th className="r">Sq ft per set</th>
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
                    <td>{r.d.r_value !== null ? `R-${r.d.r_value}` : "–"}</td>
                    <td className="r">{r.perSet ? int(r.perSet) : "–"}</td>
                    <td className="r">
                      {canEdit ? (
                        <NumIn value={own[r.d.id] ?? ""} onChange={(v) => setOwn((x) => ({ ...x, [r.d.id]: v }))} label={`Labor per sq ft at ${inch(r.d.depth_in)}`} pre="$" width={78} placeholder={r.def ? r.def.toFixed(3) : "–"} />
                      ) : (
                        m3(r.labor)
                      )}
                      {r.typed !== null ? <span className="ch-own" title="Your own labor for this depth">✎</span> : null}
                    </td>
                    <td className="r">{r.material ? m3(r.material) : "–"}</td>
                    <td className="r">{r.cost ? m3(r.cost) : "–"}</td>
                    <td className="r"><b>{r.cost ? m2(r.price) : "–"}</b></td>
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
          {rows.some((r) => r.typed !== null) ? <span className="tiny faint">✎ Your own labor for that depth: it stays when the rate per set changes. Clear the box to go back to the rate.</span> : null}
        </>
      ) : null}
    </section>
  );
}
