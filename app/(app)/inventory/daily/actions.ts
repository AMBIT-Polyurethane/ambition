"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getSession } from "@/lib/session";
import { PHOTO_SLOTS } from "@/lib/warehouse-daily";

// The daily walk-through (0150): 5 photos and the housekeeping list, every weekday, per location.

const BRANCH = /^[a-z]{2,8}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export type WalkInput = {
  branch: string;
  day: string;
  photos: Record<string, { path: string; at?: string }>;
  tasks: Record<string, boolean>;
  note: string;
  submit: boolean;
};

/** Saves as it goes (a photo or a tick); "Send it in" sends it with submit. */
export async function saveWalk(input: WalkInput): Promise<{ ok: true } | { ok: false; error: string }> {
  const s = await getSession();
  if (!s?.profile) return { ok: false, error: "Sign in again." };
  if (!BRANCH.test(input.branch) || !DAY.test(input.day)) return { ok: false, error: "Reload the page and try again." };
  const keys = new Set(PHOTO_SLOTS.map((p) => p.key));
  const photos = Object.fromEntries(
    Object.entries(input.photos ?? {})
      .filter(([k, v]) => keys.has(k) && typeof v?.path === "string")
      .map(([k, v]) => [k, { path: v.path, at: v.at ?? new Date().toISOString() }]),
  );
  if (input.submit && Object.keys(photos).length < PHOTO_SLOTS.length) return { ok: false, error: `Take all ${PHOTO_SLOTS.length} photos first.` };
  const tasks = Object.fromEntries(Object.entries(input.tasks ?? {}).filter(([k, v]) => /^[a-z0-9-]{1,60}$/.test(k) && v === true).map(([k]) => [k, true]));
  const { error } = await s.supabase.rpc("site_check_save", {
    p_branch: input.branch,
    p_day: input.day,
    p_photos: photos,
    p_tasks: tasks,
    p_note: String(input.note ?? "").slice(0, 1000),
    p_submit: Boolean(input.submit),
  });
  if (error) return { ok: false, error: /site_check_save|function|schema cache/i.test(error.message) ? "The daily walk-through needs the 0150 database update. Ask Jeremiah to run it." : error.message };
  if (input.submit) {
    revalidatePath("/");
    revalidatePath("/inventory/daily");
  }
  return { ok: true };
}

/** Admins: change the daily housekeeping list ("## Group" lines start a group, every other line is a task). */
export async function saveDailyList(form: FormData) {
  const s = await getSession();
  if (!s?.profile || s.profile.role !== "admin") return;
  const text = String(form.get("text") ?? "").replace(/\r/g, "").slice(0, 8000).trim();
  const back = String(form.get("back") ?? "/inventory/daily");
  const { error } = await s.supabase.from("app_settings").upsert({ key: "warehouse_daily", value: { text }, updated_at: new Date().toISOString() });
  revalidatePath("/inventory/daily");
  revalidatePath("/");
  const to = back.startsWith("/inventory/daily") ? back : "/inventory/daily";
  redirect(`${to}${to.includes("?") ? "&" : "?"}${error ? `err=${encodeURIComponent(error.message)}` : `msg=${encodeURIComponent(text ? "Daily list saved." : "Back to the starting list.")}`}`);
}
