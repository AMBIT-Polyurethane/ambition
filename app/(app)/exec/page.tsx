import { redirect } from "next/navigation";
import { requireActive } from "@/lib/session";
import { canExec, EXEC_REPORTS } from "@/lib/exec-reports";
import { TopBar } from "@/components/ui";
import { TileCard } from "@/components/tile-grid";

export const metadata = { title: "Executive reports" };
export const dynamic = "force-dynamic";

/** Executive reports: the big-picture reports for AMBIT's leadership (admins). */
export default async function ExecPage() {
  const { profile } = await requireActive();
  if (!canExec(profile)) redirect("/reports");
  return (
    <main className="shell wide">
      <TopBar title="Executive reports" back="/" />
      <p className="small muted" style={{ margin: 0 }}>
        The big picture for AMBIT&apos;s leadership, live from the orders placed in AMBIT A.I. Only admins see this section.
      </p>
      <section className="tg-sec" aria-label="Executive reports">
        <div className="tg-grid">
          {EXEC_REPORTS.map((r) => <TileCard key={r.key} t={{ key: r.key, href: r.href, icon: r.icon, title: r.title, sub: r.blurb }} />)}
        </div>
      </section>
    </main>
  );
}
