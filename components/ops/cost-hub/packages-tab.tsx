"use client";

import { useMemo, useState } from "react";
import { Copy, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { FAMILY_LABEL, packageMath, priceAt, type CostBook, type HubPackage, type HubRate } from "@/lib/ops/cost-hub";
import { removePackage, resetPackage, savePackage, type PackageInput } from "@/app/(app)/ops/cost-hub/actions";
import { Note, NumIn, m2, m3, num, s, useSave } from "./shared";

const GROUPS: { key: string; label: string; test: (p: HubPackage) => boolean }[] = [
  { key: "fg", label: "Net & blow fiberglass", test: (p) => !!p.preset && /^nb_fg_\d/.test(p.preset) && !p.preset.endsWith("_air") },
  { key: "fg_air", label: "Net & blow fiberglass + Air Seal", test: (p) => !!p.preset && /^nb_fg_\d/.test(p.preset) && p.preset.endsWith("_air") },
  { key: "cell", label: "Net & blow cellulose", test: (p) => !!p.preset && /^nb_cellulose_\d/.test(p.preset) && !p.preset.endsWith("_air") },
  { key: "cell_air", label: "Net & blow cellulose + Air Seal", test: (p) => !!p.preset && /^nb_cellulose_\d/.test(p.preset) && p.preset.endsWith("_air") },
  { key: "floor", label: "Mid floors (and + Air Seal)", test: (p) => !!p.preset && p.preset.includes("_floor_") },
  { key: "own", label: "Your packages", test: (p) => !p.preset },
];

type Line = PackageInput["items"][number];
const toInput = (p: HubPackage | null): PackageInput => ({
  id: p?.id ?? null,
  name: p?.name ?? "",
  measure: p?.measure ?? "sqft",
  margin_pct: s(p?.margin_pct ?? 40),
  items: (p?.items ?? []).map((i) => ({ product_id: i.product_id, rate_id: i.rate_id, coverage_sqft: s(i.coverage_sqft), labor_sqft: s(i.labor_sqft), labor_label: i.labor_label ?? "" })),
});

/** Item packages: the pre-built net & blow kits and the contractor's own, each priced per sq ft. */
export function PackagesTab({ book, canEdit }: { book: CostBook; canEdit: boolean }) {
  const [q, setQ] = useState("");
  const [pick, setPick] = useState<string | "new" | null>(book.packages[0]?.id ?? null);
  const shown = book.packages.filter((p) => !q.trim() || p.name.toLowerCase().includes(q.trim().toLowerCase()));
  const current = pick === "new" ? null : book.packages.find((p) => p.id === pick) ?? null;
  return (
    <div className="ch-pk">
      <aside className="card col ch-pk-list" style={{ gap: 10 }}>
        {canEdit ? <button type="button" className="btn sm" onClick={() => setPick("new")}><Plus size={15} /> New package</button> : null}
        <label className="ch-find"><Search size={15} /><input className="input sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a package" aria-label="Find a package" /></label>
        {GROUPS.map((g) => {
          const list = shown.filter(g.test);
          if (!list.length && g.key !== "own") return null;
          return (
            <div key={g.key} className="col" style={{ gap: 4 }}>
              <span className="ch-kicker">{g.label.toUpperCase()} · {list.length}</span>
              {list.length ? (
                list.map((p) => (
                  <button key={p.id} type="button" className={`ch-pk-item${pick === p.id ? " on" : ""}`} onClick={() => setPick(p.id)}>
                    <span className="ellipsis">{p.name}</span>
                    <span className="tiny faint">{m3(packageMath(book, p).cost)}</span>
                  </button>
                ))
              ) : (
                <span className="tiny faint">None yet: copy one above or start new.</span>
              )}
            </div>
          );
        })}
      </aside>
      {pick ? <Editor key={pick} book={book} pkg={current} canEdit={canEdit} onDone={(id) => setPick(id)} /> : <div className="card small muted">Pick a package.</div>}
    </div>
  );
}

function Editor({ book, pkg, canEdit, onDone }: { book: CostBook; pkg: HubPackage | null; canEdit: boolean; onDone: (id: string | null) => void }) {
  const [f, setF] = useState<PackageInput>(() => toInput(pkg));
  const { pending, msg, run } = useSave();
  const products = book.products.filter((p) => p.active);
  const rateOptions = (pid: string): HubRate[] => {
    const p = products.find((x) => x.id === pid);
    if (!p?.family || p.family === "batt") return [];
    const fams = p.family === "loose_fg" ? ["loose_fg", "dense_fg"] : p.family === "loose_cell" ? ["loose_cell", "dense_cell", "wet_cell"] : [p.family];
    return book.rates.filter((r) => fams.includes(r.family)).sort((a, b) => a.family.localeCompare(b.family) || a.r_value - b.r_value);
  };
  const live: HubPackage = useMemo(
    () => ({
      id: pkg?.id ?? "new",
      name: f.name,
      preset: pkg?.preset ?? null,
      measure: f.measure === "lf" ? "lf" : "sqft",
      margin_pct: num(f.margin_pct),
      active: true,
      sort: 0,
      items: f.items.map((i, n) => ({ id: String(n), product_id: i.product_id, rate_id: i.rate_id, coverage_sqft: num(i.coverage_sqft), labor_sqft: num(i.labor_sqft), labor_label: i.labor_label || null, sort: n })),
    }),
    [f, pkg],
  );
  const pm = packageMath(book, live);
  const margin = num(f.margin_pct) ?? 40;
  const setLine = (n: number, patch: Partial<Line>) => setF((x) => ({ ...x, items: x.items.map((l, i) => (i === n ? { ...l, ...patch } : l)) }));
  const unit = f.measure === "lf" ? "linear ft" : "sq ft";

  return (
    <section className="card col" style={{ gap: 12, minWidth: 0 }}>
      <div className="ch-grid">
        <label className="field" style={{ gridColumn: "span 2" }}><span className="label">Package name</span><input className="input" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} maxLength={120} disabled={!canEdit} placeholder="8' Net & Blow FG 2x4 R-15" /></label>
        <label className="field">
          <span className="label">Measured in</span>
          <select className="select" value={f.measure} onChange={(e) => setF({ ...f, measure: e.target.value })} disabled={!canEdit}>
            <option value="sqft">Sq ft</option>
            <option value="lf">Linear ft</option>
          </select>
        </label>
        <label className="field"><span className="label">Margin</span><NumIn value={f.margin_pct} onChange={(v) => setF({ ...f, margin_pct: v })} label="Margin" post="%" width={60} disabled={!canEdit} /></label>
      </div>
      <div className="tbl-wrap">
        <table className="table ch-table tbl-cards">
          <thead>
            <tr>
              <th>In the package</th>
              <th>Coverage</th>
              <th className="r">Per 1,000 {unit}</th>
              <th className="r">Material</th>
              <th>Labor $/{f.measure === "lf" ? "lf" : "sq ft"}</th>
              <th className="r">Labor $</th>
              {canEdit ? <th aria-label="Remove" /> : null}
            </tr>
          </thead>
          <tbody>
            {f.items.map((l, n) => {
              const line = pm.lines.find((x) => x.item_id === String(n)) ?? null;
              const rates = rateOptions(l.product_id);
              const p = products.find((x) => x.id === l.product_id);
              const rate = l.rate_id ? book.rates.find((r) => r.id === l.rate_id) : null;
              const defLabor = rate?.labor_sqft ?? (p?.item_type === "service" || p?.labor_unit === "sqft" ? p?.labor_rate ?? null : null);
              const defCov = rate?.coverage_sqft ?? p?.sqft_per_unit ?? null;
              return (
                <tr key={n}>
                  <td style={{ minWidth: 240, whiteSpace: "normal" }}>
                    {canEdit ? (
                      <select className="select sm" style={{ width: "100%", maxWidth: 280 }} value={l.product_id} onChange={(e) => setLine(n, { product_id: e.target.value, rate_id: null })} aria-label="Product or service">
                        <option value="">Pick…</option>
                        {products.map((x) => <option key={x.id} value={x.id}>{x.name}{x.item_type === "service" ? " (service)" : ""}</option>)}
                      </select>
                    ) : (
                      <b>{p?.name ?? "–"}</b>
                    )}
                    {rates.length ? (
                      <select className="select sm" style={{ marginTop: 4, width: "100%", maxWidth: 280 }} value={l.rate_id ?? ""} onChange={(e) => setLine(n, { rate_id: e.target.value || null })} aria-label="R-value row" disabled={!canEdit}>
                        <option value="">R-value / framing…</option>
                        {rates.map((r) => <option key={r.id} value={r.id}>{FAMILY_LABEL[r.family].split(" (")[0]} · {r.framing ? `${r.framing} ` : ""}R-{r.r_value}</option>)}
                      </select>
                    ) : null}
                    {p ? <div className="tiny faint">{[p.sku, p.unit].filter(Boolean).join(" · ")}</div> : null}
                  </td>
                  <td>
                    {p?.item_type === "service" ? (
                      <span className="faint">–</span>
                    ) : canEdit ? (
                      <NumIn value={l.coverage_sqft} onChange={(v) => setLine(n, { coverage_sqft: v })} label="Sq ft per unit" width={70} placeholder={defCov ? String(defCov) : "–"} post={`/${p?.unit ?? "unit"}`} />
                    ) : (
                      `${line?.coverage ?? "–"} ${unit} / ${p?.unit ?? "unit"}`
                    )}
                  </td>
                  <td className="r">{line?.per1000 ? `${line.per1000.toFixed(2)} ${p?.unit ?? ""}` : "–"}</td>
                  <td className="r">{line ? m2(line.material1000) : "–"}</td>
                  <td>
                    {canEdit ? (
                      <span className="row" style={{ gap: 4 }}>
                        <input className="input sm" style={{ width: 88 }} value={l.labor_label} onChange={(e) => setLine(n, { labor_label: e.target.value })} placeholder="Label" aria-label="Labor label" maxLength={40} />
                        <NumIn value={l.labor_sqft} onChange={(v) => setLine(n, { labor_sqft: v })} label="Labor per unit" pre="$" width={60} placeholder={defLabor !== null ? String(defLabor) : "0"} />
                      </span>
                    ) : (
                      `${l.labor_label || ""} ${line ? m3(line.labor1000 / 1000) : "–"}`
                    )}
                  </td>
                  <td className="r">{line && line.labor1000 ? m2(line.labor1000) : "–"}</td>
                  {canEdit ? (
                    <td><button type="button" className="iconbtn" aria-label="Remove line" onClick={() => setF((x) => ({ ...x, items: x.items.filter((_, i) => i !== n) }))}><Trash2 size={15} /></button></td>
                  ) : null}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {canEdit ? (
        <div className="row">
          <button type="button" className="btn sm dark" onClick={() => setF((x) => ({ ...x, items: [...x.items, { product_id: "", rate_id: null, coverage_sqft: "", labor_sqft: "", labor_label: "" }] }))}>
            <Plus size={15} /> Add a product or service
          </button>
        </div>
      ) : null}
      <div className="ch-totals">
        <div><span className="ch-kicker">MATERIAL</span><b>{m2(pm.material * 1000)}</b><span className="tiny faint">per 1,000 {unit}</span></div>
        <div><span className="ch-kicker">WASTE</span><b>{m2(pm.waste * 1000)}</b><span className="tiny faint">on material only</span></div>
        <div><span className="ch-kicker">LABOR</span><b>{m2(pm.labor * 1000)}</b><span className="tiny faint">{m3(pm.labor)} per {unit}</span></div>
        <div><span className="ch-kicker">COST</span><b>{m3(pm.cost)}</b><span className="tiny faint">per {unit}</span></div>
        <div className="hi"><span className="ch-kicker">PRICE AT {margin}%</span><b>{m2(priceAt(pm.cost, margin))}</b><span className="tiny faint">per {unit}</span></div>
      </div>
      {pm.missing.length ? <span className="tiny" style={{ color: "var(--warn)" }}>Missing: {pm.missing.join(" · ")}</span> : null}
      <Note msg={msg} />
      {canEdit ? (
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn" disabled={pending} onClick={() => run(() => savePackage(f), "Package saved.", (r) => r.ok && r.id && onDone(r.id))}>{pending ? "Saving…" : "Save package"}</button>
          {pkg ? <button type="button" className="btn dark" disabled={pending} onClick={() => run(() => savePackage({ ...f, id: null, name: `${f.name} (copy)` }), "Copied as a new package.", (r) => r.ok && r.id && onDone(r.id))}><Copy size={15} /> Copy as a new package</button> : null}
          {pkg?.preset ? <button type="button" className="btn dark" disabled={pending} onClick={() => run(() => resetPackage(pkg.id), "Back to AMBIT's.", (r) => r.ok && onDone(null))}><RotateCcw size={15} /> Reset to AMBIT&apos;s</button> : null}
          {pkg ? <button type="button" className="btn dark" disabled={pending} onClick={() => run(() => removePackage(pkg.id), "Package deleted.", (r) => r.ok && onDone(null))}><Trash2 size={15} /> Delete</button> : null}
        </div>
      ) : null}
      {pkg?.preset ? <span className="tiny faint">A pre-built package can be changed; Reset to AMBIT&apos;s puts it back.</span> : null}
    </section>
  );
}
