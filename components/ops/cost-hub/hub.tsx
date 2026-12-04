"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { HUB_TABS as TABS, type CostBook, type HubTab as TabKey, type ServiceTemplate } from "@/lib/ops/cost-hub";
import type { WorkArea } from "@/lib/ops/defaults";
import { refreshAmbitPricing, restoreDefaultLabor, setupCostHub } from "@/app/(app)/ops/cost-hub/actions";
import { FoamTab } from "./foam-tab";
import { BattsTab } from "./batts-tab";
import { BlownTab } from "./blown-tab";
import { ItemsTab } from "./items-tab";
import { ServicesTab } from "./services-tab";
import { PackagesTab } from "./packages-tab";
import { ItemDialog } from "./item-dialog";
import { Note, useSave } from "./shared";



/** The first time: AMBIT's catalog and starting numbers, with or without AMBIT's default labor. */
export function CostHubStart() {
  const { pending, msg, run } = useSave();
  return (
    <section className="card col ch-start" style={{ gap: 12 }}>
      <b className="ch-title">Start with AMBIT&apos;s default labor</b>
      <span className="small muted">
        Foam at $475 a set (shown per sq ft, board ft or set), batts $0.07 to $0.10 per sq ft plus $0.03 to face staple, blown-in by the R-value, net and blow $0.06 plus mesh $0.04, air seal $0.04, removals $0.12 and $0.18. Waste 10%. Margin 50% foam, 40% fiberglass, cellulose and rock wool, 45% everything else.
      </span>
      <span className="small muted">Either way we load your spray foam depths, every Knauf batt, Jet Stream ULTRA, cellulose, caulk, can foam, mesh, poly, removals and 30 net &amp; blow packages, with your AMBIT invoice costs where you have them.</span>
      <div className="row wrap" style={{ gap: 8 }}>
        <button type="button" className="btn" disabled={pending} onClick={() => run(() => setupCostHub(true))}>{pending ? "Loading…" : "Use default labor entries"}</button>
        <button type="button" className="btn dark" disabled={pending} onClick={() => run(() => setupCostHub(false))}>I&apos;ll enter my own</button>
      </div>
      <Note msg={msg} />
    </section>
  );
}

export function CostHub({ book, tab, base, canEdit, own, services = [], areas = [], supplier = null }: { book: CostBook; tab: TabKey; base: string; canEdit: boolean; own: boolean; services?: ServiceTemplate[]; areas?: WorkArea[]; supplier?: string | null }) {
  const [add, setAdd] = useState(false);
  const [sure, setSure] = useState(false);
  const dl = useSave();
  const px = useSave();
  return (
    <div className="col" style={{ gap: 14 }}>
      <div className="row wrap between" style={{ gap: 8, alignItems: "center" }}>
        <nav className="ch-tabs" aria-label="Cost HUB sections">
          {TABS.map((t) => (
            <Link key={t.key} href={`${base}?tab=${t.key}`} scroll={false} className={`chip sm${tab === t.key ? " on" : ""}`} aria-current={tab === t.key ? "page" : undefined}>
              {t.label}
            </Link>
          ))}
        </nav>
        {canEdit ? (
          <span className="row" style={{ gap: 8 }}>
            {own && !sure ? <button type="button" className="btn sm dark" onClick={() => setSure(true)}>Use default labor entries</button> : null}
            {own && sure ? (
              <>
                <span className="tiny faint" style={{ alignSelf: "center" }}>Puts AMBIT&apos;s labor on every line, over what you typed.</span>
                <button type="button" className="btn sm" disabled={dl.pending} onClick={() => dl.run(() => restoreDefaultLabor(), "Done.", () => setSure(false))}>Yes, use it</button>
                <button type="button" className="btn sm dark" onClick={() => setSure(false)}>Cancel</button>
              </>
            ) : null}
            <button type="button" className="btn sm dark" disabled={px.pending} onClick={() => px.run(() => refreshAmbitPricing())}>{px.pending ? "Updating…" : `Update costs from my ${supplier ?? "AMBIT"} prices`}</button>
            {supplier ? null : <Link href="/ops/settings/products" className="btn sm dark">AMBIT catalog</Link>}
            <button type="button" className="btn sm" onClick={() => setAdd(true)}><Plus size={15} /> Add item</button>
          </span>
        ) : null}
      </div>
      <Note msg={dl.msg} />
      <Note msg={px.msg} />
      {tab === "foam" ? <FoamTab book={book} canEdit={canEdit} /> : null}
      {tab === "batts" ? <BattsTab book={book} canEdit={canEdit} /> : null}
      {tab === "blown" ? <BlownTab book={book} canEdit={canEdit} families={["loose_fg", "loose_cell"]} intro="Attic loose-fill: labor per sq ft by R-value, and the bags it takes from the maker's chart (Knauf Jet Stream ULTRA; Greenfiber for cellulose). Change any coverage to match the product you blow." /> : null}
      {tab === "netblow" ? <BlownTab book={book} canEdit={canEdit} families={["dense_fg", "dense_cell", "wet_cell"]} intro="Dense pack walls and mid floors by framing, and wet spray cellulose. Net & blow labor is $0.06 a sq ft to start; mesh ($0.04) and air seal are their own items, and the Item packages put them together." /> : null}
      {tab === "items" ? <ItemsTab book={book} canEdit={canEdit} /> : null}
      {tab === "services" ? <ServicesTab book={book} canEdit={canEdit} services={services} areas={areas} /> : null}
      {tab === "packages" ? <PackagesTab book={book} canEdit={canEdit} /> : null}
      {add ? <ItemDialog item={null} type={tab === "services" ? "service" : "product"} onClose={() => setAdd(false)} /> : null}
    </div>
  );
}
