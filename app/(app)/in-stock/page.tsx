import Link from "next/link";
import { requireEmployee } from "@/lib/session";
import { dateTime } from "@/lib/format";
import { inStockSheet } from "@/lib/inventory/instock";
import { TopBar, Empty } from "@/components/ui";
import { InStockSheet } from "@/components/inventory/instock-sheet";
import type { Branch } from "@/lib/types";

export const metadata = { title: "In stock & prices" };
export const dynamic = "force-dynamic";

/** What each location has free to sell, with photos and sell prices. Every employee; safe to show a customer. */
export default async function InStockPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireEmployee();
  const [{ data: bRows }, { data: sheetRows }] = await Promise.all([
    supabase.from("branches").select("*").eq("active", true).order("sort"),
    supabase.from("inventory_sheets").select("branch_id, enabled"),
  ]);
  const live = new Set(((sheetRows ?? []) as { branch_id: string; enabled: boolean }[]).filter((s) => s.enabled).map((s) => s.branch_id));
  const branches = ((bRows ?? []) as Branch[]).filter((b) => live.has(b.id));

  if (!branches.length) {
    return (
      <main className="shell">
        <TopBar title="In stock & prices" back="/" />
        <Empty icon="boxes" title="No location has live inventory yet" />
      </main>
    );
  }

  const pick = branches.find((b) => b.id === sp.b) ?? branches.find((b) => b.id === profile.branch_id) ?? branches[0];
  const { items, cats, error } = await inStockSheet(supabase, pick.id);

  return (
    <main className="shell wide">
      <div className="no-print">
        <TopBar title="In stock & prices" back="/" />
      </div>
      <div className="chips wrap no-print" aria-label="Location">
        {branches.map((b) => (
          <Link key={b.id} href={`/in-stock?b=${b.id}`} className={`chip${b.id === pick.id ? " on" : ""}`} aria-current={b.id === pick.id ? "page" : undefined}>
            {b.name}
          </Link>
        ))}
      </div>
      {error ? <div className="alert warn small no-print">Couldn&apos;t load this location&apos;s stock: {error}</div> : null}
      <InStockSheet place={{ name: pick.name, state: pick.state, address: pick.address, phone: pick.phone }} items={items} cats={cats} asOf={dateTime(new Date().toISOString())} />
    </main>
  );
}
