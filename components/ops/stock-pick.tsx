"use client";

import { useMemo, useState } from "react";
import { Check, Search, X } from "lucide-react";

// Stock › Add stock (Dec 17 2026): pick any item from the contractor's Cost HUB. Type part of the name or SKU to narrow
// the list; items sit under the same headings as the Cost HUB (Spray foam, Batts by maker, Blown-in, Air seal...).
// Each item shows the SKU their Cost HUB shows (K1254, U1339...). Items turned off in the Cost HUB (a hidden batt maker)
// still turn up in a search: they can be on the shelf. The pick goes to the form as one hidden field ("item"), the
// same JSON the server action has always read.

export type PickItem = { item_key: string; product_id: string | null; ops_product_id: string | null; name: string; unit: string; foam: "iso" | "resin" | null; group: string; sku: string | null; alt_sku?: string | null; hidden?: boolean };

// "r13", "R-13" and "r 13" all find R-13: dashes don't count, and the maker's short name finds its batts.
const flat = (t: string) => t.toLowerCase().replace(/-/g, "").replace(/johns manville/g, "johns manville jm").replace(/owens corning/g, "owens corning oc").replace(/certainteed/g, "certainteed ct");
const words = (q: string) => q.toLowerCase().replace(/-/g, "").split(/\s+/).filter(Boolean);

export function StockPick({ items }: { items: PickItem[] }) {
  const [q, setQ] = useState("");
  const [picked, setPicked] = useState<PickItem | null>(null);
  const shown = useMemo(() => {
    const w = words(q);
    return w.length ? items.filter((i) => { const t = flat(`${i.name} ${i.sku ?? ""} ${i.alt_sku ?? ""} ${i.group}`); return w.every((x) => t.includes(x)); }) : items.filter((i) => !i.hidden);
  }, [q, items]);
  const offCount = useMemo(() => items.filter((i) => i.hidden).length, [items]);
  const groups = useMemo(() => {
    const m = new Map<string, PickItem[]>();
    for (const i of shown) m.set(i.group, [...(m.get(i.group) ?? []), i]);
    return [...m.entries()];
  }, [shown]);

  return (
    <div className="sp-pick">
      <input type="hidden" name="item" value={picked ? JSON.stringify(picked) : ""} />
      {picked ? (
        <div className="sp-picked">
          <Check size={16} aria-hidden="true" />
          <span className="grow"><b>{picked.name}</b><span className="tiny faint"> · {[picked.sku, picked.group, `by the ${picked.foam ? "drum" : picked.unit}`].filter(Boolean).join(" · ")}</span></span>
          <button type="button" className="linkbtn small" onClick={() => setPicked(null)}>Change</button>
        </div>
      ) : (
        <>
          <label className="sp-search">
            <Search size={16} aria-hidden="true" />
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Type a SKU or name: K1254, R-13, caulk, Tyvek..." aria-label="Find the item" />
            {q ? <button type="button" className="iconbtn sm" aria-label="Clear" onClick={() => setQ("")}><X size={14} /></button> : null}
          </label>
          <div className="sp-list" role="listbox" aria-label="Your Cost HUB items">
            {groups.map(([g, list]) => (
              <div key={g} className="sp-grp" role="group" aria-label={g}>
                <span className="sp-h">{g}</span>
                {list.map((i) => (
                  <button key={i.item_key} type="button" role="option" aria-selected={false} className="sp-opt" onClick={() => { setPicked(i); setQ(""); }}>
                    <span className="grow col tight" style={{ minWidth: 0 }}>
                      <span>{i.name}{i.foam === "iso" ? " (A side)" : i.foam === "resin" ? " (B side)" : ""}</span>
                      {i.hidden ? <span className="tiny faint">Off in your Cost HUB</span> : null}
                    </span>
                    <span className="sp-meta">{i.sku ? <b>{i.sku}</b> : null}<span>{i.foam ? "drum" : i.unit}</span></span>
                  </button>
                ))}
              </div>
            ))}
            {!shown.length ? <p className="small muted" style={{ margin: 8 }}>Nothing in your Cost HUB matches &ldquo;{q}&rdquo;.</p> : null}
            {!q && offCount ? <p className="tiny faint" style={{ margin: 8 }}>{offCount} more item{offCount === 1 ? " is" : "s are"} turned off in your Cost HUB. Type a SKU or name to find {offCount === 1 ? "it" : "them"} too.</p> : null}
          </div>
        </>
      )}
    </div>
  );
}
