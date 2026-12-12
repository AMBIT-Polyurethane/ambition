/**
 * A Quick-Bid that hasn't been saved yet is kept on this device (the browser's storage) as people work,
 * so leaving the page, a refresh or a closed tab never loses it. Saving clears it.
 */
export type QuickDraft = { q: unknown; job: { name: string; customer: string; address: string; due: string }; at: number; base?: string };

export const draftKey = (id?: string) => `qb-draft:${id ?? "new"}`;

export function readDraft(key: string): QuickDraft | null {
  try {
    const s = window.localStorage.getItem(key);
    if (!s) return null;
    const d = JSON.parse(s) as QuickDraft;
    if (!d || typeof d !== "object" || !d.q || !d.job || typeof d.at !== "number") return null;
    // A week is plenty: older ones are dropped.
    if (Date.now() - d.at > 7 * 24 * 3600 * 1000) { window.localStorage.removeItem(key); return null; }
    return d;
  } catch {
    return null;
  }
}

export function writeDraft(key: string, d: QuickDraft) {
  try { window.localStorage.setItem(key, JSON.stringify(d)); } catch { /* storage full or blocked: the page still works */ }
}

export function clearDraft(key: string) {
  try { window.localStorage.removeItem(key); } catch { /* nothing to do */ }
}

export const draftTime = (at: number) => {
  const d = new Date(at), today = new Date().toDateString() === d.toDateString();
  return today ? `today at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}` : d.toLocaleString("en-US", { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};
