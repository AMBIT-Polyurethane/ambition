import { notFound, redirect } from "next/navigation";
import { CircleAlert } from "lucide-react";
import { requireActive } from "@/lib/session";
import { can, hubAllows } from "@/lib/access";
import { TopBar } from "@/components/ui";
import { CountWalk, type WalkLine } from "@/components/inventory/count-walk";
import { submitCount } from "@/app/(app)/inventory/count-actions";

export const metadata = { title: "Inventory count" };
export const dynamic = "force-dynamic";

type Line = {
  id: number; sku: string; name: string | null; unit: string | null; lot_no: string | null; counted_qty: number | null; verify_state?: string | null;
  product: { category_id: string | null; image_url: string | null } | null;
};

/** Start Inventory Count (0150): the guided count, one item at a time, with recounts. */
export default async function CountWalkPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase, profile } = await requireActive();
  if (profile.role !== "admin" && !can(profile, "inventory")) redirect("/");
  const { data: count } = await supabase.from("inventory_counts").select("id, branch_id, kind, status").eq("id", Number(id)).maybeSingle<{ id: number; branch_id: string; kind: string; status: string }>();
  if (!count || !hubAllows(profile, count.branch_id)) notFound();
  if (count.kind !== "reconcile" || count.status !== "open") redirect(`/inventory/counts/${count.id}`);
  const [{ data: rows }, { data: cats }, { data: branch }] = await Promise.all([
    supabase.from("inventory_count_lines").select("*, product:products(category_id, image_url)").eq("count_id", count.id).order("id"),
    supabase.from("categories").select("id, name"),
    supabase.from("branches").select("name").eq("id", count.branch_id).maybeSingle<{ name: string }>(),
  ]);
  const cat = new Map(((cats ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const lines: WalkLine[] = ((rows ?? []) as Line[]).map((l) => ({
    id: l.id, sku: l.sku, name: l.name, unit: l.unit, lot_no: l.lot_no,
    group: cat.get(l.product?.category_id ?? "") ?? "Other", image: l.product?.image_url ?? null,
    counted: l.counted_qty === null ? null : Number(l.counted_qty), state: l.verify_state ?? null,
  }));

  return (
    <main className="shell">
      <TopBar title="Inventory count" back={`/inventory/counts?b=${count.branch_id}`} />
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}
      <CountWalk countId={count.id} branchName={branch?.name ?? count.branch_id.toUpperCase()} lines={lines} submit={submitCount} />
    </main>
  );
}
