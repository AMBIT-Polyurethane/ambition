"use client";

import { useMemo, useState } from "react";
import { Printer, Search } from "lucide-react";
import { ProductPhoto } from "@/components/product-photo";
import { money, rate as rateText } from "@/lib/format";
import type { InStockItem } from "@/lib/inventory/instock";

/** "each", "per drum", "per bag". */
const perLabel = (unit: string) => (!unit || /^(each|ea)$/i.test(unit) ? "each" : `per ${unit.toLowerCase()}`);

/** "2026-12-31" → "Dec 31". */
const shortDay = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("en-US", { month: "short", day: "numeric" });

type Place = { name: string; state: string; address: string | null; phone: string | null };

/** The In stock & prices sheet: a clean page on white, the same on screen and on paper. */
export function InStockSheet({ place, items, cats, asOf }: { place: Place; items: InStockItem[]; cats: { id: string; name: string }[]; asOf: string }) {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const shown = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return items;
    return items.filter((i) => {
      const hay = `${i.name} ${i.sku}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
  }, [items, q]);
  const groups = cats.map((c) => ({ ...c, rows: shown.filter((i) => i.category === c.id) })).filter((g) => g.rows.length);

  // Photos load as they scroll into view; load them all first so every one makes it onto the paper.
  const print = async () => {
    setBusy(true);
    const imgs = Array.from(document.querySelectorAll<HTMLImageElement>(".ist img"));
    for (const i of imgs) i.loading = "eager";
    await Promise.race([
      Promise.all(imgs.map((i) => (i.complete ? Promise.resolve() : new Promise<void>((ok) => { i.addEventListener("load", () => ok(), { once: true }); i.addEventListener("error", () => ok(), { once: true }); })))),
      new Promise((ok) => setTimeout(ok, 8000)),
    ]);
    setBusy(false);
    window.print();
  };

  return (
    <>
      <div className="row no-print ist-tools">
        <label className="ist-search">
          <Search size={17} aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or part number" aria-label="Search" />
        </label>
        <button type="button" className="btn sm" onClick={print} disabled={busy}>
          <Printer size={16} /> {busy ? "Getting photos ready…" : q.trim() ? `Print these ${shown.length}` : "Print / save PDF"}
        </button>
      </div>

      <article className="paper ist">
        <header className="paper-head ist-head">
          <div className="col tight">
            <img src="/brand/logo-dark.png" alt="AMBIT Polyurethane" className="ist-logo" />
            <h1>{place.name}, {place.state}</h1>
            <div className="paper-sub">In stock &amp; prices{place.address ? ` · ${place.address.replace(/\s*\n\s*/g, ", ")}` : ""}{place.phone ? ` · ${place.phone}` : ""}</div>
          </div>
          <dl className="paper-kv">
            <dt>As of</dt><dd>{asOf}</dd>
            <dt>Items</dt><dd>{shown.length}{q.trim() ? ` of ${items.length}` : ""}</dd>
          </dl>
        </header>

        {!groups.length ? (
          <p className="paper-notes">{q.trim() ? "Nothing in stock here matches that search." : "Nothing is in stock at this location right now."}</p>
        ) : (
          groups.map((g) => (
            <section key={g.id} className="ist-cat">
              <h2>{g.name}</h2>
              <ul className="ist-grid">
                {g.rows.map((i) => (
                  <li key={i.id} className="ist-row">
                    <ProductPhoto src={i.photo} alt={i.name} size={64} className="ist-ph" />
                    <div className="ist-main">
                      <div className="ist-name">{i.name}</div>
                      <div className="ist-sku">{i.sku}</div>
                      <div className="ist-count">
                        <b>{i.available.toLocaleString("en-US")}</b> in stock
                        {i.onShelf > i.available ? <span className="no-print"> · {(i.onShelf - i.available).toLocaleString("en-US")} more on orders</span> : null}
                      </div>
                    </div>
                    <div className="ist-price">
                      {i.price !== null ? (
                        <>
                          {i.sale ? <em className="ist-sale">Sale{i.sale.ends ? ` thru ${shortDay(i.sale.ends)}` : ""}</em> : null}
                          <b>{money(i.price)}</b>
                          <span>{perLabel(i.unit)}</span>
                          {i.sale?.was ? <span className="ist-was">Reg. {money(i.sale.was)}</span> : null}
                          {i.rate ? <span>{rateText(i.rate.price)} / {i.rate.basis === "lb" ? "lb" : "sq ft"}</span> : null}
                        </>
                      ) : i.rate ? (
                        <>
                          <b>{rateText(i.rate.price)}</b>
                          <span>per {i.rate.basis === "lb" ? "lb" : "sq ft"}</span>
                        </>
                      ) : (
                        <span className="ist-ask">{i.account ? "Account pricing" : "Ask for price"}</span>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))
        )}

        <p className="paper-foot">
          Counts are what this location has free to sell as of the time above and change during the day. Prices are AMBIT&apos;s standard prices before tax and freight; your account pricing may differ. &ldquo;Account pricing&rdquo; and &ldquo;Ask for price&rdquo; items are quoted by your AMBIT representative.
        </p>
      </article>
    </>
  );
}
