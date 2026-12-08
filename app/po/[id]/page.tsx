import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/session";
import { PrintButton } from "@/components/print-button";
import { PO_COLS, VENDOR_COLS, money, poTotal, type Po, type PoLine, type Vendor } from "@/lib/purchasing";

export const metadata = { title: "Purchase order" };
export const dynamic = "force-dynamic";

const q2 = (n: number) => String(Math.round(n * 100) / 100);
const long = (d: string | null) => (d ? new Date(`${d.slice(0, 10)}T12:00:00Z`).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric" }) : "");

/** The PO on paper: print it, or "Save as PDF" from the print window. */
export default async function PoPrint({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { supabase } = await requireAdmin();
  if (!/^\d+$/.test(id)) notFound();
  const [{ data: po }, { data: lineRows }] = await Promise.all([
    supabase.from("purchase_orders").select(PO_COLS).eq("id", Number(id)).maybeSingle<Po>(),
    supabase.from("purchase_order_lines").select("id, product_id, sku, name, unit, qty, cost, sort").eq("po_id", Number(id)).order("sort").order("id"),
  ]);
  if (!po) notFound();
  const [{ data: vendor }, { data: br }] = await Promise.all([
    po.vendor_id ? supabase.from("vendors").select(VENDOR_COLS).eq("id", po.vendor_id).maybeSingle<Vendor>() : Promise.resolve({ data: null as Vendor | null }),
    supabase.from("branches").select("name, state, address, phone").eq("id", po.branch_id).maybeSingle<{ name: string; state: string | null; address: string | null; phone: string | null }>(),
  ]);
  const lines = ((lineRows ?? []) as PoLine[]).map((l) => ({ ...l, qty: Number(l.qty), cost: l.cost == null ? null : Number(l.cost) }));
  const hasCost = lines.some((l) => l.cost != null);

  return (
    <div className="po-print">
      <div className="po-p-bar no-print"><PrintButton label="Print or save as PDF" /></div>
      <div className="po-p-page">
        <div className="po-p-top">
          <div>
            <div className="po-p-brand">AMBIT <span>POLYURETHANE</span></div>
            {po.status === "draft" ? <div className="po-p-draft">DRAFT · not sent</div> : null}
          </div>
          <div className="po-p-title">
            <div>PURCHASE ORDER</div>
            <b>PO {po.po_no ?? ""}</b>
            <span>{long(po.sent_at ?? po.created_at)}</span>
          </div>
        </div>
        <div className="po-p-two">
          <div>
            <div className="po-p-k">Vendor</div>
            <b>{po.vendor_name}</b>
            {vendor?.contact_name ? <div>{vendor.contact_name}</div> : null}
            {vendor?.address ? <div>{vendor.address}</div> : null}
            {vendor?.phone ? <div>{vendor.phone}</div> : null}
            {vendor?.email ? <div>{vendor.email}</div> : null}
            {vendor?.account_no ? <div>Our account # {vendor.account_no}</div> : null}
          </div>
          <div>
            <div className="po-p-k">Ship to</div>
            <b>AMBIT Polyurethane · {br?.name ?? po.branch_id.toUpperCase()}</b>
            {br?.address ? <div>{br.address}</div> : null}
            {br?.phone ? <div>{br.phone}</div> : null}
            {po.expected_on ? <div style={{ marginTop: 6 }}><b>Needed by {long(po.expected_on)}</b></div> : null}
            {vendor?.terms ? <div>Terms: {vendor.terms}</div> : null}
          </div>
        </div>
        {po.note ? <div className="po-p-note"><b>Note:</b> {po.note}</div> : null}
        <table className="po-p-tbl">
          <thead>
            <tr><th>SKU</th><th>Item</th><th className="r">Qty</th><th>Unit</th>{hasCost ? <><th className="r">Unit cost</th><th className="r">Amount</th></> : null}</tr>
          </thead>
          <tbody>
            {lines.map((l) => (
              <tr key={l.id}>
                <td><b>{l.sku}</b></td><td>{l.name}</td><td className="r">{q2(l.qty)}</td><td>{l.unit}</td>
                {hasCost ? <><td className="r">{l.cost != null ? money(l.cost) : ""}</td><td className="r">{l.cost != null ? money(l.cost * l.qty) : ""}</td></> : null}
              </tr>
            ))}
          </tbody>
          {hasCost ? <tfoot><tr><td colSpan={5} className="r"><b>Total</b></td><td className="r"><b>{money(poTotal(lines))}</b></td></tr></tfoot> : null}
        </table>
        <p className="po-p-foot">Please confirm this order and the ship date. Put <b>PO {po.po_no ?? ""}</b> on the BOL and the packing list.</p>
      </div>
    </div>
  );
}
