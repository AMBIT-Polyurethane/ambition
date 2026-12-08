// The daily walk-through (0150): every weekday, each location's warehouse manager takes 5 photos and works through
// the housekeeping list, then sends it in. Admins see every location's day in Inventory › Daily walk-through.
// The list can be changed by an admin there (stored in app_settings "warehouse_daily").

export type PhotoSlot = { key: string; label: string; hint: string };
export const PHOTO_SLOTS: PhotoSlot[] = [
  { key: "front_office", label: "Front office", hint: "From the door: counter, desk and floor" },
  { key: "bathroom", label: "Bathroom", hint: "Sink, toilet and floor" },
  { key: "showroom", label: "Show room", hint: "The displays and shelves customers see" },
  { key: "warehouse_1", label: "Warehouse 1", hint: "Drum rows: straight, labels out" },
  { key: "warehouse_2", label: "Warehouse 2", hint: "Fiberglass and the dock" },
];

export type TaskGroup = { group: string; items: { key: string; text: string }[] };

/** The list as text: "## Group" lines start a group, every other line is a task. */
export const DEFAULT_LIST = `## Start of the day
Walk the building: doors and dock doors open, lights on, no leaks, no damage, nothing out of place since closing
Check today's pickups, deliveries and incoming trucks on A.I. and stage today's orders
Do today's spot check in A.I.

## Stock and displays
Wipe the dust off drums, batt bales, blow-in bags, buckets and all inventory
Drums in clean, straight rows: labels facing out, A-side and B-side together, same lot together, oldest lot in front
Fiberglass in clean, straight stacks by product and R-value: labels facing out, nothing leaning, torn or crushed
All stock organized in clean, clear display patterns: like items together, fronts faced, nothing in the walkways
Put away everything received or returned today: nothing left on the dock overnight
Set aside anything damaged, leaking or expired, label it, and report it in A.I.

## Cleaning
Sweep the warehouse, the dock, the show room and the front office
Wipe down the counters, shelves and the show room displays
Clean the bathroom: sink, toilet, mirror and floor; restock soap, paper and towels
Empty the trash, take out biodegradable waste, and break down cardboard and empty pallets
Clean up any spill right away (foam, coatings, oil) the way the SDS says

## Safety
Aisles, exits, fire extinguishers and the eyewash station clear and easy to reach
Forklift checked before use; parked with forks down and the key out when it isn't in use

## Customers picking up
Greet every contractor and walk them through the store room or show room
Ask if they need plastic, trash bags, gun parts, Tyvek suits, tape or anything else before they load
Check the order with them before loading and get the packing slip signed

## End of the day
Everything put away, the floor swept, and the trash out
Doors, dock doors and gates locked; lights, heaters and fans off`;

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 48);

export function parseList(text: string): TaskGroup[] {
  const out: TaskGroup[] = [];
  const used = new Set<string>();
  for (const raw of text.split("\n")) {
    const line = raw.trim().replace(/^[-*•]\s*/, "");
    if (!line) continue;
    if (line.startsWith("#")) {
      out.push({ group: line.replace(/^#+\s*/, "").slice(0, 80) || "Tasks", items: [] });
      continue;
    }
    if (!out.length) out.push({ group: "Tasks", items: [] });
    let key = slug(line) || `task-${used.size + 1}`;
    while (used.has(key)) key = `${key}-2`;
    used.add(key);
    out[out.length - 1].items.push({ key, text: line.slice(0, 300) });
  }
  return out.filter((g) => g.items.length);
}

export const taskCount = (groups: TaskGroup[]) => groups.reduce((t, g) => t + g.items.length, 0);

export type SiteCheck = {
  id: number; branch_id: string; day: string; status: "open" | "done";
  photos: Record<string, { path: string; at?: string; by?: string }>; tasks: Record<string, boolean>;
  note: string | null; updated_at: string; updated_by_name: string | null; submitted_at: string | null; submitted_by_name: string | null;
};

/** Weekdays (Mon–Fri) from `from` to `to`, newest first. */
export function weekdays(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${to}T12:00:00Z`);
  const stop = new Date(`${from}T12:00:00Z`).getTime();
  while (d.getTime() >= stop) {
    const dow = d.getUTCDay();
    if (dow >= 1 && dow <= 5) out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() - 1);
  }
  return out;
}
