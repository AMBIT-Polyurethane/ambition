import { dateShort } from "@/lib/format";
import { STATUS_TEXT, assembly, num } from "@/lib/takeoff/calc";
import { assemblyOf, colorOf } from "@/lib/takeoff/assemblies";
import { paintColor, paintColorKey } from "@/lib/takeoff/paint";
import type { ReportView } from "@/lib/takeoff/report-view";
import { PaintedSheet } from "@/components/takeoff/painted-sheet";
import { PlanSheet } from "@/components/takeoff/plan-sheet";
import { Envelope3D } from "@/components/takeoff/envelope-3d";

// The takeoff report on paper. "internal": the takeoff's own report (every number). "customer" (0162): the
// color-coded report a contractor attaches to a quote: their name on it, the envelope on the elevations and in 3D,
// and (if they want) what was measured, without board feet, sets or materials.
// view (Dec 16 2026): "full" = every number, the plan pages with the takeoff in color, the elevations and the 3D model;
// "key" = only the colored plan pages and elevations with a key of what each color is, no measurements.

export function ReportPaper({
  v,
  mode,
  brand,
  measures = true,
  measuredBy,
  view = "full",
}: {
  v: ReportView;
  mode: "internal" | "customer";
  /** customer: the contractor's name and logo. */
  brand?: { name: string; logo: string | null };
  /** customer: show the measured items table too. */
  measures?: boolean;
  measuredBy?: string | null;
  view?: "full" | "key";
}) {
  const { t, items, totals, bySheet, materials, sheets } = v;
  const st = STATUS_TEXT[t.status] ?? STATUS_TEXT.in_progress;
  const customer = mode === "customer";
  if (view === "key") return <KeyReport v={v} brand={customer ? brand : undefined} />;
  return (
    <article className="paper">
      <header className="paper-head">
        <div className="col tight">
          {customer ? (
            brand?.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.logo} alt={brand.name} style={{ maxHeight: 44, maxWidth: 220, objectFit: "contain", alignSelf: "flex-start" }} />
            ) : (
              <div className="paper-brand">{brand?.name ?? ""} <i>TAKEOFF</i></div>
            )
          ) : (
            <div className="paper-brand">AMBIT <span>INTELLIGENCE</span> <i>TAKEOFF</i></div>
          )}
          <h1>{t.name}</h1>
          <div className="paper-sub">{[t.address, t.customer ? `for ${t.customer}` : ""].filter(Boolean).join(" · ") || " "}</div>
        </div>
        <dl className="paper-kv">
          {customer ? null : (<><dt>Status</dt><dd>{st.label}</dd></>)}
          {!customer && t.due_date ? (<><dt>Bid due</dt><dd>{dateShort(t.due_date)}</dd></>) : null}
          <dt>Plans</dt><dd>{sheets.length} sheet{sheets.length === 1 ? "" : "s"}</dd>
          <dt>Measured by</dt><dd>{customer ? brand?.name ?? "" : t.created_by_name || measuredBy || "AMBIT"}</dd>
          <dt>Date</dt><dd>{dateShort(t.updated_at)}</dd>
        </dl>
      </header>

      {customer ? null : (
        <div className="paper-tiles">
          <div><span>Open-cell spray foam</span><b>{num(v.ocBf)}</b><span>board feet · {v.est.ocSets.toFixed(2)} sets</span></div>
          <div><span>Closed-cell spray foam</span><b>{num(v.ccBf)}</b><span>board feet · {v.est.ccSets.toFixed(2)} sets</span></div>
          <div><span>Other insulation</span><b>{num(v.otherSqft)}</b><span>square feet</span></div>
          <div><span>Counted items</span><b>{num(v.counts)}</b><span>each</span></div>
        </div>
      )}

      {!customer && v.options.length ? (
        <p className="paper-sub">
          These totals are the base bid. Not in it: 
          {v.options
            .map((o) => `Option ${o.n} (${[o.ocBf ? `${num(o.ocBf)} bd ft open cell` : "", o.ccBf ? `${num(o.ccBf)} bd ft closed cell` : "", o.otherSqft ? `${num(o.otherSqft)} sq ft other` : "", o.counts ? `${num(o.counts)} counted` : ""].filter(Boolean).join(", ") || "nothing measured yet"})`)
            .join("; ")}
          .
        </p>
      ) : null}

      {!customer && v.unscaledSheets.length ? (
        <p className="paper-warn">Shapes on {v.unscaledSheets.length} sheet{v.unscaledSheets.length === 1 ? "" : "s"} without a scale aren&apos;t in these numbers: {v.unscaledSheets.map((s) => s.name).join(", ")}.</p>
      ) : null}

      {/* The customer's report leads with the picture. */}
      {customer ? <Visuals v={v} customer /> : null}

      {!customer || measures ? (
        <>
          <h2>{customer ? "What was measured" : "Measured items"}</h2>
          {items.length === 0 ? (
            <p className="paper-sub">Nothing measured yet.</p>
          ) : (
            <div className="paper-table-wrap">
              <table className="paper-table">
                <thead>
                  {customer ? (
                    <tr><th>Item</th><th>How measured</th><th className="r">Quantity</th></tr>
                  ) : (
                    <tr><th>Item</th><th>Assembly</th><th>How measured</th><th>Sheets</th><th className="r">Quantity</th><th className="r">Board ft</th></tr>
                  )}
                </thead>
                <tbody>
                  {items
                    .filter((it) => !customer || !it.hidden)
                    .map((it) => {
                      const tot = totals.get(it.id)!;
                      return customer ? (
                        <tr key={it.id}>
                          <td className="strong"><span className="sw" style={{ background: colorOf(it) }} />{it.name}</td>
                          <td className="muted">{v.howMeasured(it.id)}</td>
                          <td className="r strong">{v.qty(it.id)}</td>
                        </tr>
                      ) : (
                        <tr key={it.id}>
                          <td className="strong"><span className="sw" style={{ background: colorOf(it) }} />{it.name}</td>
                          <td>{assembly(it) || "–"}</td>
                          <td className="muted">{v.howMeasured(it.id)}</td>
                          <td className="muted">{v.sheetsFor(it.id) || "–"}</td>
                          <td className="r strong">{v.qty(it.id)}</td>
                          <td className="r">{tot.bf !== null ? num(tot.bf) : "–"}</td>
                        </tr>
                      );
                    })}
                </tbody>
              </table>
            </div>
          )}
        </>
      ) : null}

      {!customer && materials.length ? (
        <>
          <h2>By material</h2>
          <div className="paper-table-wrap">
            <table className="paper-table">
              <thead><tr><th>Material</th><th>Thickness</th><th>Used on</th><th className="r">Area</th><th className="r">Board ft</th></tr></thead>
              <tbody>
                {materials.map((m) => (
                  <tr key={`${m.label}-${m.thickness}`}>
                    <td className="strong">{m.label}</td>
                    <td>{m.thickness ? `${num(m.thickness, 2)}"` : "–"}</td>
                    <td className="muted">{m.items.join(", ")}</td>
                    <td className="r">{num(m.sqft)} sq ft</td>
                    <td className="r strong">{m.bf !== null ? num(m.bf) : "–"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      {!customer && bySheet.length ? (
        <>
          <h2>By sheet</h2>
          <div className="paper-sheets">
            {bySheet.map(({ sheet, rows }) => (
              <div key={sheet.id} className="paper-sheet">
                <b>{sheet.name || `Page ${sheet.page}`}</b>
                <span className="muted small">{sheet.scale_label || (sheet.ft_per_pt ? "Scale set" : "No scale")}</span>
                <ul>
                  {rows.map(({ item, t: tot }) => (
                    <li key={item.id}>
                      <span><span className="sw" style={{ background: colorOf(item) }} />{item.name}</span>
                      <b>{item.kind === "count" ? `${num(tot.count ?? 0)} each` : tot.sqft !== null ? `${num(tot.sqft)} sq ft` : tot.lf !== null ? `${num(tot.lf, 1)} ft` : "no scale"}</b>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      ) : null}

      {customer ? null : <Visuals v={v} />}

      {t.notes ? (
        <>
          <h2>Notes</h2>
          <p className="paper-notes">{t.notes}</p>
        </>
      ) : null}
      <p className="paper-foot">
        {customer
          ? `Measured from the plans by ${brand?.name ?? "your contractor"}. The colored surfaces show where the insulation goes; the quantities come from the plans.`
          : "Measured areas, lengths and counts from the plans. Waste and overspray are not included. AMBIT Polyurethane · AMBIT Intelligence."}
      </p>
    </article>
  );
}

/** The color key: one swatch per item name and color on the plan pages. */
function planKey(v: ReportView) {
  const byId = new Map(v.items.map((i) => [i.id, i]));
  const seen = new Map<string, { color: string; name: string; what: string }>();
  for (const p of v.plans)
    for (const m of p.marks) {
      const it = byId.get(m.item_id);
      if (!it) continue;
      const color = colorOf(it);
      const k = `${color}|${it.name.trim().toLowerCase()}`;
      if (!seen.has(k)) seen.set(k, { color, name: it.name, what: it.kind === "linear" ? "wall line" : it.kind === "count" ? "count" : "area" });
    }
  return [...seen.values()];
}

/** The plan pages with the takeoff drawn in color, and the key. */
function PlanPages({ v, intro }: { v: ReportView; intro: string }) {
  // Plain data only: this part is drawn on the server and handed to the page's browser code, which can't take
  // a function (passing colorOf itself crashed every report with plan pages, Dec 16 2026).
  const items = v.items.map((i) => ({ id: i.id, kind: i.kind, color: colorOf(i) }));
  const key = planKey(v);
  if (!v.plans.length) return null;
  return (
    <section className="pp-section">
      <h2>The takeoff on the plans</h2>
      <p className="paper-sub">{intro}</p>
      <div className="env3d-legend pp-key">
        {key.map((k) => <span key={`${k.color}${k.name}`}><i style={{ background: k.color }} /> {k.name}</span>)}
      </div>
      {v.plans.map(({ sh, marks, url }) =>
        url ? <PlanSheet key={sh.id} url={url} page={sh.page} marks={marks} items={items} title={sh.name || `Page ${sh.page}`} rotation={sh.rotation} width={sh.width_pt} height={sh.height_pt} /> : null,
      )}
    </section>
  );
}

/** Only the colored pages and the key: no measurements (Dec 16 2026). */
function KeyReport({ v, brand }: { v: ReportView; brand?: { name: string; logo: string | null } }) {
  const { t } = v;
  return (
    <article className="paper">
      <header className="paper-head">
        <div className="col tight">
          {brand ? (
            brand.logo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={brand.logo} alt={brand.name} style={{ maxHeight: 44, maxWidth: 220, objectFit: "contain", alignSelf: "flex-start" }} />
            ) : (
              <div className="paper-brand">{brand.name} <i>INSULATION PLAN</i></div>
            )
          ) : (
            <div className="paper-brand">AMBIT <span>INTELLIGENCE</span> <i>INSULATION PLAN</i></div>
          )}
          <h1>{t.name}</h1>
          <div className="paper-sub">{[t.address, t.customer ? `for ${t.customer}` : ""].filter(Boolean).join(" · ") || " "}</div>
        </div>
        <dl className="paper-kv">
          <dt>Date</dt><dd>{dateShort(t.updated_at)}</dd>
        </dl>
      </header>
      {v.plans.length || v.painted.length ? null : <p className="paper-sub">Nothing is drawn on the plans yet.</p>}
      <PlanPages v={v} intro="Each color is a different part of the insulation, drawn where it goes. The key says what each color is." />
      {v.painted.length ? (
        <section className="pp-section">
          <h2>On the elevations</h2>
          {v.painted.map(({ sh, faces, openings, url }) =>
            url ? <PaintedSheet key={sh.id} url={url} page={sh.page} faces={faces} openings={openings} title={sh.name || `Page ${sh.page}`} rotation={sh.rotation} /> : null,
          )}
          <div className="env3d-legend">
            {[...new Set(v.painted.flatMap((x) => x.faces.map((f) => f.assembly)))].map((k) => (
              <span key={k}><i style={{ background: paintColor(k) }} /> {assemblyOf(paintColorKey(k))?.label ?? k}</span>
            ))}
          </div>
        </section>
      ) : null}
      <p className="paper-foot">Colors show where each part of the insulation goes. For the quantities, see the full report.</p>
    </article>
  );
}

/** The envelope painted on the elevations, and in 3D. */
function Visuals({ v, customer }: { v: ReportView; customer?: boolean }) {
  return (
    <>
      <PlanPages v={v} intro={customer ? "Your plans, with each part of the insulation drawn in its color." : "Every shape in this takeoff on its plan page, in its item's color. The key says what each color is."} />
      {v.painted.length ? (
        <section className="pp-section">
          <h2>{customer ? "Where your insulation goes" : "The insulated envelope on the elevations"}</h2>
          <p className="paper-sub">
            {customer
              ? "Every insulated surface, shown on the house's elevations in color (windows and doors cut out)."
              : "Every surface in this takeoff, shown on the house's exterior elevations in the takeoff's colors (windows and doors cut out). For illustration: quantities come from the plans above."}
          </p>
          {v.painted.map(({ sh, faces, openings, url }) =>
            url ? <PaintedSheet key={sh.id} url={url} page={sh.page} faces={faces} openings={openings} title={sh.name || `Page ${sh.page}`} rotation={sh.rotation} /> : null,
          )}
          <div className="env3d-legend">
            {[...new Set(v.painted.flatMap((x) => x.faces.map((f) => f.assembly)))].map((k) => (
              <span key={k}><i style={{ background: paintColor(k) }} /> {assemblyOf(paintColorKey(k))?.label ?? k}</span>
            ))}
          </div>
        </section>
      ) : null}
      {v.model ? (
        <section className="pp-section">
          <h2>The building envelope in 3D</h2>
          <p className="paper-sub">The conditioned space as taken off, floor by floor{v.model.attic ? ", with the sealed attic" : ""}, and the volume it holds.</p>
          <Envelope3D model={v.model} />
        </section>
      ) : null}
    </>
  );
}
