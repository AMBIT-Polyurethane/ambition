import Link from "next/link";
import { notFound } from "next/navigation";
import { CircleAlert, CircleCheck, Mail, Pencil, Printer, Send, Truck } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { dateShort, dateTime } from "@/lib/format";
import { PO_COLS, VENDOR_COLS, money, poProgress, poStatus, poTotal, type Po, type PoDelivery, type PoLine, type Vendor } from "@/lib/purchasing";
import { cancelPo, emailPoAgain, sendPo } from "../actions";

export const metadata = { title: "Purchase order" };
export const dynamic = "force-dynamic";

const q2 = (n: number) => String(Math.round(n * 100) / 100);

/** One PO: check it and send it (draft), or see what's come in against it (sent). */
export default async function PoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  if (!/^\d+$/.test(id)) notFound();
  const [{ data: po }, { data: lineRows }, { data: delRows }] = await Promise.all([
    supabase.from("purchase_orders").select(PO_COLS).eq("id", Number(id)).maybeSingle<Po>(),
    supabase.from("purchase_order_lines").select("id, product_id, sku, name, unit, qty, cost, sort").eq("po_id", Number(id)).order("sort").order("id"),
    supabase.from("inbound_deliveries").select("id, status, expected_on, received_at, rest_of, lines:inbound_lines(product_id, qty, received_qty, damaged_qty)").eq("purchase_order_id", Number(id)).neq("status", "cancelled").order("id"),
  ]);
  if (!po) notFound();
  const [{ data: vendor }, { data: br }] = await Promise.all([
    po.vendor_id ? supabase.from("vendors").select(VENDOR_COLS).eq("id", po.vendor_id).maybeSingle<Vendor>() : Promise.resolve({ data: null as Vendor | null }),
    supabase.from("branches").select("name, state").eq("id", po.branch_id).maybeSingle<{ name: string; state: string | null }>(),
  ]);
  const lines = ((lineRows ?? []) as PoLine[]).map((l) => ({ ...l, qty: Number(l.qty), cost: l.cost == null ? null : Number(l.cost) }));
  const deliveries = (delRows ?? []) as unknown as PoDelivery[];
  const prog = poProgress(lines, deliveries);
  const st = poStatus(po, prog.state);
  const total = poTotal(lines);
  const hasCost = lines.some((l) => l.cost != null);
  const place = br ? `${br.name}${br.state ? `, ${br.state}` : ""}` : po.branch_id.toUpperCase();
  const sentTo = po.email_to ?? vendor?.email ?? "";

  return (
    <main className="shell wide">
      <TopBar title={`PO ${po.po_no ?? "(no number yet)"}`} back="/inventory/purchasing" right={<span className={`pill ${st.tone}`}>{st.text}</span>} />
      {sp.msg ? <div className="alert ok small" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}

      <section className="card col po-doc" style={{ gap: 12 }}>
        <div className="po-doc-head">
          <div className="col tight">
            <span className="eyebrow">Vendor</span>
            <b style={{ fontSize: 18 }}>{po.vendor_name}</b>
            {vendor?.email ? <span className="small muted">{vendor.email}</span> : null}
            {vendor?.phone ? <span className="small muted">{vendor.phone}</span> : null}
          </div>
          <div className="col tight">
            <span className="eyebrow">Ship to</span>
            <b style={{ fontSize: 18 }}>{place}</b>
            {po.expected_on ? <span className="small muted">Needed by {dateShort(po.expected_on)}</span> : null}
          </div>
          <div className="row po-doc-acts">
            <Link href={`/po/${po.id}`} target="_blank" className="btn sm dark"><Printer size={15} /> Print / PDF</Link>
            {po.status === "draft" ? <Link href={`/inventory/purchasing/new?id=${po.id}`} className="btn sm dark"><Pencil size={15} /> Change</Link> : null}
          </div>
        </div>
        {po.note ? <div className="small"><b>Note on the PO:</b> {po.note}</div> : null}
        {po.internal_note ? <div className="small muted"><b>AMBIT only:</b> {po.internal_note}</div> : null}
        <div className="tbl-wrap">
          <table className="tbl">
            <thead>
              <tr>
                <th>SKU</th><th>Item</th><th className="num">Ordered</th>
                {po.status === "sent" ? <><th className="num">Received</th><th className="num">Still coming</th></> : null}
                {hasCost ? <><th className="num">Unit cost</th><th className="num">Amount</th></> : null}
              </tr>
            </thead>
            <tbody>
              {lines.map((l) => {
                const got = prog.got.get(l.product_id) ?? 0;
                const coming = prog.coming.get(l.product_id) ?? 0;
                return (
                  <tr key={l.id} className={po.status === "sent" && coming > 0 && got > 0 ? "hl" : ""}>
                    <td><b>{l.sku}</b></td>
                    <td>{l.name}</td>
                    <td className="num">{q2(l.qty)} <span className="tiny faint">{l.unit}</span></td>
                    {po.status === "sent" ? (
                      <>
                        <td className="num">{got ? q2(got) : "–"}</td>
                        <td className="num">{coming ? <b>{q2(coming)}</b> : "–"}</td>
                      </>
                    ) : null}
                    {hasCost ? (
                      <>
                        <td className="num">{l.cost != null ? money(l.cost) : ""}</td>
                        <td className="num">{l.cost != null ? money(l.cost * l.qty) : ""}</td>
                      </>
                    ) : null}
                  </tr>
                );
              })}
            </tbody>
            {hasCost ? (
              <tfoot>
                <tr><td colSpan={po.status === "sent" ? 6 : 4} className="num"><b>Total</b></td><td className="num"><b>{money(total)}</b></td></tr>
              </tfoot>
            ) : null}
          </table>
        </div>
        <div className="tiny faint">
          Made by {po.created_by_name ?? "an admin"} · {dateTime(po.created_at)}
          {po.sent_at ? ` · sent by ${po.sent_by_name ?? ""} ${dateTime(po.sent_at)}${po.sent_via === "email" ? ` by email${po.email_to ? ` to ${po.email_to}` : ""}` : " (sent outside the app)"}` : ""}
          {po.cancelled_at ? ` · cancelled by ${po.cancelled_by_name ?? ""} ${dateTime(po.cancelled_at)}` : ""}
          {po.reorder_request_id ? <> · from <Link href={`/inventory/reorders/${po.reorder_request_id}`}>reorder request RR-{1000 + po.reorder_request_id}</Link></> : null}
        </div>
      </section>

      {po.status === "draft" ? (
        <section className="card col po-send" style={{ gap: 10 }}>
          <b className="row" style={{ gap: 8 }}><Send size={17} /> Send it to {po.vendor_name}</b>
          {!po.po_no ? <div className="alert warn small">Give it a PO number first (Change).</div> : null}
          <form action={sendPo} className="col" style={{ gap: 8 }}>
            <input type="hidden" name="id" value={po.id} />
            <input type="hidden" name="via" value="email" />
            <div className="grid2">
              <label className="field">
                <span className="label">To</span>
                <input className="input sm" name="to" defaultValue={vendor?.email ?? ""} placeholder="orders@vendor.com" />
              </label>
              <label className="field">
                <span className="label">Copy (optional)</span>
                <input className="input sm" name="cc" defaultValue={vendor?.cc_emails ?? ""} placeholder="rep@vendor.com" />
              </label>
            </div>
            <Submit className="btn" pendingText="Sending…"><Mail size={16} /> Email the PO to {po.vendor_name}</Submit>
            <span className="tiny faint">Purchasing is copied, and the vendor&apos;s reply comes back to purchasing. The PO also goes on {place}&apos;s Receiving as expected, so the truck is already filled in.</span>
          </form>
          <form action={sendPo}>
            <input type="hidden" name="id" value={po.id} />
            <input type="hidden" name="via" value="manual" />
            <Submit className="btn dark sm" pendingText="Saving…">I sent it myself (called it in, or their portal): mark sent</Submit>
          </form>
          <details className="danger-zone">
            <summary>Delete this draft</summary>
            <form action={cancelPo} className="col" style={{ gap: 8, marginTop: 8 }}>
              <input type="hidden" name="id" value={po.id} />
              <Submit className="btn sm danger" pendingText="Cancelling…">Cancel the draft</Submit>
            </form>
          </details>
        </section>
      ) : null}

      {po.status === "sent" ? (
        <>
          {po.sent_via === "email" && po.email_status && po.email_status !== "sent" ? (
            <div className="alert err small" role="alert"><CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} /><span>The email didn&apos;t go out{po.email_error ? `: ${po.email_error}` : ""}.</span></div>
          ) : null}
          <section className="card col" style={{ gap: 8 }}>
            <b className="row" style={{ gap: 8 }}><Truck size={17} /> On Receiving at {place}</b>
            {deliveries.length ? (
              <div className="list">
                {deliveries.map((d) => (
                  <Link key={d.id} href={`/inventory/incoming/${d.id}`} className="item">
                    <div className="grow">
                      <div className="row between" style={{ gap: 8 }}>
                        <span className="t">{d.rest_of ? "Back order (the rest of the PO)" : `Receiving Report #${d.id}`}</span>
                        <span className={`pill ${d.status === "received" ? "ok" : d.status === "submitted" ? "warn" : ""}`}>
                          {d.status === "received" ? `Received ${dateShort(d.received_at)}` : d.status === "submitted" ? "Waiting for approval" : `Expected ${dateShort(d.expected_on)}`}
                        </span>
                      </div>
                      <div className="s ellipsis">{d.lines.map((l) => `${q2(Number(d.status === "expected" ? l.qty : l.received_qty ?? 0))} ${lines.find((x) => x.product_id === l.product_id)?.sku ?? ""}`).join(" · ")}</div>
                    </div>
                  </Link>
                ))}
              </div>
            ) : (
              <span className="small muted">Its expected delivery was cancelled on Receiving.</span>
            )}
          </section>
          <details className="card">
            <summary><b>Email it again</b> <span className="small muted">· to {po.vendor_name} or someone else</span></summary>
            <form action={emailPoAgain} className="row" style={{ gap: 8, marginTop: 10, flexWrap: "wrap" }}>
              <input type="hidden" name="id" value={po.id} />
              <input className="input sm grow" name="to" defaultValue={sentTo.split(",")[0]?.trim() ?? ""} placeholder="orders@vendor.com" />
              <Submit className="btn sm dark" pendingText="Sending…"><Mail size={15} /> Email again</Submit>
            </form>
          </details>
          {prog.state === "waiting" ? (
            <details className="danger-zone">
              <summary>Cancel this PO</summary>
              <form action={cancelPo} className="col" style={{ gap: 8, marginTop: 8 }}>
                <input type="hidden" name="id" value={po.id} />
                <p className="tiny faint" style={{ margin: 0 }}>Nothing has come in on it yet. Its expected delivery comes off Receiving. Let {po.vendor_name} know.</p>
                <Submit className="btn sm danger" pendingText="Cancelling…">Cancel the PO</Submit>
              </form>
            </details>
          ) : null}
        </>
      ) : null}
    </main>
  );
}
