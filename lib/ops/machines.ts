// Machines on a rig (0134): spray foam proportioners and insulation blowing machines, by brand, for the
// rig setup dropdowns. Anything not listed is typed in ("Not on the list"). Lists are from the makers'
// brochures and distributor pages (Graco Reactor brochure 300615 and Reactor 3 page, PMC via IDI and
// InTech, Knauf JetSpray approved machine list, CertainTeed Machine Works); older models stay because rigs
// keep running them. Client-safe.

import { LIBRARY } from "./equipment-library";

export type MachineKind = "proportioner" | "blower" | "other";
export type Machine = { kind: MachineKind; brand: string; model: string; custom?: boolean };

const BASE_PROPORTIONERS: { brand: string; models: string[] }[] = [
  {
    brand: "Graco",
    models: [
      "Reactor 3 E-20", "Reactor 3 E-30", "Reactor 3 E-XP1", "Reactor 3 E-XP2", "Reactor 3 H-30", "Reactor 3 H-50", "Reactor 3 H-XP2", "Reactor 3 H-XP3",
      "Reactor 2 E-30", "Reactor 2 E-30i", "Reactor 2 E-XP2", "Reactor 2 E-XP2i", "Reactor 2 H-30", "Reactor 2 H-40", "Reactor 2 H-50", "Reactor 2 H-XP2", "Reactor 2 H-XP3",
      "Reactor E-8p", "Reactor E-10", "Reactor E-10hp", "Reactor E-20", "Reactor E-XP1", "Reactor A-25", "Reactor A-XP1",
    ],
  },
  { brand: "PMC", models: ["PH-2", "PHX-2", "PH-25", "PHX-25", "PH-40", "PHX-40", "PH-55", "PHX-55", "PK-25", "PKX-25", "Premier", "Premier Mach 2", "Premier X", "Classic Series (air)"] },
  { brand: "Akurate Dynamics", models: [] },
  { brand: "Binks", models: [] },
  { brand: "Gusmer (Graco)", models: ["H-20/35", "GH-2"] },
  { brand: "Glas-Craft (Graco)", models: [] },
];

const BASE_BLOWERS: { brand: string; models: string[] }[] = [
  { brand: "CertainTeed Machine Works", models: ["Insulmatic 5", "Volu-Matic V", "Volu-Matic SE", "Volu-Matic III", "Volu-Matic 500", "Volu-Matic 300", "Volu-Matic 200", "Attic Matic", "Multi-Matic Wall Spray System"] },
  { brand: "Cool Machines", models: ["CM3500", "CM4500"] },
  { brand: "Krendl", models: ["5200", "KS260", "2300"] },
  { brand: "Meyer (Wm. W. Meyer & Sons)", models: ["Series 1300", "Series 1400", "Series 3000"] },
  { brand: "Intec", models: ["Model 5150", "Model 5650", "Force/2", "Cyclone"] },
  { brand: "Star Machine", models: ["Fiberstar III", "Super Star III", "Super Star Supreme III", "Vol-U III"] },
  { brand: "Capitol Machine", models: ["Model 70", "Model 80", "Model 100", "Model 125"] },
  { brand: "Stanco", models: ["1400", "1800"] },
  { brand: "Dahl", models: ["Monsoon 1000"] },
  { brand: "Heat Seal", models: ["5000 Series"] },
];

// AMBIT's equipment library (Insulation Equipment Master, Dec 2026) adds every other brand and model it knows,
// under the names above where the brand is the same.
const BRAND_ALIAS: Record<string, string> = {
  gusmer: "Gusmer (Graco)", glascraft: "Glas-Craft (Graco)", "binks / carlisle": "Binks", meyer: "Meyer (Wm. W. Meyer & Sons)",
  "dahl manufacturing": "Dahl", "heat seal equipment": "Heat Seal", "stanco machine": "Stanco",
};
const norm = (x: string) => x.toLowerCase().replace(/\b(model|series|force|reactor 1|reactor portable)\b/g, "").replace(/[^a-z0-9]+/g, "");
function withLibrary(base: { brand: string; models: string[] }[], kind: "proportioner" | "blower") {
  const out = base.map((b) => ({ brand: b.brand, models: [...b.models] }));
  const byBrand = new Map(out.map((b) => [b.brand.toLowerCase(), b]));
  for (const e of LIBRARY.filter((x) => x.kind === kind)) {
    let brand = BRAND_ALIAS[e.make.toLowerCase()] ?? e.make;
    let model = e.model ?? "";
    if (e.make === "Graco" && e.series === "Gusmer") brand = "Gusmer (Graco)";
    else if (e.make === "Graco" && e.series) model = `${e.series.replace(/^Reactor 1\b/, "Reactor").replace(/^Reactor Portable\b/, "Reactor").replace(/ (Hydraulic|Integrated)$/, "")} ${model}`.trim();
    let b = byBrand.get(brand.toLowerCase());
    if (!b) {
      b = { brand, models: [] };
      out.push(b);
      byBrand.set(brand.toLowerCase(), b);
    }
    if (model && !b.models.some((m) => norm(m) === norm(model))) b.models.push(model);
  }
  return out;
}
export const PROPORTIONERS = withLibrary(BASE_PROPORTIONERS, "proportioner");
export const BLOWERS = withLibrary(BASE_BLOWERS, "blower");

export const RIG_TYPES = [
  { key: "foam", label: "Foam rig" },
  { key: "fiber", label: "Fiberglass / cellulose / batt rig" },
  { key: "other", label: "Other" },
] as const;
export type RigType = (typeof RIG_TYPES)[number]["key"];

export const RIG_BODIES = [
  { key: "box_truck", label: "Box truck" },
  { key: "truck_trailer", label: "Truck & trailer" },
  { key: "van", label: "Van" },
  { key: "other", label: "Other" },
] as const;
export type RigBody = (typeof RIG_BODIES)[number]["key"];

export const machineLabel = (m: Machine) => `${m.brand} ${m.model}`.trim();

/** Machines as saved: known kinds, trimmed names, at most 6. */
export function cleanMachines(v: unknown): Machine[] {
  if (!Array.isArray(v)) return [];
  return v
    .map((x) => {
      const o = (x ?? {}) as Record<string, unknown>;
      const kind = (["proportioner", "blower", "other"] as const).includes(o.kind as MachineKind) ? (o.kind as MachineKind) : "other";
      return { kind, brand: String(o.brand ?? "").trim().slice(0, 40), model: String(o.model ?? "").trim().slice(0, 60), custom: o.custom === true };
    })
    .filter((m) => m.brand || m.model)
    .slice(0, 6);
}
