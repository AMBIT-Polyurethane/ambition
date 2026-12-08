import Link from "next/link";
import { notFound } from "next/navigation";
import { Building2, Check, MapPin, TriangleAlert } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { TopBar, Empty } from "@/components/ui";
import { PoBuilder } from "@/components/purchasing/po-builder";
import { inventoryBranches } from "@/lib/widgets";
import { todayCentral } from "@/lib/sale";
import { SOLD_DAYS, nextPoNo, vendorCounts, vendorItems, vendorKey, vendorsList, type Po, PO_COLS } from "@/lib/purchasing";

export const metadata = { title: "New purchase order" };
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const plusDays = (day: string, n: number) => {
  const d = new Date(`${day}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** New PO in three steps: 1. the vendor, 2. the location, 3. everything bought from that vendor for that location. */
export default async function NewPoPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile } = await requireAdmin();

  // Changing a draft: start from it.
  let draft: (Po & { lines: { product_id: string; qty: number; cost: number | null }[] }) | null = null;
  if (sp.id && /^\d+$/.test(sp.id)) {
    const [{ data: po }, { data: lines }] = await Promise.all([
      supabase.from("purchase_orders").select(PO_COLS).eq("id", Number(sp.id)).maybeSingle<Po>(),
      supabase.from("purchase_order_lines").select("product_id, qty, cost").eq("po_id", Number(sp.id)),
    ]);
    if (!po || po.status !== "draft") notFound();
    draft = { ...po, lines: ((lines ?? []) as { product_id: string; qty: number; cost: number | null }[]).map((l) => ({ ...l, qty: Number(l.qty), cost: l.cost == null ? null : Number(l.cost) })) };
  }
  // From a reorder request: its location and quantities.
  let fromReq: { id: number; branch_id: string; lines: { product_id: string; qty: number }[] } | null = null;
  if (!draft && sp.from && /^\d+$/.test(sp.from)) {
    const [{ data: rq }, { data: rl }] = await Promise.all([
      supabase.from("reorder_requests").select("id, branch_id").eq("id", Number(sp.from)).maybeSingle<{ id: number; branch_id: string }>(),
      supabase.from("reorder_request_lines").select("product_id, qty").eq("request_id", Number(sp.from)),
    ]);
    if (rq) fromReq = { ...rq, lines: ((rl ?? []) as { product_id: string; qty: number }[]).map((l) => ({ product_id: l.product_id, qty: Number(l.qty) })) };
  }

  const [vendors, counts, branches] = await Promise.all([vendorsList(supabase), vendorCounts(supabase), inventoryBranches(supabase, profile, { all: true })]);
  const active = vendors.filter((v) => v.active);
  const vendor = vendors.find((v) => v.id === (draft?.vendor_id ?? sp.vendor)) ?? null;
  const at = vendor ? counts.get(vendorKey(vendor.name)) ?? new Map<string, number>() : null;
  const places = at ? branches.filter((b) => (at.get(b.id) ?? 0) > 0) : [];
  const wantBranch = draft?.branch_id ?? sp.b ?? fromReq?.branch_id;
  const branch = vendor ? (branches.find((b) => b.id === wantBranch && (at?.get(b.id) ?? 0) > 0) ?? (places.length === 1 ? places[0] : null)) : null;

  const qs = (o: Record<string, string | undefined>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ from: sp.from, ...o })) if (v) u.set(k, v);
    return `/inventory/purchasing/new?${u.toString()}`;
  };

  const [items, poNo] = vendor && branch ? await Promise.all([vendorItems(supabase, vendor, branch.id), nextPoNo(supabase)]) : [[], ""];
  const lead = Math.max(0, ...items.map((i) => i.lead_days ?? 0));
  const initial = draft
    ? { id: draft.id, po_no: draft.po_no, expected_on: draft.expected_on, note: draft.note, internal_note: draft.internal_note, reorder_request_id: draft.reorder_request_id, lines: draft.lines }
    : fromReq && branch && fromReq.branch_id === branch.id
      ? { id: null, po_no: null, expected_on: null, note: null, internal_note: `From reorder request RR-${1000 + fromReq.id}`, reorder_request_id: fromReq.id, lines: fromReq.lines.filter((l) => items.some((i) => i.product_id === l.product_id)).map((l) => ({ ...l, cost: items.find((i) => i.product_id === l.product_id)?.cost ?? null })) }
      : undefined;

  return (
    <main className="shell wide">
      <TopBar title={draft ? `PO ${draft.po_no ?? "draft"}` : "New purchase order"} back={draft ? `/inventory/purchasing/${draft.id}` : "/inventory/purchasing"} />

      <ol className="po-steps">
        <li className={vendor ? "done" : "now"}>
          <span className="po-n">{vendor ? <Check size={14} /> : 1}</span>
          <span className="grow">
            <span className="tiny faint">Vendor</span>
            <b>{vendor ? vendor.name : "Pick the vendor"}</b>
          </span>
          {vendor && !draft ? <Link className="linkbtn small" href={qs({})}>Change</Link> : null}
        </li>
        <li className={branch ? "done" : vendor ? "now" : ""}>
          <span className="po-n">{branch ? <Check size={14} /> : 2}</span>
          <span className="grow">
            <span className="tiny faint">Location it&apos;s going to</span>
            <b>{branch ? branch.name : "Pick the location"}</b>
          </span>
          {branch && !draft && places.length > 1 ? <Link className="linkbtn small" href={qs({ vendor: vendor!.id })}>Change</Link> : null}
        </li>
        <li className={branch ? "now" : ""}>
          <span className="po-n">3</span>
          <span className="grow">
            <span className="tiny faint">What to order</span>
            <b>{branch ? `Everything from ${vendor!.name} for ${branch.name}` : "Fills in by itself"}</b>
          </span>
        </li>
      </ol>

      {fromReq && !draft ? (
        <div className="alert info small">Making a PO from reorder request RR-{1000 + fromReq.id}. Pick the vendor: the request&apos;s items from that vendor are ticked with the quantities asked for.</div>
      ) : null}

      {!vendor ? (
        active.length ? (
          <div className="po-pick">
            {active.map((v) => {
              const m = counts.get(vendorKey(v.name));
              const n = m ? [...m.values()].reduce((a, b) => a + b, 0) : 0;
              return (
                <Link key={v.id} href={qs({ vendor: v.id })} className="po-card">
                  <Building2 size={18} />
                  <span className="grow">
                    <b>{v.name}</b>
                    <span className="tiny faint">{n ? `${m!.size} ${m!.size === 1 ? "location" : "locations"} · ${n} items` : "No items set to this vendor yet"}</span>
                  </span>
                  {!v.email ? <span className="pill warn tiny" title="No email on file yet">No email</span> : null}
                </Link>
              );
            })}
          </div>
        ) : (
          <Empty icon="truck" title="No vendors yet">Add them under <Link href="/inventory/purchasing/vendors">Vendors</Link>.</Empty>
        )
      ) : !branch ? (
        places.length ? (
          <div className="po-pick">
            {places.map((b) => (
              <Link key={b.id} href={qs({ vendor: vendor.id, b: b.id })} className="po-card">
                <MapPin size={18} />
                <span className="grow">
                  <b>{b.name}</b>
                  <span className="tiny faint">{at!.get(b.id)} items from {vendor.name}</span>
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <Empty icon="boxes" title={`Nothing is set to ${vendor.name} yet`}>
            Each item&apos;s vendor is set per location on Inventory › Stock (tap an item › settings). Set {vendor.name} on the items you buy from them, and they show up here.
          </Empty>
        )
      ) : items.length ? (
        <>
          {!vendor.email ? (
            <div className="alert warn small"><TriangleAlert size={16} style={{ flex: "none", marginTop: 2 }} /><span>{vendor.name} has no email on file. You can type it when you send, or add it under <Link href={`/inventory/purchasing/vendors#v-${vendor.id}`}>Vendors</Link>.</span></div>
          ) : null}
          <PoBuilder
            vendor={{ id: vendor.id, name: vendor.name }}
            branch={{ id: branch.id, name: branch.name }}
            items={items}
            poNo={poNo}
            soldDays={SOLD_DAYS}
            expected={plusDays(todayCentral(), Math.max(7, lead || 7))}
            initial={initial}
          />
        </>
      ) : (
        <Empty icon="boxes" title="No items">Nothing from {vendor.name} is stocked at {branch.name}.</Empty>
      )}
    </main>
  );
}
