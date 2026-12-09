import { PackageCheck, Send, Truck } from "lucide-react";
import { dropShipLines, dropShipsSent } from "@/lib/drop-ship";
import { sendDropShipNow } from "@/app/(app)/orders/actions";
import { Submit } from "@/components/forms";

const usd = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });
const LABEL = { new: "New: they're getting it ready", shipped: "Shipped", done: "Done (delivered and billed)", cancelled: "Cancelled by them" } as const;

/**
 * Staff only: the order's gun parts that Contractors Foam Supply drop ships, and where that order stands on their side.
 * 0156: a part the location has in stock is held from our shelf instead ("From our stock") and never goes to them.
 */
export async function DropShipCard({ orderId, canSend, open }: { orderId: string; canSend: boolean; open: boolean }) {
  const [all, sent] = await Promise.all([dropShipLines(orderId, { withStocked: true }), dropShipsSent(orderId)]);
  if (!all.length && !sent.length) return null;
  const lines = all.filter((l) => !l.stocked);
  const ours = all.filter((l) => l.stocked);
  const cost = lines.reduce((s, l) => s + (l.cost ?? 0) * l.qty, 0);
  return (
    <section className="card2" aria-label="Drop ship">
      <div className="card2-h">
        <b style={{ whiteSpace: "nowrap" }}><Truck size={17} aria-hidden="true" style={{ verticalAlign: "-3px" }} /> Drop ship</b>
        <span className="up2-sub">
          {lines.length || sent.length
            ? "Contractors Foam Supply ships gun parts we don't have on the shelf straight to the customer and bills AMBIT for the parts and the shipping."
            : "This location has these gun parts in stock, so they're picked from our shelf like any other item. Nothing goes to Contractors Foam Supply."}
        </span>
      </div>
      <div className="col" style={{ gap: 8, padding: "4px 16px 16px" }}>
        {lines.map((l) => (
          <span key={l.item_id} className="row between small" style={{ gap: 10 }}>
            <span><span className="mono muted">{l.sku}</span> {l.qty} × {l.name} <span className="pill2 info sm">Drop ship: CFS</span></span>
            <span className="muted">{l.cost === null ? "price to confirm" : `${usd(l.cost)} ea to us`}</span>
          </span>
        ))}
        {ours.map((l) => (
          <span key={l.item_id} className="row between small" style={{ gap: 10 }}>
            <span><span className="mono muted">{l.sku}</span> {l.qty} × {l.name} <span className="pill2 ok sm">From our stock</span></span>
            <span className="muted">held at this location</span>
          </span>
        ))}
        {lines.length ? <span className="small"><b>Our cost:</b> {usd(cost)}{lines.some((l) => l.cost === null) ? " + parts to price" : ""}, plus their shipping</span> : null}
      {sent.length ? (
        sent.map((d) => (
          <div key={d.no} className="alert ok small" style={{ margin: 0 }}>
            <PackageCheck size={17} style={{ flex: "none", marginTop: 1 }} />
            <span>
              Sent to {d.partnerName} as <b>{d.no}</b> on {new Date(d.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}. Status: <b>{LABEL[d.status]}</b>
              {d.tracking ? <> · Tracking <b>{d.tracking}</b></> : null}
              {d.shipCost !== null ? <> · Shipping they billed: <b>{usd(d.shipCost)}</b></> : null}
              {` · Parts: ${usd(d.subtotal)}${d.hasQuote ? " + to price" : ""}`}
            </span>
          </div>
        ))
      ) : open && lines.length ? (
        <div className="row between" style={{ gap: 10, flexWrap: "wrap" }}>
          <span className="small muted">Not sent yet. These go to Contractors Foam Supply automatically when the order is released at the credit check.</span>
          {canSend ? (
            <form action={sendDropShipNow}>
              <input type="hidden" name="id" value={orderId} />
              <Submit className="b2 quiet sm" pendingText="Sending…"><Send size={15} /> Send to them now</Submit>
            </form>
          ) : null}
        </div>
      ) : null}
      </div>
    </section>
  );
}
