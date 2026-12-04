// AMBIT-OPS private beta: a post idea a day for SFWW, and the December challenge (3 posts = $0.03 a lb off the
// first order in January). Nothing that gives too much away: no prices, no customer names. Client-safe.

export const POST_IDEAS: { title: string; how: string }[] = [
  { title: "A selfie with AMBIT-OPS behind you", how: "Stand in front of your screen with a takeoff open (the plans with the colored walls and roof lines). Smile, you're running a tighter ship." },
  { title: "Your leads board", how: "A screenshot of Leads (the board view). Blur or crop out customer names before you post." },
  { title: "Today's production", how: "The Production dashboard on the Schedule tab: where each rig is today and what your installers are putting out. Crop out job addresses." },
  { title: "A crew work order on a phone", how: "A photo of an installer's phone showing the work order with job photos (no customer name or address showing)." },
  { title: "Your rig lineup", how: "A shot of your rigs lined up, with the Rigs screen on a phone in front." },
  { title: "A bid going out", how: "Your phone with the Send lump sum bid button on screen (crop the price and the customer)." },
  { title: "The 3D takeoff", how: "The 3D envelope view from a takeoff report. It looks great and gives nothing away." },
  { title: "Job costing win", how: "The job costing screen on a job that came in under budget. Crop out the dollar amounts and show the green." },
];

export const POST_LINES: string[] = [
  "Been BETA testing AMBIT-OPS for a week now and already I feel more in control of my business than ever before. It's like having 10 personal assistants working around the clock. Never been happier about my decision to be a loyal AMBIT customer!",
  "AMBIT-OPS just did a takeoff off my plans while I was on a job. Lead to takeoff to bid without touching a spreadsheet. Proud to be an AMBIT customer and part of the BETA!",
  "Seeing every rig and every installer's production on one screen has changed how I run my mornings. Thanks AMBIT for letting us BETA test AMBIT-OPS!",
  "My crew's work orders, photos and material used all land in one place now. AMBIT-OPS is the real deal. Glad to be an AMBIT customer.",
  "Bids go out faster and my numbers are tighter since we started BETA testing AMBIT-OPS. If you're not an AMBIT customer yet, you're missing out.",
];

/** Day of the year (Central time), so everyone sees the same idea on the same day. */
export function dayNumber(d = new Date()): number {
  const s = d.toLocaleDateString("en-CA", { timeZone: "America/Chicago" });
  const [y, m, day] = s.split("-").map(Number);
  return Math.floor((Date.UTC(y, m - 1, day) - Date.UTC(y, 0, 0)) / 86400000);
}
export const ideaFor = (n: number) => POST_IDEAS[n % POST_IDEAS.length];
export const lineFor = (n: number) => POST_LINES[n % POST_LINES.length];

/** The December challenge. */
export const CHALLENGE = { month: "2026-12", posts: 3, reward: "$0.03 a lb off your first order in January" } as const;
export type BetaPost = { url: string; at: string; by: string | null };
export const postsThisMonth = (posts: BetaPost[], month: string = CHALLENGE.month) => posts.filter((p) => p.at.slice(0, 7) === month);
