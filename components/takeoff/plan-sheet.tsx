"use client";

import { useEffect, useRef, useState } from "react";
import type { TItem, TMark } from "@/lib/takeoff/calc";

// A plan page for the report (Dec 16 2026): the sheet drawn by pdf.js, cropped to what was taken off, with every
// shape in its item's color (areas filled, walls as thick lines, counts as dots, cutouts left white). The color key
// sits under the pages; no measurements are written on the picture.

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let load: Promise<PdfJs> | null = null;
const pdfjs = () =>
  (load ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    return m;
  }));

/** Each item's kind and color, worked out by the report (plain data: a server page can hand it over). */
export type PlanItem = { id: string; kind: TItem["kind"]; color: string };

export function PlanSheet({ url, page, marks, items, title, rotation = 0, width, height }: { url: string; page: number; marks: TMark[]; items: PlanItem[]; title: string; rotation?: number | null; width?: number | null; height?: number | null }) {
  const byId = new Map(items.map((i) => [i.id, i]));
  const ref = useRef<HTMLCanvasElement>(null);
  const [err, setErr] = useState<string | null>(null);
  // The part of the sheet that was taken off, with a margin (PDF points), kept on the page.
  const all = marks.flatMap((m) => m.points);
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const pad = 54;
  let bx = all.length ? Math.min(...xs) - pad : 0;
  let by = all.length ? Math.min(...ys) - pad : 0;
  let bw = all.length ? Math.max(...xs) - Math.min(...xs) + pad * 2 : Number(width ?? 612);
  let bh = all.length ? Math.max(...ys) - Math.min(...ys) + pad * 2 : Number(height ?? 792);
  if (width && height) {
    bx = Math.max(0, bx);
    by = Math.max(0, by);
    bw = Math.min(Number(width) - bx, bw);
    bh = Math.min(Number(height) - by, bh);
  }
  bw = Math.max(bw, 120);
  bh = Math.max(bh, 120);

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const m = await pdfjs();
        const doc = await m.getDocument({ url, isEvalSupported: false }).promise;
        const pg = await doc.getPage(page);
        const scale = Math.min(4, 2200 / Math.max(1, bw));
        const vp = pg.getViewport({ scale, offsetX: -bx * scale, offsetY: -by * scale });
        const c = ref.current;
        if (!c || dead) return;
        c.width = Math.floor(bw * scale);
        c.height = Math.floor(bh * scale);
        const g = c.getContext("2d")!;
        g.fillStyle = "#fff";
        g.fillRect(0, 0, c.width, c.height);
        await pg.render({ canvas: c, viewport: vp }).promise;
      } catch (e) {
        if (!dead) setErr(e instanceof Error ? e.message : "The sheet didn't draw.");
      }
    })();
    return () => {
      dead = true;
    };
  }, [url, page, bx, by, bw, bh]);

  // A page turned on the takeoff screen (0170) shows turned here too.
  const rot = ((Math.round(Number(rotation ?? 0) / 90) * 90) % 360 + 360) % 360;
  const quarter = rot === 90 || rot === 270;
  const turn: React.CSSProperties | undefined = rot
    ? { position: "absolute", width: quarter ? `${(bw / bh) * 100}%` : "100%", height: quarter ? `${(bh / bw) * 100}%` : "100%", left: rot === 270 ? 0 : "100%", top: rot === 90 ? 0 : "100%", transformOrigin: "0 0", transform: `rotate(${rot}deg)` }
    : undefined;
  const sw = Math.max(1.2, Math.max(bw, bh) / 650);
  const pts = (m: TMark) => m.points.map((q) => q.join(",")).join(" ");
  const kindOf = (m: TMark) => byId.get(m.item_id)?.kind ?? "area";
  const color = (m: TMark) => byId.get(m.item_id)?.color ?? "#888";
  const areas = marks.filter((m) => kindOf(m) === "area" && !m.cutout);
  const cuts = marks.filter((m) => m.cutout);
  const lines = marks.filter((m) => kindOf(m) === "linear" && !m.cutout);
  const dots = marks.filter((m) => kindOf(m) === "count");
  return (
    <figure className="pp-fig">
      <div className="pp-stage" style={{ aspectRatio: quarter ? `${bh} / ${bw}` : `${bw} / ${bh}` }}>
        <div className="pp-turn" style={turn}>
          <canvas ref={ref} />
          <svg viewBox={`${bx} ${by} ${bw} ${bh}`} preserveAspectRatio="none" aria-hidden="true">
            {areas.map((m) => <polygon key={m.id} points={pts(m)} fill={color(m)} fillOpacity={0.38} stroke={color(m)} strokeWidth={sw} strokeLinejoin="round" />)}
            {cuts.map((m) => <polygon key={m.id} points={pts(m)} fill="#fff" fillOpacity={0.82} stroke={color(m)} strokeWidth={sw} strokeDasharray={`${sw * 4} ${sw * 3}`} />)}
            {lines.map((m) => <polyline key={m.id} points={pts(m)} fill="none" stroke={color(m)} strokeOpacity={0.9} strokeWidth={sw * 4} strokeLinecap="round" strokeLinejoin="round" />)}
            {dots.map((m) => m.points.map((p, i) => <circle key={`${m.id}-${i}`} cx={p[0]} cy={p[1]} r={sw * 5} fill={color(m)} stroke="#fff" strokeWidth={sw} />))}
          </svg>
        </div>
      </div>
      <figcaption>{err ? `${title}: ${err}` : title}</figcaption>
    </figure>
  );
}
