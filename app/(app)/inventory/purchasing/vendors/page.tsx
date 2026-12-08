import { CircleAlert, CircleCheck, Plus } from "lucide-react";
import { requireAdmin } from "@/lib/session";
import { TopBar } from "@/components/ui";
import { Submit } from "@/components/forms";
import { vendorCounts, vendorKey, vendorsList, type Vendor } from "@/lib/purchasing";
import { saveVendor } from "../actions";

export const metadata = { title: "Vendors" };
export const dynamic = "force-dynamic";

function VendorForm({ v, back }: { v?: Vendor; back: string }) {
  return (
    <form action={saveVendor} className="col" style={{ gap: 8 }}>
      {v ? <input type="hidden" name="id" value={v.id} /> : null}
      <input type="hidden" name="back" value={back} />
      <div className="grid2">
        <label className="field"><span className="label">Name</span><input className="input sm" name="name" defaultValue={v?.name ?? ""} required /></label>
        <label className="field"><span className="label">Contact</span><input className="input sm" name="contact_name" defaultValue={v?.contact_name ?? ""} placeholder="Sales rep or order desk" /></label>
        <label className="field"><span className="label">Email for POs</span><input className="input sm" name="email" type="email" defaultValue={v?.email ?? ""} placeholder="orders@vendor.com" /></label>
        <label className="field"><span className="label">Copy on POs</span><input className="input sm" name="cc_emails" defaultValue={v?.cc_emails ?? ""} placeholder="rep@vendor.com, …" /></label>
        <label className="field"><span className="label">Phone</span><input className="input sm" name="phone" defaultValue={v?.phone ?? ""} /></label>
        <label className="field"><span className="label">Terms</span><input className="input sm" name="terms" defaultValue={v?.terms ?? ""} placeholder="Net 30" /></label>
        <label className="field"><span className="label">AMBIT&apos;s account # with them</span><input className="input sm" name="account_no" defaultValue={v?.account_no ?? ""} /></label>
        <label className="field"><span className="label">Address</span><input className="input sm" name="address" defaultValue={v?.address ?? ""} /></label>
      </div>
      <label className="field"><span className="label">Notes</span><input className="input sm" name="notes" defaultValue={v?.notes ?? ""} placeholder="Order cutoff, minimums, freight…" /></label>
      {v ? (
        <label className="check small"><input type="checkbox" name="inactive" value="1" defaultChecked={!v.active} /><span>Not buying from them any more (hide from new POs)</span></label>
      ) : null}
      <Submit className="btn sm" pendingText="Saving…">{v ? "Save" : "Add vendor"}</Submit>
      {v ? <span className="tiny faint">Renaming a vendor renames it on every item it&apos;s set on.</span> : null}
    </form>
  );
}

/** Who AMBIT buys from: where POs are emailed, terms, account #. */
export default async function VendorsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase } = await requireAdmin();
  const [vendors, counts, { data: branches }] = await Promise.all([vendorsList(supabase), vendorCounts(supabase), supabase.from("branches").select("id, name").order("sort")]);
  const bname = (id: string) => ((branches ?? []) as { id: string; name: string }[]).find((b) => b.id === id)?.name ?? id.toUpperCase();
  const known = new Set(vendors.map((v) => vendorKey(v.name)));
  // Vendor names on items that aren't on the list (typed a different way, or added since).
  const loose = [...counts.keys()].filter((k) => !known.has(k) && !k.startsWith("ambit"));

  return (
    <main className="shell wide">
      <TopBar title="Vendors" back="/inventory/purchasing" />
      {sp.msg ? <div className="alert ok small" role="status"><CircleCheck size={18} style={{ flex: "none" }} /><span>{sp.msg}</span></div> : null}
      {sp.err ? <div className="alert err small" role="alert"><CircleAlert size={18} style={{ flex: "none" }} /><span>{sp.err}</span></div> : null}
      <p className="small muted" style={{ margin: 0 }}>
        Each item&apos;s vendor is set per location on Inventory › Stock (item settings). Add each vendor&apos;s email here so POs can be emailed straight to them.
      </p>
      {loose.length ? (
        <div className="alert warn small">
          <CircleAlert size={16} style={{ flex: "none", marginTop: 2 }} />
          <span>Items are set to {loose.length === 1 ? "a vendor" : "vendors"} not on this list: <b>{loose.join(", ")}</b>. Add {loose.length === 1 ? "it" : "them"} below with the exact same name, or rename the vendor on those items.</span>
        </div>
      ) : null}
      <div className="col" style={{ gap: 10 }}>
        {vendors.map((v) => {
          const m = counts.get(vendorKey(v.name));
          return (
            <details key={v.id} id={`v-${v.id}`} className="card po-vendor" open={sp.open === v.id}>
              <summary>
                <span className="grow">
                  <b>{v.name}</b>{!v.active ? <span className="pill grey tiny"> Hidden</span> : null}
                  <span className="tiny faint po-vline">
                    {m ? [...m.entries()].map(([b, n]) => `${bname(b)} ${n}`).join(" · ") : "No items set to this vendor"}
                  </span>
                </span>
                {v.email ? <span className="small muted ellipsis po-vmail">{v.email}</span> : <span className="pill warn tiny">No email</span>}
              </summary>
              <div style={{ marginTop: 12 }}><VendorForm v={v} back={`/inventory/purchasing/vendors?open=${v.id}`} /></div>
            </details>
          );
        })}
        <details className="card">
          <summary><b className="row" style={{ gap: 6 }}><Plus size={16} /> Add a vendor</b></summary>
          <div style={{ marginTop: 12 }}><VendorForm back="/inventory/purchasing/vendors" /></div>
        </details>
      </div>
    </main>
  );
}
