"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, FileSignature, Plus, Save, Trash2, Zap } from "lucide-react";
import {
  OPENING_PRESETS, PANELS, SHAPES, cleanQuick, panelFactor, quickAreas, quickBoardFeet, quickItems,
  type QuickBid, type QuickFoam, type QuickPart, type QuickShape,
} from "@/lib/takeoff/quick";
import { saveQuickBid } from "@/app/(app)/takeoff/quick-actions";

const f0 = (x: number) => Math.round(x).toLocaleString("en-US");

/** A number box that lets people type "12." on the way to "12.5". */
function Num({ value, onValue, unit = "ft", label, id, min = 0 }: { value: number; onValue: (n: number) => void; unit?: string; label: string; id: string; min?: number }) {
  const [s, setS] = useState(value ? String(value) : "");
  useEffect(() => {
    if (Number(s) !== value) setS(value ? String(value) : "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <label className="field" htmlFor={id}>
      <span className="label">{label}</span>
      <span className="fx-affix">
        <input id={id} className="input" inputMode="decimal" value={s} placeholder="0"
          onChange={(e) => { const t = e.target.value.replace(/[^\d.]/g, ""); setS(t); const n = Number(t); onValue(Number.isFinite(n) ? Math.max(min, n) : 0); }} />
        {unit ? <span>{unit}</span> : null}
      </span>
    </label>
  );
}

/** The end of the building as a simple outline, so people can see which number is which. */
function EndView({ q }: { q: QuickBid }) {
  const W = 260, H = 130, pad = 18;
  if (q.shape === "gable") {
    const w = Math.max(q.width, 1), rise = (q.width / 2) * (q.pitch / 12), h = Math.max(q.eave + rise, 1);
    const k = Math.min((W - 2 * pad) / w, (H - 2 * pad) / h);
    const x0 = (W - w * k) / 2, y0 = H - pad, e = q.eave * k, r = rise * k;
    return (
      <svg viewBox={`0 0 ${W} ${H}`} className="qb-end" role="img" aria-label={`End view: ${q.width} feet wide, ${q.eave} foot eave, ${q.pitch}/12 roof`}>
        <path d={`M${x0} ${y0} V${y0 - e} L${x0 + (w * k) / 2} ${y0 - e - r} L${x0 + w * k} ${y0 - e} V${y0} Z`} className="qb-shape" />
        {q.top === "ceiling" ? <line x1={x0} x2={x0 + w * k} y1={y0 - e} y2={y0 - e} className="qb-ceil" /> : null}
        <text x={W / 2} y={H - 4} textAnchor="middle">{q.width || 0}&apos; wide</text>
        <text x={x0 - 4} y={y0 - e / 2} textAnchor="end">{q.eave || 0}&apos;</text>
        <text x={x0 + (w * k) / 2} y={y0 - e - r - 5} textAnchor="middle">{q.pitch}/12</text>
      </svg>
    );
  }
  const side = q.shape === "arch_walls" ? q.side : 0, w = Math.max(q.width, 1), h = Math.max(q.peak, 1);
  const k = Math.min((W - 2 * pad) / w, (H - 2 * pad) / h);
  const x0 = (W - w * k) / 2, y0 = H - pad, s = side * k, rise = Math.max(0.1, q.peak - side) * k, half = (w * k) / 2;
  const R = (half * half + rise * rise) / (2 * rise);
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="qb-end" role="img" aria-label={`End view: ${q.width} feet wide, ${q.peak} foot peak${side ? `, ${side} foot sidewalls` : ""}`}>
      <path d={`M${x0} ${y0} V${y0 - s} A${R} ${R} 0 ${rise > half ? 1 : 0} 1 ${x0 + w * k} ${y0 - s} V${y0} Z`} className="qb-shape" />
      <text x={W / 2} y={H - 4} textAnchor="middle">{q.width || 0}&apos; wide</text>
      <text x={W / 2} y={y0 - s - rise - 5} textAnchor="middle">{q.peak || 0}&apos; peak</text>
      {side ? <text x={x0 - 4} y={y0 - s / 2} textAnchor="end">{side}&apos;</text> : null}
    </svg>
  );
}

const Shape = ({ k }: { k: QuickShape }) => (
  <svg viewBox="0 0 48 30" width="48" height="30" aria-hidden="true" className="qb-mini">
    {k === "gable" ? <path d="M4 28 V13 L24 4 L44 13 V28 Z" /> : k === "arch" ? <path d="M4 28 A20 20 0 0 1 44 28 Z" /> : <path d="M4 28 V16 A20 12 0 0 1 44 16 V28 Z" />}
  </svg>
);

function FoamPart({ title, part, spray, onChange, optional }: { title: string; part: QuickPart; spray: number; onChange: (p: QuickPart) => void; optional?: string }) {
  const setLayer = (i: number, patch: Partial<QuickPart["layers"][number]>) => onChange({ ...part, layers: part.layers.map((l, j) => (j === i ? { ...l, ...patch } : l)) });
  return (
    <section className={`card col qb-part${part.on ? "" : " off"}`} style={{ gap: 10 }}>
      <div className="row between" style={{ gap: 10, alignItems: "center" }}>
        <span className="col tight">
          <b>{title}</b>
          <span className="tiny faint">{part.on ? `${f0(spray)} sq ft to spray` : optional ?? "Not sprayed"}</span>
        </span>
        <button type="button" className="switch" role="switch" aria-checked={part.on} aria-label={`Spray the ${title.toLowerCase()}`} onClick={() => onChange({ ...part, on: !part.on })} />
      </div>
      {part.on ? (
        <>
          {part.layers.map((l, i) => (
            <div key={i} className="qb-layer">
              <span className="tiny faint qb-layer-n">{part.layers.length > 1 ? (i === 0 ? "First layer" : "Over it") : "Foam"}</span>
              <div className="seg" role="group" aria-label="Foam type">
                {(["closed_cell", "open_cell"] as QuickFoam[]).map((fm) => (
                  <button key={fm} type="button" className={l.foam === fm ? "on" : ""} aria-pressed={l.foam === fm} onClick={() => setLayer(i, { foam: fm })}>
                    {fm === "closed_cell" ? "Closed cell" : "Open cell"}
                  </button>
                ))}
              </div>
              <Num id={`${title}-in-${i}`} label="Inches" unit="in" value={l.inches} onValue={(n) => setLayer(i, { inches: n })} />
              <span className="tiny faint qb-bf">{f0(spray * (l.inches || 0))} bd ft</span>
              {i > 0 ? (
                <button type="button" className="iconbtn" aria-label="Take this layer off" onClick={() => onChange({ ...part, layers: part.layers.slice(0, 1) })}><Trash2 size={16} /></button>
              ) : null}
            </div>
          ))}
          {part.layers.length < 2 ? (
            <button type="button" className="linkbtn small" style={{ alignSelf: "flex-start" }}
              onClick={() => onChange({ ...part, layers: [...part.layers, { foam: part.layers[0].foam === "closed_cell" ? "open_cell" : "closed_cell", inches: 3 }] })}>
              <Plus size={14} style={{ verticalAlign: -2 }} /> Add a layer over it (hybrid)
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export type QuickInfo = { name: string; customer: string; address: string; due: string };

/** The Quick-Bid screen: a metal building's takeoff from its dimensions. */
export function QuickBidForm({ id, initial, info, customers, ops, lead, then, canQuote }: {
  id?: string; initial?: unknown; info: QuickInfo; customers: string[]; ops: "0" | "1" | null; lead: string | null; then: "quote" | null; canQuote: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState<QuickBid>(() => cleanQuick(initial));
  const [job, setJob] = useState<QuickInfo>(info);
  const [err, setErr] = useState("");
  const [pending, go] = useTransition();
  const res = useMemo(() => quickAreas(q), [q]);
  const items = useMemo(() => quickItems(q), [q]);
  const bf = quickBoardFeet(items);
  const set = (patch: Partial<QuickBid>) => setQ((x) => ({ ...x, ...patch }));
  const gable = q.shape === "gable";
  const roofTitle = gable ? (q.top === "ceiling" ? "Ceiling" : "Roof") : "Arch (roof)";
  const total = (q.walls.on ? res.walls.spray : 0) + (q.roof.on ? res.roof.spray : 0) + (q.floor.on ? res.floor.spray : 0);

  function save(toQuote: boolean) {
    setErr("");
    go(async () => {
      const r = await saveQuickBid({ id, name: job.name, customer: job.customer, address: job.address, due: job.due, ops, lead, quick: q });
      if (!r.ok) { setErr(r.error); return; }
      if (toQuote) router.push(`/ops/quotes/new?takeoff=${r.id}${lead ? `&lead=${lead}` : ""}`);
      else router.replace(`/takeoff/${r.id}?msg=${encodeURIComponent("Quick-Bid saved.")}`);
      router.refresh();
    });
  }

  return (
    <div className="qb-grid">
      <div className="col" style={{ gap: 16, minWidth: 0 }}>
        <section className="card col" style={{ gap: 10 }}>
          <div className="eyebrow">The job</div>
          <div className="grid2">
            <label className="field"><span className="label">Project or job name</span><input className="input" value={job.name} maxLength={120} onChange={(e) => setJob({ ...job, name: e.target.value })} placeholder="Smith shop" /></label>
            <label className="field"><span className="label">Customer</span><input className="input" list="qb-customers" value={job.customer} maxLength={120} onChange={(e) => setJob({ ...job, customer: e.target.value })} placeholder="Optional" /></label>
            <label className="field"><span className="label">Job address</span><input className="input" value={job.address} maxLength={240} onChange={(e) => setJob({ ...job, address: e.target.value })} placeholder="Optional" /></label>
            <label className="field"><span className="label">Bid due</span><input className="input" type="date" value={job.due} onChange={(e) => setJob({ ...job, due: e.target.value })} /></label>
          </div>
          <datalist id="qb-customers">{customers.map((c) => <option key={c} value={c} />)}</datalist>
        </section>

        <section className="card col" style={{ gap: 12 }}>
          <div className="eyebrow">The building</div>
          <div className="fx-cards">
            {SHAPES.map((s) => (
              <button key={s.key} type="button" className={q.shape === s.key ? "on" : ""} aria-pressed={q.shape === s.key} onClick={() => set({ shape: s.key })}>
                <Shape k={s.key} />
                <span className="col tight" style={{ textAlign: "left" }}><b>{s.label}</b><span className="tiny faint">{s.sub}</span></span>
              </button>
            ))}
          </div>
          <div className="qb-dims">
            <div className="grid2">
              <Num id="qb-w" label={gable ? "Width (end walls)" : "Width at the floor"} value={q.width} onValue={(n) => set({ width: n })} />
              <Num id="qb-l" label={gable ? "Length (sidewalls)" : "Length"} value={q.length} onValue={(n) => set({ length: n })} />
              {gable ? (
                <>
                  <Num id="qb-e" label="Eave height" value={q.eave} onValue={(n) => set({ eave: n })} />
                  <label className="field" htmlFor="qb-p">
                    <span className="label">Roof pitch</span>
                    <select id="qb-p" className="select" value={q.pitch} onChange={(e) => set({ pitch: Number(e.target.value) })}>
                      {[0.5, ...Array.from({ length: 16 }, (_, i) => i + 1)].map((p) => <option key={p} value={p}>{p}/12</option>)}
                    </select>
                  </label>
                </>
              ) : (
                <>
                  <Num id="qb-pk" label="Peak height (floor to top)" value={q.peak} onValue={(n) => set({ peak: n })} />
                  {q.shape === "arch_walls" ? <Num id="qb-sd" label="Straight sidewall height" value={q.side} onValue={(n) => set({ side: n })} /> : null}
                </>
              )}
            </div>
            <EndView q={q} />
          </div>
          <div className="field">
            <span className="label">End walls being sprayed</span>
            <div className="seg" role="group" aria-label="End walls being sprayed">
              {([2, 1, 0] as const).map((n) => <button key={n} type="button" className={q.ends === n ? "on" : ""} aria-pressed={q.ends === n} onClick={() => set({ ends: n })}>{n === 2 ? "Both ends" : n === 1 ? "One end" : "Neither"}</button>)}
            </div>
          </div>
          {gable ? (
            <div className="field">
              <span className="label">Top of the building</span>
              <div className="seg" role="group" aria-label="Top of the building">
                <button type="button" className={q.top === "roof" ? "on" : ""} aria-pressed={q.top === "roof"} onClick={() => set({ top: "roof" })}>Roof (follows the pitch)</button>
                <button type="button" className={q.top === "ceiling" ? "on" : ""} aria-pressed={q.top === "ceiling"} onClick={() => set({ top: "ceiling" })}>Flat ceiling at the eave</button>
              </div>
              {q.top === "ceiling" ? <span className="tiny faint">The gables are above the ceiling, so they&apos;re left out of the walls.</span> : null}
            </div>
          ) : null}
          <div className="grid2">
            {(["wall", "roof"] as const).map((w) => {
              const key = w === "wall" ? q.wallPanel : q.roofPanel;
              const fac = panelFactor(key, w === "wall" ? q.wallFactor : q.roofFactor);
              return (
                <div key={w} className="col" style={{ gap: 6 }}>
                  <label className="field">
                    <span className="label">{w === "wall" ? "Wall panels" : gable && q.top === "ceiling" ? "Ceiling panels" : "Roof panels"}</span>
                    <select className="select" value={key} onChange={(e) => set(w === "wall" ? { wallPanel: e.target.value } : { roofPanel: e.target.value })}>
                      {PANELS.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}
                    </select>
                  </label>
                  {key === "custom" ? <Num id={`qb-f-${w}`} label="Factor" unit="×" value={w === "wall" ? q.wallFactor : q.roofFactor} onValue={(n) => set(w === "wall" ? { wallFactor: n } : { roofFactor: n })} /> : null}
                  <span className="tiny faint">1,000 sq ft sprays like {f0(1000 * fac)} sq ft</span>
                </div>
              );
            })}
          </div>
        </section>

        <section className="card col" style={{ gap: 10 }}>
          <div className="eyebrow">Doors, windows and skylights (taken out)</div>
          <div className="fx-pills">
            {OPENING_PRESETS.map((o) => (
              <button key={o.name} type="button" onClick={() => set({ openings: [...q.openings, { ...o, id: crypto.randomUUID() }] })}>
                <Plus size={14} /> {o.name} {o.w}&apos;×{o.h}&apos;
              </button>
            ))}
          </div>
          {q.openings.map((o, i) => {
            const up = (patch: Partial<typeof o>) => set({ openings: q.openings.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <div key={o.id} className="qb-open">
                <label className="field qb-open-name"><span className="label">What</span><input className="input" value={o.name} onChange={(e) => up({ name: e.target.value })} /></label>
                <label className="field"><span className="label">In the</span>
                  <select className="select" value={o.where} onChange={(e) => up({ where: e.target.value === "roof" ? "roof" : "wall" })}><option value="wall">Walls</option><option value="roof">{gable ? "Roof" : "Arch"}</option></select>
                </label>
                <Num id={`qb-oq-${o.id}`} label="How many" unit="" value={o.qty} onValue={(n) => up({ qty: Math.round(n) })} />
                <Num id={`qb-ow-${o.id}`} label="Width" value={o.w} onValue={(n) => up({ w: n })} />
                <Num id={`qb-oh-${o.id}`} label="Height" value={o.h} onValue={(n) => up({ h: n })} />
                <span className="tiny faint qb-open-sf">−{f0(o.qty * o.w * o.h)} sq ft</span>
                <button type="button" className="iconbtn" aria-label={`Remove ${o.name}`} onClick={() => set({ openings: q.openings.filter((_, j) => j !== i) })}><Trash2 size={16} /></button>
              </div>
            );
          })}
          {!q.openings.length ? <span className="tiny faint">None yet. Tap one above to add it, then change the size if it&apos;s different.</span> : null}
        </section>

        <div className="eyebrow">Foam at each part</div>
        <FoamPart title="Walls" part={q.walls} spray={res.walls.spray} onChange={(p) => set({ walls: p })} />
        <FoamPart title={roofTitle} part={q.roof} spray={res.roof.spray} onChange={(p) => set({ roof: p })} />
        <FoamPart title="Floor" part={q.floor} spray={res.floor.spray} onChange={(p) => set({ floor: p })} optional="Only if the floor gets foam" />
      </div>

      {/* Phones: the totals ride along at the bottom while the sizes are typed. */}
      <a href="#qb-side" className="qb-bar">
        <span className="col tight"><span className="tiny faint">Spray footage</span><b>{f0(total)} sq ft</b></span>
        <span className="small">See the takeoff ↓</span>
      </a>
      <aside className="qb-side" id="qb-side">
        <section className="card col" style={{ gap: 10 }}>
          <div className="row" style={{ gap: 8, alignItems: "center" }}><Zap size={18} /><b>The takeoff</b></div>
          {res.problems.length ? (
            <div className="alert warn small" role="status"><CircleAlert size={16} style={{ flex: "none", marginTop: 1 }} /><span>{res.problems.join(" ")}</span></div>
          ) : null}
          <dl className="kv qb-kv">
            {q.walls.on ? <><dt>Walls</dt><dd>{f0(res.walls.spray)} sq ft</dd></> : null}
            {q.roof.on ? <><dt>{roofTitle}</dt><dd>{f0(res.roof.spray)} sq ft</dd></> : null}
            {q.floor.on ? <><dt>Floor</dt><dd>{f0(res.floor.spray)} sq ft</dd></> : null}
            <dt><b>Spray footage</b></dt><dd><b>{f0(total)} sq ft</b></dd>
            {bf.closed_cell ? <><dt>Closed cell</dt><dd>{f0(bf.closed_cell)} bd ft</dd></> : null}
            {bf.open_cell ? <><dt>Open cell</dt><dd>{f0(bf.open_cell)} bd ft</dd></> : null}
          </dl>
          {items.length ? (
            <ul className="qb-lines">
              {items.map((it) => <li key={it.name}><span className="qb-dot" style={{ background: it.color }} />{it.name}<span className="faint"> · {f0(it.fixed_sqft)} sq ft</span></li>)}
            </ul>
          ) : null}
          <details className="small">
            <summary className="linkbtn small">How it&apos;s worked out</summary>
            <div className="col" style={{ gap: 8, marginTop: 8 }}>
              {[{ t: "Walls", a: res.walls }, { t: roofTitle, a: res.roof }].map(({ t, a }) => (
                <dl key={t} className="kv qb-kv">
                  {a.rows.map((r) => <span key={r.label} style={{ display: "contents" }}><dt>{r.label}</dt><dd>{f0(r.sqft)}</dd></span>)}
                  {a.openings ? <><dt>Less openings</dt><dd>−{f0(a.openings)}</dd></> : null}
                  <dt>Net × {a.factor} panel factor</dt><dd><b>{f0(a.spray)}</b></dd>
                </dl>
              ))}
              {res.arch ? <span className="tiny faint">Arch: {res.arch.radius.toFixed(1)}&apos; radius, {res.arch.curve.toFixed(1)}&apos; over the top, side to side.</span> : null}
            </div>
          </details>
          {err ? <div className="alert err small" role="alert">{err}</div> : null}
          <div className="col" style={{ gap: 8 }}>
            {canQuote ? (
              <button type="button" className="btn" disabled={pending || !res.ok || !items.length} onClick={() => save(true)}>
                <FileSignature size={16} /> {pending ? "Saving…" : then === "quote" ? "Save and make the quote" : "Save and start a quote"}
              </button>
            ) : null}
            <button type="button" className={`btn${canQuote ? " dark" : ""}`} disabled={pending || !res.ok || !items.length} onClick={() => save(false)}>
              <Save size={16} /> {pending ? "Saving…" : "Save the takeoff"}
            </button>
            {res.ok && !items.length ? <span className="tiny faint">Turn on foam at the walls, roof or floor.</span> : null}
          </div>
          {canQuote ? <span className="tiny faint">The quote prices each layer with your own products and labor.</span> : null}
        </section>
      </aside>
    </div>
  );
}
