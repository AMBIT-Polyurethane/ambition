"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Plus, Wrench } from "lucide-react";
import { kindLabel, type Equipment } from "@/lib/ops/equipment";
import type { LibEntry } from "@/lib/ops/equipment-library";
import { EquipDialog, ICON } from "./equip-dialog";

// Everything on each rig (0138): the proportioners from rig setup show up by themselves; add the generator,
// compressor, guns, transfer pumps and the truck or trailer from AMBIT's equipment library.
export function RigEquipment({ rigs, equipment, custom }: { rigs: { id: string; name: string }[]; equipment: Equipment[]; custom: LibEntry[] }) {
  const [dlg, setDlg] = useState<{ e: Equipment | null; rig: string | null } | null>(null);
  if (!rigs.length) return null;
  return (
    <section className="col" style={{ gap: 10 }}>
      <div className="row between" style={{ gap: 8, alignItems: "center" }}>
        <b style={{ fontSize: 17 }}><Wrench size={17} style={{ verticalAlign: -3 }} /> Equipment on each rig</b>
        <Link href="/ops/equipment" className="tiny">Equipment &amp; maintenance <ChevronRight size={12} style={{ verticalAlign: -2 }} /></Link>
      </div>
      <p className="small muted" style={{ margin: 0 }}>Pick each machine from AMBIT&apos;s equipment library (or type your own). Each one gets its usual maintenance schedule on the Equipment screen.</p>
      {rigs.map((r) => {
        const self = equipment.find((e) => e.rig_id === r.id) ?? null;
        const on = equipment.filter((e) => e.on_rig_id === r.id);
        return (
          <div key={r.id} className="card col re-rig" style={{ gap: 8 }}>
            <div className="row between" style={{ gap: 8, alignItems: "center" }}>
              <b>{r.name}</b>
              {self ? (
                <button type="button" className="tiny re-builder" onClick={() => setDlg({ e: self, rig: null })}>
                  {self.make ? `Built by ${self.make}${self.model ? ` (${self.model})` : ""}` : "Who built this rig?"}
                </button>
              ) : null}
            </div>
            <div className="re-list">
              {on.map((e) => {
                const Icon = ICON[e.kind] ?? Wrench;
                return (
                  <button key={e.id} type="button" className="re-item" onClick={() => setDlg({ e, rig: r.id })} title="Change it">
                    <Icon size={15} aria-hidden="true" />
                    <span className="col tight" style={{ minWidth: 0 }}>
                      <span className="re-name">{[e.make, e.model].filter(Boolean).join(" ") || e.name}</span>
                      <span className="tiny faint">{kindLabel(e.kind)}</span>
                    </span>
                  </button>
                );
              })}
              <button type="button" className="re-item add" onClick={() => setDlg({ e: null, rig: r.id })}><Plus size={15} /> Add equipment</button>
            </div>
          </div>
        );
      })}
      {dlg ? <EquipDialog e={dlg.e} rigs={rigs} custom={custom} presetRig={dlg.rig} presetKind="generator" onClose={() => setDlg(null)} /> : null}
    </section>
  );
}
