"use client";

import { useState } from "react";
import { addJobAddress, type CustomerHit } from "@/app/(app)/ops/crm-actions";

type Prop = CustomerHit["properties"][number];
export type AddressDraft = { street: string; city: string; state: string; zip: string };
export const emptyAddress: AddressDraft = { street: "", city: "", state: "", zip: "" };

/** Street, city, state and ZIP (Dec 17 2026): typed on the quote screens and saved to the customer's record. */
export function AddressFields({ value, onChange, autoFocus }: { value: AddressDraft; onChange: (v: AddressDraft) => void; autoFocus?: boolean }) {
  const set = (k: keyof AddressDraft) => (e: React.ChangeEvent<HTMLInputElement>) => onChange({ ...value, [k]: e.target.value });
  return (
    <div className="col" style={{ gap: 8 }}>
      <label className="field">
        <span className="label">Street</span>
        <input className="input sm" value={value.street} onChange={set("street")} maxLength={160} placeholder="1234 Main St" autoComplete="street-address" autoFocus={autoFocus} />
      </label>
      <div className="row" style={{ gap: 8, flexWrap: "wrap" }}>
        <label className="field" style={{ flex: "2 1 140px" }}>
          <span className="label">City</span>
          <input className="input sm" value={value.city} onChange={set("city")} maxLength={80} autoComplete="address-level2" />
        </label>
        <label className="field" style={{ flex: "0 0 70px" }}>
          <span className="label">State</span>
          <input className="input sm" value={value.state} onChange={(e) => onChange({ ...value, state: e.target.value.replace(/[^a-z]/gi, "").toUpperCase() })} maxLength={2} placeholder="OK" autoComplete="address-level1" />
        </label>
        <label className="field" style={{ flex: "1 1 90px" }}>
          <span className="label">ZIP</span>
          <input className="input sm" value={value.zip} onChange={set("zip")} maxLength={10} inputMode="numeric" autoComplete="postal-code" />
        </label>
      </div>
    </div>
  );
}

/** A new job address for a customer: saved to their record right away, then picked for the quote. */
export function NewAddress({ customerId, onSaved, onCancel }: { customerId: string; onSaved: (p: Prop) => void; onCancel: () => void }) {
  const [a, setA] = useState<AddressDraft>(emptyAddress);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async () => {
    setBusy(true);
    setErr(null);
    const r = await addJobAddress(customerId, a);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    onSaved(r.property);
  };
  return (
    <div className="card col" style={{ gap: 10, background: "var(--s2)" }}>
      <b className="small">New job address</b>
      <AddressFields value={a} onChange={setA} autoFocus />
      {err ? <span className="tiny red">{err}</span> : null}
      <div className="row" style={{ gap: 8 }}>
        <button type="button" className="btn sm" disabled={busy || !a.street.trim()} onClick={save}>{busy ? "Saving…" : "Save address"}</button>
        <button type="button" className="btn sm ghost" disabled={busy} onClick={onCancel}>Cancel</button>
      </div>
      <span className="tiny faint">It&apos;s saved to the customer, so it&apos;s there for their next quote too.</span>
    </div>
  );
}
