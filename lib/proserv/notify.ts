import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { sendEmail, wrapEmail } from "@/lib/email";
import { sendPush } from "@/lib/push";
import { siteUrl } from "@/lib/env";

// Pro Serv: telling the contractor when a designer asks a question, writes, or the reports are ready. Only AMBIT
// tells them (by phone notification and email); the design partner never emails AMBIT's customers.

export type ProNote = "question" | "message" | "reports" | "status";

const h = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

export async function notifyProject(
  db: SupabaseClient,
  p: { id: string; company_id: string; created_by: string | null; plan_name: string | null; address: string | null },
  kind: ProNote,
  detail?: string,
) {
  // Who ordered it, plus the owner and office manager.
  const { data: people } = await db
    .from("profiles")
    .select("id, email, full_name, ops_role")
    .eq("company_id", p.company_id)
    .eq("role", "customer")
    .eq("status", "active");
  const to = ((people ?? []) as { id: string; email: string | null; full_name: string | null; ops_role: string | null }[]).filter(
    (x) => x.id === p.created_by || x.ops_role === "owner" || x.ops_role === "office",
  );
  if (!to.length) return;
  const name = p.plan_name || p.address || "your project";
  const url = `/ops/pro-serv/${p.id}`;
  const title =
    kind === "question" ? `Pro Serv: a question about ${name}` : kind === "reports" ? `Pro Serv: reports ready for ${name}` : kind === "message" ? `Pro Serv: a note about ${name}` : `Pro Serv: ${name} ${detail ?? "updated"}`;
  const body =
    kind === "question"
      ? "The designer needs an answer before they can keep going."
      : kind === "reports"
        ? "Your reports are ready to download."
        : kind === "message"
          ? detail?.slice(0, 200) || "The designer wrote to you."
          : `Status: ${detail ?? "updated"}.`;
  await sendPush(to.map((x) => x.id), { title, body, url, tag: `proserv-${p.id}` }).catch(() => 0);
  if (kind === "status") return; // status moves are on the phone only; questions, notes and reports also email
  const emails = to.map((x) => x.email).filter((e): e is string => !!e);
  if (!emails.length) return;
  const link = `${siteUrl()}${url}`;
  const inner = `<div style="font-size:12px;font-weight:800;letter-spacing:2px;color:#E33527;">PRO SERV</div>
<h2 style="margin:6px 0 10px;font-size:20px;">${h(title.replace(/^Pro Serv: /, ""))}</h2>
<p style="font-size:15px;line-height:1.5;margin:0 0 16px;">${h(body)}</p>
<a href="${h(link)}" style="display:inline-block;background:#E33527;color:#fff;text-decoration:none;font-weight:700;padding:12px 18px;border-radius:8px;">Open the project</a>`;
  await sendEmail({ to: emails, subject: title, html: wrapEmail("Pro Serv", inner), text: `${title}\n\n${body}\n\n${link}` }).catch(() => null);
}
