// AMBIT-OPS equipment and maintenance (0138): what each kind of equipment usually needs, and what's due.
// Client-safe.

export type EquipKind = "rig" | "proportioner" | "spray_gun" | "pump" | "blower" | "removal_vac" | "generator" | "compressor" | "forklift" | "lift" | "trailer" | "truck" | "sprayer" | "tester" | "other";

export const EQUIP_KINDS: { key: EquipKind; label: string }[] = [
  { key: "rig", label: "Rig" },
  { key: "proportioner", label: "Proportioner" },
  { key: "spray_gun", label: "Spray foam gun" },
  { key: "pump", label: "Transfer pump, mixer or drum heater" },
  { key: "generator", label: "Generator" },
  { key: "compressor", label: "Air compressor or dryer" },
  { key: "removal_vac", label: "Removal vac" },
  { key: "blower", label: "Blowing machine" },
  { key: "sprayer", label: "Coatings sprayer" },
  { key: "truck", label: "Truck or van" },
  { key: "trailer", label: "Trailer" },
  { key: "lift", label: "Scissor or boom lift" },
  { key: "forklift", label: "Forklift or telehandler" },
  { key: "tester", label: "Testing equipment" },
  { key: "other", label: "Other" },
];
/** Short labels for chips and filters. */
export const KIND_SHORT: Record<EquipKind, string> = {
  rig: "Rigs", proportioner: "Proportioners", spray_gun: "Guns", pump: "Pumps & heaters", generator: "Generators", compressor: "Compressors",
  removal_vac: "Removal vacs", blower: "Blowers", sprayer: "Coating sprayers", truck: "Trucks", trailer: "Trailers", lift: "Lifts",
  forklift: "Forklifts", tester: "Testing", other: "Other",
};
export const kindLabel = (k: string) => EQUIP_KINDS.find((x) => x.key === k)?.label ?? "Equipment";

type Preset = { name: string; every_days?: number; every_hours?: number; every_miles?: number };
/** The usual maintenance for each kind (a starting point: change any of it). */
export const MAINT_PRESETS: Record<EquipKind, Preset[]> = {
  rig: [
    { name: "Truck oil change", every_miles: 5000, every_days: 180 },
    { name: "Tire rotation and inspection", every_miles: 7500 },
    { name: "Proportioner pump seals", every_days: 365 },
    { name: "Top off pump lube (TSL)", every_days: 7 },
    { name: "Clean the Y-strainers", every_days: 30 },
    { name: "Check heated hose and FTS", every_days: 90 },
    { name: "Rig generator oil change", every_hours: 100 },
    { name: "Drain the air compressor tank", every_days: 7 },
  ],
  spray_gun: [
    { name: "Grease the gun and check side seals", every_days: 7 },
    { name: "Full rebuild (O-rings, side seals, check valves)", every_days: 90 },
  ],
  pump: [
    { name: "Transfer pump seals and packings", every_days: 180 },
    { name: "Check the drum desiccant dryers", every_days: 30 },
  ],
  lift: [
    { name: "Frequent inspection (ANSI A92)", every_days: 90, every_hours: 150 },
    { name: "Annual inspection (ANSI A92)", every_days: 365 },
  ],
  tester: [{ name: "Calibration", every_days: 730 }],
  proportioner: [
    { name: "Pump seals", every_days: 365 },
    { name: "Top off pump lube (TSL)", every_days: 7 },
    { name: "Clean the Y-strainers", every_days: 30 },
    { name: "Check heated hose and FTS", every_days: 90 },
  ],
  blower: [
    { name: "Airlock seals", every_hours: 500 },
    { name: "Engine oil change", every_hours: 100 },
    { name: "Check belts and chains", every_days: 30 },
  ],
  removal_vac: [
    { name: "Engine oil change", every_hours: 250 },
    { name: "Clean or replace filters", every_hours: 25 },
    { name: "Inspect hoses and belts", every_days: 30 },
  ],
  generator: [
    { name: "Oil change", every_hours: 100 },
    { name: "Air filter", every_hours: 200 },
    { name: "Spark plugs", every_hours: 300 },
  ],
  compressor: [
    { name: "Drain the tank", every_days: 7 },
    { name: "Oil change", every_hours: 500 },
    { name: "Air filter", every_hours: 500 },
    { name: "Air dryer desiccant or filters", every_days: 90 },
  ],
  forklift: [
    { name: "Oil change", every_hours: 250 },
    { name: "Hydraulic fluid", every_hours: 1000 },
    { name: "Annual inspection", every_days: 365 },
  ],
  trailer: [
    { name: "Bearings and brakes", every_days: 365 },
    { name: "Tires and lights", every_days: 90 },
  ],
  truck: [
    { name: "Oil change", every_miles: 5000, every_days: 180 },
    { name: "Tire rotation", every_miles: 7500 },
  ],
  sprayer: [
    { name: "Packings and filters", every_hours: 200 },
    { name: "Flush and clean", every_days: 30 },
  ],
  other: [],
};

export type Equipment = {
  id: string;
  kind: EquipKind;
  name: string;
  rig_id: string | null;
  on_rig_id: string | null;
  make: string | null;
  model: string | null;
  serial: string | null;
  year: number | null;
  hours: number | null;
  miles: number | null;
  status: "active" | "down" | "retired";
  notes: string | null;
};
export type MaintTask = { id: string; equipment_id: string; name: string; every_days: number | null; every_hours: number | null; every_miles: number | null; last_on: string | null; last_hours: number | null; last_miles: number | null; notes: string | null; active: boolean };
export type MaintLog = { id: string; equipment_id: string; task_id: string | null; what: string; done_on: string; hours: number | null; miles: number | null; cost: number | null; notes: string | null; by_name: string | null };

export type Due = { state: "overdue" | "soon" | "ok" | "never"; text: string };

const DAY = 86400000;
/** When a task is next due, by date, hours or miles (whichever comes first). */
export function dueOf(t: MaintTask, e: Pick<Equipment, "hours" | "miles">, today = new Date()): Due {
  if (!t.last_on && t.last_hours === null && t.last_miles === null) return { state: "never", text: "Not logged yet" };
  const parts: { left: number; of: number; text: string }[] = [];
  if (t.every_days && t.last_on) {
    const next = new Date(`${t.last_on}T12:00:00`).getTime() + t.every_days * DAY;
    const left = Math.round((next - today.getTime()) / DAY);
    parts.push({ left, of: t.every_days, text: left < 0 ? `${-left} day${left === -1 ? "" : "s"} overdue` : left === 0 ? "Due today" : `Due in ${left} day${left === 1 ? "" : "s"}` });
  }
  if (t.every_hours && e.hours !== null && t.last_hours !== null) {
    const left = Math.round(t.last_hours + t.every_hours - e.hours);
    parts.push({ left, of: t.every_hours, text: left < 0 ? `${-left} hours overdue` : `Due in ${left} hours` });
  }
  if (t.every_miles && e.miles !== null && t.last_miles !== null) {
    const left = Math.round(t.last_miles + t.every_miles - e.miles);
    parts.push({ left, of: t.every_miles, text: left < 0 ? `${(-left).toLocaleString("en-US")} miles overdue` : `Due in ${left.toLocaleString("en-US")} miles` });
  }
  if (!parts.length) return { state: "ok", text: t.last_on ? `Last done ${t.last_on}` : "Logged" };
  const worst = parts.sort((a, b) => a.left / a.of - b.left / b.of)[0];
  return { state: worst.left < 0 ? "overdue" : worst.left / worst.of <= 0.1 ? "soon" : "ok", text: worst.text };
}

export const everyText = (t: Pick<MaintTask, "every_days" | "every_hours" | "every_miles">) =>
  [t.every_miles ? `${t.every_miles.toLocaleString("en-US")} mi` : null, t.every_hours ? `${t.every_hours} hrs` : null, t.every_days ? (t.every_days % 365 === 0 ? `${t.every_days / 365} yr` : t.every_days % 30 === 0 ? `${t.every_days / 30} mo` : `${t.every_days} days`) : null]
    .filter(Boolean)
    .join(" or ") || "When needed";
