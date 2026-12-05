// A distributor store's colors (0140). `color` is the store's own dark color (top bar, banner, owner's desk bar);
// `accent` is the bright color for buttons, links and highlights (Outlaw: charcoal and orange). Without an accent the
// store uses its main color for both, as Contractors Foam Supply always has.

const HEX = /^#[0-9a-f]{6}$/i;
export const okHex = (c: string | null | undefined): c is string => !!c && HEX.test(c);

type RGB = [number, number, number];
const rgb = (h: string): RGB => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const hex = ([r, g, b]: RGB) => `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("")}`;
const mix = (a: string, b: string, t: number) => {
  const x = rgb(a);
  const y = rgb(b);
  return hex([x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t]);
};
const lum = (h: string) => {
  const c = rgb(h).map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** The color darkened just enough to read as text on white. */
const readable = (c: string) => {
  let t = 0;
  let out = c;
  while (contrast(out, "#ffffff") < 4.6 && t < 0.9) {
    t += 0.05;
    out = mix(c, "#000000", t);
  }
  return out;
};

export type PartnerColors = { color: string; color2: string; accent: string | null };

export function partnerColors(p: { color?: string | null; color2?: string | null; accent?: string | null }): PartnerColors {
  const color = okHex(p.color) ? p.color : "#2d694b";
  const color2 = okHex(p.color2) ? p.color2 : color;
  return { color, color2, accent: okHex(p.accent) ? p.accent : null };
}

/** The CSS variables the store's styles read (app/globals.css, .ptn). */
export function partnerVars(p: { color?: string | null; color2?: string | null; accent?: string | null }): Record<string, string> {
  const { color, color2, accent } = partnerColors(p);
  if (!accent) {
    // One color does everything (Contractors Foam Supply's green).
    return {
      "--p-color": color,
      "--p-color2": color2,
      "--p-accent": color,
      "--p-accent2": color2,
      "--p-on": "#ffffff",
      "--p-ink": color,
      "--p-ink2": color2,
      "--p-foot": "#101412",
      "--p-foot-a": "#8fd1ad",
      "--p-foot-a2": "#c3ebd4",
      "--p-glow": "transparent",
    };
  }
  const ink = readable(accent);
  return {
    "--p-color": color,
    "--p-color2": color2,
    "--p-accent": accent,
    "--p-accent2": mix(accent, "#000000", 0.12),
    "--p-on": contrast(accent, "#ffffff") >= 3 ? "#ffffff" : "#1b1a1a",
    "--p-ink": ink,
    "--p-ink2": mix(ink, "#000000", 0.18),
    "--p-foot": mix(color, "#000000", 0.35),
    "--p-foot-a": contrast(accent, mix(color, "#000000", 0.35)) >= 4.5 ? accent : mix(accent, "#ffffff", 0.4),
    "--p-foot-a2": mix(accent, "#ffffff", 0.45),
    "--p-glow": `${accent}59`,
  };
}
