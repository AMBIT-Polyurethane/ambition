import "server-only";
import { redirect } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { requireActive, isEmployee } from "@/lib/session";
import { loadWorkspace } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { cleanKpi, type BoardComment, type BoardPost } from "@/lib/ops/board";
import type { Profile } from "@/lib/types";

// Who's on the beta community board and as whom: AMBIT staff post as AMBIT; a beta contractor's owner or
// office person posts as their company. Everyone else goes back to AMBIT-OPS.

export type BoardMe = { supabase: SupabaseClient; profile: Profile; staff: boolean; companyId: string | null; org: string; name: string };

export async function boardMe(): Promise<BoardMe> {
  const { supabase, profile } = await requireActive();
  const name = (profile.full_name || profile.email.split("@")[0] || "Someone").slice(0, 60);
  if (isEmployee(profile)) return { supabase, profile, staff: true, companyId: null, org: "AMBIT", name };
  const ws = await loadWorkspace(supabase, profile);
  if (!ws || !opsCan.manage(ws.role)) redirect("/ops");
  const { data: co } = await supabase.from("companies").select("ops_beta").eq("id", ws.company.id).maybeSingle<{ ops_beta: boolean }>();
  if (!co?.ops_beta) redirect("/ops");
  return { supabase, profile, staff: false, companyId: ws.company.id, org: ws.brand.slice(0, 80), name };
}

/** The newest posts (pinned first), with their pictures, likes and comments. */
export async function loadBoard(me: BoardMe, kind: string | null): Promise<{ posts: BoardPost[]; needsUpdate: boolean }> {
  const { supabase } = me;
  let q = supabase
    .from("ops_board_posts")
    .select("id, company_id, author_id, author_name, author_org, kind, body, images, kpi, pinned, created_at, edited_at")
    .eq("deleted", false)
    .order("pinned", { ascending: false })
    .order("created_at", { ascending: false })
    .limit(60);
  if (kind) q = q.eq("kind", kind);
  const { data, error } = await q;
  if (error) return { posts: [], needsUpdate: /ops_board|kpi|relation|column/i.test(error.message) };
  const rows = (data ?? []) as (Omit<BoardPost, "urls" | "likes" | "liked" | "comments"> & { kpi: unknown })[];
  if (!rows.length) return { posts: [], needsUpdate: false };
  const ids = rows.map((r) => r.id);
  const paths = rows.flatMap((r) => r.images ?? []);
  const [{ data: likes }, { data: comments }, signed] = await Promise.all([
    supabase.from("ops_board_likes").select("post_id, user_id").in("post_id", ids),
    supabase.from("ops_board_comments").select("id, post_id, company_id, author_id, author_name, author_org, body, created_at").in("post_id", ids).eq("deleted", false).order("created_at"),
    paths.length ? supabase.storage.from("ops-board").createSignedUrls(paths, 3600) : Promise.resolve({ data: [] as { path: string | null; signedUrl: string }[] }),
  ]);
  const url = new Map(((signed.data ?? []) as { path: string | null; signedUrl: string }[]).filter((x) => x.path).map((x) => [x.path as string, x.signedUrl]));
  const likeRows = (likes ?? []) as { post_id: string; user_id: string }[];
  const byPost = new Map<string, BoardComment[]>();
  for (const c of (comments ?? []) as (BoardComment & { post_id: string; company_id: string | null })[]) {
    const list = byPost.get(c.post_id) ?? [];
    list.push({ id: c.id, author_id: c.author_id, author_name: c.author_name, author_org: c.author_org, body: c.body, created_at: c.created_at, staff: c.company_id === null });
    byPost.set(c.post_id, list);
  }
  return {
    needsUpdate: false,
    posts: rows.map((r) => ({
      ...r,
      images: r.images ?? [],
      urls: (r.images ?? []).map((p) => url.get(p) ?? "").filter(Boolean),
      kpi: cleanKpi(r.kpi),
      likes: likeRows.filter((l) => l.post_id === r.id).length,
      liked: likeRows.some((l) => l.post_id === r.id && l.user_id === me.profile.id),
      comments: byPost.get(r.id) ?? [],
    })),
  };
}
