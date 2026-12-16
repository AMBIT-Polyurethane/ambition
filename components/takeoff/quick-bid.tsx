"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Box, CircleAlert, Copy, FileSignature, History, Plus, Save, Trash2, Zap } from "lucide-react";
import {
  FACE_LABEL, KINDS, KIND_LABEL, OPENING_PRESETS, PANELS, SHAPES, cleanQuick, facesOf, panelFactor, place, quickAreas, quickBoardFeet, quickItems, roofFace,
  type FaceKey, type OpeningKind, type QuickBid, type QuickFoam, type QuickPart, type QuickShape, type QuickZone,
} from "@/lib/takeoff/quick";
import { pitchChoices } from "@/lib/takeoff/calc";
import { clearDraft, draftKey, draftTime, readDraft, writeDraft, type QuickDraft } from "@/lib/takeoff/quick-draft";
import { saveQuickBid } from "@/app/(app)/takeoff/quick-actions";
import { EnvelopeReport } from "@/components/takeoff/envelope-report";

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

/** The building from above: where the separation wall is, and which part is which. */
function PlanStrip({ q }: { q: QuickBid }) {
  const W = 300, H = 150, pad = 18;
  const k = Math.min((W - 2 * pad) / Math.max(q.length, 1), (H - 2 * pad - 14) / Math.max(q.width, 1));
  const l = q.length * k, w = q.width * k, x0 = (W - l) / 2, y0 = pad;
  const sx = x0 + (q.split ?? 0) * k;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="qb-plan" role="img" aria-label={`From above: ${q.zones[0].name} is the first ${q.split} feet from the front, ${q.zones[1].name} the rest`}>
      <rect x={x0} y={y0} width={sx - x0} height={w} className="qb-plan-a" />
      <rect x={sx} y={y0} width={x0 + l - sx} height={w} className="qb-plan-b" />
      <line x1={sx} x2={sx} y1={y0 - 4} y2={y0 + w + 4} className="qb-plan-wall" />
      <text x={(x0 + sx) / 2} y={y0 + w / 2 + 4} textAnchor="middle">{q.zones[0].name}</text>
      <text x={(sx + x0 + l) / 2} y={y0 + w / 2 + 4} textAnchor="middle">{q.zones[1].name}</text>
      <text x={x0} y={y0 + w + 14} textAnchor="start">Front end</text>
      <text x={sx} y={y0 - 7} textAnchor="middle">{q.split}&apos; from the front</text>
      <text x={x0 + l} y={y0 + w + 14} textAnchor="end">Back end</text>
    </svg>
  );
}

/** The Quick-Bid screen: a metal building's takeoff from its dimensions, then its Building Envelope Report. */
export function QuickBidForm({ id, initial, info, customers, ops, lead, then, canQuote }: {
  id?: string; initial?: unknown; info: QuickInfo; customers: string[]; ops: "0" | "1" | null; lead: string | null; then: "quote" | null; canQuote: boolean;
}) {
  const router = useRouter();
  const [q, setQ] = useState<QuickBid>(() => cleanQuick(initial));
  const [job, setJob] = useState<QuickInfo>(info);
  const [err, setErr] = useState("");
  const [mode, setMode] = useState<"numbers" | "envelope">("numbers");
  const [cust, setCust] = useState<{ kind: OpeningKind; w: number; h: number }>({ kind: "overhead", w: 0, h: 0 });
  const [pending, go] = useTransition();

  // ---- Never lose work: keep a copy on this device until it's saved.
  const key = draftKey(id);
  const base = useRef(JSON.stringify({ q: cleanQuick(initial), job: info }));
  const snap = JSON.stringify({ q, job });
  const dirty = snap !== base.current;
  const [back, setBack] = useState<{ d: QuickDraft; mine: boolean } | null>(null);
  const [looked, setLooked] = useState(false);
  useEffect(() => {
    setLooked(true);
    const d = readDraft(key);
    if (!d) return;
    const dq = JSON.stringify({ q: cleanQuick(d.q), job: d.job });
    if (dq === base.current) { clearDraft(key); return; }
    // Same starting point as this page: bring it straight back. Saved again since then (another device): let them pick.
    if (d.base === base.current) { setQ(cleanQuick(d.q)); setJob(d.job); setBack({ d, mine: true }); }
    else setBack({ d, mine: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const waiting = Boolean(back && !back.mine);
  useEffect(() => {
    if (!looked || waiting) return; // don't write over a copy before it's been looked at, or until they pick
    if (!dirty) { clearDraft(key); return; }
    const t = window.setTimeout(() => writeDraft(key, { q, job, at: Date.now(), base: base.current }), 400);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, dirty, waiting, looked, key]);
  // Closing the tab or refreshing with unsaved work: the browser asks first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  function startOver() {
    clearDraft(key);
    setQ(cleanQuick(initial));
    setJob(info);
    setBack(null);
  }
  function useOther() {
    if (!back) return;
    setQ(cleanQuick(back.d.q));
    setJob(back.d.job);
    setBack({ d: back.d, mine: true });
  }

  // ---- The report is its own step: the phone's or browser's Back, and the arrow at the top, come back to the numbers.
  const openReport = () => {
    setMode("envelope");
    try { window.history.pushState({ qbReport: true }, ""); } catch { /* old browser: the buttons still work */ }
    window.scrollTo({ top: 0 });
  };
  const closeReport = useCallback(() => {
    let st: unknown = null;
    try { st = window.history.state; } catch { /* ignore */ }
    if (st && typeof st === "object" && (st as { qbReport?: boolean }).qbReport) window.history.back();
    else setMode("numbers");
    window.scrollTo({ top: 0 });
  }, []);
  useEffect(() => {
    const onPop = () => {
      const st = window.history.state as { qbReport?: boolean } | null;
      setMode(st && st.qbReport ? "envelope" : "numbers");
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    if (mode !== "envelope") return;
    const onClick = (e: MouseEvent) => {
      const t = e.target as Element | null;
      if (!t || typeof t.closest !== "function" || !t.closest('.topbar a[aria-label="Back"]')) return;
      e.preventDefault();
      e.stopPropagation();
      closeReport();
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [mode, closeReport]);
  const res = useMemo(() => quickAreas(q), [q]);
  const items = useMemo(() => quickItems(q), [q]);
  const bf = quickBoardFeet(items);
  // Sizes changed: doors and windows stay on their walls (cleanQuick keeps them inside).
  const set = (patch: Partial<QuickBid>) => setQ((x) => cleanQuick({ ...x, ...patch }));
  const setZone = (i: 0 | 1, patch: Partial<QuickZone>) => setQ((x) => ({ ...x, zones: x.zones.map((z, j) => (j === i ? { ...z, ...patch } : z)) as [QuickZone, QuickZone] }));
  const gable = q.shape === "gable";
  const roofWord = gable ? (q.top === "ceiling" ? "Ceiling" : "Roof") : "Arch (roof)";
  const total = res.zones.reduce((t, z, i) => t + (q.zones[i].walls.on ? z.walls.spray : 0) + (q.zones[i].roof.on ? z.roof.spray : 0) + (q.zones[i].floor.on ? z.floor.spray : 0), 0) + (res.divider && q.divider.on ? res.divider.spray : 0);
  const ends = q.endA && q.endB ? "both" : q.endA ? "front" : q.endB ? "back" : "none";

  function save(toQuote: boolean) {
    setErr("");
    go(async () => {
      const r = await saveQuickBid({ id, name: job.name, customer: job.customer, address: job.address, due: job.due, ops, lead, quick: q });
      if (!r.ok) { setErr(r.error); return; }
      clearDraft(key);
      base.current = snap;
      if (toQuote) router.push(`/ops/quotes/new?takeoff=${r.id}${lead ? `&lead=${lead}` : ""}`);
      else router.replace(`/takeoff/${r.id}?msg=${encodeURIComponent("Quick-Bid saved.")}`);
      router.refresh();
    });
  }
  const saveButtons = (
    <>
      {canQuote ? (
        <button type="button" className="btn" disabled={pending || !res.ok || !items.length} onClick={() => save(true)}>
          <FileSignature size={16} /> {pending ? "Saving…" : then === "quote" ? "Save and make the quote" : "Save and start a quote"}
        </button>
      ) : null}
      <button type="button" className={`btn${canQuote ? " dark" : ""}`} disabled={pending || !res.ok || !items.length} onClick={() => save(false)}>
        <Save size={16} /> {pending ? "Saving…" : "Save the takeoff"}
      </button>
    </>
  );

  const draftNote = back ? (
    <div className={`alert ${back.mine ? "info" : "warn"} small qb-draft`} role="status">
      <History size={16} style={{ flex: "none", marginTop: 1 }} />
      {back.mine ? (
        <span className="grow">Brought back the work you hadn&apos;t saved yet, from {draftTime(back.d.at)}. Save it to keep it.</span>
      ) : (
        <span className="grow">There&apos;s an unsaved copy of this Quick-Bid on this device from {draftTime(back.d.at)}.</span>
      )}
      {back.mine ? (
        <button type="button" className="linkbtn small" onClick={startOver}>Start over instead</button>
      ) : (
        <span className="row" style={{ gap: 10 }}>
          <button type="button" className="linkbtn small" onClick={useOther}>Use that copy</button>
          <button type="button" className="linkbtn small" onClick={() => { clearDraft(key); setBack(null); }}>Keep this one</button>
        </span>
      )}
    </div>
  ) : null;

  if (mode === "envelope") {
    return (
      <div className="col" style={{ gap: 12 }}>
        <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
          <button type="button" className="btn sm dark" onClick={closeReport}><ArrowLeft size={15} /> Back to the numbers</button>
          <span className="grow col tight" style={{ minWidth: 0 }}>
            <b>Building Envelope Report</b>
            <span className="tiny faint">{f0(total)} sq ft of spray footage · {q.deduct ? `${f0(res.openings.taken)} sq ft of openings taken out` : "openings shown, not taken out"}</span>
          </span>
          <div className="row wrap" style={{ gap: 8 }}>{saveButtons}</div>
        </div>
        {err ? <div className="alert err small" role="alert">{err}</div> : null}
        {dirty ? <span className="tiny faint">Not saved yet. A copy stays on this device until you save.</span> : null}
        <EnvelopeReport q={q} setQ={(f) => setQ((x) => f(x))} />
      </div>
    );
  }

  const zoneParts = (i: 0 | 1) => {
    const z = q.zones[i], r = res.zones[i];
    return (
      <>
        <FoamPart title="Walls" part={z.walls} spray={r?.walls.spray ?? 0} onChange={(p) => setZone(i, { walls: p })} />
        <FoamPart title={roofWord} part={z.roof} spray={r?.roof.spray ?? 0} onChange={(p) => setZone(i, { roof: p })} />
        <FoamPart title="Floor" part={z.floor} spray={r?.floor.spray ?? 0} onChange={(p) => setZone(i, { floor: p })} optional="Only if the floor gets foam" />
      </>
    );
  };

  return (
    <div className="qb-grid">
      <div className="col" style={{ gap: 16, minWidth: 0 }}>
        {draftNote}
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
            {SHAPES.map((sh) => (
              <button key={sh.key} type="button" className={q.shape === sh.key ? "on" : ""} aria-pressed={q.shape === sh.key} onClick={() => set({ shape: sh.key })}>
                <Shape k={sh.key} />
                <span className="col tight" style={{ textAlign: "left" }}><b>{sh.label}</b><span className="tiny faint">{sh.sub}</span></span>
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
                      {pitchChoices(0.5, q.pitch).map((p) => <option key={p} value={p}>{p}/12</option>)}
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
              {([["both", "Both ends", true, true], ["front", "Front only", true, false], ["back", "Back only", false, true], ["none", "Neither", false, false]] as const).map(([k, label, a, b]) => (
                <button key={k} type="button" className={ends === k ? "on" : ""} aria-pressed={ends === k} onClick={() => set({ endA: a, endB: b })}>{label}</button>
              ))}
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
          <div className="row between" style={{ gap: 10, alignItems: "center" }}>
            <span className="col tight">
              <b>Split into two spaces</b>
              <span className="tiny faint">Part shop, part living, with a separation wall between them and different foam on each side</span>
            </span>
            <button type="button" className="switch" role="switch" aria-checked={Boolean(q.split)} aria-label="Split the building into two spaces"
              onClick={() => set({ split: q.split ? null : Math.round(q.length / 2) })} />
          </div>
          {q.split ? (
            <>
              <div className="qb-dims">
                <div className="col" style={{ gap: 8 }}>
                  <Num id="qb-split" label="Separation wall: feet from the front end" value={q.split} onValue={(n) => set({ split: n > 0 && n < q.length ? n : q.split })} />
                  <div className="grid2">
                    <label className="field"><span className="label">Front part</span><input className="input" value={q.zones[0].name} maxLength={24} onChange={(e) => setZone(0, { name: e.target.value })} /></label>
                    <label className="field"><span className="label">Back part</span><input className="input" value={q.zones[1].name} maxLength={24} onChange={(e) => setZone(1, { name: e.target.value })} /></label>
                  </div>
                </div>
                <PlanStrip q={q} />
              </div>
            </>
          ) : null}
        </section>

        <section className="card col" style={{ gap: 10 }}>
          <div className="row between" style={{ gap: 10, alignItems: "center" }}>
            <span className="col tight">
              <b>Doors, windows and skylights</b>
              <span className="tiny faint">{q.deduct ? "Taken out of the footage" : "Shown on the drawing, not taken out of the footage"}</span>
            </span>
            <label className="row small" style={{ gap: 8, alignItems: "center" }}>
              Take them out
              <button type="button" className="switch" role="switch" aria-checked={q.deduct} aria-label="Take doors and windows out of the footage" onClick={() => set({ deduct: !q.deduct })} />
            </label>
          </div>
          <span className="tiny faint">Standard sizes</span>
          <div className="fx-pills">
            {OPENING_PRESETS.map((o) => (
              <button key={`${o.name}-${o.w}x${o.h}`} type="button" onClick={() => setQ((x) => ({ ...x, openings: [...x.openings, place(x, { id: crypto.randomUUID(), name: o.name, kind: o.kind, w: o.w, h: o.h, face: o.roof ? roofFace(x) : "front", u: 0, v: 0 }, true)] }))}>
                <Plus size={14} /> {o.name} {o.w}&apos;×{o.h}&apos;
              </button>
            ))}
          </div>
          <div className="qb-custom" role="group" aria-label="Add a custom size">
            <label className="field qb-open-name"><span className="label">Custom size</span>
              <select className="select" value={cust.kind} onChange={(e) => setCust({ ...cust, kind: e.target.value as OpeningKind })}>
                {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
              </select>
            </label>
            <Num id="qb-cw" label="Width" value={cust.w} onValue={(n) => setCust((c) => ({ ...c, w: n }))} />
            <Num id="qb-ch" label={cust.kind === "skylight" ? "Length" : "Height"} value={cust.h} onValue={(n) => setCust((c) => ({ ...c, h: n }))} />
            <button type="button" className="btn sm" disabled={!(cust.w > 0 && cust.h > 0)}
              onClick={() => setQ((x) => ({ ...x, openings: [...x.openings, place(x, { id: crypto.randomUUID(), name: KIND_LABEL[cust.kind], kind: cust.kind, w: cust.w, h: cust.h, face: cust.kind === "skylight" ? roofFace(x) : "front", u: 0, v: 0 }, true)] }))}>
              <Plus size={15} /> Add {cust.w > 0 && cust.h > 0 ? `${cust.w}'×${cust.h}'` : "it"}
            </button>
          </div>
          {q.openings.map((o) => {
            const up = (patch: Partial<typeof o>) => setQ((x) => ({ ...x, openings: x.openings.map((y) => (y.id === o.id ? place(x, { ...y, ...patch }) : y)) }));
            const roofKind = o.kind === "skylight";
            const setKind = (k: OpeningKind) => {
              const toRoof = k === "skylight";
              up({ kind: k, name: KIND_LABEL[k], ...(toRoof !== roofKind ? { face: toRoof ? roofFace(q) : ("front" as FaceKey), u: 0, v: 0 } : {}) });
            };
            return (
              <div key={o.id} className="qb-open">
                <label className="field qb-open-name"><span className="label">Type</span>
                  <select className="select" value={o.kind} onChange={(e) => setKind(e.target.value as OpeningKind)}>
                    {KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}
                  </select>
                </label>
                <label className="field"><span className="label">On the</span>
                  <select className="select" value={o.face} onChange={(e) => up({ face: e.target.value as FaceKey })}>
                    {facesOf(q).filter((f) => (["roofL", "roofR", "arch"].includes(f)) === roofKind).map((f) => <option key={f} value={f}>{FACE_LABEL[f]}</option>)}
                  </select>
                </label>
                <Num id={`qb-ow-${o.id}`} label="Width" value={o.w} onValue={(n) => up({ w: n })} />
                <Num id={`qb-oh-${o.id}`} label={roofKind ? "Length" : "Height"} value={o.h} onValue={(n) => up({ h: n })} />
                <span className="tiny faint qb-open-sf">{q.deduct ? "−" : ""}{f0(o.w * o.h)} sq ft</span>
                <button type="button" className="iconbtn" aria-label={`Another ${o.name}`} onClick={() => setQ((x) => ({ ...x, openings: [...x.openings, place(x, { ...o, id: crypto.randomUUID() }, true)] }))}><Copy size={16} /></button>
                <button type="button" className="iconbtn" aria-label={`Remove ${o.name}`} onClick={() => setQ((x) => ({ ...x, openings: x.openings.filter((y) => y.id !== o.id) }))}><Trash2 size={16} /></button>
              </div>
            );
          })}
          <span className="tiny faint">{q.openings.length ? "Type any size in the boxes. Drag them to exactly where they go on the Building Envelope Report." : "None yet. Tap a standard size, add a custom size, or drag them onto the building on the Building Envelope Report."}</span>
        </section>

        {q.split ? (
          <>
            <div className="eyebrow">Foam in the {q.zones[0].name.toLowerCase()} (front part)</div>
            {zoneParts(0)}
            <div className="eyebrow">Foam in the {q.zones[1].name.toLowerCase()} (back part)</div>
            {zoneParts(1)}
            <div className="eyebrow">The separation wall</div>
            <FoamPart title="Separation wall" part={q.divider} spray={res.divider?.spray ?? 0} onChange={(p) => set({ divider: p })} optional="Not sprayed" />
          </>
        ) : (
          <>
            <div className="eyebrow">Foam at each part</div>
            {zoneParts(0)}
          </>
        )}
      </div>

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
            {res.zones.map((z, i) => {
              const zq = q.zones[i];
              const pre = q.split ? `${zq.name} ` : "";
              return (
                <span key={i} style={{ display: "contents" }}>
                  {zq.walls.on ? <><dt>{pre}walls</dt><dd>{f0(z.walls.spray)} sq ft</dd></> : null}
                  {zq.roof.on ? <><dt>{pre}{roofWord.toLowerCase()}</dt><dd>{f0(z.roof.spray)} sq ft</dd></> : null}
                  {zq.floor.on ? <><dt>{pre}floor</dt><dd>{f0(z.floor.spray)} sq ft</dd></> : null}
                </span>
              );
            })}
            {res.divider && q.divider.on ? <><dt>Separation wall</dt><dd>{f0(res.divider.spray)} sq ft</dd></> : null}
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
              {res.zones.flatMap((z, i) => [{ t: `${q.split ? `${q.zones[i].name} ` : ""}walls`, a: z.walls }, { t: `${q.split ? `${q.zones[i].name} ` : ""}${roofWord.toLowerCase()}`, a: z.roof }]).map(({ t, a }) => (
                <dl key={t} className="kv qb-kv">
                  <dt><b>{t.charAt(0).toUpperCase() + t.slice(1)}</b></dt><dd />
                  {a.rows.map((r) => <span key={r.label} style={{ display: "contents" }}><dt>{r.label}</dt><dd>{f0(r.sqft)}</dd></span>)}
                  {a.openings ? <><dt>Less openings</dt><dd>−{f0(a.openings)}</dd></> : null}
                  <dt>Net × {a.factor} panel factor</dt><dd><b>{f0(a.spray)}</b></dd>
                </dl>
              ))}
              {res.divider ? <span className="tiny faint">Separation wall: one cross-section of the building, {f0(res.divider.gross)} sq ft{res.divider.openings ? `, less ${f0(res.divider.openings)} of openings` : ""}.</span> : null}
              {res.arch ? <span className="tiny faint">Arch: {res.arch.radius.toFixed(1)}&apos; radius, {res.arch.curve.toFixed(1)}&apos; over the top, side to side.</span> : null}
            </div>
          </details>
          {err ? <div className="alert err small" role="alert">{err}</div> : null}
          <button type="button" className="btn ms" disabled={!res.ok} onClick={openReport}>
            <Box size={16} /> See Building Envelope Report
          </button>
          <div className="col" style={{ gap: 8 }}>
            {saveButtons}
            {res.ok && !items.length ? <span className="tiny faint">Turn on foam at the walls, roof or floor.</span> : null}
            {dirty ? <span className="tiny faint">Not saved yet. A copy stays on this device until you save.</span> : null}
          </div>
          {canQuote ? <span className="tiny faint">The quote prices each layer with your own products and labor{q.cover ? ", with the 3D building on the front" : ""}.</span> : null}
        </section>
      </aside>
    </div>
  );
}
