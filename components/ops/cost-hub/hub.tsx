"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { HUB_TABS as TABS, type CostBook, type HubTab as TabKey, type ServiceTemplate } from "@/lib/ops/cost-hub";
import type { ProductCategory, WorkArea } from "@/lib/ops/defaults";
import { useRouter } from "next/navigation";
import { addCategory, refreshAmbitPricing, restoreDefaultLabor, setupCostHub } from "@/app/(app)/ops/cost-hub/actions";
import { isOwnCategory, usesChart, type HubProduct } from "@/lib/ops/cost-hub";
import { CategoriesCard } from "./categories";
import { isOtherItem } from "./items-tab";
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

/** Loose fill priced from its own coverage chart: listed on the Blown-in tab. */
const looseChart = (book: CostBook) => (p: HubProduct) => p.active && p.item_type === "product" && !p.family && ["cellulose", "fiberglass", "rock_wool"].includes(p.category ?? "") && usesChart(book, p);

export function CostHub({ book, tab, base, canEdit, own, services = [], areas = [], supplier = null, categories = [] }: { book: CostBook; tab: TabKey | `cat:${string}`; base: string; canEdit: boolean; own: boolean; services?: ServiceTemplate[]; areas?: WorkArea[]; supplier?: string | null; categories?: ProductCategory[] }) {
  const [add, setAdd] = useState(false);
  const [newCat, setNewCat] = useState<string | null>(null);
  const catAdd = useSave();
  const router = useRouter();
  const catKey = tab.startsWith("cat:") ? tab.slice(4) : null;
  const cat = catKey ? categories.find((c) => c.key === catKey) ?? null : null;
  const counts = Object.fromEntries(categories.map((c) => [c.key, book.products.filter((p) => p.active && p.category === c.key).length]));
  const loose = looseChart(book);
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
            <span key={t.key} style={{ display: "contents" }}>
              <Link href={`${base}?tab=${t.key}`} scroll={false} className={`chip sm${tab === t.key ? " on" : ""}`} aria-current={tab === t.key ? "page" : undefined}>
                {t.label}
              </Link>
              {/* Their own categories sit right after Air seal, mesh & poly. */}
              {t.key === "items"
                ? categories.map((c) => (
                    <Link key={c.key} href={`${base}?tab=cat:${c.key}`} scroll={false} className={`chip sm${tab === `cat:${c.key}` ? " on" : ""}`} aria-current={tab === `cat:${c.key}` ? "page" : undefined}>
                      {c.label}
                    </Link>
                  ))
                : null}
            </span>
          ))}
          {canEdit ? (
            newCat === null ? (
              <button type="button" className="chip sm q-new" onClick={() => setNewCat("")}><Plus size={13} /> Category</button>
            ) : (
              <span className="row" style={{ gap: 6 }}>
                <input className="input sm" style={{ width: 170 }} value={newCat} onChange={(e) => setNewCat(e.target.value)} placeholder="Radiant barrier" maxLength={40} autoFocus aria-label="New category name" />
                <button
                  type="button"
                  className="btn sm"
                  disabled={catAdd.pending || !newCat.trim()}
                  onClick={() =>
                    catAdd.run(() => addCategory(newCat), "Category added.", (r) => {
                      if (!r.ok) return;
                      setNewCat(null);
                      const k = (r as { key?: string }).key;
                      if (k) router.push(`${base}?tab=cat:${k}`, { scroll: false });
                    })
                  }
                >
                  Add
                </button>
                <button type="button" className="btn sm ghost" onClick={() => setNewCat(null)}>Cancel</button>
              </span>
            )
          ) : null}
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
      <Note msg={catAdd.msg} />
      {tab === "foam" ? <FoamTab book={book} canEdit={canEdit} areas={areas} categories={categories} /> : null}
      {tab === "batts" ? <BattsTab book={book} canEdit={canEdit} areas={areas} categories={categories} /> : null}
      {tab === "blown" ? <BlownTab book={book} canEdit={canEdit} families={["loose_fg", "loose_cell"]} services={services} areas={areas} categories={categories} /> : null}
      {tab === "blown" && book.products.some(loose) ? (
        <ItemsTab book={book} canEdit={canEdit} areas={areas} categories={categories} filter={loose} title="Blown-in with your own coverage chart" note="Loose fill priced from its own chart: each row's depth, R-value, labor and coverage. The pencil opens the item and its chart." addCategory="cellulose" />
      ) : null}
      {tab === "netblow" ? <BlownTab book={book} canEdit={canEdit} families={["dense_fg", "dense_cell", "wet_cell"]} services={services} areas={areas} categories={categories} /> : null}
      {tab === "items" ? <ItemsTab book={book} canEdit={canEdit} areas={areas} categories={categories} filter={(p) => isOtherItem(p) && !isOwnCategory(p.category) && !loose(p)} /> : null}
      {tab === "items" ? <CategoriesCard categories={categories} counts={counts} canEdit={canEdit} /> : null}
      {cat ? (
        <>
          <ItemsTab book={book} canEdit={canEdit} areas={areas} categories={categories} filter={(p) => p.active && p.item_type === "product" && p.category === cat.key} title={cat.label} note={`Everything in your ${cat.label} category. Add item puts a new one here.`} addCategory={cat.key} />
          <CategoriesCard categories={[cat]} counts={counts} canEdit={canEdit} only />
        </>
      ) : catKey ? <div className="card small muted">That category was removed.</div> : null}
      {tab === "services" ? <ServicesTab book={book} canEdit={canEdit} services={services} areas={areas} /> : null}
      {tab === "packages" ? <PackagesTab book={book} canEdit={canEdit} /> : null}
      {add ? <ItemDialog item={null} type={tab === "services" ? "service" : "product"} areas={areas} depths={book.depths} categories={categories} startCategory={cat?.key ?? (tab === "blown" ? "cellulose" : undefined)} onClose={() => setAdd(false)} /> : null}
    </div>
  );
}
