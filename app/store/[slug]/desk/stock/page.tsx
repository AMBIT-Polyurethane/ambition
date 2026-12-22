import { createClient } from "@/lib/supabase/server";
import { getPartner } from "@/lib/partner-store";
import { DeskStock, type StockBranch, type StockItem } from "@/components/partner/desk-stock";

export const metadata = { title: "AMBIT stock" };

type Row = { branch_id: string; branch: string; product_id: string; sku: string; name: string; unit: string | null; on_hand: string | number; reserved: string | number; updated_at: string | null };

// The items this store drop-ships for AMBIT (CFS: gun parts), on the shelf at every AMBIT location (0173), so the
// owner can keep each location stocked. Read only. (The desk layout already lets in only the owner and AMBIT.)
export default async function DeskStockPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const supabase = await createClient();
  const [partner, res] = await Promise.all([getPartner(slug), supabase.rpc("partner_ambit_stock", { p_partner: slug })]);
  if (res.error) {
    return <div className="adc-err">AMBIT stock needs database update 0173. Ask AMBIT to run it.</div>;
  }
  const rows = (res.data ?? []) as Row[];
  const branches = new Map<string, StockBranch>();
  const items = new Map<string, StockItem>();
  for (const r of rows) {
    const b = branches.get(r.branch_id) ?? { id: r.branch_id, name: r.branch, updated: null };
    if (r.updated_at && (!b.updated || r.updated_at > b.updated)) b.updated = r.updated_at;
    branches.set(r.branch_id, b);
    const it = items.get(r.product_id) ?? { id: r.product_id, sku: r.sku, name: r.name, unit: r.unit, at: {} };
    it.at[r.branch_id] = { onHand: Number(r.on_hand), held: Number(r.reserved) };
    items.set(r.product_id, it);
  }
  return (
    <DeskStock
      store={partner?.short || partner?.name || "your store"}
      branches={[...branches.values()].sort((a, z) => a.name.localeCompare(z.name))}
      items={[...items.values()].sort((a, z) => a.sku.localeCompare(z.sku))}
    />
  );
}
