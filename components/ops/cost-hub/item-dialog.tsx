"use client";

import { useMemo, useState } from "react";
import { X } from "lucide-react";
import { FOAM_COMMON, LABOR_UNITS, UNITS, allCategories, buyCost, itemMargin, marginDefault, priceAt, type HubDepth, type HubProduct } from "@/lib/ops/cost-hub";
import { addCategory, removeItem, saveItem, type ItemInput } from "@/app/(app)/ops/cost-hub/actions";
import type { ProductCategory, WorkArea } from "@/lib/ops/defaults";
import type { AreaTexts } from "@/lib/ops/area-text";
import { AreaTextFields } from "./area-texts";
import { ChartDialog, startRows, type ChartIn } from "./chart-dialog";
import { chartFor } from "@/lib/ops/coverage";
import { Note, NumIn, m2, m3, num, s, useSave } from "./shared";

const BIG = ["case", "box", "bundle", "pallet", "pack"];

function fromProduct(p: HubProduct | null, type: "product" | "service"): ItemInput {
  if (!p)
    return { id: null, item_type: type, name: "", sku: "", category: type === "service" ? "other" : "air_seal", foam_kind: "foam_oc", labor_from: "own", r_value: "", facing: "unfaced", buy_unit: "tube", stock_unit: "tube", buy_cost: "", conv: "", conv_dir: "stock_per_buy", coverage: "", yield_bf: "", labor_rate: "", labor_unit: "sqft", overhead: "", waste_pct: type === "service" ? "0" : "10", margin_pct: String(marginDefault(type === "service" ? "other" : "air_seal")) };
  const buy = p.buy_unit ?? p.unit;
  const per = p.buy_per_stock ?? 1;
  const dir: ItemInput["conv_dir"] = per < 1 ? "stock_per_buy" : "buy_per_stock";
  return {
    id: p.id,
    item_type: p.item_type,
    name: p.name,
    sku: p.sku ?? "",
    category: p.category ?? "other",
    foam_kind: p.kind.startsWith("foam") ? p.kind : "foam_oc",
    labor_from: p.family === "batt" ? "batt" : p.family === "loose_fg" || p.family === "loose_cell" ? "loose" : "own",
    r_value: s(p.r_value),
    facing: p.facing ?? "unfaced",
    buy_unit: buy,
    stock_unit: p.unit,
    buy_cost: s(buyCost(p)),
    conv: buy === p.unit ? "" : s(dir === "stock_per_buy" ? Math.round((1 / per) * 1000) / 1000 : per),
    conv_dir: dir,
    coverage: s(p.sqft_per_unit),
    yield_bf: s(p.yield_bf),
    labor_rate: s(p.labor_rate),
    labor_unit: p.labor_unit ?? "sqft",
    overhead: s(p.overhead),
    waste_pct: s(p.waste_pct ?? 10),
    margin_pct: s(itemMargin(p)),
  };
}

/**
 * Add item / edit item: an installed product (bought, stocked, covers, labor) or a service (labor + overhead).
 * From a quote: `onSaved` gets the new item's id (the quote adds it as a line), `areas` shows the proposal wording.
 */
export function ItemDialog({ item, type, onClose, onSaved, areas, startName, title, depths = [], categories = [], startCategory }: { item: HubProduct | null; type: "product" | "service"; onClose: () => void; onSaved?: (id: string) => void; areas?: WorkArea[]; startName?: string; title?: string; depths?: HubDepth[]; categories?: ProductCategory[]; startCategory?: string }) {
  // The contractor's own categories, plus any added from here (before the page reloads them).
  const [cats, setCats] = useState<ProductCategory[]>(categories);
  const [newCat, setNewCat] = useState<string | null>(null);
  const [catErr, setCatErr] = useState<string | null>(null);
  const [catBusy, setCatBusy] = useState(false);
  const [f, setF] = useState<ItemInput>(() => ({ ...fromProduct(item, type), ...(startName && !item ? { name: startName } : {}), ...(startCategory && !item && type === "product" ? { category: startCategory, margin_pct: String(marginDefault(startCategory)) } : {}) }));
  // Proposal wording (0144): sent only when changed, so the dialog still saves before that update is run.
  const [texts, setTexts] = useState<AreaTexts>(() => item?.area_descriptions ?? {});
  const [textsChanged, setTextsChanged] = useState(false);
  const [customBuy, setCustomBuy] = useState(false);
  const [customStock, setCustomStock] = useState(false);
  const { pending, msg, run } = useSave();
  const set = <K extends keyof ItemInput>(k: K) => (v: ItemInput[K]) => setF((x) => ({ ...x, [k]: v }));
  const service = f.item_type === "service";
  const foam = !service && f.category === "foam";
  const insul = !service && ["fiberglass", "cellulose", "rock_wool"].includes(f.category);
  const batt = insul && f.labor_from === "batt";
  // A blown brand priced from its maker's built-in chart (Blown-in › Blown fiberglass brands): no chart of its own.
  const maker = item && f.labor_from === "loose" ? chartFor(item.coverage_key) : null;
  // Priced by the each (Dec 17 2026): a dehumidifier, a pump, a vent kit. No coverage: a quote asks how many.
  const [byEach, setByEach] = useState(() =>
    item ? item.item_type === "product" && !item.kind.startsWith("foam") && item.family !== "batt" && !(item.family ?? "").startsWith("loose") && !item.sqft_per_unit && !depths.some((d) => d.product_id === item.id) : false,
  );
  const pickEach = (on: boolean) => {
    setByEach(on);
    if (on)
      setF((x) => {
        const fresh = !item && x.buy_unit === "tube" && x.stock_unit === "tube";
        return { ...x, coverage: "", labor_unit: x.labor_unit === "sqft" ? "unit" : x.labor_unit, waste_pct: x.waste_pct === "10" ? "0" : x.waste_pct, ...(fresh ? { buy_unit: "each", stock_unit: "each" } : {}) };
      });
  };

  // Coverage chart (0145): the rows saved for this item. Spray foam has a row for every 1/4"; the chart shows the
  // common depths and any depth with its own numbers.
  const savedChart = useMemo<ChartIn[]>(() => {
    if (!item) return [];
    const isFoam = item.kind.startsWith("foam");
    const common = isFoam ? (item.kind === "foam_oc" ? FOAM_COMMON.oc : FOAM_COMMON.cc) : [];
    return depths
      .filter((d) => d.product_id === item.id && (!isFoam || d.labor_sqft !== null || (d.coverage_sqft ?? null) !== null || common.some((c) => Math.abs(c - d.depth_in) < 0.001)))
      .sort((a, b) => a.depth_in - b.depth_in)
      .map((d) => ({ depth: String(d.depth_in), r: d.r_value === null ? "" : String(d.r_value), labor: d.labor_sqft === null ? "" : String(d.labor_sqft), coverage: d.coverage_sqft === null || d.coverage_sqft === undefined ? "" : String(d.coverage_sqft) }));
  }, [item, depths]);
  const [chart, setChart] = useState<ChartIn[] | null>(null); // null: not opened (left as saved)
  const [chartOpen, setChartOpen] = useState(false);
  const rowsNow = chart ?? savedChart;
  const hasChart = !foam && rowsNow.length > 0;
  const chartSummary = (() => {
    const rs = rowsNow.map((r) => Number(r.r)).filter((x) => x > 0);
    const ds = rowsNow.map((r) => Number(r.depth)).filter((x) => x > 0);
    if (rs.length) return `R-${Math.min(...rs)} to R-${Math.max(...rs)}`;
    if (ds.length) return `${Math.min(...ds)}" to ${Math.max(...ds)}"`;
    return "";
  })();

  const calc = useMemo(() => {
    const cost = num(f.buy_cost);
    const same = f.buy_unit === f.stock_unit;
    const conv = num(f.conv);
    const per = same ? 1 : conv ? (f.conv_dir === "stock_per_buy" ? 1 / conv : conv) : null;
    const stock = cost !== null && per ? cost * per : null;
    const cov = num(f.coverage);
    const waste = (num(f.waste_pct) ?? 0) / 100;
    const material = stock !== null && cov ? (stock / cov) * (1 + waste) : null;
    const labor = num(f.labor_rate) ?? 0;
    const overhead = num(f.overhead) ?? 0;
    const margin = num(f.margin_pct) ?? 0;
    if (service) return { stock, material: null, cost: labor + overhead, price: priceAt(labor + overhead, margin), margin };
    if (byEach) {
      const each = stock !== null ? stock * (1 + waste) : null;
      const c = each !== null ? each + (f.labor_unit === "unit" ? labor : 0) : null;
      return { stock, material: each, cost: c, price: c !== null ? priceAt(c, margin) : null, margin };
    }
    const perSq = material !== null ? material + (f.labor_unit === "sqft" ? labor : 0) : null;
    return { stock, material, cost: perSq, price: perSq !== null ? priceAt(perSq, margin) : null, margin };
  }, [f, service, byEach]);

  const unitSelect = (value: string, onChange: (v: string) => void, custom: boolean, setCustom: (b: boolean) => void, label: string) =>
    custom || !(UNITS as readonly string[]).includes(value) ? (
      <input className="input sm" value={value} onChange={(e) => onChange(e.target.value.toLowerCase())} placeholder="bundle" aria-label={label} maxLength={20} autoFocus={custom} />
    ) : (
      <select
        className="select sm"
        value={value}
        aria-label={label}
        onChange={(e) => {
          if (e.target.value === "__new") {
            setCustom(true);
            onChange("");
          } else onChange(e.target.value);
        }}
      >
        {UNITS.map((u) => <option key={u} value={u}>{u[0].toUpperCase() + u.slice(1)}</option>)}
        <option value="__new">+ New unit</option>
      </select>
    );

  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label={item ? `Edit ${item.name}` : "Add item"} onClick={onClose}>
      <div className="ops-modal-card col ch-dialog" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <b>{item ? `Edit ${item.name}` : title ?? (service ? "Add a service" : "Add a product")}</b>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {!item ? (
          <div className="seg" role="radiogroup" aria-label="Product or service">
            <button type="button" role="radio" aria-checked={!service} className={!service ? "on" : ""} onClick={() => setF((x) => ({ ...x, item_type: "product", waste_pct: "10", margin_pct: String(marginDefault(x.category)) }))}>Installed product</button>
            <button type="button" role="radio" aria-checked={service} className={service ? "on" : ""} onClick={() => setF((x) => ({ ...x, item_type: "service", waste_pct: "0", labor_unit: "sqft", margin_pct: String(marginDefault("other")) }))}>Service</button>
          </div>
        ) : null}
        <span className="tiny faint">{service ? "Labor only: removals, prep, trip charges. Overhead covers what the labor doesn't: dump fees, bags, the vacuum truck. Both are per unit." : "Material you buy, stock and install."}</span>
        <div className="grid2">
          <label className="field"><span className="label">Name</span><input className="input" value={f.name} onChange={(e) => set("name")(e.target.value)} maxLength={120} placeholder={service ? "Removal 1 to 7 inches" : "Caulk"} /></label>
          <label className="field"><span className="label">SKU</span><input className="input" value={f.sku} onChange={(e) => set("sku")(e.target.value)} maxLength={40} placeholder="Optional" /></label>
        </div>
        {!service ? (
          <div className="grid2">
            <label className="field">
              <span className="label">Category</span>
              {newCat === null ? (
                <select
                  className="select"
                  value={f.category}
                  onChange={(e) => {
                    if (e.target.value === "__new") return setNewCat("");
                    setF((x) => ({ ...x, category: e.target.value, margin_pct: String(marginDefault(e.target.value)) }));
                  }}
                >
                  {allCategories(cats).map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
                  <option value="__new">+ New category…</option>
                </select>
              ) : (
                <span className="row" style={{ gap: 6 }}>
                  <input className="input grow" value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Radiant barrier" maxLength={40} autoFocus aria-label="New category name" />
                  <button
                    type="button"
                    className="btn sm"
                    disabled={catBusy || !newCat.trim()}
                    onClick={async () => {
                      setCatBusy(true);
                      setCatErr(null);
                      const r = await addCategory(newCat);
                      setCatBusy(false);
                      if (!r.ok) return setCatErr(r.error);
                      if (r.key && r.label) {
                        const c = { key: r.key, label: r.label };
                        setCats((cs) => (cs.some((x) => x.key === c.key) ? cs : [...cs, c]));
                        setF((x) => ({ ...x, category: c.key, margin_pct: String(marginDefault(c.key)) }));
                      }
                      setNewCat(null);
                    }}
                  >
                    {catBusy ? "…" : "Add"}
                  </button>
                  <button type="button" className="btn sm ghost" onClick={() => { setNewCat(null); setCatErr(null); }}>Cancel</button>
                </span>
              )}
              {catErr ? <span className="tiny red">{catErr}</span> : null}
            </label>
            {foam ? (
              <label className="field">
                <span className="label">Foam type</span>
                <select className="select" value={f.foam_kind} onChange={(e) => set("foam_kind")(e.target.value)}>
                  <option value="foam_oc">Open cell</option>
                  <option value="foam_cc">Closed cell</option>
                  <option value="foam_roof">Roofing</option>
                </select>
              </label>
            ) : insul ? (
              <label className="field">
                <span className="label">Labor from</span>
                <select className="select" value={f.labor_from} onChange={(e) => set("labor_from")(e.target.value as ItemInput["labor_from"])}>
                  <option value="own">Its own labor</option>
                  <option value="batt">Batt labor by R-value</option>
                  <option value="loose">Blown-in labor by R-value</option>
                </select>
              </label>
            ) : null}
          </div>
        ) : null}
        {insul && f.labor_from === "batt" ? (
          <div className="grid2">
            <label className="field"><span className="label">R-value</span><NumIn value={f.r_value ?? ""} onChange={set("r_value")} label="R-value" pre="R-" width={70} /></label>
            <label className="field">
              <span className="label">Facing</span>
              <select className="select" value={f.facing} onChange={(e) => set("facing")(e.target.value)}>
                <option value="unfaced">Unfaced</option>
                <option value="faced">Kraft faced (adds face staple)</option>
              </select>
            </label>
          </div>
        ) : null}

        {!service && !foam && !batt && f.labor_from !== "loose" && !hasChart ? (
          <div className="field">
            <span className="label">Priced by</span>
            <div className="seg sm" role="radiogroup" aria-label="Priced by">
              <button type="button" role="radio" aria-checked={!byEach} className={!byEach ? "on" : ""} onClick={() => pickEach(false)}>The sq ft it covers</button>
              <button type="button" role="radio" aria-checked={byEach} className={byEach ? "on" : ""} onClick={() => pickEach(true)}>Each</button>
            </div>
            <span className="tiny faint">{byEach ? `Sold and installed ${!f.stock_unit || f.stock_unit === "each" ? "one at a time" : `by the ${f.stock_unit}`}, like a dehumidifier or a pump. A quote asks how many.` : "Caulk, mesh, poly and the like: a quote works out how many from the sq ft."}</span>
          </div>
        ) : null}
        {!service ? (
          <>
            <div className="ch-grid">
              <label className="field"><span className="label">Bought in</span>{unitSelect(f.buy_unit, set("buy_unit"), customBuy, setCustomBuy, "Bought in")}</label>
              <label className="field"><span className="label">Cost per {f.buy_unit || "unit"}</span><NumIn value={f.buy_cost} onChange={set("buy_cost")} label="Cost per bought unit" pre="$" width={90} /></label>
              <label className="field"><span className="label">Stocked in</span>{unitSelect(f.stock_unit, set("stock_unit"), customStock, setCustomStock, "Stocked in")}</label>
              {f.buy_unit !== f.stock_unit && f.buy_unit && f.stock_unit ? (
                <label className="field">
                  <span className="label">
                    <select className="ch-inline-select" value={f.conv_dir} onChange={(e) => set("conv_dir")(e.target.value as ItemInput["conv_dir"])} aria-label="Which way">
                      <option value="stock_per_buy">{cap(f.stock_unit)}s in one {f.buy_unit}</option>
                      <option value="buy_per_stock">{cap(f.buy_unit)}s in one {f.stock_unit}</option>
                    </select>
                  </span>
                  <NumIn value={f.conv} onChange={set("conv")} label="How many" width={80} placeholder={BIG.includes(f.buy_unit) ? "12" : "1000"} />
                </label>
              ) : null}
            </div>
            {f.buy_unit !== f.stock_unit && calc.stock !== null ? <span className="tiny faint">Cost per {f.stock_unit}: <b>{m2(calc.stock)}</b></span> : null}
            <div className="ch-grid">
              {foam ? (
                <>
                  <label className="field"><span className="label">Yield per set (board ft)</span><NumIn value={f.yield_bf ?? ""} onChange={set("yield_bf")} label="Yield" width={90} /></label>
                  {!item || item.labor_unit === "set" ? (
                    <label className="field"><span className="label">Labor per set</span><NumIn value={f.labor_rate} onChange={set("labor_rate")} label="Labor per set" pre="$" width={80} placeholder="475" /></label>
                  ) : null}
                </>
              ) : hasChart || byEach ? null : f.labor_from !== "loose" ? (
                <label className="field"><span className="label">Covers (sq ft per {f.stock_unit || "unit"})</span><NumIn value={f.coverage} onChange={set("coverage")} label="Sq ft per stocked unit" width={90} placeholder={f.category === "poly" ? "Your roll size" : "45"} /></label>
              ) : null}
              {!foam && f.labor_from === "own" && !hasChart ? (
                <>
                  <label className="field"><span className="label">Labor</span><NumIn value={f.labor_rate} onChange={set("labor_rate")} label="Labor" pre="$" width={80} placeholder="–" /></label>
                  <label className="field">
                    <span className="label">Labor per</span>
                    <select className="select sm" value={f.labor_unit} onChange={(e) => set("labor_unit")(e.target.value)}>
                      <option value="sqft">Sq ft</option>
                      <option value="unit">{cap(f.stock_unit || "unit")}</option>
                      <option value="hour">Hour</option>
                      <option value="lf">Linear ft</option>
                    </select>
                  </label>
                </>
              ) : null}
              <label className="field"><span className="label">Waste</span><NumIn value={f.waste_pct} onChange={set("waste_pct")} label="Waste" post="%" width={56} /></label>
              <label className="field"><span className="label">Margin</span><NumIn value={f.margin_pct} onChange={set("margin_pct")} label="Margin" post="%" width={56} /></label>
            </div>
            {foam ? <span className="tiny faint">{!item || item.labor_unit === "set" ? "Labor per set covers every depth (each depth's labor per sq ft is worked out from it and the yield). " : "This foam's labor is set on the Spray foam tab. "}Depths 1/4&quot; apart are added for you.</span> : null}
            {f.labor_from === "batt" ? <span className="tiny faint">Labor comes from the R-{f.r_value || "?"} row on the Batts tab.</span> : null}
            {f.labor_from === "loose" && !maker ? <span className="tiny faint">Coverage and labor come from the R-value rows on the Blown-in tab.</span> : null}
            {maker ? (
              <span className="tiny faint">Bags come from {maker.maker}&apos;s own coverage chart (Blown-in › Blown fiberglass brands › Coverage chart); labor from the R-value rows.</span>
            ) : null}
            {!batt && !maker && !byEach ? (
              <div className="ch-chart-ask">
                <span className="grow small">
                  {hasChart ? (
                    <>Coverage chart: <b>{rowsNow.length} row{rowsNow.length === 1 ? "" : "s"}</b>{chartSummary ? ` (${chartSummary})` : ""}. Coverage and labor come from the row each quote line picks.</>
                  ) : foam ? (
                    <><b>Coverage chart:</b> every depth is priced from the yield{chart ? ` (${rowsNow.length} depth${rowsNow.length === 1 ? "" : "s"} with your own numbers)` : ""}. Open it to set your own R-value, labor or coverage at a depth.</>
                  ) : (
                    <><b>Does this product need a coverage chart?</b> For loose fill and anything whose coverage and labor change with the depth or R-value.</>
                  )}
                </span>
                <button type="button" className="btn sm dark" onClick={() => setChartOpen(true)}>{hasChart || foam ? "Open the coverage chart" : "Set up a coverage chart"}</button>
              </div>
            ) : null}
            {byEach && calc.material !== null && calc.cost !== null ? (
              <div className="ch-sum">Per {f.stock_unit || "each"}: material <b>{m2(calc.material)}</b>{num(f.waste_pct) ? ` (with ${f.waste_pct}% waste)` : ""}{f.labor_unit === "unit" && num(f.labor_rate) ? <> + labor <b>{m2(num(f.labor_rate) ?? 0)}</b></> : null} = cost <b>{m2(calc.cost)}</b> · price at {calc.margin}% <b>{m2(calc.price ?? 0)}</b></div>
            ) : null}
            {calc.material !== null && calc.cost !== null && !hasChart && !byEach ? (
              <div className="ch-sum">Per sq ft: material <b>{m3(calc.material)}</b> (with {f.waste_pct || 0}% waste){f.labor_unit === "sqft" && f.labor_from === "own" ? <> + labor <b>{m3(num(f.labor_rate) ?? 0)}</b></> : null} = cost <b>{m3(calc.cost)}</b> · price at {calc.margin}% <b>{m2(calc.price ?? 0)}</b></div>
            ) : null}
          </>
        ) : (
          <>
            <div className="ch-grid">
              <label className="field">
                <span className="label">Per</span>
                <select className="select sm" value={f.labor_unit} onChange={(e) => set("labor_unit")(e.target.value)}>
                  {LABOR_UNITS.filter((u) => !["bf", "set"].includes(u.key)).map((u) => <option key={u.key} value={u.key}>{cap1(u.label.replace("per ", ""))}</option>)}
                </select>
              </label>
              <label className="field"><span className="label">Labor cost</span><NumIn value={f.labor_rate} onChange={set("labor_rate")} label="Labor cost per unit" pre="$" width={80} /></label>
              <label className="field"><span className="label">Overhead cost</span><NumIn value={f.overhead} onChange={set("overhead")} label="Overhead per unit" pre="$" width={80} placeholder="–" /></label>
              <label className="field"><span className="label">Margin</span><NumIn value={f.margin_pct} onChange={set("margin_pct")} label="Margin" post="%" width={56} /></label>
            </div>
            <div className="ch-sum">Cost <b>{m2(calc.cost ?? 0)}</b> per {LABOR_UNITS.find((u) => u.key === f.labor_unit)?.label.replace("per ", "") ?? "unit"} · price at {calc.margin}% <b>{m2(calc.price ?? 0)}</b></div>
          </>
        )}
        {areas ? (
          <details className="ch-at-box" open={!!onSaved || Object.keys(texts).length > 0}>
            <summary className="small"><b>Description on proposals</b>{Object.keys(texts).length ? <span className="tiny faint"> · {Object.keys(texts).length} saved</span> : null}</summary>
            <AreaTextFields kind={service ? "service" : foam ? f.foam_kind ?? "foam_oc" : f.category} areas={areas} value={texts} onChange={(v) => { setTexts(v); setTextsChanged(true); }} />
          </details>
        ) : null}
        {chartOpen ? (
          <ChartDialog
            name={f.name}
            unit={f.stock_unit}
            foam={foam ? f.foam_kind ?? "foam_oc" : null}
            yieldBf={num(f.yield_bf ?? "")}
            laborSet={foam ? num(f.labor_rate) : null}
            unitCost={calc.stock}
            wastePct={num(f.waste_pct) ?? 0}
            marginPct={num(f.margin_pct) ?? 0}
            rows={rowsNow.length ? rowsNow : startRows(foam ? f.foam_kind ?? "foam_oc" : "", f.category)}
            onSave={(rows) => {
              setChart(rows);
              setChartOpen(false);
            }}
            onClose={() => setChartOpen(false)}
          />
        ) : null}
        <Note msg={msg} />
        <div className="row wrap" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn"
            disabled={pending}
            onClick={() =>
              run(() => saveItem({
                ...f,
                ...(foam && (!item || item.labor_unit === "set") ? { labor_unit: "set" } : {}),
                ...(hasChart && f.labor_from === "loose" ? { labor_from: "own" as const } : {}),
                ...(textsChanged ? { area_texts: texts } : {}),
                ...(chart ? { chart, chart_remove: savedChart.map((r) => Number(r.depth)).filter((d) => !chart.some((c) => Math.abs(Number(c.depth) - d) < 0.001)) } : {}),
              }), onSaved ? (service ? "Service saved to your Cost HUB." : "Item saved to your Cost HUB.") : service ? "Service saved." : "Item saved.", (r) => {
                if (!r.ok) return;
                if (onSaved && "id" in r && r.id) onSaved(r.id);
                onClose();
              })
            }
          >
            {pending ? "Saving…" : onSaved ? (service ? "Save service and add it" : "Save item and add it") : service ? "Save service" : "Save item"}
          </button>
          {item ? (
            <button type="button" className="btn dark" disabled={pending} onClick={() => run(() => removeItem(item.id), "Removed.", (r) => r.ok && onClose())}>
              Remove
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

const cap = (u: string) => (u ? u[0].toUpperCase() + u.slice(1) : u);
const cap1 = cap;
