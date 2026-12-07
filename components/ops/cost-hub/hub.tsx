"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { HUB_TABS as TABS, type CostBook, type HubTab as TabKey, type ServiceTemplate } from "@/lib/ops/cost-hub";
import type { ProductCategory, WorkArea } from "@/lib/ops/defaults";
import { refreshAmbitPricing, restoreDefaultLabor, setupCostHub } from "@/app/(app)/ops/cost-hub/actions";
import { FoamTab } from "./foam-tab";
import { BattsTab } from "./batts-tab";
import { BlownTab } from "./blown-tab";
import { ItemsTab } from "./items-tab";
import { ServicesTab } from "./services-tab";
import { PackagesTab } from "./packages-tab";
import { ItemDialog } from "./item-dialog";
import { Note, useSave } from "./shared";



/** The first time: AMBIT's catalog with AMBIT's starting labor, or with the labor left for them to fill in. */
export function CostHubStart() {
  const { pending, msg, run } = useSave();
  return (
    <section className="ch-start">
      <b className="ch-start-h">How do you want to start?</b>
      <div className="ch-choices">
        <button type="button" className="ch-choice main" disabled={pending} onClick={() => run(() => setupCostHub(true))}>
          <b>{pending ? "Loading…" : "Use AMBIT's starting prices"}</b>
          <span>Change anything after.</span>
        </button>
        <button type="button" className="ch-choice" disabled={pending} onClick={() => run(() => setupCostHub(false))}>
          <b>Enter my own labor</b>
          <span>Products loaded, labor blank.</span>
        </button>
      </div>
      <Note msg={msg} />
    </section>
  );
}

export function CostHub({ book, tab, base, canEdit, own, services = [], areas = [], supplier = null, categories = [] }: { book: CostBook; tab: TabKey; base: string; canEdit: boolean; own: boolean; services?: ServiceTemplate[]; areas?: WorkArea[]; supplier?: string | null; categories?: ProductCategory[] }) {
  const [add, setAdd] = useState(false);
  const [sure, setSure] = useState(false);
  const dl = useSave();
  const px = useSave();
  // First-time setup: just the costs (the extra tools are in Settings › Cost HUB).
  const setup = base.startsWith("/ops/setup");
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
          <span className="row ch-acts" style={{ gap: 8 }}>
            {own && !sure ? <button type="button" className="btn sm dark" onClick={() => setSure(true)}>Use default labor entries</button> : null}
            {own && sure ? (
              <>
                <span className="tiny faint" style={{ alignSelf: "center" }}>Puts AMBIT&apos;s labor on every line, over what you typed.</span>
                <button type="button" className="btn sm" disabled={dl.pending} onClick={() => dl.run(() => restoreDefaultLabor(), "Done.", () => setSure(false))}>Yes, use it</button>
                <button type="button" className="btn sm dark" onClick={() => setSure(false)}>Cancel</button>
              </>
            ) : null}
            {setup ? null : <button type="button" className="btn sm dark" disabled={px.pending} onClick={() => px.run(() => refreshAmbitPricing())}>{px.pending ? "Updating…" : `Update costs from my ${supplier ?? "AMBIT"} prices`}</button>}
            {supplier || setup ? null : <Link href="/ops/settings/products" className="btn sm dark">AMBIT catalog</Link>}
            <button type="button" className="btn sm" onClick={() => setAdd(true)}><Plus size={15} /> Add item</button>
          </span>
        ) : null}
      </div>
      <Note msg={dl.msg} />
      <Note msg={px.msg} />
      {tab === "foam" ? <FoamTab book={book} canEdit={canEdit} areas={areas} /> : null}
      {tab === "batts" ? <BattsTab book={book} canEdit={canEdit} /> : null}
      {tab === "blown" ? <BlownTab book={book} canEdit={canEdit} families={["loose_fg", "loose_cell"]} /> : null}
      {tab === "netblow" ? <BlownTab book={book} canEdit={canEdit} families={["dense_fg", "dense_cell", "wet_cell"]} /> : null}
      {tab === "items" ? <ItemsTab book={book} canEdit={canEdit} areas={areas} categories={categories} /> : null}
      {tab === "services" ? <ServicesTab book={book} canEdit={canEdit} services={services} areas={areas} /> : null}
      {tab === "packages" ? <PackagesTab book={book} canEdit={canEdit} /> : null}
      {add ? <ItemDialog item={null} type={tab === "services" ? "service" : "product"} areas={areas} depths={book.depths} categories={categories} onClose={() => setAdd(false)} /> : null}
    </div>
  );
}
