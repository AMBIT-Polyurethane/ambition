import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DEFAULT_LIST, parseList, type SiteCheck, type TaskGroup } from "@/lib/warehouse-daily";

/** The daily list (an admin's version from app_settings, or the starting one). */
export async function dailyListText(db: SupabaseClient): Promise<string> {
  const { data } = await db.from("app_settings").select("value").eq("key", "warehouse_daily").maybeSingle<{ value: { text?: string } | null }>();
  const t = data?.value?.text?.trim();
  return t || DEFAULT_LIST;
}
export async function dailyList(db: SupabaseClient): Promise<TaskGroup[]> {
  return parseList(await dailyListText(db));
}

/** A location's walk-throughs between two days (newest first). */
export async function siteChecks(db: SupabaseClient, branch: string | null, from: string, to: string): Promise<SiteCheck[]> {
  let q = db.from("site_checks").select("*").gte("day", from).lte("day", to).order("day", { ascending: false }).limit(200);
  if (branch) q = q.eq("branch_id", branch);
  const { data, error } = await q;
  if (error) return [];
  return (data ?? []) as SiteCheck[];
}

/** Short-lived links to the photos (private files). */
export async function photoUrls(db: SupabaseClient, checks: SiteCheck[]): Promise<Record<string, string>> {
  const paths = [...new Set(checks.flatMap((c) => Object.values(c.photos ?? {}).map((p) => p?.path).filter((p): p is string => !!p)))];
  if (!paths.length) return {};
  const { data } = await db.storage.from("inventory-files").createSignedUrls(paths, 3600);
  const out: Record<string, string> = {};
  for (const r of data ?? []) if (r.path && r.signedUrl) out[r.path] = r.signedUrl;
  return out;
}

/** Can this person do this location's walk-through? (Same rule as the database's can_site_check.) */
export const canWalk = (p: { role: string; job_role?: string | null; branch_id?: string | null; manages_branch?: string | null; perms?: string[] | null; status: string }, branch: string) =>
  p.status === "active" &&
  (p.role === "admin" || p.manages_branch === branch || (p.role === "employee" && (p.job_role === "warehouse" ? p.branch_id === branch : (p.perms ?? []).includes("inventory"))));
