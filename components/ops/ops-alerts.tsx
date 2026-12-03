import Link from "next/link";
import { Gauge } from "lucide-react";
import type { OpsAlert } from "@/lib/ops/alerts";
import { Submit } from "@/components/forms";
import { seeOpsAlerts } from "@/app/(app)/ops/alerts/actions";

const ago = (iso: string) => {
  const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (m < 60) return `${Math.max(1, m)} min ago`;
  const h = Math.round(m / 60);
  return h < 24 ? `${h} hr ago` : new Date(iso).toLocaleDateString("en-US", { month: "short", day: "numeric" });
};

/** Material alerts on the OPS home page: a job's crew has used 50%…100% of the estimated sets or bags. */
export function OpsAlerts({ alerts }: { alerts: OpsAlert[] }) {
  if (!alerts.length) return null;
  // The newest level per job and material is the one that matters.
  const seen = new Set<string>();
  const top = alerts.filter((a) => {
    const k = `${a.job_id}:${a.title.replace(/\d+%/, "")}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return (
    <section className="card col oh-alerts" style={{ gap: 8 }} aria-label="Material alerts">
      <div className="row between" style={{ gap: 8 }}>
        <b><Gauge size={17} style={{ verticalAlign: -3 }} /> Material used vs. the estimate</b>
        <form action={seeOpsAlerts}>
          <input type="hidden" name="ids" value={alerts.map((a) => a.id).join(",")} />
          <Submit className="btn sm dark" pendingText="…">Got it</Submit>
        </form>
      </div>
      {top.slice(0, 6).map((a) => (
        <Link key={a.id} href={a.job_id ? `/ops/jobs/${a.job_id}` : "/ops"} className={`oh-alert lvl-${(a.level ?? 0) >= 99 ? "hi" : (a.level ?? 0) >= 90 ? "mid" : "lo"}`}>
          <span className="oh-alert-pct">{a.level ?? 0}%</span>
          <span className="col tight grow" style={{ minWidth: 0 }}>
            <b className="ellipsis">{a.title}</b>
            {a.body ? <span className="tiny faint ellipsis">{a.body}</span> : null}
          </span>
          <span className="tiny faint" style={{ flex: "none" }}>{ago(a.created_at)}</span>
        </Link>
      ))}
      {top.length > 6 ? <span className="tiny faint">And {top.length - 6} more.</span> : null}
    </section>
  );
}
