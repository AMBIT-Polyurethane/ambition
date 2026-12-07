"use client";

import { useState } from "react";
import { Check, Pencil, Plus, Trash2, X } from "lucide-react";
import { addCategory, editCategory } from "@/app/(app)/ops/cost-hub/actions";
import type { ProductCategory } from "@/lib/ops/defaults";
import { Note, useSave } from "./shared";

/** The contractor's own product categories: add, rename, remove (its items move to Other). */
export function CategoriesCard({ categories, counts, canEdit, only }: { categories: ProductCategory[]; counts: Record<string, number>; canEdit: boolean; only?: boolean }) {
  const { pending, msg, run } = useSave();
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const [label, setLabel] = useState("");
  return (
    <section className="card col" style={{ gap: 10 }}>
      <div className="row between">
        <b>{only ? "This category" : "Your product categories"}</b>
        <span className="tiny faint">{only ? "Rename it, or remove it (its items move to Other)" : "Each gets its own tab above"}</span>
      </div>
      {categories.length ? (
        <div className="col" style={{ gap: 6 }}>
          {categories.map((c) => (
            <div key={c.key} className="row" style={{ gap: 8, alignItems: "center" }}>
              {editing === c.key ? (
                <>
                  <input className="input sm grow" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={40} aria-label="Category name" autoFocus />
                  <button type="button" className="iconbtn" disabled={pending || !label.trim()} aria-label="Save the name" onClick={() => run(() => editCategory(c.key, label), "Renamed.", (r) => r.ok && setEditing(null))}><Check size={15} /></button>
                  <button type="button" className="iconbtn" aria-label="Cancel" onClick={() => setEditing(null)}><X size={15} /></button>
                </>
              ) : (
                <>
                  <span className="grow">{c.label} <span className="tiny faint">· {counts[c.key] ?? 0} item{(counts[c.key] ?? 0) === 1 ? "" : "s"}</span></span>
                  {canEdit ? (
                    <>
                      <button type="button" className="iconbtn" aria-label={`Rename ${c.label}`} onClick={() => { setEditing(c.key); setLabel(c.label); }}><Pencil size={15} /></button>
                      <button
                        type="button"
                        className="iconbtn"
                        aria-label={`Remove ${c.label}`}
                        disabled={pending}
                        onClick={() => {
                          if ((counts[c.key] ?? 0) && !window.confirm(`Remove ${c.label}? Its ${counts[c.key]} item(s) move to Other.`)) return;
                          run(() => editCategory(c.key, null), "Removed.");
                        }}
                      >
                        <Trash2 size={15} />
                      </button>
                    </>
                  ) : null}
                </>
              )}
            </div>
          ))}
        </div>
      ) : (
        <span className="small muted">None yet. Add one here, or with &ldquo;+ New category&rdquo; when you add an item.</span>
      )}
      {canEdit && !only ? (
        <div className="row" style={{ gap: 8 }}>
          <input className="input sm grow" value={name} onChange={(e) => setName(e.target.value)} placeholder="Radiant barrier" maxLength={40} aria-label="New category name" />
          <button type="button" className="btn sm" disabled={pending || !name.trim()} onClick={() => run(() => addCategory(name), "Category added.", (r) => r.ok && setName(""))}><Plus size={15} /> Add a category</button>
        </div>
      ) : null}
      <Note msg={msg} />
    </section>
  );
}
