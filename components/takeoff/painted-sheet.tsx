"use client";

import { useEffect, useRef, useState } from "react";
import { paintColor, type PaintFace, type PaintOpening } from "@/lib/takeoff/paint";

// One painted elevation for the bid packet (0135): the plan drawn by pdf.js, cropped to the painted part, with
// the takeoff's surfaces in their colors and the windows and doors cut out.

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let load: Promise<PdfJs> | null = null;
const pdfjs = () =>
  (load ??= import("pdfjs-dist/legacy/build/pdf.mjs").then((m) => {
    m.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
    return m;
  }));

export function PaintedSheet({ url, page, faces, openings, title, rotation = 0 }: { url: string; page: number; faces: PaintFace[]; openings: PaintOpening[]; title: string; rotation?: number | null }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [err, setErr] = useState<string | null>(null);
  // The painted part of the sheet, with a margin (PDF points).
  const all = [...faces.flatMap((f) => f.points), ...openings.flatMap((o) => o.points)];
  const xs = all.map((p) => p[0]);
  const ys = all.map((p) => p[1]);
  const pad = 36;
  const box = all.length ? [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) - Math.min(...xs) + pad * 2, Math.max(...ys) - Math.min(...ys) + pad * 2] : [0, 0, 100, 100];
  const [bx, by, bw, bh] = box;

  useEffect(() => {
    let dead = false;
    (async () => {
      try {
        const m = await pdfjs();
        const doc = await m.getDocument({ url, isEvalSupported: false }).promise;
        const pg = await doc.getPage(page);
        const scale = Math.min(4, 2000 / Math.max(1, bw));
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

  const id = `cut-${title.replace(/[^a-z0-9]/gi, "")}-${page}`;
  // A page turned on the takeoff screen (0170) shows turned here too.
  const rot = ((Math.round(Number(rotation ?? 0) / 90) * 90) % 360 + 360) % 360;
  const quarter = rot === 90 || rot === 270;
  const turn: React.CSSProperties | undefined = rot
    ? {
        position: "absolute",
        width: quarter ? `${(bw / bh) * 100}%` : "100%",
        height: quarter ? `${(bh / bw) * 100}%` : "100%",
        left: rot === 270 ? 0 : "100%",
        top: rot === 90 ? 0 : "100%",
        transformOrigin: "0 0",
        transform: `rotate(${rot}deg)`,
      }
    : undefined;
  return (
    <figure className="pp-fig">
      <div className="pp-stage" style={{ aspectRatio: quarter ? `${bh} / ${bw}` : `${bw} / ${bh}` }}>
        <div className="pp-turn" style={turn}>
        <canvas ref={ref} />
        <svg viewBox={`${bx} ${by} ${bw} ${bh}`} preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <mask id={id} maskUnits="userSpaceOnUse" x={bx} y={by} width={bw} height={bh}>
              <rect x={bx} y={by} width={bw} height={bh} fill="#fff" />
              {openings.map((o, i) => <polygon key={i} points={o.points.map((q) => q.join(",")).join(" ")} fill="#000" />)}
            </mask>
          </defs>
          <g mask={`url(#${id})`}>
            {faces.map((f, i) => (
              <polygon key={i} points={f.points.map((q) => q.join(",")).join(" ")} fill={paintColor(f.assembly)} fillOpacity={0.42} stroke={paintColor(f.assembly)} strokeWidth={1.4} strokeLinejoin="round" />
            ))}
          </g>
        </svg>
        </div>
      </div>
      <figcaption>{err ? `${title}: ${err}` : title}</figcaption>
    </figure>
  );
}
