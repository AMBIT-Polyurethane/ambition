import Link from "next/link";
import { redirect } from "next/navigation";
import { Archive, ChevronRight, Printer } from "lucide-react";
import { requireActive } from "@/lib/session";
import { can } from "@/lib/access";
import { dateShort, dateTime } from "@/lib/format";
import { inventoryBranches } from "@/lib/widgets";
import { Empty, TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { HubNav } from "@/components/inventory/hub-nav";
import { startReconcile, takeBackCount } from "@/app/(app)/inventory/count-actions";

export const metadata = { title: "Inventory counts" };

const STATUS: Record<string, { label: string; pill: string }> = {
  open: { label: "Counting", pill: "pill warn" },
  matched: { label: "Approved", pill: "pill ok" },
  submitted: { label: "Waiting for approval", pill: "pill warn" },
  approved: { label: "Approved", pill: "pill ok" },
  rejected: { label: "Not approved", pill: "pill grey" },
  archived: { label: "Archived", pill: "pill grey" },
};

/** Every spot check and reconciliation for a location: what's waiting for approval first. */
export default async function CountsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireActive();
  if (profile.role !== "admin" && !can(profile, "inventory")) redirect("/");
  const branches = await inventoryBranches(supabase, profile);
  const branch = branches.find((b) => b.id === sp.b) ?? branches[0];
  if (!branch) return <main className="shell"><TopBar title="Inventory counts" back="/inventory" /><Empty icon="boxes" title="No location has live inventory yet" /></main>;

  const { data } = await supabase
    .from("inventory_counts")
    .select("id, kind, day, status, started_at, started_by_name, submitted_at, submitted_by_name, lines:inventory_count_lines(sku, name, counted_qty, system_qty)")
    .eq("branch_id", branch.id)
    .neq("status", "open")
    .order("submitted_at", { ascending: false, nullsFirst: false })
    .limit(120);
  const [{ data: openRec }, { data: waitRec }, { data: once }] = await Promise.all([
    supabase.from("inventory_counts").select("id, started_at, started_by_name").eq("branch_id", branch.id).eq("kind", "reconcile").eq("status", "open").order("id", { ascending: false }).limit(1).maybeSingle(),
    // 0165: one waiting for approval: take it back to fix a number, never start over (that made duplicates).
    supabase.from("inventory_counts").select("id, submitted_at, submitted_by_name").eq("branch_id", branch.id).eq("kind", "reconcile").eq("status", "submitted").order("id", { ascending: false }).limit(1)
      .maybeSingle<{ id: number; submitted_at: string | null; submitted_by_name: string | null }>(),
    // 0159: one time per location, approving the full count archives the spot checks still waiting there.
    supabase.from("count_full_override").select("used_at").eq("branch_id", branch.id).maybeSingle<{ used_at: string | null }>(),
  ]);
  type Row = { id: number; kind: string; day: string | null; status: string; started_at: string; started_by_name: string | null; submitted_at: string | null; submitted_by_name: string | null; lines: { sku: string; name: string | null; counted_qty: number | null; system_qty: number | null }[] };
  const rows = ((data ?? []) as Row[]).sort((a, b) => (a.status === "submitted" ? 0 : 1) - (b.status === "submitted" ? 0 : 1));
  const spotsWaiting = rows.filter((r) => r.kind === "spot" && r.status === "submitted").length;
  const armed = !!once && !once.used_at && spotsWaiting > 0;

  return (
    <main className="shell">
      <TopBar
        title="Inventory counts"
        back={`/inventory?b=${branch.id}`}
        right={<Link href={`/inventory/variances?b=${branch.id}`} className="btn sm dark"><Printer size={16} /> Variance report</Link>}
      />
      <HubNav profile={profile} active="counts" branch={branch.id} />
      {branches.length > 1 ? (
        <div className="chips">
          {branches.map((b) => (
            <Link key={b.id} href={`/inventory/counts?b=${b.id}`} className={`chip${b.id === branch.id ? " on" : ""}`}>{b.name}</Link>
          ))}
        </div>
      ) : null}
      <section className="card col" style={{ gap: 8 }}>
        <b>Full inventory count</b>
        <span className="small muted">
          The app walks you through every item at {branch.name}, one at a time, in shelf order. You never see what A.I. has. If a count doesn&apos;t
          match, it asks for a recount right away. When you&apos;re done, an admin approves the differences and they go into stock.
        </span>
        {openRec ? (
          <Link href={`/inventory/counts/${openRec.id}/walk`} className="btn" style={{ alignSelf: "flex-start" }}>Carry on counting (started {dateShort(openRec.started_at)})</Link>
        ) : waitRec ? (
          <div className="col" style={{ gap: 8 }}>
            <span className="small">
              <b>Waiting for approval:</b> sent in{waitRec.submitted_by_name ? ` by ${waitRec.submitted_by_name}` : ""}{waitRec.submitted_at ? `, ${dateShort(waitRec.submitted_at)}` : ""}.
              Something counted wrong? Take it back: every number is kept, fix it and send it in again. No need to start over.
            </span>
            <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
              <Link href={`/inventory/counts/${waitRec.id}`} className="btn sm">Open it</Link>
              <form action={takeBackCount}>
                <input type="hidden" name="id" value={waitRec.id} />
                <Submit className="btn sm dark" pendingText="Taking it back…">Take it back to fix</Submit>
              </form>
            </div>
          </div>
        ) : (
          <form action={startReconcile}>
            <input type="hidden" name="branch" value={branch.id} />
            <Submit className="btn" pendingText="Starting…">Start Inventory Count</Submit>
          </form>
        )}
      </section>
      {armed ? (
        <div className="alert info small" role="status">
          <Archive size={18} style={{ flex: "none", marginTop: 1 }} />
          <span>
            <b>One time only:</b> when {branch.name}&apos;s full inventory count is approved, the {spotsWaiting} spot {spotsWaiting === 1 ? "check" : "checks"} still
            waiting here {spotsWaiting === 1 ? "is" : "are"} archived automatically. {spotsWaiting === 1 ? "Its difference isn't" : "Their differences aren't"} added to
            stock, because the full count replaces {spotsWaiting === 1 ? "it" : "them"}. You don&apos;t need to approve {spotsWaiting === 1 ? "it" : "them"}.
          </span>
        </div>
      ) : null}
      <div className="eyebrow">Spot checks and reconciliations</div>
      {rows.length === 0 ? (
        <Empty icon="clipboard" title="No counts sent in yet" />
      ) : (
        <div className="list">
          {rows.map((r) => {
            const off = r.lines.filter((l) => l.counted_qty !== null && Number(l.counted_qty) !== Number(l.system_qty ?? 0)).length;
            const st = STATUS[r.status] ?? STATUS.open;
            return (
              <Link key={r.id} href={`/inventory/counts/${r.id}`} className="item">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="row between" style={{ gap: 8 }}>
                    <span className="t ellipsis">{r.kind === "spot" ? `Spot check · ${r.lines[0]?.sku ?? ""}` : "Full inventory count"}</span>
                    <span className={st.pill}>{st.label}</span>
                  </div>
                  <div className="s ellipsis">
                    {r.kind === "spot" ? `${dateShort(r.day)} · ${r.lines[0]?.name ?? ""}` : `${r.lines.filter((l) => l.counted_qty !== null).length} items counted`}
                    {off ? ` · ${off} different from the app` : ""}
                  </div>
                  <div className="tiny faint">{r.submitted_by_name ?? ""}{r.submitted_at ? ` · ${dateTime(r.submitted_at)}` : ""}</div>
                </div>
                <ChevronRight size={18} className="chev" />
              </Link>
            );
          })}
        </div>
      )}
    </main>
  );
}
