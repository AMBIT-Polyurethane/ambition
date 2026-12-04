// The garage check (0137): how much of a traced roof plane lies over the garage. A roof plan read in parts often
// traces the garage roof as house roof line; the garage check outlines the garage roof, and planes mostly over it
// come out (garage attic left out) or become garage roof line (garage attic included). Client-safe.

type P = [number, number];

const area = (pts: P[]) => {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, y1] = pts[i];
    const [x2, y2] = pts[(i + 1) % pts.length];
    a += x1 * y2 - x2 * y1;
  }
  return Math.abs(a) / 2;
};

/** Convex hull (monotone chain), counter-clockwise in y-down screen space doesn't matter for clipping below. */
function hull(pts: P[]): P[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: P, a: P, b: P) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: P[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: P[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Sutherland–Hodgman: the part of `subject` inside the convex polygon `clip` (counter-clockwise from hull()). */
function clipTo(subject: P[], clip: P[]): P[] {
  let out = subject;
  for (let i = 0; i < clip.length && out.length; i++) {
    const a = clip[i];
    const b = clip[(i + 1) % clip.length];
    const inside = (q: P) => (b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) >= 0;
    const cut = (p1: P, p2: P): P => {
      const dx = p2[0] - p1[0];
      const dy = p2[1] - p1[1];
      const ex = b[0] - a[0];
      const ey = b[1] - a[1];
      const den = dx * ey - dy * ex;
      if (!den) return p1;
      const t = ((a[0] - p1[0]) * ey - (a[1] - p1[1]) * ex) / den;
      return [p1[0] + t * dx, p1[1] + t * dy];
    };
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j++) {
      const cur = input[j];
      const prev = input[(j + input.length - 1) % input.length];
      if (inside(cur)) {
        if (!inside(prev)) out.push(cut(prev, cur));
        out.push(cur);
      } else if (inside(prev)) out.push(cut(prev, cur));
    }
  }
  return out;
}

/** The share (0 to 1) of a roof plane's area that lies inside the garage roof's outline. */
export function overGarage(plane: P[], garage: P[]): number {
  const a = area(plane);
  if (!a || garage.length < 3) return 0;
  const h = hull(garage);
  if (h.length < 3) return 0;
  const inside = clipTo(plane, h);
  return inside.length >= 3 ? Math.min(1, area(inside) / a) : 0;
}
