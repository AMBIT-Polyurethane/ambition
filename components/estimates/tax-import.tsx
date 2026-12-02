"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CircleAlert, CircleCheck, FileUp, LoaderCircle } from "lucide-react";
import { importTaxRates } from "@/app/(app)/estimates/actions";

/** One CSV line into fields (handles "quoted, commas"). */
function fields(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ",") { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

/**
 * Avalara's free monthly rate table (one state per file): State, ZipCode, TaxRegionName, EstimatedCombinedRate, ...
 * The combined rate is a decimal (0.0825); it's saved as a percent (8.25).
 */
function parseAvalara(text: string): { state: string; rows: { zip: string; rate: number; label: string }[] } | string {
  const lines = text.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return "That file is empty.";
  const head = fields(lines[0]).map((h) => h.toLowerCase().replace(/[^a-z]/g, ""));
  const at = (...names: string[]) => head.findIndex((h) => names.includes(h));
  const iZip = at("zipcode", "zip", "postalcode");
  const iRate = at("estimatedcombinedrate", "combinedrate", "totalrate", "rate");
  const iState = at("state", "statecode");
  const iName = at("taxregionname", "region", "city");
  if (iZip < 0 || iRate < 0) return "That doesn't look like Avalara's rate table (no ZipCode / EstimatedCombinedRate columns).";
  const rows: { zip: string; rate: number; label: string }[] = [];
  const states = new Map<string, number>();
  for (const l of lines.slice(1)) {
    const f = fields(l);
    const zip = (f[iZip] ?? "").replace(/\D/g, "").padStart(5, "0").slice(0, 5);
    let rate = Number((f[iRate] ?? "").replace(/[%\s]/g, ""));
    if (!/^\d{5}$/.test(zip) || !Number.isFinite(rate)) continue;
    if (rate < 1) rate = rate * 100; // 0.0825 -> 8.25
    const st = iState >= 0 ? (f[iState] ?? "").toUpperCase().slice(0, 2) : "";
    if (st) states.set(st, (states.get(st) ?? 0) + 1);
    rows.push({ zip, rate: Math.round(rate * 10000) / 10000, label: [st, iName >= 0 ? f[iName] : ""].filter(Boolean).join(" · ") });
  }
  if (!rows.length) return "No ZIP rates found in that file.";
  const state = [...states.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "";
  return { state, rows };
}

/** Accounting / admins: upload Avalara's monthly rate table for each state; each ZIP's rate is replaced. */
export function TaxImport() {
  const router = useRouter();
  const [msgs, setMsgs] = useState<{ ok: boolean; text: string }[]>([]);
  const [pending, go] = useTransition();
  const run = (files: FileList | null) => {
    if (!files?.length) return;
    setMsgs([]);
    go(async () => {
      const out: { ok: boolean; text: string }[] = [];
      for (const file of Array.from(files)) {
        const parsed = parseAvalara(await file.text());
        if (typeof parsed === "string") { out.push({ ok: false, text: `${file.name}: ${parsed}` }); continue; }
        const r = await importTaxRates({ state: parsed.state, file: file.name, rows: parsed.rows });
        out.push(r.ok ? { ok: true, text: `${file.name}: ${r.rows.toLocaleString("en-US")} ZIP rates${parsed.state ? ` for ${parsed.state}` : ""} saved.` } : { ok: false, text: `${file.name}: ${r.error}` });
      }
      setMsgs(out);
      router.refresh();
    });
  };
  return (
    <section className="card col" style={{ gap: 10 }}>
      <b>Load ZIP rates from Avalara</b>
      <span className="small muted">
        Download each state&apos;s free rate table from Avalara (a CSV, updated monthly) and drop it here. Every ZIP in the file gets its combined rate (state + county + city + special).
        Do it again each month to stay current.
      </span>
      <label className="btn sm" style={{ alignSelf: "flex-start", cursor: pending ? "wait" : "pointer" }}>
        {pending ? <LoaderCircle size={16} className="spin" /> : <FileUp size={16} />} {pending ? "Loading…" : "Choose the CSV file(s)"}
        <input type="file" accept=".csv,text/csv" multiple hidden disabled={pending} onChange={(e) => { run(e.target.files); e.target.value = ""; }} />
      </label>
      {msgs.map((m, i) => (
        <div key={i} className={`alert ${m.ok ? "ok" : "err"} small`}>{m.ok ? <CircleCheck size={16} /> : <CircleAlert size={16} />}<span>{m.text}</span></div>
      ))}
    </section>
  );
}
