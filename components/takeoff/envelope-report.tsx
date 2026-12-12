"use client";

import { useEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { Eye, Hand, Move3d, RotateCcw, RotateCw, Trash2 } from "lucide-react";
import { BuildingArt, CutoutArt, SystemLegend, cutoutsOf } from "@/components/takeoff/envelope-art";
import { buildingScene, pickAt } from "@/lib/takeoff/quick-3d";
import { FACE_LABEL, OPENING_PRESETS, facesOf, place, quickAreas, type FaceKey, type OpeningKind, type QuickBid, type QuickOpening } from "@/lib/takeoff/quick";

const ROOF: FaceKey[] = ["roofL", "roofR", "arch"];
const isRoof = (f: FaceKey) => ROOF.includes(f);
const f0 = (x: number) => Math.round(x).toLocaleString("en-US");
type Drag =
  | { kind: "new"; o: Omit<QuickOpening, "id" | "face" | "u" | "v"> }
  | { kind: "move"; id: string; moved: boolean }
  | { kind: "orbit"; x: number; y: number; az: number; el: number; moved: boolean };
/** Which corner the camera is nearest: for the label under the turn buttons. */
const corner = (az: number) => ["Front left", "Back left", "Back right", "Front right"][Math.floor((((az % 360) + 360) % 360) / 90)];

/**
 * The Building Envelope Report: the building in 3D, color coded by its foam, with a side bar of doors, windows and
 * skylights drawn to the same scale to drag onto it, and the side cutouts of the walls and roof deck.
 */
export function EnvelopeReport({ q, setQ }: { q: QuickBid; setQ: (f: (q: QuickBid) => QuickBid) => void }) {
  // The camera: drag the empty space around the building to turn it (left and right) and tilt it (up and down).
  const [cam, setCam] = useState(q.cam);
  const [xray, setXray] = useState(false);
  const [sel, setSel] = useState<string | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);
  const [ghost, setGhost] = useState<{ x: number; y: number } | null>(null);
  const [hint, setHint] = useState("");
  const [px, setPx] = useState(8);
  const svg = useRef<SVGSVGElement>(null);
  const scene = useMemo(() => buildingScene(q, { az: cam.az, el: cam.el, xray, selected: sel, fit: "orbit" }), [q, cam, xray, sel]);
  /** The angle it's left at goes on the quote's cover. */
  const keepCam = (c: { az: number; el: number }) => { const n = { az: Math.round(((c.az % 360) + 360) % 360), el: Math.round(c.el) }; setCam(n); setQ((x) => ({ ...x, cam: n })); };
  const sceneRef = useRef(scene);
  sceneRef.current = scene;
  const res = quickAreas(q);
  const picked = q.openings.find((o) => o.id === sel) ?? null;

  // Screen pixels per foot of the drawing, so the side bar's shapes are drawn to the same scale.
  useEffect(() => {
    const el = svg.current;
    if (!el) return;
    const measure = () => { const r = el.getBoundingClientRect(); const [, , w, h] = sceneRef.current.box; setPx(Math.min(r.width / w, r.height / h)); };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [scene.box]);

  const toSvg = (cx: number, cy: number): [number, number] | null => {
    const el = svg.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (cx < r.left || cx > r.right || cy < r.top || cy > r.bottom) return null;
    const [x, y, w, h] = sceneRef.current.box;
    const k = Math.min(r.width / w, r.height / h);
    return [x + (cx - (r.left + (r.width - w * k) / 2)) / k, y + (cy - (r.top + (r.height - h * k) / 2)) / k];
  };
  const fits = (kind: OpeningKind, face: FaceKey) => (kind === "skylight" ? isRoof(face) : !isRoof(face));
  /** Put an opening's center where the pointer is (doors stand on the floor). */
  const at = (o: QuickOpening, face: FaceKey, u: number, v: number): QuickOpening => {
    const floor = (o.kind === "overhead" || o.kind === "walk") && !isRoof(face);
    return place(q, { ...o, face, u: u - o.w / 2, v: floor ? 0 : v - o.h / 2 });
  };

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      if (drag.kind === "orbit") {
        const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
        if (!drag.moved && Math.hypot(dx, dy) < 3) return;
        if (!drag.moved) setDrag({ ...drag, moved: true });
        setCam({ az: drag.az - dx * 0.45, el: Math.min(70, Math.max(8, drag.el + dy * 0.3)) });
        return;
      }
      setGhost({ x: e.clientX, y: e.clientY });
      if (drag.kind !== "move") return;
      const p = toSvg(e.clientX, e.clientY);
      const hit = p ? pickAt(sceneRef.current, p[0], p[1]) : null;
      setQ((x) => {
        const o = x.openings.find((y) => y.id === drag.id);
        if (!o || !hit || !fits(o.kind, hit.face)) return x;
        return { ...x, openings: x.openings.map((y) => (y.id === o.id ? at(o, hit.face, hit.u, hit.v) : y)) };
      });
      if (!drag.moved) setDrag({ ...drag, moved: true });
    };
    const up = (e: PointerEvent) => {
      if (drag.kind === "orbit") {
        if (drag.moved) { const dx = e.clientX - drag.x, dy = e.clientY - drag.y; keepCam({ az: drag.az - dx * 0.45, el: Math.min(70, Math.max(8, drag.el + dy * 0.3)) }); }
        else setSel(null);
        setDrag(null);
        return;
      }
      if (drag.kind === "new") {
        const p = toSvg(e.clientX, e.clientY);
        const hit = p ? pickAt(sceneRef.current, p[0], p[1]) : null;
        if (!p) setHint("");
        else if (!hit) setHint("Drop it on a wall or the roof that's facing you. Turn the building to reach the other sides.");
        else if (!fits(drag.o.kind, hit.face)) setHint(drag.o.kind === "skylight" ? "Skylights go on the roof." : "Doors and windows go on a wall.");
        else {
          const id = crypto.randomUUID();
          setQ((x) => ({ ...x, openings: [...x.openings, at({ ...drag.o, id, face: hit.face, u: 0, v: 0 }, hit.face, hit.u, hit.v)] }));
          setSel(id);
          setHint("");
        }
      }
      setDrag(null);
      setGhost(null);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    return () => { window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag]);

  const onSvgDown = (e: RPointerEvent<SVGSVGElement>) => {
    const id = (e.target as Element).getAttribute?.("data-opening");
    e.preventDefault();
    if (id) {
      setSel(id);
      setDrag({ kind: "move", id, moved: false });
    } else setDrag({ kind: "orbit", x: e.clientX, y: e.clientY, az: cam.az, el: cam.el, moved: false });
  };
  const startNew = (e: RPointerEvent, o: Omit<QuickOpening, "id" | "face" | "u" | "v">) => {
    e.preventDefault();
    setHint("");
    setDrag({ kind: "new", o });
    setGhost({ x: e.clientX, y: e.clientY });
  };
  const update = (id: string, patch: Partial<QuickOpening>) => setQ((x) => ({ ...x, openings: x.openings.map((o) => (o.id === id ? place(x, { ...o, ...patch }) : o)) }));
  const remove = (id: string) => { setQ((x) => ({ ...x, openings: x.openings.filter((o) => o.id !== id) })); setSel(null); };
  const [custom, setCustom] = useState({ w: 6, h: 7, kind: "window" as OpeningKind });
  const shape = (w: number, h: number, kind: OpeningKind) => ({ width: Math.max(8, w * px), height: Math.max(8, h * px), background: kind === "walk" ? "#475569" : kind === "overhead" ? "#e2e8f0" : "#bae6fd" });
  const ghostO = drag?.kind === "new" ? drag.o : null;
  const [bx, by, bw, bh] = scene.box;
  void bx; void by;
  // Phones: a strip of the same shapes right above the building, so both are on screen while dragging.
  const strip = (
    <div className="qb-pal-m" aria-label="Drag onto the building">
      {OPENING_PRESETS.map((o, i) => (
        <button key={i} type="button" className="qb-chip" onPointerDown={(e) => startNew(e, { name: o.name, kind: o.kind, w: o.w, h: o.h })} style={{ touchAction: "none" }}>
          <span className="qb-swatch" style={shape(o.w, o.h, o.kind)} />
          <span className="tiny"><b>{o.name}</b> {o.w}&apos;×{o.h}&apos;</span>
        </button>
      ))}
    </div>
  );

  return (
    <div className="qb-env">
      <div className="qb-env-main col" style={{ gap: 12, minWidth: 0 }}>
        <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
          <button type="button" className="btn sm dark" onClick={() => keepCam({ az: cam.az + 45, el: cam.el })} aria-label="Turn the building left"><RotateCcw size={15} /></button>
          <span className="small" style={{ minWidth: 92, textAlign: "center" }}><b>{corner(cam.az)}</b></span>
          <button type="button" className="btn sm dark" onClick={() => keepCam({ az: cam.az - 45, el: cam.el })} aria-label="Turn the building right"><RotateCw size={15} /></button>
          <button type="button" className="btn sm dark" onClick={() => keepCam({ az: 40, el: 24 })}>Reset view</button>
          <span className="tiny faint qb-orbit-hint"><Move3d size={13} style={{ verticalAlign: -2 }} /> Drag the building to turn and tilt it</span>
          <span className="grow" />
          <label className="row small" style={{ gap: 8, alignItems: "center" }}>
            <Eye size={15} /> See through
            <button type="button" className="switch" role="switch" aria-checked={xray} aria-label="See through the walls" onClick={() => setXray((x) => !x)} />
          </label>
        </div>
        {strip}
        <div className="qb-stage">
          <BuildingArt scene={scene} svgRef={svg} onPointerDown={onSvgDown} className={`qb-3d${drag?.kind === "orbit" ? " turning" : ""}`} style={{ aspectRatio: `${bw} / ${bh}` }} />
        </div>
        {hint ? <div className="alert warn small" role="status">{hint}</div> : null}
        <SystemLegend q={q} />
        <div className="qb-cuts">
          {cutoutsOf(q).map((c) => <CutoutArt key={c.key} part={c.part} panel={c.panel} title={c.title} sub={c.sub} />)}
        </div>
      </div>

      <aside className="qb-env-side col" style={{ gap: 12 }}>
        <section className="card col qb-pal-side" style={{ gap: 10 }}>
          <b className="small"><Hand size={14} style={{ verticalAlign: -2 }} /> Drag onto the building</b>
          <span className="tiny faint">Drawn to the same scale as the building. Turn it to reach the other walls.</span>
          <div className="qb-palette">
            {OPENING_PRESETS.map((o, i) => (
              <button key={i} type="button" className="qb-chip" onPointerDown={(e) => startNew(e, { name: o.name, kind: o.kind, w: o.w, h: o.h })} style={{ touchAction: "none" }}>
                <span className="qb-swatch" style={shape(o.w, o.h, o.kind)} />
                <span className="tiny"><b>{o.name}</b><br />{o.w}&apos; × {o.h}&apos;</span>
              </button>
            ))}
            <div className="qb-chip qb-custom">
              <span className="tiny"><b>Any size</b></span>
              <div className="row" style={{ gap: 4 }}>
                <input className="input sm" inputMode="decimal" aria-label="Width in feet" value={custom.w || ""} onChange={(e) => setCustom({ ...custom, w: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })} />
                <span className="tiny">×</span>
                <input className="input sm" inputMode="decimal" aria-label="Height in feet" value={custom.h || ""} onChange={(e) => setCustom({ ...custom, h: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })} />
              </div>
              <select className="select sm" aria-label="What it is" value={custom.kind} onChange={(e) => setCustom({ ...custom, kind: e.target.value as OpeningKind })}>
                <option value="window">Window</option><option value="overhead">Overhead door</option><option value="walk">Walk door</option><option value="skylight">Skylight</option><option value="other">Other opening</option>
              </select>
              <button type="button" className="btn sm" style={{ touchAction: "none" }} disabled={!custom.w || !custom.h}
                onPointerDown={(e) => startNew(e, { name: custom.kind === "overhead" ? "Overhead door" : custom.kind === "walk" ? "Walk door" : custom.kind === "skylight" ? "Skylight" : custom.kind === "window" ? "Window" : "Opening", kind: custom.kind, w: custom.w, h: custom.h })}>
                <Hand size={14} /> Drag it
              </button>
            </div>
          </div>
        </section>

        {picked ? (
          <section className="card col" style={{ gap: 8 }}>
            <div className="row between"><b className="small">{picked.name}</b><button type="button" className="iconbtn" aria-label={`Remove ${picked.name}`} onClick={() => remove(picked.id)}><Trash2 size={16} /></button></div>
            <div className="grid2">
              <label className="field"><span className="label">Width</span><input className="input sm" inputMode="decimal" value={picked.w} onChange={(e) => update(picked.id, { w: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })} /></label>
              <label className="field"><span className="label">Height</span><input className="input sm" inputMode="decimal" value={picked.h} onChange={(e) => update(picked.id, { h: Number(e.target.value.replace(/[^\d.]/g, "")) || 0 })} /></label>
            </div>
            <label className="field"><span className="label">On the</span>
              <select className="select sm" value={picked.face} onChange={(e) => update(picked.id, { face: e.target.value as FaceKey })}>
                {facesOf(q).filter((f) => fits(picked.kind, f)).map((f) => <option key={f} value={f}>{FACE_LABEL[f]}</option>)}
              </select>
            </label>
            <span className="tiny faint">Drag it on the building to move it.</span>
          </section>
        ) : null}

        <section className="card col" style={{ gap: 10 }}>
          <div className="row between" style={{ gap: 10, alignItems: "center" }}>
            <span className="col tight"><b className="small">Take them out of the footage</b><span className="tiny faint">{q.deduct ? `${f0(res.openings.taken)} sq ft taken out` : "Shown on the drawing only"}</span></span>
            <button type="button" className="switch" role="switch" aria-checked={q.deduct} aria-label="Take doors and windows out of the footage" onClick={() => setQ((x) => ({ ...x, deduct: !x.deduct }))} />
          </div>
          <div className="row between" style={{ gap: 10, alignItems: "center" }}>
            <span className="col tight"><b className="small">Put this on the front of the quote</b><span className="tiny faint">The 3D building and the cutouts, as the cover</span></span>
            <button type="button" className="switch" role="switch" aria-checked={q.cover} aria-label="Put this on the front of the quote" onClick={() => setQ((x) => ({ ...x, cover: !x.cover }))} />
          </div>
        </section>

        {q.openings.length ? (
          <section className="card col" style={{ gap: 6 }}>
            <b className="small">On the building · {q.openings.length}</b>
            <div className="col" style={{ gap: 4 }}>
              {q.openings.map((o) => (
                <button key={o.id} type="button" className={`qb-row${o.id === sel ? " on" : ""}`} onClick={() => setSel(o.id)}>
                  <span className="grow" style={{ textAlign: "left" }}>{o.name} <span className="faint">{o.w}&apos;×{o.h}&apos;</span></span>
                  <span className="tiny faint">{FACE_LABEL[o.face]}</span>
                </button>
              ))}
            </div>
          </section>
        ) : null}
      </aside>

      {ghost && ghostO ? (
        <div className="qb-ghost" style={{ left: ghost.x, top: ghost.y, ...shape(ghostO.w, ghostO.h, ghostO.kind) }} aria-hidden="true" />
      ) : null}
    </div>
  );
}
