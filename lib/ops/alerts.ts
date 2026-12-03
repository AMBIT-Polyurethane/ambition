import "server-only";
import { sendPush } from "@/lib/push";
import { serviceClient, serviceReady } from "@/lib/supabase/service";

// Material alerts (0134): the database writes one when the crew's logged sets or bags pass 50, 75, 90, 95, 99
// and 100% of the job's estimate. This sends the new ones to the owner's and office's phones, once each.

export type OpsAlert = { id: number; job_id: string | null; kind: string; level: number | null; title: string; body: string | null; created_at: string };

export async function pushOpsAlerts(companyId: string): Promise<number> {
  if (!serviceReady()) return 0;
  const db = serviceClient();
  const since = new Date(Date.now() - 3 * 86400000).toISOString();
  // Claim them first so two phones syncing at once don't both send.
  const { data: claimed, error } = await db
    .from("ops_alerts")
    .update({ sent_at: new Date().toISOString() })
    .eq("company_id", companyId)
    .is("sent_at", null)
    .gte("created_at", since)
    .select("id, job_id, kind, level, title, body, created_at");
  if (error || !claimed?.length) return 0;
  const { data: who } = await db
    .from("profiles")
    .select("id")
    .eq("role", "customer")
    .eq("company_id", companyId)
    .in("ops_role", ["owner", "office"]);
  const ids = ((who ?? []) as { id: string }[]).map((w) => w.id);
  if (!ids.length) return 0;
  let n = 0;
  for (const a of (claimed as OpsAlert[]).sort((x, y) => (x.level ?? 0) - (y.level ?? 0))) {
    n += await sendPush(ids, {
      title: a.title,
      body: a.body ?? "",
      url: a.job_id ? `/ops/jobs/${a.job_id}` : "/ops",
      tag: `ops-alert-${a.job_id ?? a.id}-${a.kind}`,
    }).catch(() => 0);
  }
  return n;
}
