"use client";

import { useState } from "react";
import { Pencil } from "lucide-react";
import type { CostBook, HubProduct } from "@/lib/ops/cost-hub";
import type { ProductCategory, WorkArea } from "@/lib/ops/defaults";
import { ItemDialog } from "./item-dialog";

/** The pencil beside any item on a Cost HUB tab: opens the whole item (name, SKU, costs, units, its chart, proposal wording). */
export function EditItem({ item, book, areas = [], categories = [] }: { item: HubProduct; book: CostBook; areas?: WorkArea[]; categories?: ProductCategory[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="iconbtn" aria-label={`Edit ${item.name}`} title={`Edit ${item.name}`} onClick={() => setOpen(true)}>
        <Pencil size={15} />
      </button>
      {open ? <ItemDialog item={item} type={item.item_type === "service" ? "service" : "product"} areas={areas} depths={book.depths} categories={categories} onClose={() => setOpen(false)} /> : null}
    </>
  );
}
