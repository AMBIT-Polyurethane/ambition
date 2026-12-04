import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, CircleAlert, CircleCheck, Download, Ruler } from "lucide-react";
import { requireTakeoff } from "@/lib/takeoff/access";
import { Submit } from "@/components/forms";
import { PrintButton } from "@/components/print-button";
import { dateShort } from "@/lib/format";
import { loadReport } from "@/lib/takeoff/load";
import { STATUS_TEXT, assembly, feetInches, isFoam, num, pitchFactor } from "@/lib/takeoff/calc";
import { deleteTakeoff, duplicateTakeoff, saveTemplate, updateTakeoff } from "../../actions";
import { assemblyFor, assemblyOf, colorOf } from "@/lib/takeoff/assemblies";
import { readSetup } from "@/lib/takeoff/setup";
import { defaultPricing, estimate, readPricing } from "@/lib/takeoff/pricing";
import { envelopeModel, readOverlay } from "@/lib/takeoff/envelope";
import { paintColor, painted, readPaint, takenAssemblies } from "@/lib/takeoff/paint";
import { PaintedSheet } from "@/components/takeoff/painted-sheet";
import { Envelope3D } from "@/components/takeoff/envelope-3d";

export const metadata = { title: "Takeoff report" };
export const dynamic = "force-dynamic";

export default async function TakeoffReportPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requireTakeoff();
  const r = await loadReport(supabase, id);
  if (!r) notFound();
  const { t, items, totals, bySheet, materials, sheets } = r;
  const st = STATUS_TEXT[t.status] ?? STATUS_TEXT.in_progress;
  const ocBf = items.filter((i) => i.material === "open_cell").reduce((a, i) => a + (totals.get(i.id)?.bf ?? 0), 0);
  const ccBf = items.filter((i) => i.material === "closed_cell").reduce((a, i) => a + (totals.get(i.id)?.bf ?? 0), 0);
  const otherSqft = items.filter((i) => !isFoam(i.material) && i.kind !== "count").reduce((a, i) => a + (totals.get(i.id)?.sqft ?? 0), 0);
  const counts = items.filter((i) => i.kind === "count").reduce((a, i) => a + (totals.get(i.id)?.count ?? 0), 0);
  const unscaledSheets = sheets.filter((s) => !s.ft_per_pt && r.marks.some((m) => m.sheet_id === s.id));
  // Sets at the takeoff's yields (0135).
  const extra = t as unknown as { setup?: unknown; overlay?: unknown; pricing?: unknown };
  const est = estimate(readPricing(extra.pricing) ?? defaultPricing(), { ocBf, ccBf, otherSqft });
  // The bid packet (0135): the envelope painted on the elevations, and the envelope in 3D with its volume.
  const setup = readSetup(extra.setup);
  const taken = takenAssemblies(items, r.marks);
  const paintedSheets = sheets
    .map((sh) => {
      const p = readPaint((sh as unknown as { paint?: unknown }).paint);
      return p ? { sh, faces: p.faces.filter((f) => painted(f, taken)), openings: p.openings } : null;
    })
    .filter((x): x is NonNullable<typeof x> => Boolean(x && x.faces.length));
  const { data: fileRows } = paintedSheets.length
    ? await supabase.from("takeoff_files").select("id, path").in("id", [...new Set(paintedSheets.map((x) => x.sh.file_id))])
    : { data: [] as { id: string; path: string }[] };
  const signed = fileRows?.length ? (await supabase.storage.from("plans").createSignedUrls(fileRows.map((f) => f.path), 60 * 60 * 6)).data ?? [] : [];
  const urlOf = (fileId: string) => {
    const path = fileRows?.find((f) => f.id === fileId)?.path;
    return signed.find((x) => x.path === path)?.signedUrl ?? null;
  };
  const roofPitch = setup?.pitch ?? (() => {
    const ps = items.filter((i) => assemblyFor(i) === "roof_line" && i.pitch).map((i) => Number(i.pitch));
    return ps.length ? ps.sort((a, b) => ps.filter((x) => x === b).length - ps.filter((x) => x === a).length)[0] : null;
  })();
  const model = envelopeModel({ items, marks: r.marks, sheets, overlay: readOverlay(extra.overlay), setup, pitch: roofPitch });
  const howMeasured = (id: string) => {
    const it = items.find((x) => x.id === id)!;
    const tot = totals.get(id)!;
    if (it.kind === "count") return "Count";
    if (it.kind === "linear") {
      const base = `${num(tot.lf ?? 0, 1)} ft`;
      if (!it.height_ft) return `Length: ${base}`;
      return `${base} × ${feetInches(Number(it.height_ft))}${it.deduct_sqft ? ` − ${num(it.deduct_sqft)} sq ft openings` : ""}`;
    }
    const perim = /slab/i.test(it.name) && tot.perim ? ` · ${num(tot.perim, 1)} ft perimeter` : "";
    return (it.pitch ? `Area × ${num(pitchFactor(it.pitch), 3)} (${num(Number(it.pitch), 1)}/12 pitch)` : "Area") + perim;
  };
  const qty = (id: string) => {
    const it = items.find((x) => x.id === id)!;
    const tot = totals.get(id)!;
    if (it.kind === "count") return `${num(tot.count ?? 0)} each`;
    if (tot.sqft !== null) return `${num(tot.sqft)} sq ft`;
    return `${num(tot.lf ?? 0, 1)} ft`;
  };
  const sheetsFor = (itemId: string) => [...new Set(r.marks.filter((m) => m.item_id === itemId).map((m) => sheets.find((s) => s.id === m.sheet_id)?.name ?? ""))].filter(Boolean).join(", ");

  return (
    <main className="shell wide to-report">
      <div className="row no-print" style={{ gap: 8, flexWrap: "wrap" }}>
        <Link href={`/takeoff/${t.id}`} className="btn sm dark"><ChevronLeft size={16} /> Back to the plan</Link>
        <span className="grow" />
        <PrintButton label="Print / save PDF" />
        <a href={`/takeoff/${t.id}/report/csv`} className="btn sm dark"><Download size={16} /> Excel</a>
      </div>
      {sp.msg ? <div className="alert ok no-print" role="status"><CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err no-print" role="alert"><CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} /><span>{sp.err}</span></div> : null}

      <article className="paper">
        <header className="paper-head">
          <div className="col tight">
            <div className="paper-brand">AMBIT <span>INTELLIGENCE</span> <i>TAKEOFF</i></div>
            <h1>{t.name}</h1>
            <div className="paper-sub">{[t.address, t.customer ? `for ${t.customer}` : ""].filter(Boolean).join(" · ") || " "}</div>
          </div>
          <dl className="paper-kv">
            <dt>Status</dt><dd>{st.label}</dd>
            {t.due_date ? (<><dt>Bid due</dt><dd>{dateShort(t.due_date)}</dd></>) : null}
            <dt>Plans</dt><dd>{sheets.length} sheet{sheets.length === 1 ? "" : "s"}</dd>
            <dt>Measured by</dt><dd>{t.created_by_name || profile.full_name || "AMBIT"}</dd>
            <dt>Date</dt><dd>{dateShort(t.updated_at)}</dd>
          </dl>
        </header>

        <div className="paper-tiles">
          <div><span>Open-cell spray foam</span><b>{num(ocBf)}</b><span>board feet · {est.ocSets.toFixed(2)} sets</span></div>
          <div><span>Closed-cell spray foam</span><b>{num(ccBf)}</b><span>board feet · {est.ccSets.toFixed(2)} sets</span></div>
          <div><span>Other insulation</span><b>{num(otherSqft)}</b><span>square feet</span></div>
          <div><span>Counted items</span><b>{num(counts)}</b><span>each</span></div>
        </div>

        {unscaledSheets.length ? (
          <p className="paper-warn">Shapes on {unscaledSheets.length} sheet{unscaledSheets.length === 1 ? "" : "s"} without a scale aren&apos;t in these numbers: {unscaledSheets.map((s) => s.name).join(", ")}.</p>
        ) : null}

        <h2>Measured items</h2>
        {items.length === 0 ? (
          <p className="paper-sub">Nothing measured yet.</p>
        ) : (
          <div className="paper-table-wrap">
            <table className="paper-table">
              <thead>
                <tr><th>Item</th><th>Assembly</th><th>How measured</th><th>Sheets</th><th className="r">Quantity</th><th className="r">Board ft</th></tr>
              </thead>
              <tbody>
                {items.map((it) => {
                  const tot = totals.get(it.id)!;
                  return (
                    <tr key={it.id}>
                      <td className="strong"><span className="sw" style={{ background: colorOf(it) }} />{it.name}</td>
                      <td>{assembly(it) || "–"}</td>
                      <td className="muted">{howMeasured(it.id)}</td>
                      <td className="muted">{sheetsFor(it.id) || "–"}</td>
                      <td className="r strong">{qty(it.id)}</td>
                      <td className="r">{tot.bf !== null ? num(tot.bf) : "–"}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {materials.length ? (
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

        {bySheet.length ? (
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

        {paintedSheets.length ? (
          <section className="pp-section">
            <h2>The insulated envelope on the elevations</h2>
            <p className="paper-sub">Every surface in this takeoff, shown on the house&apos;s exterior elevations in the takeoff&apos;s colors (windows and doors cut out). For illustration: quantities come from the plans above.</p>
            {paintedSheets.map(({ sh, faces, openings }) => {
              const url = urlOf(sh.file_id);
              return url ? <PaintedSheet key={sh.id} url={url} page={sh.page} faces={faces} openings={openings} title={sh.name || `Page ${sh.page}`} /> : null;
            })}
            <div className="env3d-legend">
              {[...new Set(paintedSheets.flatMap((x) => x.faces.map((f) => f.assembly)))].map((k) => (
                <span key={k}><i style={{ background: paintColor(k) }} /> {k === "attic_gable" ? "Sealed attic gables" : assemblyOf(k)?.label ?? k}</span>
              ))}
            </div>
          </section>
        ) : null}

        {model ? (
          <section className="pp-section">
            <h2>The building envelope in 3D</h2>
            <p className="paper-sub">The conditioned space as taken off, floor by floor{model.attic ? ", with the sealed attic" : ""}, and the volume it holds.</p>
            <Envelope3D model={model} />
          </section>
        ) : null}

        {t.notes ? (
          <>
            <h2>Notes</h2>
            <p className="paper-notes">{t.notes}</p>
          </>
        ) : null}
        <p className="paper-foot">Measured areas, lengths and counts from the plans. Waste and overspray are not included. AMBIT Polyurethane · AMBIT Intelligence.</p>
      </article>

      <details className="card no-print">
        <summary style={{ cursor: "pointer", fontWeight: 800 }}><Ruler size={16} style={{ verticalAlign: -3, marginRight: 6 }} />Job details and notes</summary>
        <form action={updateTakeoff} className="to-new-form">
          <input type="hidden" name="id" value={t.id} />
          <input type="hidden" name="back" value={`/takeoff/${t.id}/report`} />
          <label className="field"><span className="label">Project or job name</span><input className="input" name="name" defaultValue={t.name} required maxLength={120} /></label>
          <label className="field"><span className="label">Customer</span><input className="input" name="customer" defaultValue={t.customer ?? ""} maxLength={120} /></label>
          <label className="field"><span className="label">Job address</span><input className="input" name="address" defaultValue={t.address ?? ""} maxLength={240} /></label>
          <label className="field"><span className="label">Bid due</span><input className="input" type="date" name="due" defaultValue={t.due_date ?? ""} /></label>
          <label className="field">
            <span className="label">Status</span>
            <select className="select" name="status" defaultValue={t.status}>
              {Object.entries(STATUS_TEXT).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </label>
          <label className="field" style={{ gridColumn: "1 / -1" }}><span className="label">Notes (printed on the report)</span><textarea className="textarea" name="notes" defaultValue={t.notes ?? ""} rows={3} maxLength={2000} placeholder="Assumptions, things to check, what's not included" /></label>
          <Submit className="btn sm">Save</Submit>
        </form>
        <form action={saveTemplate} className="row" style={{ gap: 10, marginTop: 18, flexWrap: "wrap", alignItems: "flex-end", borderTop: "1px solid var(--line)", paddingTop: 14 }}>
          <input type="hidden" name="id" value={t.id} />
          <label className="field grow" style={{ minWidth: 220 }}>
            <span className="label">Save as a template (for a plan that&apos;s built over and over)</span>
            <input className="input" name="template_name" defaultValue={t.name} required maxLength={120} placeholder="The plan's name, e.g. Magnolia 2034" />
          </label>
          <Submit className="btn sm dark" pendingText="Saving…">Save as template</Submit>
        </form>
        <form action={duplicateTakeoff} className="row" style={{ gap: 10, marginTop: 18, flexWrap: "wrap", alignItems: "flex-end", borderTop: "1px solid var(--line)", paddingTop: 14 }}>
          <input type="hidden" name="id" value={t.id} />
          <label className="field grow" style={{ minWidth: 220 }}>
            <span className="label">Duplicate this takeoff</span>
            <input className="input" name="dup_name" defaultValue={`${t.name} (copy)`} required maxLength={120} />
          </label>
          <label className="field" style={{ minWidth: 220 }}>
            <span className="label">Copy</span>
            <select className="select" name="what" defaultValue="fresh">
              <option value="fresh">The plans and job answers (read it again with AI)</option>
              <option value="all">Everything (shapes and quantities too)</option>
            </select>
          </label>
          {setup?.attic === "roof_deck" ? (
            <label className="field" style={{ minWidth: 200 }}>
              <span className="label">Garage attic in the copy</span>
              <select className="select" name="garage" defaultValue="keep">
                <option value="keep">Same as this one</option>
                <option value="separate">Left out (demising wall)</option>
                <option value="included">Included (roof line, ceiling, gables)</option>
              </select>
            </label>
          ) : null}
          <Submit className="btn sm dark" pendingText="Copying…">Duplicate</Submit>
        </form>
        <form action={deleteTakeoff} className="row" style={{ gap: 10, marginTop: 18, flexWrap: "wrap", borderTop: "1px solid var(--line)", paddingTop: 14 }}>
          <input type="hidden" name="id" value={t.id} />
          <label className="check"><input type="checkbox" name="confirm" value="yes" required /> Delete this takeoff, its plans and everything measured</label>
          <Submit className="btn sm danger" pendingText="Deleting…">Delete takeoff</Submit>
        </form>
      </details>
    </main>
  );
}
