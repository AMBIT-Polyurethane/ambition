"use server";

import { revalidatePath } from "next/cache";
import { getSession } from "@/lib/session";
import { recordHealth, runHealthChecks } from "@/lib/health";

/** Admins: run every check now (after fixing a key, to see it's working). */
export async function checkNow(): Promise<{ ok: true; down: number } | { ok: false; error: string }> {
  const s = await getSession();
  if (s?.profile?.role !== "admin") return { ok: false, error: "Only admins can do that." };
  const checks = await runHealthChecks();
  const saved = await recordHealth(checks);
  if (!saved) return { ok: false, error: "The server key (SUPABASE_SECRET_KEY) isn't set, so the results can't be saved." };
  revalidatePath("/admin/status");
  revalidatePath("/");
  return { ok: true, down: checks.filter((c) => c.state === "down").length };
}
