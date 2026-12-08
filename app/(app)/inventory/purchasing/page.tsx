import Link from "next/link";
import { ChevronRight, Building2, Gauge, Plus } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { TopBar, Empty } from "@/components/ui";
import { HubNav } from "@/components/inventory/hub-nav";
import { dateShort } from "@/lib/format";
import { PO_COLS, money, poProgress, poStatus, poTotal, type Po, type PoDelivery, type PoLine } from "@/lib/purchasing";

export const metadata = { title: "Purchasing" };
export const dynamic = "force-dynamic";

/** Purchasing: purchase orders (open first), vendors, and reorder points. */
export default async function PurchasingPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireAdmin();
  const show = sp.show === "all" ? "all" : "open";
  const [{ data: poRows, error }, { data: branches }, ropSet, ropAll, { data: openReq }] = await Promise.all([
    supabase.from("purchase_orders").select(`${PO_COLS}, lines:purchase_order_lines(id, product_id, sku, name, unit, qty, cost, sort), deliveries:inbound_deliveries(id, status, expected_on, received_at, rest_of, lines:inbound_lines(product_id, qty, received_qty, damaged_qty))`).order("created_at", { ascending: false }).limit(300),
    supabase.from("branches").select("id, name"),
    supabase.from("inventory").select("product_id", { count: "exact", head: true }).not("reorder_point", "is", null),
    supabase.from("inventory").select("product_id", { count: "exact", head: true }),
    supabase.from("reorder_requests").select("id, branch_id, created_at, requested_by_name").eq("status", "open").order("created_at").limit(20),
  ]);
  const name = (b: string) => ((branches ?? []) as { id: string; name: string }[]).find((x) => x.id === b)?.name ?? b.toUpperCase();
  type Row = Po & { lines: PoLine[]; deliveries: PoDelivery[] };
  const rows = ((poRows ?? []) as unknown as Row[]).map((r) => {
    const lines = r.lines.map((l) => ({ ...l, qty: Number(l.qty), cost: l.cost == null ? null : Number(l.cost) }));
    const live = (r.deliveries ?? []).filter((d) => d.status !== "cancelled");
    const prog = poProgress(lines, live);
    return { ...r, lines, prog, st: poStatus(r, prog.state), total: poTotal(lines) };
  });
  const open = rows.filter((r) => r.status === "draft" || (r.status === "sent" && r.prog.state !== "received"));
  const list = show === "all" ? rows : open;
  const needsDb = error && /purchase_orders|relation|schema cache/i.test(error.message);

  return (
    <main className="shell wide">
      <TopBar title="Purchasing" back="/inventory" />
      <HubNav profile={profile} active="purchasing" />
      {needsDb ? <div className="alert warn small">Purchasing needs the 0149 database update. Run it in Supabase, then reload.</div> : null}

      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <Link href="/inventory/purchasing/new" className="btn"><Plus size={17} /> New purchase order</Link>
        <Link href="/inventory/purchasing/vendors" className="btn dark"><Building2 size={16} /> Vendors</Link>
        <Link href="/inventory/purchasing/reorder-points" className="btn dark"><Gauge size={16} /> Reorder points</Link>
      </div>

      {(ropSet.count ?? 0) < (ropAll.count ?? 0) ? (
        <Link href="/inventory/purchasing/reorder-points" className="alert warn small" style={{ textDecoration: "none" }}>
          <Gauge size={16} style={{ flex: "none", marginTop: 2 }} />
          <span><b>{(ropSet.count ?? 0).toLocaleString()} of {(ropAll.count ?? 0).toLocaleString()} items have a reorder point.</b> Low stock on a PO is only as good as these. Fill in the rest with one click</span>
        </Link>
      ) : null}

      {(openReq ?? []).length ? (
        <section className="card col" style={{ gap: 6 }}>
          <b>Reorder requests waiting · {(openReq ?? []).length}</b>
          <span className="tiny faint">Staff asked for these. Make a PO from one, and it&apos;s marked Ordered when the PO is sent.</span>
          <div className="list">
            {((openReq ?? []) as { id: number; branch_id: string; created_at: string; requested_by_name: string | null }[]).map((r) => (
              <Link key={r.id} href={`/inventory/purchasing/new?from=${r.id}&b=${r.branch_id}`} className="item">
                <div className="grow"><span className="t">RR-{1000 + r.id} · {name(r.branch_id)}</span><div className="s">{r.requested_by_name ?? ""} · {dateShort(r.created_at)}</div></div>
                <span className="pill">Make a PO</span>
                <ChevronRight size={18} className="chev" />
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      <div className="chips">
        <Link href="/inventory/purchasing" className={`chip${show === "open" ? " on" : ""}`}>Open · {open.length}</Link>
        <Link href="/inventory/purchasing?show=all" className={`chip${show === "all" ? " on" : ""}`}>All · {rows.length}</Link>
      </div>
      {list.length ? (
        <div className="list">
          {list.map((r) => (
            <Link key={r.id} href={`/inventory/purchasing/${r.id}`} className="item">
              <div className="grow" style={{ minWidth: 0 }}>
                <div className="row between" style={{ gap: 8 }}>
                  <span className="t ellipsis">PO {r.po_no ?? "(no #)"} · {r.vendor_name}</span>
                  <span className={`pill ${r.st.tone}`}>{r.st.text}</span>
                </div>
                <div className="s ellipsis">{name(r.branch_id)} · {r.lines.length} {r.lines.length === 1 ? "item" : "items"}{r.total ? ` · ${money(r.total)}` : ""} · {r.lines.slice(0, 4).map((l) => `${Number(l.qty)} ${l.sku}`).join(", ")}{r.lines.length > 4 ? "…" : ""}</div>
                <div className="tiny faint">{r.status === "draft" ? `Draft by ${r.created_by_name ?? ""} · ${dateShort(r.created_at)}` : r.status === "sent" ? `Sent ${dateShort(r.sent_at)}${r.expected_on ? ` · needed by ${dateShort(r.expected_on)}` : ""}` : `Cancelled ${dateShort(r.cancelled_at)}`}</div>
              </div>
              <ChevronRight size={18} className="chev" />
            </Link>
          ))}
        </div>
      ) : (
        <Empty icon="truck" title={show === "open" ? "No open purchase orders" : "No purchase orders yet"}>
          Tap <b>New purchase order</b>: pick the vendor, then the location, and everything you buy from them for that location fills in.
        </Empty>
      )}
    </main>
  );
}
