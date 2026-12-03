"use server";

import { revalidatePath } from "next/cache";
import { boardMe } from "@/lib/ops/board-server";
import { BOARD_IMAGES, BOARD_KINDS, cleanKpi, type BoardKpi } from "@/lib/ops/board";
import { sendPush } from "@/lib/push";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

// The beta community board (0134). Row-level security decides who can read and write; these check the input.

type Res = { ok: true } | { ok: false; error: string };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const needs = (m: string) => (/ops_board|relation|column|kpi/i.test(m) ? "The community board needs database update 0134 first." : m);

/** AMBIT's admins hear about new posts from beta contractors; an author hears about comments on their post. */
async function tell(ids: string[], title: string, body: string, url: string) {
  if (!ids.length) return;
  await sendPush(ids, { title, body: body.replace(/\s+/g, " ").slice(0, 200), url, tag: "ops-board" }).catch(() => 0);
}
async function admins(): Promise<string[]> {
  if (!serviceReady()) return [];
  const { data } = await serviceClient().from("profiles").select("id").eq("role", "admin").eq("status", "active");
  return ((data ?? []) as { id: string }[]).map((a) => a.id);
}

export async function addBoardPost(input: { kind: string; body: string; images: string[]; kpi: BoardKpi | null }): Promise<Res> {
  const me = await boardMe();
  const kind = BOARD_KINDS.some((k) => k.key === input.kind) ? input.kind : "general";
  const body = String(input.body ?? "").trim().slice(0, 4000);
  const kpi = kind === "kpi" ? cleanKpi(input.kpi) : null;
  if (kind === "kpi" && !kpi) return { ok: false, error: "Type the KPI's name and its number (or pick one of yours)." };
  const images = (Array.isArray(input.images) ? input.images : [])
    .map(String)
    .filter((p) => p.startsWith(`${me.profile.id}/`) && /^[\w-]+\/[\w.-]+\.(jpe?g|png|webp)$/i.test(p))
    .slice(0, BOARD_IMAGES);
  if (!body && !images.length && !kpi) return { ok: false, error: "Write something (or add a picture)." };
  const { error } = await me.supabase.from("ops_board_posts").insert({
    company_id: me.companyId,
    author_id: me.profile.id,
    author_name: me.name,
    author_org: me.org,
    kind,
    body: body || (kpi ? `${kpi.label}: ${kpi.value}` : "(picture)"),
    images,
    kpi,
  });
  if (error) return { ok: false, error: needs(error.message) };
  if (!me.staff) await tell((await admins()).filter((id) => id !== me.profile.id), `Beta board · ${me.org}`, `${me.name}: ${body || (kpi ? `${kpi.label} ${kpi.value}` : "shared a picture")}`, "/ops/board");
  revalidatePath("/ops/board");
  return { ok: true };
}

export async function addBoardComment(f: FormData) {
  const me = await boardMe();
  const post = String(f.get("post") ?? "");
  const body = String(f.get("body") ?? "").trim().slice(0, 2000);
  if (!UUID.test(post) || !body) return;
  const { data: p } = await me.supabase.from("ops_board_posts").select("author_id, author_name").eq("id", post).maybeSingle<{ author_id: string | null; author_name: string }>();
  if (!p) return;
  const { error } = await me.supabase.from("ops_board_comments").insert({ post_id: post, company_id: me.companyId, author_id: me.profile.id, author_name: me.name, author_org: me.org, body });
  if (error) throw new Error(needs(error.message));
  if (p.author_id && p.author_id !== me.profile.id) await tell([p.author_id], `${me.name} (${me.org}) commented`, body, "/ops/board");
  revalidatePath("/ops/board");
}

export async function toggleBoardLike(f: FormData) {
  const me = await boardMe();
  const post = String(f.get("post") ?? "");
  if (!UUID.test(post)) return;
  const { data: had } = await me.supabase.from("ops_board_likes").select("post_id").eq("post_id", post).eq("user_id", me.profile.id).maybeSingle();
  if (had) await me.supabase.from("ops_board_likes").delete().eq("post_id", post).eq("user_id", me.profile.id);
  else await me.supabase.from("ops_board_likes").insert({ post_id: post, user_id: me.profile.id });
  revalidatePath("/ops/board");
}

/** Takes down a post or comment: its author, or anyone at AMBIT. */
export async function removeBoardItem(f: FormData) {
  const me = await boardMe();
  const id = String(f.get("id") ?? "");
  const table = f.get("what") === "comment" ? "ops_board_comments" : "ops_board_posts";
  if (!UUID.test(id)) return;
  let q = me.supabase.from(table).update({ deleted: true }).eq("id", id);
  if (!me.staff) q = q.eq("author_id", me.profile.id);
  await q;
  revalidatePath("/ops/board");
}

/** AMBIT pins a post to the top (or unpins it). */
export async function pinBoardPost(f: FormData) {
  const me = await boardMe();
  const id = String(f.get("id") ?? "");
  if (!me.staff || !UUID.test(id)) return;
  await me.supabase.from("ops_board_posts").update({ pinned: f.get("pin") === "1" }).eq("id", id);
  revalidatePath("/ops/board");
}

/** The signed-in person's KPI quick picks (their own workspace's numbers), for a KPI post. */
export async function myBoardKpis(): Promise<BoardKpi[]> {
  const me = await boardMe();
  if (me.staff) return [];
  const { data } = await me.supabase.rpc("ops_kpis");
  const k = data as import("@/lib/ops/kpis").Kpis | null;
  if (!k) return [];
  const out: BoardKpi[] = [];
  const fmt = (n: number, d = 0) => n.toLocaleString("en-US", { maximumFractionDigits: d });
  for (const y of k.yield?.kinds ?? []) {
    if (!y.actual || !y.sets) continue;
    const name = y.kind === "foam_oc" ? "Open cell yield" : y.kind === "foam_cc" ? "Closed cell yield" : y.kind === "foam_roof" ? "Roofing foam yield" : null;
    if (name) out.push({ label: name, value: `${fmt(y.actual)} bd ft/set`, note: `${fmt(y.sets, 1)} sets logged${y.target ? `, bidding at ${fmt(y.target)}` : ""}` });
  }
  const won = k.pipeline?.won90 ?? 0;
  const lost = k.pipeline?.lost90 ?? 0;
  if (won + lost > 0) out.push({ label: "Close rate (90 days)", value: `${Math.round((won / (won + lost)) * 100)}%`, note: `${won} won, ${lost} lost` });
  if (k.sold?.jobs) out.push({ label: "Jobs sold this month", value: fmt(k.sold.jobs), note: null });
  if (k.backlog?.jobs) out.push({ label: "Backlog", value: `${fmt(k.backlog.jobs)} jobs`, note: k.backlog.weekly ? `about ${fmt(k.backlog.value / Math.max(1, k.backlog.weekly), 1)} weeks of work` : null });
  return out.slice(0, 8);
}
