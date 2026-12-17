"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import {
  AlertTriangle,
  BookmarkPlus,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleCheck,
  Copy,
  ExternalLink,
  FileDown,
  FileSignature,
  GripVertical,
  Handshake,
  Layers,
  LoaderCircle,
  MessageSquare,
  MoreHorizontal,
  Package,
  Plus,
  Ruler,
  Send,
  ShieldAlert,
  ShoppingCart,
  Trash2,
  X,
} from "lucide-react";
import {
  KIND_LABEL,
  isFoamKind,
  lineArea,
  lineMath,
  measureFor,
  money,
  newLine,
  pct,
  priceLines,
  psfOf,
  quoteTotals,
  combineAlike,
  discountName,
  surchargeName,
  type QLine,
  type QOption,
  type QProduct,
  type QuoteParams,
} from "@/lib/ops/quote-calc";
import { atticRs, chartFor, wallFramings } from "@/lib/ops/coverage";
import { ItemDialog } from "@/components/ops/cost-hub/item-dialog";
import { addWorkArea, saveAreaText, saveServiceText } from "@/app/(app)/ops/cost-hub/actions";
import { ANY_AREA, areaTemplate, toTemplate } from "@/lib/ops/area-text";
import { scopeText } from "@/lib/ops/proposal";
import { BATT_MAKERS, battMaker, battMakerLabel, FAMILY_LABEL, FOAM_COMMON, categoryLabel, ccR, chartOf, chartRow, chartStart, isFamily, isOwnCategory, stockCost, usesChart, fillDescription, itemMargin, ocR, packageMath, perSqft, priceAt, proposalName, type CostBook, type HubProduct, type ServiceTemplate } from "@/lib/ops/cost-hub";
import type { LaborRate, ProductCategory, WorkArea } from "@/lib/ops/defaults";
import { addressLine } from "@/lib/ops/crm";
import { NewAddress } from "@/components/ops/job-address";
import { dateShort, dateTime } from "@/lib/format";
import { Submit } from "@/components/forms";
import { approveQuote, attachReport, copyQuote, deletePackage, deleteQuote, saveQuote, savePackage, sendQuote, setBidStyle, takeoffLines, type QuoteFields, type QuoteRow } from "../actions";
import { makeJob, markSold } from "../../schedule/actions";

type Customer = { id: string; name: string; phone: string | null; email: string | null; kind: string; price_level: string; tax_exempt: boolean; properties: { id: string; label: string | null; street: string | null; city: string | null; state: string | null; zip: string | null }[] };
type Settings = { labor: LaborRate[]; builder_margin: number | null; work_areas: WorkArea[]; min_job: number | null; quote_days: number; target_margin: number | null; floor_margin: number | null; product_categories?: ProductCategory[] };
type Pkg = { id: string; name: string; lines: Partial<QLine>[] };
type Can = { edit: boolean; approve: boolean; remove: boolean; order: boolean; /** Owner / office: add to the Cost HUB and the work areas from here. */ hub?: boolean };

const GROUPS: { title: string; kinds: string[] }[] = [
  { title: "Spray foam", kinds: ["foam_oc", "foam_cc", "foam_roof", "foam_other"] },
  { title: "Blown-in", kinds: ["blown"] },
  { title: "Batts", kinds: ["batt"] },
  { title: "Coatings", kinds: ["coating", "intumescent"] },
  { title: "Air seal, mesh & poly", kinds: ["coverage"] },
  { title: "Supplies", kinds: ["supply", "bibs_mesh", "other"] },
  { title: "Services", kinds: ["service"] },
];
/** Batts split by manufacturer (Dec 16 2026): Owens Corning, Johns Manville, Knauf, CertainTeed, then the rest. */
const byMaker = <T extends { name: string }>(list: T[]) =>
  [...BATT_MAKERS.map((m) => m.key), "other" as const]
    .map((k) => ({ k, label: battMakerLabel(k), list: list.filter((x) => battMaker(x.name) === k) }))
    .filter((g) => g.list.length);
// Loose fill with its own coverage chart (0145) is blown-in too: cellulose with the cellulose, fiberglass and rock
// wool with the fiberglass.
const LOOSE_CAT: Record<string, string> = { loose_cell: "cellulose", loose_fg: "fiberglass" };
const looseOf = (p: Pick<HubProduct, "category" | "family">) => (p.family === "loose_cell" || p.category === "cellulose" ? "loose_cell" : p.family === "loose_fg" || p.category === "fiberglass" || p.category === "rock_wool" ? "loose_fg" : null);
// Work with no product: labor only, or a credit.
const PLAIN: { kind: string; label: string; hint: string }[] = [
  { kind: "removal", label: "Insulation removal", hint: "Labor by the sq ft" },
  { kind: "air_seal", label: "Air sealing", hint: "Labor by the hour" },
  { kind: "labor", label: "Prep or other labor", hint: "By the hour" },
  { kind: "other", label: "Something else", hint: "Type a price" },
  { kind: "credit", label: "Credit or rebate", hint: "Takes money off" },
];

const FRIENDLY: Record<string, string> = {
  foam_oc: "Open cell spray foam",
  foam_cc: "Closed cell spray foam",
  foam_roof: "Spray foam roofing",
  foam_other: "Spray foam insulation",
  blown: "Blown-in fiberglass insulation",
  batt: "Fiberglass batt insulation",
  coating: "Roof coating",
  intumescent: "Intumescent (thermal barrier) coating",
  removal: "Remove existing insulation",
  coverage: "Material",
  service: "Service",
  air_seal: "Air sealing",
  labor: "Prep and labor",
  credit: "Credit",
  other: "Other",
};

const BACK_TO_DEFAULT: Partial<QLine> = { price_locked: false, rate: null, margin_pct: null };

const num = (v: number | null | undefined, d = 0) => (v === null || v === undefined || !Number.isFinite(v) ? "–" : v.toLocaleString("en-US", { maximumFractionDigits: d, minimumFractionDigits: 0 }));

/** A number box that keeps what you type and reports a number (or blank). */
function NumBox({ value, onChange, placeholder, step, label, suffix, disabled, width, bare }: { value: number | null; onChange: (v: number | null) => void; placeholder?: string; step?: string; label: string; suffix?: string; disabled?: boolean; width?: number; bare?: boolean }) {
  const [text, setText] = useState(value === null || value === undefined ? "" : String(value));
  const last = useRef(value);
  useEffect(() => {
    if (value !== last.current) {
      last.current = value;
      setText(value === null || value === undefined ? "" : String(value));
    }
  }, [value]);
  return (
    <label className="field q-num" style={width ? { maxWidth: width } : undefined}>
      {bare ? null : <span className="label">{label}</span>}
      <span className="q-num-in">
        <input
          className="input sm"
          aria-label={bare ? label : undefined}
          inputMode="decimal"
          value={text}
          placeholder={placeholder}
          step={step}
          disabled={disabled}
          onChange={(e) => {
            const t = e.target.value.replace(/[$,\s]/g, "");
            setText(e.target.value);
            const v = t === "" ? null : Number(t);
            if (t === "" || Number.isFinite(v)) {
              last.current = v;
              onChange(v);
            }
          }}
        />
        {suffix ? <i>{suffix}</i> : null}
      </span>
    </label>
  );
}

/** One of a line's linked prices: shows the line's number; while typing, the line follows what's typed. */
function LinkBox({ label, value, on, onChange, prefix, suffix, digits, placeholder, tone, bare, title }: { label: string; value: number | null; on: boolean; onChange: (v: number | null) => void; prefix?: string; suffix?: string; digits: number; placeholder?: string; tone?: string; bare?: boolean; title?: string }) {
  const [text, setText] = useState<string | null>(null); // null = not typing: show the line's number
  const fresh = useRef(false);
  const fmt = (v: number | null) => (v === null || !Number.isFinite(v) ? "" : v.toLocaleString("en-US", { minimumFractionDigits: digits === 1 ? 0 : digits, maximumFractionDigits: digits }));
  return (
    <label className={`field q-num q-link${on ? " on" : ""}${prefix ? " pre" : ""}${tone ? ` ${tone}` : ""}${bare ? " bare" : ""}`} title={title}>
      {bare ? null : <span className="label">{label}{on ? <em> · set</em> : null}</span>}
      <span className="q-num-in">
        {prefix ? <b>{prefix}</b> : null}
        <input
          className="input sm"
          inputMode="decimal"
          value={text ?? fmt(value)}
          placeholder={placeholder}
          aria-label={label}
          onFocus={(e) => {
            setText(fmt(value));
            fresh.current = true;
            e.currentTarget.select();
          }}
          onMouseUp={(e) => {
            if (fresh.current) e.preventDefault(); // keep the whole number selected, so typing replaces it
            fresh.current = false;
          }}
          onChange={(e) => {
            fresh.current = false;
            setText(e.target.value);
            const t = e.target.value.replace(/[$,%\s]/g, "");
            if (t === "") return onChange(null);
            const v = Number(t);
            if (Number.isFinite(v) && v >= 0) onChange(v);
          }}
          onBlur={() => setText(null)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              e.currentTarget.blur();
            }
          }}
        />
        {suffix ? <i>{suffix}</i> : null}
      </span>
    </label>
  );
}

export function QuoteEditor(props: {
  quote: QuoteRow;
  options: QOption[];
  lines: QLine[];
  products: QProduct[];
  customer: Customer | null;
  lead: { id: string; number: number; title: string | null; stage: string } | null;
  settings: Settings;
  reps: { id: string; name: string }[];
  packages: Pkg[];
  takeoffs: { id: string; name: string; customer: string | null; updated_at: string }[];
  link: string | null;
  can: Can;
  emailReady: boolean;
  me: string;
  job: { id: string; number: number } | null;
  canDispatch: boolean;
  /** The Cost HUB (0136): packages, services, labor by depth / R-value and each item's margin. */
  book: CostBook | null;
  /** Quote services (0137): "Closed Cell Foam Insulation" and the like, with their descriptions. */
  services: ServiceTemplate[];
}) {
  const q = props.quote;
  const book = props.book && props.book.ready ? props.book : null;
  const hubOf = (id: string | null) => (book && id ? book.products.find((x) => x.id === id) ?? null : null);
  const st = props.settings;
  const readOnly = !props.can.edit;
  // Job addresses typed in on this quote (Dec 17 2026): saved to the customer, listed with the ones they had.
  const [newProps, setNewProps] = useState<Customer["properties"]>([]);
  const [addingAddr, setAddingAddr] = useState(false);
  const jobProps = [...(props.customer?.properties ?? []), ...newProps];
  const [fields, setFields] = useState<QuoteFields>({
    title: q.title,
    property_id: q.property_id,
    price_level: q.price_level,
    target_margin: q.target_margin,
    floor_margin: q.floor_margin,
    burden_pct: q.burden_pct,
    tax_rate: q.tax_rate,
    tax_labor: q.tax_labor,
    tax_exempt: q.tax_exempt,
    deposit_pct: q.deposit_pct,
    surcharge_pct: q.surcharge_pct ?? null,
    surcharge_show: q.surcharge_show !== false,
    surcharge_label: q.surcharge_label ?? null,
    discount_pct: q.discount_pct ?? null,
    discount_label: q.discount_label ?? null,
    intro: q.intro,
    terms: q.terms,
    rep_id: q.rep_id,
  });
  const [options, setOptions] = useState<QOption[]>(props.options.length ? props.options : [{ id: crypto.randomUUID(), name: "Option 1", note: null, sort: 0 }]);
  const [lines, setLines] = useState<QLine[]>(props.lines);
  const [optId, setOptId] = useState(options[0].id);
  const [open, setOpen] = useState<string | null>(null);
  const [save, setSave] = useState<{ state: "idle" | "saving" | "saved" | "error"; at?: string; error?: string }>({ state: "idle" });
  const [needsOk, setNeedsOk] = useState(q.needs_approval && !q.approved_at);
  const [picker, setPicker] = useState<{ addon: boolean } | null>(null);
  const [sendOpen, setSendOpen] = useState<false | "lump" | "lines">(false);
  const [soldOpen, setSoldOpen] = useState(false);
  const [pkgOpen, setPkgOpen] = useState(false);
  const [toOpen, setToOpen] = useState(false);
  // The takeoff report attached for the customer (0162).
  const [report, setReport] = useState<{ id: string | null; measures: boolean }>({ id: q.report_takeoff_id ?? null, measures: q.report_measures !== false });
  const [reportOpen, setReportOpen] = useState(false);
  const [packages, setPackages] = useState(props.packages);
  const [status, setStatus] = useState(q.status);
  const [link, setLink] = useState(props.link);
  const [lastArea, setLastArea] = useState<string | null>(null);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [, start] = useTransition();

  const products = useMemo(() => new Map(props.products.map((p) => [p.id, p])), [props.products]);
  const params: QuoteParams = useMemo(
    () => ({
      price_level: fields.price_level,
      target_margin: fields.target_margin,
      floor_margin: fields.floor_margin,
      burden_pct: fields.burden_pct,
      tax_rate: fields.tax_rate,
      tax_labor: fields.tax_labor,
      tax_exempt: fields.tax_exempt,
      deposit_pct: fields.deposit_pct,
      min_job: st.min_job,
      surcharge_pct: fields.surcharge_pct ?? null,
      surcharge_show: fields.surcharge_show !== false,
      surcharge_label: fields.surcharge_label ?? null,
      discount_pct: fields.discount_pct ?? null,
      discount_label: fields.discount_label ?? null,
    }),
    [fields, st.min_job],
  );
  const priced = useMemo(() => priceLines(lines, products, st, params, book), [lines, products, st, params, book]);
  const totals = useMemo(() => quoteTotals(options, priced, params), [options, priced, params]);
  const math = (l: QLine) => lineMath(l, l.product_id ? products.get(l.product_id) ?? null : null, st, params, book);
  // Work areas: the saved list, plus any added from this quote (before the page reloads them).
  const [moreAreas, setMoreAreas] = useState<WorkArea[]>([]);
  const workAreas = useMemo(() => [...st.work_areas, ...moreAreas.filter((a) => !st.work_areas.some((x) => x.code === a.code))], [st.work_areas, moreAreas]);
  const areaName = (code: string | null) => (code ? workAreas.find((a) => a.code === code)?.name ?? code : "No work area");
  const [newArea, setNewArea] = useState<null | { lineId: string | null }>(null);
  const [newItem, setNewItem] = useState<null | { addon: boolean; type: "product" | "service"; name: string }>(null);
  const [editItem, setEditItem] = useState<HubProduct | null>(null);
  // "View as" (0146): line items (a price on every line) or a lump sum (one table, one description, one price).
  const [style, setStyle] = useState<"lines" | "lump">(q.bid_style === "lump" ? "lump" : "lines");
  const cats = st.product_categories ?? [];
  const [pendingAdd, setPendingAdd] = useState<null | { id: string; addon: boolean }>(null);
  const [pendingArea, setPendingArea] = useState<null | { lineId: string; code: string }>(null);
  const [priceEdit, setPriceEdit] = useState<string | null>(null);
  // Typed wording: ask once whether it should be the item's own wording from now on.
  const [ask, setAsk] = useState<Record<string, boolean>>({});
  const [askNote, setAskNote] = useState<{ id: string; ok: boolean; text: string } | null>(null);
  const [asking, startAsk] = useTransition();
  const lineEls = useRef<Record<string, HTMLDivElement | null>>({});
  // Dragging lines between options, the line(s) that just landed, a short note, and the "How much?" box (Dec 16 2026).
  const [drag, setDrag] = useState<string[] | null>(null);
  const [dropAt, setDropAt] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ ids: string[]; at: number } | null>(null);
  const [note, setNote] = useState<{ text: string; go?: string | null; at: number } | null>(null);
  const [quick, setQuick] = useState<string | null>(null);
  const quickRef = useRef<HTMLDivElement>(null);
  const addonsRef = useRef<HTMLElement>(null);
  const groupEls = useRef<Record<string, HTMLDivElement | null>>({});
  useEffect(() => {
    if (!flash) return;
    const t = setTimeout(() => setFlash(null), 2400);
    return () => clearTimeout(t);
  }, [flash]);
  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), 6000);
    return () => clearTimeout(t);
  }, [note]);
  useEffect(() => {
    if (!quick) return;
    const r = requestAnimationFrame(() => {
      const box = quickRef.current;
      const name = box?.querySelector<HTMLInputElement>("input[data-name]");
      const el = name && !name.value ? name : box?.querySelector<HTMLInputElement>(".q-quick-size input:not([disabled])") ?? name;
      el?.focus();
      el?.select();
    });
    return () => cancelAnimationFrame(r);
  }, [quick]);
  const router = useRouter();

  // ---------------------------------------------------------------- saving (a moment after each change)
  const doSave = async () => {
    dirty.current = false;
    setSave({ state: "saving" });
    const r = await saveQuote(q.id, { fields, options, lines });
    if (!r.ok) {
      setSave({ state: "error", error: r.error });
      return;
    }
    setNeedsOk(!!r.needsApproval);
    setSave({ state: "saved", at: r.at });
  };
  useEffect(() => {
    if (readOnly || !dirty.current) return;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void doSave(), 900);
    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fields, options, lines]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (dirty.current || save.state === "saving") {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [save.state]);

  const touch = () => {
    dirty.current = true;
  };
  const setF = (patch: Partial<QuoteFields>) => {
    touch();
    setFields((f) => ({ ...f, ...patch }));
  };
  const setLine = (id: string, patch: Partial<QLine>) => {
    touch();
    setLines((ls) => ls.map((l) => (l.id === id ? withDescription(l, withR(l, patch)) : l)));
  };
  /** Spray foam's R-value at a depth: the Cost HUB's row for that product (the contractor's own numbers), else the
   * published values for AMBI-SEAL 5.0 (open cell) and AMBI-TITE 204 HFO (closed cell). */
  const rFor = (productId: string | null, kind: string, depth: number | null): number | null => {
    if (!depth || depth <= 0) return null;
    const row = productId && book ? book.depths.find((d) => d.product_id === productId && Math.abs(d.depth_in - depth) < 0.001 && d.r_value !== null) : null;
    if (row) return row.r_value;
    const k = (productId ? products.get(productId)?.kind : null) ?? kind;
    return k === "foam_oc" ? ocR(depth) : k === "foam_cc" ? ccR(depth) : null;
  };
  /** The R-value follows the depth (and the product), unless it was typed over. */
  const withR = (l: QLine, patch: Partial<QLine>): Partial<QLine> => {
    if ("r_value" in patch || !("depth_in" in patch || "product_id" in patch)) return patch;
    const next = { ...l, ...patch };
    if (!isFoamKind((next.product_id ? products.get(next.product_id)?.kind : null) ?? next.kind)) return patch;
    const was = rFor(l.product_id, l.kind, l.depth_in);
    const following = l.r_value === null || l.r_value === undefined || (was !== null && Math.abs(l.r_value - was) < 0.05);
    return following ? { ...patch, r_value: rFor(next.product_id, next.kind, next.depth_in) } : patch;
  };
  /** A service line's description follows its depth, area, product and R-value, until it's typed over. */
  const svcText = (l: QLine, which?: number) => {
    const svc = l.service_id ? props.services.find((x) => x.id === l.service_id) : null;
    if (!svc) return [];
    const hp = hubOf(l.product_id);
    const pkg = l.package_id && book ? book.packages.find((k) => k.id === l.package_id) : null;
    const an = workAreas.find((a) => a.code === l.area_code)?.name ?? l.area_code ?? "";
    const v = { depth: l.depth_in, product: hp ? proposalName(hp) : null, area: an, code: l.area_code, r: l.r_value, facing: hp?.facing ?? null, pkg: pkg?.name ?? null };
    return (which === undefined ? svc.descriptions : svc.descriptions.slice(which, which + 1)).map((d) => fillDescription(d.text, v));
  };
  /** A product line's wording for its work area: the product's own (Cost HUB), else built in for spray foam. */
  const prodText = (l: QLine): string | null => {
    if (l.service_id || !l.product_id) return null;
    const hp = hubOf(l.product_id);
    const kind = hp?.kind ?? products.get(l.product_id)?.kind ?? l.kind;
    const tpl = areaTemplate({ kind, area_descriptions: hp?.area_descriptions ?? null }, l.area_code);
    if (!tpl) return null;
    const an = workAreas.find((a) => a.code === l.area_code)?.name ?? l.area_code ?? "";
    return fillDescription(tpl, { depth: l.depth_in, product: hp ? proposalName(hp) : null, area: an, code: l.area_code, r: l.r_value, facing: hp?.facing ?? null });
  };
  /** What the line's description is when nobody has typed over it. */
  const autoText = (l: QLine): string | null => (l.service_id ? svcText(l)[0] ?? null : prodText(l));
  const withDescription = (l: QLine, patch: Partial<QLine>): QLine => {
    const next = { ...l, ...patch };
    if ("description" in patch) return next;
    if (!["depth_in", "area_code", "product_id", "r_value", "package_id"].some((k) => k in patch)) return next;
    if (l.service_id) {
      const before = svcText(l);
      const i = before.findIndex((t) => t === (l.description ?? ""));
      if (i < 0 && l.description) return next; // typed over: leave it
      return { ...next, description: svcText(next, Math.max(0, i))[0] ?? next.description };
    }
    // A product line: its wording follows the work area, depth and R-value until it's typed over.
    if (l.description && l.description !== prodText(l)) return next;
    const t = prodText(next);
    return t ? { ...next, description: t } : next;
  };
  /** Done: fold the line up and keep it where the reader is. (Folding a tall line used to leave the screen on
   * whatever came after it, often the bottom of the page.) */
  const closeLine = (id: string) => {
    setOpen(null);
    setPriceEdit(null);
    requestAnimationFrame(() => lineEls.current[id]?.scrollIntoView({ block: "nearest" }));
  };
  /** A typed price: the line keeps that price and the margin follows it. Empty goes back to the Cost HUB's price. */
  const setPrice = (l: QLine, kind: string, v: number | null) => {
    if (v === null) {
      if (l.price_locked && kind !== "credit") setLine(l.id, { price_locked: false, rate: null });
      return;
    }
    const amt = Math.max(0, Math.round(v * 100) / 100);
    if (kind === "custom") {
      const n = l.qty && l.qty > 0 ? l.qty : 1;
      setLine(l.id, { qty: n, rate: Math.round((amt / n) * 10000) / 10000 });
    } else setLine(l.id, { price_locked: true, price: amt, rate: null, margin_pct: null });
  };
  /** Save typed wording as the item's (or the quote service's) own wording. */
  const saveWording = (l: QLine, where: "area" | "any" | "service" | "service_new") =>
    startAsk(async () => {
      const text = l.description ?? "";
      const an = l.area_code ? areaName(l.area_code).replace(/\b\w/g, (c) => c.toUpperCase()) : null;
      const r =
        where === "service" || where === "service_new"
          ? await saveServiceText(l.service_id!, where === "service" ? 0 : -1, toTemplate(text, { depth: l.depth_in, r: l.r_value, area: an }))
          : await saveAreaText(l.product_id!, where === "area" ? l.area_code ?? ANY_AREA : ANY_AREA, toTemplate(text, { depth: l.depth_in, r: l.r_value, area: where === "any" ? an : null }));
      if (!r.ok) return setAskNote({ id: l.id, ok: false, text: r.error });
      setAsk((a) => ({ ...a, [l.id]: false }));
      setAskNote({ id: l.id, ok: true, text: r.note ?? "Saved." });
      router.refresh();
    });
  const addLines = (add: QLine[]) => {
    touch();
    setLines((ls) => [...ls, ...add.map((l, i) => ({ ...l, sort: ls.length + i }))]);
  };
  const removeLine = (id: string) => {
    touch();
    setLines((ls) => ls.filter((l) => l.id !== id));
    if (open === id) setOpen(null);
  };

  const flashing = (id: string) => !!flash?.ids.includes(id);
  const showNote = (text: string, go?: string | null) => setNote({ text, go, at: Date.now() });
  /** Show where new or moved lines landed: scroll to them and light them up (and put the cursor in the sq ft box). */
  const showLanded = (ids: string[], focus = false) => {
    setFlash({ ids, at: Date.now() });
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        const el = lineEls.current[ids[0]];
        el?.scrollIntoView({ block: "center", behavior: "smooth" });
        if (focus) {
          const box = el?.querySelector<HTMLInputElement>('input[aria-label="Sq ft"]') ?? el?.querySelector<HTMLInputElement>("input:not([disabled])");
          box?.focus({ preventScroll: true });
          box?.select();
        }
      }),
    );
  };
  /** A new item: ask how much (sq ft, length × height or a count) and how to price it, right away. Several at once
   * (a saved group) just show where they landed. */
  const landed = (ids: string[], ask: boolean) => {
    if (ask && ids.length === 1) setQuick(ids[0]);
    else if (ids.length) showLanded(ids);
  };
  /** Move (or copy) lines to an option, or to the Add-ons (null). */
  const moveLines = (ids: string[], to: string | null, copy = false) => {
    const set = new Set(ids);
    const moving = lines.filter((l) => set.has(l.id) && (copy || l.option_id !== to));
    if (!moving.length) return;
    touch();
    const fresh = copy ? moving.map((l) => ({ ...l, id: crypto.randomUUID(), option_id: to })) : [];
    if (copy) addLines(fresh);
    else setLines((ls) => ls.map((l) => (set.has(l.id) ? { ...l, option_id: to } : l)));
    if (open && set.has(open)) setOpen(null);
    const where = to === null ? "the Add-ons" : options.find((o) => o.id === to)?.name ?? "that option";
    const what = moving.length === 1 ? `“${moving[0].name || "the line"}”` : `${moving.length} lines`;
    showNote(`${copy ? "Copied" : "Moved"} ${what} to ${where}.`, to === optId ? undefined : to);
    if (to === optId) showLanded(copy ? fresh.map((l) => l.id) : ids);
  };
  const dragStart = (e: React.DragEvent, ids: string[], el: HTMLElement | null) => {
    e.dataTransfer.effectAllowed = "copyMove";
    e.dataTransfer.setData("text/plain", ids.join(","));
    if (el) e.dataTransfer.setDragImage(el, 18, 18);
    setDrag(ids);
  };
  const dragEnd = () => {
    setDrag(null);
    setDropAt(null);
  };
  /** Anything a line can be dropped on: an option's tab, the option on screen, or the Add-ons (null). */
  const dropProps = (to: string | null) => {
    const k = to ?? "addon";
    return {
      onDragOver: (e: React.DragEvent) => {
        if (!drag || !lines.some((l) => drag.includes(l.id) && (e.altKey || l.option_id !== to))) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = e.altKey ? "copy" : "move";
        if (dropAt !== k) setDropAt(k);
      },
      onDragLeave: (e: React.DragEvent) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDropAt((d) => (d === k ? null : d));
      },
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        const ids = drag ?? e.dataTransfer.getData("text/plain").split(",").filter(Boolean);
        const copy = e.altKey;
        dragEnd();
        if (ids.length) moveLines(ids, to, copy);
      },
    };
  };

  // ---------------------------------------------------------------- options
  const addOption = () => {
    if (options.length >= 6) return;
    const id = crypto.randomUUID();
    const names = ["Good", "Better", "Best"];
    const name = options.length < 3 && options.every((o, i) => o.name === names[i] || /^Option \d$/.test(o.name)) ? `Option ${options.length + 1}` : `Option ${options.length + 1}`;
    touch();
    setOptions((o) => [...o, { id, name, note: null, sort: o.length }]);
    // Starts as a copy of the option on screen: change what's different.
    const copy = lines.filter((l) => l.option_id === optId).map((l) => ({ ...l, id: crypto.randomUUID(), option_id: id }));
    setLines((ls) => [...ls, ...copy]);
    setOptId(id);
  };
  const removeOption = (id: string) => {
    if (options.length <= 1) return;
    if (!window.confirm("Remove this option and its lines?")) return;
    touch();
    const rest = options.filter((o) => o.id !== id);
    setOptions(rest);
    setLines((ls) => ls.filter((l) => l.option_id !== id));
    setOptId(rest[0].id);
  };
  const goodBetterBest = () => {
    touch();
    setOptions((o) => o.map((x, i) => ({ ...x, name: ["Good", "Better", "Best"][i] ?? x.name })));
  };

  // ---------------------------------------------------------------- adding work
  /** A service picked with its work area, depth or R-value and description. */
  const addService = (x: ServicePick, addon: boolean) => {
    const hp = hubOf(x.product_id);
    const pkg = x.package_id && book ? book.packages.find((k) => k.id === x.package_id) : null;
    const kind = pkg ? "package" : hp ? hp.kind : x.svc.uses === "other" ? "custom" : "other";
    const l = newLine({
      id: crypto.randomUUID(),
      option_id: addon ? null : optId,
      kind,
      product_id: hp?.id ?? null,
      package_id: pkg?.id ?? null,
      name: x.svc.name,
      description: x.description,
      service_id: x.svc.id,
      area_code: x.area.code,
      measure: kind === "custom" ? "each" : pkg?.measure === "lf" ? "lf" : hp?.item_type === "service" ? (hp.labor_unit === "lf" ? "lf" : measureFor("service", hp.labor_unit)) : "sqft",
      depth_in: hp && (isFoamKind(hp.kind) || (book && usesChart(book, hp))) ? x.depth : null,
      r_value: hp && isFoamKind(hp.kind) ? book?.depths.find((d) => d.product_id === hp.id && Math.abs(d.depth_in - (x.depth ?? 0)) < 0.001)?.r_value ?? null : x.r,
      qty: kind === "custom" ? 1 : null,
      attach_docs: !!hp && /ambi-?(tite|seal|roof|jack)/i.test(hp.name),
    });
    if (!workAreas.some((a) => a.code === x.area.code)) setLastArea(null);
    else setLastArea(x.area.code);
    addLines([l]);
    setPicker(null);
    landed([l.id], true);
  };

  const addFor = (kind: string, p: QProduct | null, addon: boolean, pkgId?: string, ownName?: boolean) => {
    const area = lastArea ?? workAreas[0]?.code ?? null;
    if (kind === "custom") {
      const l = newLine({ id: crypto.randomUUID(), option_id: addon ? null : optId, kind: "custom", name: "", measure: "each", qty: 1, unit: "each", area_code: area });
      addLines([l]);
      setPicker(null);
      landed([l.id], true);
      return;
    }
    if (kind === "package" && book) {
      const pkg = book.packages.find((x) => x.id === pkgId);
      if (!pkg) return;
      const l = newLine({ id: crypto.randomUUID(), option_id: addon ? null : optId, kind: "package", package_id: pkg.id, name: pkg.name, measure: pkg.measure === "lf" ? "lf" : "sqft", area_code: area });
      addLines([l]);
      setPicker(null);
      landed([l.id], true);
      return;
    }
    const hp = hubOf(p?.id ?? null);
    if (hp && (hp.item_type === "service" || hp.kind === "coverage")) {
      // A product with its own coverage chart starts on its R-38 row (or its first).
      const row = book && usesChart(book, hp) ? chartStart(chartOf(book, hp.id)) : null;
      const l = newLine({
        id: crypto.randomUUID(),
        option_id: addon ? null : optId,
        kind: hp.kind,
        product_id: hp.id,
        name: (ownName ? null : hp.description) || hp.name,
        measure: hp.item_type === "service" ? (hp.labor_unit === "lf" ? "lf" : measureFor("service", hp.labor_unit)) : hp.sqft_per_unit || row ? "sqft" : "each",
        area_code: area,
        depth_in: row?.depth_in ?? null,
        r_value: row?.r_value ?? null,
      });
      l.description = prodText(l) ?? l.description;
      addLines([l]);
      setPicker(null);
      landed([l.id], true);
      return;
    }
    const l = newLine({
      id: crypto.randomUUID(),
      option_id: addon ? null : optId,
      kind: p?.kind ?? kind,
      product_id: p?.id ?? null,
      name: ownName && p ? p.name : p?.description || (p && ["supply", "other", "coating", "bibs_mesh"].includes(p.kind) ? p.name : FRIENDLY[p?.kind ?? kind] ?? p?.name ?? "Item"),
      measure: measureFor(p?.kind ?? kind),
      area_code: ["supply", "other", "credit", "labor"].includes(p?.kind ?? kind) ? null : area,
      depth_in: p && isFoamKind(p.kind) ? (p.kind === "foam_cc" ? 2 : p.kind === "foam_roof" ? 1 : 5.5) : null,
      r_value: p?.kind === "blown" ? 38 : p && isFoamKind(p.kind) ? rFor(p.id, p.kind, p.kind === "foam_cc" ? 2 : p.kind === "foam_roof" ? 1 : 5.5) : null,
    });
    l.description = prodText(l) ?? l.description;
    addLines([l]);
    setPicker(null);
    landed([l.id], true);
  };
  const addPackage = (pkg: Pkg) => {
    const add = pkg.lines.map((x) =>
      newLine({
        ...(x as Partial<QLine>),
        id: crypto.randomUUID(),
        option_id: optId,
        product_id: x.product_id && products.has(x.product_id) ? x.product_id : null,
        sqft: null,
        lf: null,
        height_ft: null,
        price: x.price_locked ? Number(x.price ?? 0) : 0,
      } as QLine & { id: string }),
    );
    addLines(add);
    setPkgOpen(false);
    landed(add.map((l) => l.id), add.length === 1);
  };
  const pullTakeoff = (id: string) =>
    start(async () => {
      const r = await takeoffLines(id);
      if (!r.ok || !r.lines) return alert(r.error ?? "Couldn't read the takeoff.");
      const fix = (l: QLine, opt: string): QLine => { const x = { ...l, id: crypto.randomUUID(), option_id: opt }; return x.description ? x : { ...x, description: prodText(x) ?? x.description }; };
      const base = r.lines.map((l) => fix(l, optId));
      // A takeoff with options (0169): each becomes its own quote option, this option's work plus that option's.
      const room = Math.max(0, 6 - options.length);
      const extra = (r.options ?? []).slice(0, room);
      const now = lines.filter((l) => l.option_id === optId);
      const newOpts: QOption[] = [];
      const newLines: QLine[] = [];
      for (const o of extra) {
        const oid = crypto.randomUUID();
        newOpts.push({ id: oid, name: `Option ${o.n}`, note: `The base bid plus the Option ${o.n} work.`, sort: options.length + newOpts.length });
        newLines.push(...[...now, ...base].map((l) => ({ ...l, id: crypto.randomUUID(), option_id: oid })), ...o.lines.map((l) => fix(l, oid)));
      }
      addLines([...base, ...newLines]);
      if (newOpts.length) setOptions((os) => [...os, ...newOpts]);
      setToOpen(false);
      const left = (r.options ?? []).slice(room);
      const msgs = [
        newOpts.length ? `The takeoff's ${newOpts.map((o) => o.name).join(" and ")} ${newOpts.length === 1 ? "is" : "are"} now ${newOpts.length === 1 ? "its own option" : "their own options"} on this quote (this option plus that work).` : "",
        left.length ? `A quote holds 6 options, so Option ${left.map((o) => o.n).join(", ")} ${left.length === 1 ? "was" : "were"} left off.` : "",
        r.skipped?.length ? `${r.skipped.length} item(s) have no size yet and were left out: ${r.skipped.join(", ")}` : "",
      ].filter(Boolean);
      if (msgs.length) alert(msgs.join("\n\n"));
    });

  useEffect(() => {
    if (!pendingAdd) return;
    const p = products.get(pendingAdd.id);
    if (!p) return;
    setPendingAdd(null);
    addFor(p.kind, p, pendingAdd.addon, undefined, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingAdd, products, book]);
  const addArea = (a: WorkArea) => {
    setMoreAreas((m) => [...m.filter((x) => x.code !== a.code), a]);
    setLastArea(a.code);
    if (newArea?.lineId) setPendingArea({ lineId: newArea.lineId, code: a.code });
    setNewArea(null);
  };
  // The line moves to the new work area once it's on the list (so its wording says the area's name).
  useEffect(() => {
    if (!pendingArea || !workAreas.some((a) => a.code === pendingArea.code)) return;
    setPendingArea(null);
    setLine(pendingArea.lineId, { area_code: pendingArea.code });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingArea, workAreas]);

  // ---------------------------------------------------------------- what's on screen
  const optLines = priced.filter((l) => l.option_id === optId);
  // Lines from a takeoff that are the same assembly at the same depth (quotes from before takeoffs came in grouped,
  // or two takeoffs pulled into one option): one click makes each one line.
  const isTo = (l: QLine) => l.option_id === optId && !!l.takeoff_item_id;
  const alike = readOnly || status === "signed" ? null : combineAlike(lines.filter(isTo));
  const combineOpt = () => {
    touch();
    setLines((ls) => {
      const r = combineAlike(ls.filter(isTo));
      const keep = new Map(r.lines.map((l) => [l.id, l]));
      return ls.flatMap((l) => (isTo(l) ? (keep.has(l.id) ? [keep.get(l.id)!] : []) : [l]));
    });
    setOpen(null);
  };
  const addons = priced.filter((l) => l.option_id === null);
  const byArea = (list: QLine[]) => {
    const order = [...workAreas.map((a) => a.code), null];
    const groups = new Map<string | null, QLine[]>();
    for (const l of list) {
      const k = l.area_code && workAreas.some((a) => a.code === l.area_code) ? l.area_code : l.area_code ?? null;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(l);
    }
    return [...groups.entries()].sort((a, b) => {
      const ia = order.indexOf(a[0]);
      const ib = order.indexOf(b[0]);
      return (ia < 0 ? 98 : ia) - (ib < 0 ? 98 : ib);
    });
  };
  const opt = options.find((o) => o.id === optId) ?? options[0];
  const ot = totals.options[opt.id];
  const target = fields.price_level === "builder" && st.builder_margin !== null ? st.builder_margin : fields.target_margin;
  const marginCls = (m: number | null) => (m === null ? "" : fields.floor_margin !== null && m < fields.floor_margin - 0.001 ? "bad" : target !== null && m < target - 0.5 ? "mid" : "good");
  const warnings = [...new Set(priced.map((l) => math(l).warn).filter(Boolean) as string[])];
  const signed = status === "signed";

  /** Price a line by hand: by margin (the price follows the cost) or by a dollar amount (the margin follows it).
   * Empty goes back to the default margin. */
  const byMarginOf = (l: QLine, v: number | null) => setLine(l.id, v === null ? BACK_TO_DEFAULT : { price_locked: false, rate: null, margin_pct: Math.max(0, Math.min(95, v)) });
  const byPriceOf = (l: QLine, kind: string, v: number | null) => {
    if (kind === "credit") return setLine(l.id, { price: Math.abs(v ?? 0), price_locked: true });
    if (kind === "custom") return v === null ? undefined : setPrice(l, "custom", v);
    setLine(l.id, v === null ? BACK_TO_DEFAULT : { price_locked: true, rate: null, margin_pct: null, price: Math.max(0, Math.round(v * 100) / 100) });
  };

  /**
   * The line's price three ways: its margin, a dollar amount, or a price per sq ft (when it has square feet). Type
   * in any one and the other two follow; the one typed is what prices the line (it stays put when the cost or the
   * square feet change). Empty goes back to the default margin.
   */
  const renderPricing = (l: QLine, m: ReturnType<typeof math>) => {
    const psf = psfOf(l);
    const hasArea = m.area > 0;
    const by: "margin" | "price" | "psf" = psf !== null && hasArea ? "psf" : l.price_locked ? "price" : "margin";
    const own = by !== "margin" || (l.margin_pct !== null && l.margin_pct !== undefined);
    const back = BACK_TO_DEFAULT;
    const byMargin = (v: number | null) => byMarginOf(l, v);
    const byPrice = (v: number | null) => byPriceOf(l, l.kind, v);
    const byPsf = (v: number | null) => {
      if (v === null) return setLine(l.id, back);
      const rate = Math.max(0, Math.round(v * 10000) / 10000);
      setLine(l.id, { price_locked: true, rate, margin_pct: null, price: Math.round(rate * m.area * 100) / 100 });
    };
    const note =
      by === "psf"
        ? "Priced by your price per sq ft: the price follows the square feet."
        : by === "price"
          ? "Priced by your dollar amount: the margin follows it."
          : own
            ? "Priced by your margin: the price follows the cost."
            : `Priced at the default margin${m.margin_used !== null ? ` (${m.margin_used}%)` : ""}. Type in any box to set your own.`;
    return (
      <div className="q-link-wrap">
        <div className="q-row q-link-row">
          <LinkBox label="Margin" suffix="%" digits={1} value={m.margin} on={by === "margin" && own} tone={marginCls(m.margin)} onChange={byMargin} placeholder={m.margin_used !== null ? String(m.margin_used) : "–"} />
          <LinkBox label="Price" prefix="$" digits={2} value={m.price} on={by === "price"} onChange={byPrice} />
          {hasArea ? <LinkBox label="Price per sq ft" prefix="$" digits={2} value={m.per_sqft} on={by === "psf"} onChange={byPsf} /> : null}
        </div>
        <div className="row wrap tiny faint" style={{ gap: 8, alignItems: "center" }}>
          <span>{note}</span>
          {own ? <button type="button" className="linkbtn tiny" onClick={() => setLine(l.id, back)}>Back to the default margin</button> : null}
        </div>
      </div>
    );
  };

  /** How much of the line: sq ft (or length × height), linear ft, a count or hours, plus foam depth, a coverage chart's
   * row and blown-in settings. On the open line, and in the "How much?" box right after adding an item. */
  const renderSize = (l: QLine) => {
    const m = math(l);
    const p = l.product_id ? products.get(l.product_id) ?? null : null;
    const kind = l.kind === "package" ? "package" : p?.kind ?? l.kind;
    const hp = hubOf(l.product_id);
    const pkg = kind === "package" && book ? book.packages.find((x) => x.id === l.package_id) ?? null : null;
    const lfOnly = (kind === "package" && pkg?.measure === "lf") || (kind === "service" && hp?.labor_unit === "lf");
    return (
      <>
            {lfOnly ? (
              <div className="q-row">
                <NumBox label="Linear ft" value={l.lf} onChange={(v) => setLine(l.id, { lf: v, height_ft: null, measure: "lf" })} suffix="ft" width={140} />
              </div>
            ) : null}
            {!lfOnly && (l.measure === "sqft" || l.measure === "lf") ? (
              <div className="q-row">
                <div className="field" style={{ flex: "0 0 auto" }}>
                  <span className="label">Measure</span>
                  <div className="seg sm" role="radiogroup" aria-label="Measure">
                    <button type="button" role="radio" aria-checked={l.measure === "sqft"} className={l.measure === "sqft" ? "on" : ""} onClick={() => setLine(l.id, { measure: "sqft" })}>Sq ft</button>
                    <button type="button" role="radio" aria-checked={l.measure === "lf"} className={l.measure === "lf" ? "on" : ""} onClick={() => setLine(l.id, { measure: "lf" })}>Length × height</button>
                  </div>
                </div>
                {l.measure === "sqft" ? (
                  <NumBox label="Sq ft" value={l.sqft} onChange={(v) => setLine(l.id, { sqft: v })} placeholder="0" width={130} />
                ) : (
                  <>
                    <NumBox label="Length" value={l.lf} onChange={(v) => setLine(l.id, { lf: v })} suffix="ft" width={120} />
                    <NumBox label="Height" value={l.height_ft} onChange={(v) => setLine(l.id, { height_ft: v })} suffix="ft" width={110} />
                  </>
                )}
                {isFoamKind(kind) ? <NumBox label="Depth" value={l.depth_in} onChange={(v) => setLine(l.id, { depth_in: v })} suffix="in" width={100} /> : null}
                {isFoamKind(kind) ? <NumBox label="R-value" value={l.r_value} onChange={(v) => setLine(l.id, { r_value: v })} placeholder={(() => { const r = rFor(l.product_id, l.kind, l.depth_in); return r !== null ? String(r) : undefined; })()} width={130} /> : null}
              </div>
            ) : null}

            {(() => {
              const rows = hp && book && usesChart(book, hp) ? chartOf(book, hp.id) : [];
              if (!rows.length) return null;
              const row = chartRow(rows, l.depth_in, l.r_value);
              return (
                <label className="field" style={{ maxWidth: 420 }}>
                  <span className="label">Depth / R-value (its coverage chart)</span>
                  <select
                    className="select sm"
                    value={row?.id ?? ""}
                    onChange={(e) => {
                      const r = rows.find((x) => x.id === e.target.value);
                      if (r) setLine(l.id, { depth_in: r.depth_in, r_value: r.r_value });
                    }}
                  >
                    {!row ? <option value="">Pick one</option> : null}
                    {rows.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.r_value ? `R-${r.r_value} · ` : ""}{r.depth_in}&quot;{r.coverage_sqft ? ` · ${r.coverage_sqft} sq ft per ${hp?.unit ?? "unit"}` : ""}
                      </option>
                    ))}
                  </select>
                </label>
              );
            })()}
            {kind === "blown" ? (
              <BlownFields l={l} chart={chartFor(p?.coverage_key ?? null)} set={(patch) => setLine(l.id, patch)} hub={book && hp?.family ? { book, family: hp.family } : null} />
            ) : null}

            {kind === "custom" ? (
              <div className="q-row">
                <label className="field" style={{ flex: "0 1 160px" }}>
                  <span className="label">SKU (if any)</span>
                  <input className="input sm" value={l.sku ?? ""} maxLength={40} onChange={(e) => setLine(l.id, { sku: e.target.value || null })} />
                </label>
                <NumBox label="Quantity" value={l.qty} onChange={(v) => setLine(l.id, { qty: v })} width={120} />
                <label className="field" style={{ flex: "0 1 110px" }}>
                  <span className="label">Unit</span>
                  <input className="input sm" value={l.unit ?? "each"} maxLength={20} onChange={(e) => setLine(l.id, { unit: e.target.value || "each" })} />
                </label>
                <NumBox label="Rate" value={l.rate ?? null} onChange={(v) => setLine(l.id, { rate: v })} suffix="$" width={130} />
                <NumBox label="Your cost per unit (optional)" value={l.unit_cost ?? null} onChange={(v) => setLine(l.id, { unit_cost: v })} suffix="$" width={170} />
                <div className="field" style={{ flex: "0 0 auto" }}>
                  <span className="label">Total</span>
                  <b className="q-total">{money(m.price)}</b>
                </div>
              </div>
            ) : null}
            {l.measure === "each" && kind !== "custom" ? <NumBox label={kind === "credit" ? "Amount" : "How many"} value={kind === "credit" ? l.price || null : l.qty} onChange={(v) => setLine(l.id, kind === "credit" ? { price: Math.abs(v ?? 0), price_locked: true } : { qty: v })} suffix={kind === "credit" ? "$" : p?.unit ?? "each"} width={160} /> : null}
            {l.measure === "hours" ? <NumBox label="Hours" value={l.hours} onChange={(v) => setLine(l.id, { hours: v })} suffix="hr" width={130} /> : null}
      </>
    );
  };
  /** The line's work area (with "add a new one" for the office). */
  const renderArea = (l: QLine, kind: string) =>
    kind !== "credit" && kind !== "supply" && kind !== "other" ? (
      <label className="field" style={{ flex: "0 1 200px" }}>
        <span className="label">Work area</span>
        <select
          className="select sm"
          value={l.area_code ?? ""}
          onChange={(e) => {
            if (e.target.value === "__new") return setNewArea({ lineId: l.id });
            setLine(l.id, { area_code: e.target.value || null });
            setLastArea(e.target.value || null);
          }}
        >
          <option value="">None</option>
          {workAreas.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
          {l.area_code && !workAreas.some((a) => a.code === l.area_code) ? <option value={l.area_code}>{l.area_code}</option> : null}
          {props.can.hub ? <option value="__new">+ Add a new work area…</option> : null}
        </select>
      </label>
    ) : null;

  /** Margin and price right on the line, in both views (Howard, Dec 16 2026): type either one and the other follows.
   * Empty goes back to the default margin. A custom entry's margin comes from its cost per unit, so only its price
   * is typed here. A credit is just its amount. */
  const inlinePrice = (l: QLine, m: ReturnType<typeof math>, kind: string) => {
    const who = l.name || "this line";
    if (kind === "credit") {
      return (
        <span className="q-inl">
          <LinkBox bare label={`Credit amount for ${who}`} prefix="$" digits={2} value={Math.abs(m.price)} on={false} onChange={(v) => byPriceOf(l, kind, v)} title="The credit's amount" />
        </span>
      );
    }
    return (
      <span className="q-inl">
        {kind === "custom" ? (
          <span className={`q-inl-m tiny q-m ${marginCls(m.margin)}`} title="A custom entry's margin comes from its cost per unit">{m.margin !== null ? pct(m.margin) : "–"}</span>
        ) : (
          <LinkBox bare label={`Margin for ${who}`} suffix="%" digits={1} value={m.margin} on={!l.price_locked && l.margin_pct !== null && l.margin_pct !== undefined} tone={marginCls(m.margin)} onChange={(v) => byMarginOf(l, v)} placeholder={m.margin_used !== null ? String(m.margin_used) : "–"} title="Margin: type your own and the price follows. Empty goes back to the default." />
        )}
        <LinkBox bare label={`Price for ${who}`} prefix="$" digits={2} value={m.price} on={kind !== "custom" && l.price_locked} onChange={(v) => byPriceOf(l, kind, v)} title="Price: type your own and the margin follows. Empty goes back to the default margin." />
      </span>
    );
  };

  /** A grip to drag lines to another option or to the Add-ons. */
  const grip = (ids: string[], label: string, el: () => HTMLElement | null) =>
    readOnly ? null : (
      <span
        className="q-grip"
        draggable
        role="button"
        tabIndex={-1}
        aria-label={`Drag ${label} to another option`}
        title="Drag to another option or to the Add-ons (hold Option/Alt to copy)"
        onDragStart={(e) => dragStart(e, ids, el())}
        onDragEnd={dragEnd}
      >
        <GripVertical size={15} />
      </span>
    );
  /** Move, copy or remove (works on a phone, where dragging doesn't). */
  const moveMenu = (ids: string[], from: string | null, label: string, onRemove?: () => void) => {
    const others = options.filter((o) => o.id !== from);
    return (
      <label className="q-more iconbtn" title="Move, copy or remove">
        <MoreHorizontal size={16} />
        <select
          value=""
          aria-label={label}
          onChange={(e) => {
            const v = e.target.value;
            if (!v) return;
            if (v === "remove") return onRemove?.();
            const [act, to] = v.split(":");
            moveLines(ids, to === "addon" ? null : to, act === "copy");
          }}
        >
          <option value="">{label}</option>
          {others.length || from !== null ? (
            <optgroup label="Move to">
              {others.map((o) => <option key={o.id} value={`move:${o.id}`}>{o.name}</option>)}
              {from !== null ? <option value="move:addon">Add-ons (customer picks)</option> : null}
            </optgroup>
          ) : null}
          <optgroup label="Copy to">
            {options.map((o) => <option key={o.id} value={`copy:${o.id}`}>{o.name}{o.id === from ? " (a second copy here)" : ""}</option>)}
            <option value="copy:addon">Add-ons (customer picks)</option>
          </optgroup>
          {onRemove ? <option value="remove">Remove</option> : null}
        </select>
      </label>
    );
  };

  const renderLine = (l: QLine) => {
    const m = math(l);
    const p = l.product_id ? products.get(l.product_id) ?? null : null;
    const isOpen = open === l.id && !readOnly;
    const kind = l.kind === "package" ? "package" : p?.kind ?? l.kind;
    const hp = hubOf(l.product_id);
    const pkg = kind === "package" && book ? book.packages.find((x) => x.id === l.package_id) ?? null : null;
    const toggle = () => (isOpen ? closeLine(l.id) : setOpen(l.id));
    const auto = autoText(l);
    const svc = l.service_id ? props.services.find((x) => x.id === l.service_id) ?? null : null;
    const canAsk = !!props.can.hub && !!ask[l.id] && !!l.description?.trim() && l.description !== auto && (svc ? true : !!hp);
    const priceView = (
      <>
        <b>{money(m.price)}</b>
        {m.margin !== null && kind !== "credit" ? <span className={`tiny q-m ${marginCls(m.margin)}`}>{pct(m.margin)}</span> : null}
      </>
    );
    return (
      <div key={l.id} ref={(el) => { lineEls.current[l.id] = el; }} className={`q-line${isOpen ? " open" : ""}${flashing(l.id) ? " q-flash" : ""}${drag?.includes(l.id) ? " q-dragging" : ""}`}>
        <div className="q-line-top">
          {grip([l.id], l.name || "this line", () => lineEls.current[l.id])}
          <button type="button" className="q-line-main" onClick={toggle} aria-expanded={isOpen}>
            <span className="col tight grow" style={{ minWidth: 0 }}>
              <b className="ellipsis">{l.name}</b>
              <span className="tiny faint ellipsis">{m.detail || KIND_LABEL[kind] || ""}</span>
            </span>
            {m.warn ? <AlertTriangle size={15} className="warn-text" aria-label={m.warn} /> : null}
          </button>
          {readOnly ? <span className="q-price ro">{priceView}</span> : inlinePrice(l, m, kind)}
          {!readOnly ? (
            <button type="button" className="q-chev-btn" onClick={toggle} tabIndex={-1} aria-hidden="true"><ChevronDown size={16} className="q-chev" /></button>
          ) : null}
        </div>
        {isOpen ? (
          <div className="q-line-edit">
            <div className="q-row">
              <label className="field" style={{ flex: "1 1 220px" }}>
                <span className="label">Name on the proposal</span>
                <input className="input sm" value={l.name} maxLength={160} onChange={(e) => setLine(l.id, { name: e.target.value })} />
              </label>
              {renderArea(l, kind)}
            </div>

            {kind === "package" && book ? (
              <label className="field">
                <span className="label">Package</span>
                <select className="select sm" value={l.package_id ?? ""} onChange={(e) => { const np = book.packages.find((x) => x.id === e.target.value); setLine(l.id, { package_id: np?.id ?? null, name: np && (l.name === pkg?.name || !l.name) ? np.name : l.name, measure: np?.measure === "lf" ? "lf" : "sqft" }); }}>
                  <option value="">Pick a package</option>
                  {book.packages.filter((x) => x.active || x.id === l.package_id).map((x) => <option key={x.id} value={x.id}>{x.name} · {money(packageMath(book, x).cost)}/{x.measure === "lf" ? "lf" : "sq ft"} cost</option>)}
                </select>
              </label>
            ) : null}

            {kind !== "package" && (p || GROUPS.some((g) => g.kinds.includes(kind))) ? (
              <label className="field">
                <span className="label">Product</span>
                <select
                  className="select sm"
                  value={l.product_id ?? ""}
                  onChange={(e) => {
                    const np = products.get(e.target.value) ?? null;
                    const nh = hubOf(np?.id ?? null);
                    // A product with its own coverage chart: start on the row with this line's R-value.
                    const rows = nh && book && usesChart(book, nh) ? chartOf(book, nh.id) : null;
                    const row = rows ? chartRow(rows, null, l.r_value) ?? chartStart(rows) : null;
                    setLine(l.id, { product_id: np?.id ?? null, kind: np?.kind ?? l.kind, ...(row ? { depth_in: row.depth_in, r_value: row.r_value, framing: null } : {}) });
                  }}
                >
                  {(() => {
                    const list = props.products.filter((x) => {
                      if (!(x.active || x.id === l.product_id)) return false;
                      if ((GROUPS.find((g) => g.kinds.includes(kind))?.kinds ?? [kind]).includes(x.kind)) return true;
                      // Blown-in: the Blown-in tab's products and loose fill with its own chart, same material.
                      const xh = hubOf(x.id);
                      return !!(hp && xh && book && looseOf(hp) && looseOf(hp) === looseOf(xh) && (usesChart(book, xh) || isFamily(xh.family)) && (usesChart(book, hp) || isFamily(hp.family)));
                    });
                    const opt = (x: QProduct) => <option key={x.id} value={x.id}>{x.name}{x.cost === null ? " (no cost yet)" : ` · ${money(x.cost)}/${x.unit}`}</option>;
                    // Batts: one group per manufacturer.
                    return kind === "batt" ? byMaker(list).map((m) => <optgroup key={m.k} label={m.label}>{m.list.map(opt)}</optgroup>) : list.map(opt);
                  })()}
                </select>
              </label>
            ) : null}

            {renderSize(l)}

            {kind !== "credit" ? (
              <label className="field">
                <span className="label row between" style={{ gap: 8 }}>
                  <span>Description on the proposal</span>
                  {l.service_id && svcText(l).length && !svcText(l).includes(l.description ?? "") ? (
                    <button type="button" className="linkbtn tiny" onClick={() => setLine(l.id, { description: svcText(l, 0)[0] ?? null })}>Back to the service&apos;s wording</button>
                  ) : !l.service_id && auto && l.description !== auto ? (
                    <button type="button" className="linkbtn tiny" onClick={() => { setLine(l.id, { description: auto }); setAsk((a) => ({ ...a, [l.id]: false })); }}>{l.description ? "Back to the standard wording" : "Use the standard wording"}</button>
                  ) : null}
                </span>
                <textarea
                  className="textarea"
                  rows={2}
                  maxLength={2000}
                  value={l.description ?? ""}
                  onChange={(e) => {
                    setLine(l.id, { description: e.target.value || null });
                    if (!ask[l.id]) setAsk((a) => ({ ...a, [l.id]: true }));
                    if (askNote?.id === l.id) setAskNote(null);
                  }}
                  placeholder={auto ?? "What the customer reads under this line"}
                />
              </label>
            ) : null}
            {canAsk ? (
              <div className="q-ask" role="group" aria-label="Keep this wording">
                <BookmarkPlus size={16} style={{ flex: "none", marginTop: 2 }} />
                <span className="grow small">
                  {svc ? <>Make this the wording for <b>{svc.name}</b> on new quotes?</> : <>Use this wording every time you quote <b>{hp?.name}</b>?</>}
                  {l.depth_in ? <span className="tiny faint"> The depth fills in for each line.</span> : null}
                </span>
                <span className="row wrap" style={{ gap: 6 }}>
                  {svc ? (
                    svc.descriptions.length > 1 ? (
                      <>
                        <button type="button" className="btn sm" disabled={asking} onClick={() => saveWording(l, "service")}>Replace its {svc.descriptions[0]?.label || "standard"} wording</button>
                        <button type="button" className="btn sm ghost" disabled={asking} onClick={() => saveWording(l, "service_new")}>Add as another choice</button>
                      </>
                    ) : (
                      <button type="button" className="btn sm" disabled={asking} onClick={() => saveWording(l, "service")}>Save to {svc.name}</button>
                    )
                  ) : (
                    <>
                      {l.area_code ? <button type="button" className="btn sm" disabled={asking} onClick={() => saveWording(l, "area")}>Save for {areaName(l.area_code)}</button> : null}
                      <button type="button" className={`btn sm${l.area_code ? " ghost" : ""}`} disabled={asking} onClick={() => saveWording(l, "any")}>Save for every work area</button>
                    </>
                  )}
                  <button type="button" className="btn sm ghost" disabled={asking} onClick={() => setAsk((a) => ({ ...a, [l.id]: false }))}>Just this quote</button>
                </span>
              </div>
            ) : null}
            {askNote?.id === l.id ? <div className={`alert ${askNote.ok ? "ok" : "err"} small`}><span>{askNote.text}</span></div> : null}
            {l.product_id && kind !== "credit" ? (
              <label className="check small">
                <input type="checkbox" checked={!!l.attach_docs} onChange={(e) => setLine(l.id, { attach_docs: e.target.checked })} /> Attach product documents to the quote (technical data sheet and ESR / code report)
              </label>
            ) : null}

            <div className="q-row">
              {kind !== "credit" && kind !== "custom" && l.measure !== "hours" && kind !== "removal" && kind !== "package" && kind !== "service" ? (
                <NumBox label="Waste %" value={l.waste_pct} onChange={(v) => setLine(l.id, { waste_pct: v })} placeholder={`${p?.waste_pct ?? 0} (product)`} width={140} />
              ) : null}
            </div>
            <div className="q-math">
              {m.bf ? <span><b>{num(m.bf)}</b> bd ft</span> : null}
              {m.units !== null && m.unit ? <span><b>{num(m.units, 2)}</b> {m.unit}{m.units === 1 ? "" : "s"}</span> : null}
              <span>Materials <b>{money(m.cost_material)}</b></span>
              <span>Labor <b>{money(m.cost_labor)}</b>{m.labor_parts.length > 1 ? <i className="faint"> ({m.labor_parts.map((x) => `${x.name} ${money(x.amount)}`).join(" + ")})</i> : null}</span>
              {kind === "custom" ? <span>Price <b>{money(m.price)}</b></span> : <span>Cost <b>{money(m.cost_material + m.cost_labor)}</b></span>}
              {m.per_bf ? <span>{money(m.per_bf)}/bd ft</span> : null}
              {kind === "custom" && m.margin !== null ? <span className={`q-m ${marginCls(m.margin)}`}>Margin <b>{pct(m.margin)}</b></span> : null}
            </div>
            {kind !== "credit" && kind !== "custom" ? renderPricing(l, m) : null}
            {m.warn ? (
              <div className="alert warn small">
                <AlertTriangle size={15} style={{ flex: "none", marginTop: 1 }} />
                <span className="grow">{m.warn}</span>
                {props.can.hub && hp && hp.item_type !== "service" && (stockCost(hp) === null || /coverage chart/.test(m.warn)) ? (
                  <button type="button" className="btn sm" style={{ flex: "none" }} onClick={() => setEditItem(hp)}>{stockCost(hp) === null ? "Set its cost" : "Fix its chart"}</button>
                ) : null}
              </div>
            ) : null}

            <div className="row wrap" style={{ gap: 8 }}>
              <button type="button" className="btn sm dark" onClick={() => closeLine(l.id)}><Check size={15} /> Done</button>
              <button type="button" className="btn sm ghost" onClick={() => { const c = { ...l, id: crypto.randomUUID() }; addLines([c]); setOpen(c.id); }}><Copy size={14} /> Duplicate</button>
              <select
                className="select sm"
                style={{ maxWidth: 220 }}
                value=""
                aria-label="Move or copy to"
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  const [act, to] = v.split(":");
                  moveLines([l.id], to === "addon" ? null : to, act === "copy");
                }}
              >
                <option value="">Move or copy to…</option>
                {options.filter((o) => o.id !== l.option_id).length || l.option_id !== null ? (
                  <optgroup label="Move to">
                    {options.filter((o) => o.id !== l.option_id).map((o) => <option key={o.id} value={`move:${o.id}`}>{o.name}</option>)}
                    {l.option_id !== null ? <option value="move:addon">Add-ons (customer picks)</option> : null}
                  </optgroup>
                ) : null}
                <optgroup label="Copy to">
                  {options.filter((o) => o.id !== l.option_id).map((o) => <option key={o.id} value={`copy:${o.id}`}>{o.name}</option>)}
                  <option value="copy:addon">Add-ons (customer picks)</option>
                </optgroup>
              </select>
              <span className="grow" />
              <button type="button" className="btn sm ghost danger-text" onClick={() => removeLine(l.id)}><Trash2 size={14} /> Remove</button>
            </div>
          </div>
        ) : null}
      </div>
    );
  };

  const section = (list: QLine[]) =>
    byArea(list).map(([code, ls]) => (
      <div key={code ?? "none"} className="q-area">
        <div className="q-area-head">
          {code ? <span className="q-code">{code}</span> : null}
          <b>{areaName(code)}</b>
          <span className="grow" />
          <span className="tiny faint">{money(ls.reduce((a, l) => a + l.price, 0))}</span>
        </div>
        {ls.map(renderLine)}
      </div>
    ));

  // ---------------------------------------------------------------- lump sum view (0146)
  const changeStyle = (v: "lines" | "lump") => {
    if (v === style) return;
    setStyle(v);
    setOpen(null);
    setPriceEdit(null);
    if (readOnly) return;
    // The lump sum description is built from each line's wording: lines without any get their product's wording now.
    if (v === "lump" && lines.some((l) => !l.description && l.product_id && prodText(l))) {
      touch();
      setLines((ls) => ls.map((l) => (!l.description && l.product_id ? { ...l, description: prodText(l) ?? null } : l)));
    }
    start(async () => { const r = await setBidStyle(q.id, v); if (!r.ok) alert(r.error); });
  };
  const isBatt = (p: QProduct | null) => !!p && (p.kind === "batt" || hubOf(p.id)?.family === "batt");
  const batts = props.products.filter((p) => p.active && isBatt(p)).sort((a, b) => (hubOf(a.id)?.r_value ?? a.r_value ?? 0) - (hubOf(b.id)?.r_value ?? b.r_value ?? 0));
  const battR = (p: QProduct) => hubOf(p.id)?.r_value ?? p.r_value ?? null;
  const nameFor = (p: QProduct) => {
    const hp = hubOf(p.id);
    if (p.description) return p.description;
    if (hp && (hp.kind === "coverage" || hp.item_type === "service")) return hp.name;
    if (hp?.family === "loose_cell") return "Blown-in cellulose insulation";
    return ["supply", "other", "coating", "bibs_mesh"].includes(p.kind) ? p.name : FRIENDLY[p.kind] ?? p.name;
  };
  /** A product on a table row: its kind, name, and a depth or R-value to start from (keeping the row's when it fits). */
  const productPatch = (p: QProduct, keep?: QLine): Partial<QLine> => {
    const hp = hubOf(p.id);
    const foam = isFoamKind(p.kind);
    const rows = hp && book && usesChart(book, hp) ? chartOf(book, hp.id) : null;
    const row = rows ? chartRow(rows, keep?.depth_in, keep?.r_value) ?? chartStart(rows) : null;
    const depth = foam ? (keep && isFoamKind(keep.kind) && keep.depth_in ? keep.depth_in : p.kind === "foam_cc" ? 2 : p.kind === "foam_roof" ? 1 : 5.5) : row?.depth_in ?? null;
    const r = foam ? rFor(p.id, p.kind, depth) : row ? row.r_value : isBatt(p) ? battR(p) : p.kind === "blown" ? keep?.r_value ?? 38 : null;
    return { product_id: p.id, kind: p.kind, name: nameFor(p), depth_in: depth, r_value: r, framing: null, measure: "sqft" };
  };
  const tableLine = (p: QProduct, area: string | null): QLine => {
    const l = newLine({ id: crypto.randomUUID(), option_id: optId, area_code: area, ...productPatch(p) } as QLine & { id: string });
    l.description = prodText(l) ?? null;
    return l;
  };
  /** The table's product choices: spray foam, blown-in, batts (one choice; the row picks the batt), then the rest by category. */
  const lumpPicks = useMemo(() => {
    const out: { key: string; label: string; group: string }[] = [];
    let battDone = false;
    for (const p of props.products) {
      if (!p.active || ["service", "supply", "other", "credit", "labor", "air_seal", "removal"].includes(p.kind)) continue;
      const hp = book?.products.find((x) => x.id === p.id) ?? null;
      if (hp?.item_type === "service") continue;
      if (p.kind === "batt" || hp?.family === "batt") {
        if (!battDone) out.push({ key: "batt", label: "Fiberglass batts", group: "Batts" });
        battDone = true;
        continue;
      }
      const group = isFoamKind(p.kind) ? "Spray foam" : p.kind === "blown" || (hp && book && usesChart(book, hp) && ["cellulose", "fiberglass", "rock_wool"].includes(hp.category ?? "")) ? "Blown-in" : categoryLabel(hp?.category ?? null, cats);
      out.push({ key: p.id, label: `${p.name}${hp && stockCost(hp) === null && p.cost === null ? " (no cost yet)" : ""}`, group });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.products, book, cats]);
  const lumpKey = (l: QLine) => (isBatt(l.product_id ? products.get(l.product_id) ?? null : null) ? "batt" : l.product_id ?? "");
  const isTableLine = (l: QLine) => {
    if (!l.product_id || l.kind === "credit" || l.kind === "package" || l.kind === "custom" || (l.measure !== "sqft" && l.measure !== "lf")) return false;
    const p = products.get(l.product_id);
    return !!p && p.kind !== "service" && hubOf(p.id)?.item_type !== "service";
  };
  const pickProduct = (key: string): QProduct | null => (key === "batt" ? batts.find((b) => battR(b) === 30) ?? batts[0] ?? null : products.get(key) ?? null);
  const addTableProduct = (key: string) => {
    const p = pickProduct(key);
    if (!p) return;
    const used = new Set(optLines.filter((l) => lumpKey(l) === key).map((l) => l.area_code));
    const area = [lastArea, ...workAreas.map((a) => a.code)].find((c) => c && !used.has(c)) ?? lastArea ?? workAreas[0]?.code ?? null;
    const l = tableLine(p, area);
    addLines([l]);
    landed([l.id], true);
  };
  const changeGroup = (from: string, to: string) => {
    const p = pickProduct(to);
    if (!p) return;
    for (const l of optLines.filter((x) => lumpKey(x) === from)) setLine(l.id, productPatch(p, l));
  };
  const setOptScope = (v: string | null) => {
    touch();
    setOptions((os) => os.map((o) => (o.id === optId ? { ...o, scope: v } : o)));
  };
  /** A typed lump sum: each line takes its share (by its price now, else its cost), so the margin follows. Empty goes
   * back to the Cost HUB prices. */
  const setLumpTotal = (v: number | null) => {
    const mine = priced.filter((l) => l.option_id === optId);
    const credits = mine.filter((l) => l.kind === "credit");
    const work = mine.filter((l) => l.kind !== "credit");
    touch();
    if (v === null) {
      setLines((ls) => ls.map((l) => (l.option_id === optId && l.kind !== "credit" && l.kind !== "custom" ? { ...l, price_locked: false, rate: null } : l)));
      return;
    }
    if (!work.length) return;
    const target = Math.max(0, Math.round((v - credits.reduce((a, l) => a + l.price, 0)) * 100) / 100);
    let w = work.map((l) => (l.price > 0 ? l.price : 0));
    let sum = w.reduce((a, b) => a + b, 0);
    if (sum <= 0) {
      w = work.map((l) => { const mm = math(l); return mm.cost_material + mm.cost_labor; });
      sum = w.reduce((a, b) => a + b, 0);
    }
    if (sum <= 0) {
      w = work.map(() => 1);
      sum = work.length;
    }
    const amounts = w.map((x) => Math.round(((target * x) / sum) * 100) / 100);
    const diff = Math.round((target - amounts.reduce((a, b) => a + b, 0)) * 100) / 100;
    const big = amounts.indexOf(Math.max(...amounts));
    amounts[big] = Math.round((amounts[big] + diff) * 100) / 100;
    const share = new Map(work.map((l, i) => [l.id, amounts[i]]));
    setLines((ls) =>
      ls.map((l) => {
        const a = share.get(l.id);
        if (a === undefined) return l;
        if (l.kind === "custom") {
          const n = l.qty && l.qty > 0 ? l.qty : 1;
          return { ...l, qty: n, rate: Math.round((a / n) * 10000) / 10000 };
        }
        return { ...l, price_locked: true, price: a, rate: null };
      }),
    );
  };

  const renderLump = () => {
    const rows = optLines.filter(isTableLine);
    const rest = optLines.filter((l) => !isTableLine(l));
    const groups = new Map<string, QLine[]>();
    for (const l of rows) {
      const k = lumpKey(l);
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k)!.push(l);
    }
    const ot = totals.options[opt.id];
    const auto = scopeText(null, optLines, workAreas);
    const anyOwn = optLines.some((l) => l.kind !== "credit" && l.price_locked);
    const free = lumpPicks.filter((x) => !groups.has(x.key));
    const pickGroups = [...new Set(free.map((x) => x.group))];
    return (
      <div className="ql col" style={{ gap: 10 }}>
        {groups.size ? (
          <div className="ql-head" aria-hidden="true"><span /><span>Work area</span><span>Depth / R-value</span><span>Sq ft</span><span className="r">Margin</span><span className="r">Price</span><span /></div>
        ) : null}
        {[...groups.entries()].map(([key, ls]) => {
          const first = ls[0];
          const fp = first.product_id ? products.get(first.product_id) ?? null : null;
          const used = new Set(ls.map((l) => l.area_code));
          return (
            <div key={key} className="ql-group" ref={(el) => { groupEls.current[key] = el; }}>
              <div className="ql-prod">
                {grip(ls.map((l) => l.id), fp?.name ?? "this product", () => groupEls.current[key])}
                <select className="select sm grow" value={key} disabled={readOnly} aria-label="Product" onChange={(e) => changeGroup(key, e.target.value)}>
                  {[...new Set(lumpPicks.map((x) => x.group))].map((g) => (
                    <optgroup key={g} label={g}>
                      {lumpPicks.filter((x) => x.group === g && (x.key === key || !groups.has(x.key))).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                    </optgroup>
                  ))}
                  {!lumpPicks.some((x) => x.key === key) ? <option value={key}>{fp?.name ?? first.name}</option> : null}
                </select>
                {!readOnly ? moveMenu(ls.map((l) => l.id), optId, `Move or copy ${fp?.name ?? "this product"} (every work area)`) : null}
                {!readOnly ? (
                  <button type="button" className="iconbtn" aria-label={`Remove ${fp?.name ?? "this product"}`} onClick={() => { if (ls.length < 2 || window.confirm(`Remove ${fp?.name ?? "this product"} from every work area?`)) ls.forEach((l) => removeLine(l.id)); }}><Trash2 size={15} /></button>
                ) : null}
              </div>
              {ls.map((l) => {
                const m = math(l);
                const p = l.product_id ? products.get(l.product_id) ?? null : null;
                const hp = hubOf(l.product_id);
                const chart = hp && book && usesChart(book, hp) ? chartOf(book, hp.id) : null;
                const famRs = !chart && hp && isFamily(hp.family) && hp.family !== "batt" && book ? book.rates.filter((x) => x.family === hp.family && !x.framing).map((x) => x.r_value) : [];
                let variant: React.ReactNode = <span className="small faint">–</span>;
                if (p && isFoamKind(p.kind)) {
                  variant = (
                    <span className="row" style={{ gap: 6, alignItems: "center" }}>
                      <NumBox bare label="Depth in inches" value={l.depth_in} onChange={(v) => setLine(l.id, { depth_in: v })} suffix="in" width={110} disabled={readOnly} />
                      {l.r_value ? <span className="tiny faint">R-{l.r_value}</span> : null}
                    </span>
                  );
                } else if (chart) {
                  const row = chartRow(chart, l.depth_in, l.r_value);
                  variant = (
                    <select className="select sm" value={row?.id ?? ""} disabled={readOnly} aria-label="Depth or R-value" onChange={(e) => { const r = chart.find((x) => x.id === e.target.value); if (r) setLine(l.id, { depth_in: r.depth_in, r_value: r.r_value }); }}>
                      {!row ? <option value="">Pick one</option> : null}
                      {chart.map((r) => <option key={r.id} value={r.id}>{r.r_value ? `R-${r.r_value} · ` : ""}{r.depth_in}&quot;</option>)}
                    </select>
                  );
                } else if (isBatt(p)) {
                  variant = (
                    <select className="select sm" value={l.product_id ?? ""} disabled={readOnly} aria-label="Which batt" onChange={(e) => { const b = products.get(e.target.value); if (b) setLine(l.id, productPatch(b, l)); }}>
                      {byMaker(batts).map((m) => (
                        <optgroup key={m.k} label={m.label}>
                          {m.list.map((b) => <option key={b.id} value={b.id}>{battR(b) ? `R-${battR(b)} · ` : ""}{b.name}</option>)}
                        </optgroup>
                      ))}
                    </select>
                  );
                } else if (famRs.length) {
                  variant = (
                    <select className="select sm" value={l.r_value ?? ""} disabled={readOnly} aria-label="R-value" onChange={(e) => setLine(l.id, { r_value: Number(e.target.value) || null })}>
                      {!l.r_value ? <option value="">Pick one</option> : null}
                      {famRs.map((r) => <option key={r} value={r}>R-{r}</option>)}
                    </select>
                  );
                }
                return (
                  <div key={l.id} ref={(el) => { lineEls.current[l.id] = el; }} className={`ql-row${flashing(l.id) ? " q-flash" : ""}${drag?.includes(l.id) ? " q-dragging" : ""}`}>
                    {grip([l.id], `${fp?.name ?? "this row"} ${l.area_code ?? ""}`.trim(), () => lineEls.current[l.id]) ?? <span />}
                    <select
                      className="select sm"
                      value={l.area_code ?? ""}
                      disabled={readOnly}
                      aria-label="Work area"
                      onChange={(e) => {
                        if (e.target.value === "__new") return setNewArea({ lineId: l.id });
                        setLine(l.id, { area_code: e.target.value || null });
                        setLastArea(e.target.value || null);
                      }}
                    >
                      <option value="">No work area</option>
                      {workAreas.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}</option>)}
                      {l.area_code && !workAreas.some((a) => a.code === l.area_code) ? <option value={l.area_code}>{l.area_code}</option> : null}
                      {props.can.hub ? <option value="__new">+ Add a new work area…</option> : null}
                    </select>
                    {variant}
                    <NumBox bare label="Sq ft" value={l.measure === "lf" ? lineArea(l) || null : l.sqft} onChange={(v) => setLine(l.id, { sqft: v, measure: "sqft" })} suffix="sq ft" disabled={readOnly} />
                    {readOnly ? (
                      <>
                        <span className={`ql-price tiny q-m ${marginCls(m.margin)}`}>{m.margin !== null ? pct(m.margin) : "–"}</span>
                        <span className="ql-price"><b>{money(m.price)}</b></span>
                      </>
                    ) : (
                      inlinePrice(l, m, l.kind)
                    )}
                    {!readOnly ? moveMenu([l.id], l.option_id, "Move, copy or remove this row", () => removeLine(l.id)) : <span />}
                    {m.warn ? <span className="ql-warn tiny warn-text"><AlertTriangle size={12} style={{ verticalAlign: -2 }} /> {m.warn}</span> : null}
                  </div>
                );
              })}
              {!readOnly && fp ? (
                <div className="ql-chips">
                  <span className="tiny faint">Add work areas:</span>
                  {workAreas.filter((a) => !used.has(a.code)).map((a) => (
                    <button key={a.code} type="button" className="chip sm" onClick={() => { const np = key === "batt" ? fp : pickProduct(key) ?? fp; const nl = tableLine(np, a.code); addLines([nl]); setLastArea(a.code); showLanded([nl.id], true); }}><Plus size={12} /> {a.name}</button>
                  ))}
                  {props.can.hub ? <button type="button" className="chip sm q-new" onClick={() => { const np = key === "batt" ? fp : pickProduct(key) ?? fp; const l = tableLine(np, null); addLines([l]); setNewArea({ lineId: l.id }); }}><Plus size={12} /> New work area</button> : null}
                </div>
              ) : null}
            </div>
          );
        })}
        {!readOnly ? (
          <div className="row wrap" style={{ gap: 8, alignItems: "center" }}>
            <select className="select sm" style={{ maxWidth: 340 }} value="" aria-label="Add a product" onChange={(e) => e.target.value && addTableProduct(e.target.value)}>
              <option value="">+ Add a product…</option>
              {pickGroups.map((g) => (
                <optgroup key={g} label={g}>
                  {free.filter((x) => x.group === g).map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                </optgroup>
              ))}
            </select>
            {props.can.hub && book ? <button type="button" className="btn sm dark q-new" onClick={() => setNewItem({ addon: false, type: "product", name: "" })}><Plus size={14} /> New product</button> : null}
            {!groups.size ? <span className="tiny faint">Pick a product, then tick each work area it goes in and type its depth and sq ft.</span> : null}
          </div>
        ) : null}
        {rest.length ? (
          <div className="col" style={{ gap: 6 }}>
            <span className="label">Other items (services, packages, custom)</span>
            {rest.map(renderLine)}
          </div>
        ) : null}
        {optLines.length ? (
          <label className="field">
            <span className="label row between" style={{ gap: 8 }}>
              <span>Scope of work (what the customer reads)</span>
              {opt.scope && !readOnly ? <button type="button" className="linkbtn tiny" onClick={() => setOptScope(null)}>Back to the automatic description</button> : null}
            </span>
            <textarea
              className="textarea"
              rows={Math.min(12, Math.max(3, (opt.scope ?? auto).split("\n").length + 1))}
              maxLength={8000}
              disabled={readOnly}
              value={opt.scope ?? auto}
              onChange={(e) => setOptScope(e.target.value === auto ? null : e.target.value || null)}
            />
            <span className="tiny faint">{opt.scope ? "You changed it, so it won't follow changes to the table. Back to the automatic description makes it follow again." : "Built from each row's wording (your Cost HUB wording by work area). It follows the table until you type in it."}</span>
          </label>
        ) : null}
        {optLines.length ? (
          <div className="ql-total">
            <span className="col tight grow">
              <b>Lump sum{options.length > 1 ? ` for ${opt.name}` : ""}</b>
              <span className="tiny faint">Your cost {money(ot?.cost ?? 0)}.{readOnly ? "" : ` Click the price to type your own: the margin follows it.${anyOwn ? " Clear it to go back to your Cost HUB prices." : ""}`}</span>
            </span>
            {readOnly ? (
              <span className="q-price big ro"><b>{money(ot?.price ?? 0)}</b></span>
            ) : priceEdit === `opt:${opt.id}` ? (
              <PriceIn value={ot?.price ?? 0} locked={anyOwn} onDone={(v) => { setPriceEdit(null); if (v !== undefined) setLumpTotal(v); }} />
            ) : (
              <button type="button" className={`q-price big${anyOwn ? " own" : ""}`} onClick={() => setPriceEdit(`opt:${opt.id}`)} title="Type any lump sum: the margin follows it">
                <b>{money(ot?.price ?? 0)}</b>
                {ot?.margin !== null && ot?.margin !== undefined ? <span className={`tiny q-m ${marginCls(ot.margin)}`}>{pct(ot.margin)} margin</span> : null}
              </button>
            )}
          </div>
        ) : null}
      </div>
    );
  };

  /** Right after adding an item: how much (sq ft, length × height, linear ft or a count), what it's called, where it
   * goes, and its margin or price. Howard (Dec 16 2026): "it doesn't even ask me for a square footage or count". */
  const renderQuick = () => {
    const l = quick ? lines.find((x) => x.id === quick) : null;
    if (!l) return null;
    const m = math(l);
    const p = l.product_id ? products.get(l.product_id) ?? null : null;
    const kind = l.kind === "package" ? "package" : p?.kind ?? l.kind;
    const where = l.option_id === null ? "the Add-ons" : options.find((o) => o.id === l.option_id)?.name ?? "this option";
    const done = () => {
      setQuick(null);
      if (l.option_id !== null && l.option_id !== optId) setOptId(l.option_id);
      showLanded([l.id]);
      showNote(`Added “${l.name || "the item"}” to ${where}: ${money(m.price)}.`);
    };
    const another = () => {
      done();
      setPicker({ addon: l.option_id === null });
    };
    const cancel = () => {
      setQuick(null);
      removeLine(l.id);
    };
    const sized = m.area > 0 || (l.qty ?? 0) > 0 || (l.hours ?? 0) > 0 || kind === "credit";
    return (
      <div className="ops-modal" role="dialog" aria-modal="true" aria-label={`How much ${l.name}?`} onClick={done}>
        <div
          ref={quickRef}
          className="ops-modal-card col q-quick"
          style={{ gap: 12 }}
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Escape") done();
            else if (e.key === "Enter" && (e.target as HTMLElement).tagName === "INPUT") {
              e.preventDefault();
              done();
            }
          }}
        >
          <div className="row between">
            <span className="col tight">
              <b>How much?</b>
              <span className="tiny faint">{p?.name ?? KIND_LABEL[kind] ?? "New item"}</span>
            </span>
            <button type="button" className="iconbtn" onClick={done} aria-label="Close"><X size={18} /></button>
          </div>
          <div className="q-row">
            <label className="field" style={{ flex: "1 1 220px" }}>
              <span className="label">Name on the proposal</span>
              <input data-name className="input sm" value={l.name} maxLength={160} placeholder="Sound walls" onChange={(e) => setLine(l.id, { name: e.target.value })} />
            </label>
            <label className="field" style={{ flex: "0 1 190px" }}>
              <span className="label">Goes in</span>
              <select className="select sm" value={l.option_id ?? "addon"} onChange={(e) => setLine(l.id, { option_id: e.target.value === "addon" ? null : e.target.value })}>
                {options.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
                <option value="addon">Add-ons (customer picks)</option>
              </select>
            </label>
            {renderArea(l, kind)}
          </div>
          <div className="q-quick-size col" style={{ gap: 12 }}>{renderSize(l)}</div>
          {kind !== "credit" && kind !== "custom" ? renderPricing(l, m) : null}
          {m.warn ? (
            <div className="alert warn small">
              <AlertTriangle size={15} style={{ flex: "none", marginTop: 1 }} />
              <span className="grow">{m.warn}</span>
            </div>
          ) : null}
          <div className="q-quick-sum">
            <span className="grow small muted">{m.detail || (sized ? "" : "Type the square feet (or how many) above and the price fills in.")}</span>
            <b>{money(m.price)}</b>
            {m.margin !== null && kind !== "credit" ? <span className={`tiny q-m ${marginCls(m.margin)}`}>{pct(m.margin)} margin</span> : null}
          </div>
          <div className="row wrap" style={{ gap: 8 }}>
            <button type="button" className="btn" onClick={done}><Check size={16} /> Add to {where === "the Add-ons" ? "Add-ons" : where}</button>
            <button type="button" className="btn dark" onClick={another}><Plus size={15} /> Add it, then add another</button>
            <span className="grow" />
            <button type="button" className="btn sm ghost danger-text" onClick={cancel}>Cancel</button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="q-ed">
      {/* ------------------------------------------------ header */}
      <header className="q-head">
        <Link href={props.lead ? `/ops/leads/${props.lead.id}` : "/ops/quotes"} className="iconbtn" aria-label="Back"><ChevronLeft size={22} /></Link>
        <div className="col tight grow" style={{ minWidth: 0 }}>
          <span className="tiny faint">
            Quote #{q.number}
            {props.lead ? <> · <Link href={`/ops/leads/${props.lead.id}`}>lead #{props.lead.number}</Link></> : null}
          </span>
          <b className="q-cust ellipsis">{props.customer?.name ?? "Customer"}</b>
        </div>
        <span className={`pill ${signed ? "ok" : status === "draft" ? "grey" : status === "declined" ? "grey" : "warn"}`}>{signed ? "Signed" : status === "viewed" ? "Opened" : status === "sent" ? "Sent" : status === "declined" ? "Declined" : "Draft"}</span>
        {!readOnly ? (
          <span className="q-save tiny faint" aria-live="polite">
            {save.state === "saving" ? <><LoaderCircle size={13} className="spin" /> Saving…</> : save.state === "saved" ? <><Check size={13} /> Saved</> : save.state === "error" ? <span className="red">Not saved: {save.error}</span> : null}
          </span>
        ) : null}
      </header>

      {signed ? (
        <div className="alert ok">
          <CircleCheck size={18} style={{ flex: "none", marginTop: 1 }} />
          <span>
            {q.signed_method === "office" ? (
              <>Sold on {q.signed_at ? dateTime(q.signed_at) : ""}{q.signed_note ? ` (${q.signed_note})` : ""}, recorded by {q.signed_by_name ?? "the office"}: </>
            ) : (
              <>Signed by <b>{q.signed_name}</b> on {q.signed_at ? dateTime(q.signed_at) : ""}: </>
            )}
            {options.find((o) => o.id === q.signed_option_id)?.name ?? "option"}
            {q.signed_addons.length ? ` + ${q.signed_addons.length} add-on${q.signed_addons.length === 1 ? "" : "s"}` : ""}, <b>{money(q.signed_total)}</b>. It can&apos;t be changed now; make a copy for changes.
          </span>
        </div>
      ) : null}
      {signed ? (
        props.job ? (
          <div className="q-job">
            <span className="small">This sale is <b>job #{props.job.number}</b>{props.canDispatch ? ". Put it on the rig board when you're ready." : "."}</span>
            <Link className="btn sm" href={`/ops/jobs/${props.job.id}`}><CalendarPlus size={15} /> Open the job</Link>
          </div>
        ) : props.canDispatch ? (
          <form action={makeJob} className="q-job">
            <input type="hidden" name="quote" value={q.id} />
            <span className="small">This quote was signed before jobs existed.</span>
            <button type="submit" className="btn sm"><CalendarPlus size={15} /> Make the job</button>
          </form>
        ) : null
      ) : null}
      {status === "declined" ? <div className="alert warn small"><span>The customer declined this quote{q.decline_reason ? `: "${q.decline_reason}"` : ""}. Make a copy to send a new one.</span></div> : null}
      {needsOk && !signed ? (
        <div className="alert warn">
          <ShieldAlert size={18} style={{ flex: "none", marginTop: 1 }} />
          <span className="grow">
            An option is under your lowest margin ({pct(fields.floor_margin)}). {props.can.approve ? "As the owner or office you can still send it, or OK it for your team." : "The owner or office needs to OK it before it can be sent."}
          </span>
          {props.can.approve && !dirty.current ? (
            <form action={approveQuote}>
              <input type="hidden" name="id" value={q.id} />
              <Submit className="btn sm" pendingText="…">OK it</Submit>
            </form>
          ) : null}
        </div>
      ) : q.approved_by_name && !signed ? (
        <div className="tiny faint">Under the lowest margin, OK&apos;d by {q.approved_by_name}{q.approved_at ? ` on ${dateShort(q.approved_at)}` : ""}.</div>
      ) : null}

      <div className="q-grid">
        {/* ------------------------------------------------ the work */}
        <div className="col" style={{ gap: 14, minWidth: 0 }}>
          <section className="card col" style={{ gap: 10 }}>
            <div className="q-row">
              <label className="field" style={{ flex: "1 1 240px" }}>
                <span className="label">Job name</span>
                <input className="input sm" value={fields.title ?? ""} disabled={readOnly} maxLength={140} placeholder="Attic and walls, 1,800 sq ft home" onChange={(e) => setF({ title: e.target.value })} />
              </label>
              <label className="field" style={{ flex: "1 1 220px" }}>
                <span className="label">Job address</span>
                <select className="select sm" value={addingAddr ? "__new" : fields.property_id ?? ""} disabled={readOnly} onChange={(e) => {
                  if (e.target.value === "__new") return setAddingAddr(true);
                  setAddingAddr(false);
                  setF({ property_id: e.target.value || null });
                }}>
                  <option value="">None</option>
                  {jobProps.map((p) => <option key={p.id} value={p.id}>{addressLine(p) || p.label || "Address"}</option>)}
                  {props.customer && !readOnly ? <option value="__new">+ New address…</option> : null}
                </select>
              </label>
            </div>
            {addingAddr && props.customer ? (
              <NewAddress
                customerId={props.customer.id}
                onSaved={(p) => {
                  setNewProps((x) => [...x, p]);
                  setAddingAddr(false);
                  setF({ property_id: p.id });
                }}
                onCancel={() => setAddingAddr(false)}
              />
            ) : null}
          </section>

          <div className="q-view">
            <span className="label" style={{ margin: 0 }}>View as</span>
            <div className="seg sm" role="radiogroup" aria-label="View as">
              <button type="button" role="radio" aria-checked={style === "lines"} className={style === "lines" ? "on" : ""} disabled={readOnly} onClick={() => changeStyle("lines")}>Line items</button>
              <button type="button" role="radio" aria-checked={style === "lump"} className={style === "lump" ? "on" : ""} disabled={readOnly} onClick={() => changeStyle("lump")}>Lump sum</button>
            </div>
            <span className="tiny faint">{style === "lines" ? "A price on every line." : "One table, one description and one price for each option."} The PDF and Send go out the way you&apos;re viewing it.</span>
          </div>

          <div className="q-tabs" role="tablist" aria-label="Options">
            {options.map((o) => (
              <button key={o.id} type="button" role="tab" aria-selected={o.id === optId} className={`q-tab${o.id === optId ? " on" : ""}${dropAt === o.id ? " drop" : ""}`} onClick={() => setOptId(o.id)} {...(readOnly ? {} : dropProps(o.id))}>
                <span className="ellipsis">{o.name}</span>
                <i>{money(totals.options[o.id]?.total ?? 0, false)}</i>
              </button>
            ))}
            {!readOnly && options.length < 6 ? (
              <button type="button" className="q-tab add" onClick={addOption} title="A second choice for the customer (starts as a copy)"><Plus size={15} /> Option</button>
            ) : null}
          </div>
          {drag ? <div className="q-drag-tip tiny">Drop it on an option&apos;s tab above, or on the Add-ons below. Hold Option (Alt on Windows) while you let go to copy it instead.</div> : null}

          <section className={`card col${dropAt === opt.id ? " q-drop" : ""}`} style={{ gap: 12 }} {...(readOnly ? {} : dropProps(opt.id))}>
            {!readOnly ? (
              <div className="q-row" style={{ alignItems: "flex-end" }}>
                <label className="field" style={{ flex: "1 1 180px" }}>
                  <span className="label">Option name</span>
                  <input className="input sm" value={opt.name} maxLength={60} onChange={(e) => { touch(); setOptions((os) => os.map((o) => (o.id === opt.id ? { ...o, name: e.target.value } : o))); }} />
                </label>
                <label className="field" style={{ flex: "2 1 240px" }}>
                  <span className="label">Short note for the customer (optional)</span>
                  <input className="input sm" value={opt.note ?? ""} maxLength={500} placeholder="Best comfort and lowest energy bills" onChange={(e) => { touch(); setOptions((os) => os.map((o) => (o.id === opt.id ? { ...o, note: e.target.value || null } : o))); }} />
                </label>
                {options.length > 1 ? (
                  <span className="row" style={{ gap: 6 }}>
                    {options.length <= 3 && !options.every((o, i) => o.name === ["Good", "Better", "Best"][i]) ? <button type="button" className="btn sm ghost" onClick={goodBetterBest}>Name them Good, Better, Best</button> : null}
                    <button type="button" className="btn sm ghost" onClick={() => removeOption(opt.id)} aria-label="Remove this option"><Trash2 size={14} /></button>
                  </span>
                ) : null}
              </div>
            ) : opt.note ? <span className="small muted">{opt.note}</span> : null}

            {alike && alike.merged ? (
              <div className="alert warn small q-alike">
                <span className="grow">
                  Same assembly and depth on more than one line: {alike.groups.map((g) => `${g.label} (${g.count})`).join(", ")}. Each should be one line.
                </span>
                <button type="button" className="btn sm dark" style={{ flex: "none" }} onClick={combineOpt}>Combine them</button>
              </div>
            ) : null}
            {style === "lump" ? renderLump() : optLines.length ? section(optLines) : <div className="q-empty small muted">No work in {opt.name} yet. Add a line, a package or pull in a takeoff.</div>}

            {!readOnly ? (
              <div className="row wrap" style={{ gap: 8 }}>
                <button type="button" className="btn sm" onClick={() => setPicker({ addon: false })}><Plus size={15} /> Add work</button>
                <button type="button" className="btn sm dark" onClick={() => setPkgOpen(true)}><Package size={15} /> Saved line groups</button>
                <button type="button" className="btn sm dark" onClick={() => setToOpen(true)}><Ruler size={15} /> From a takeoff</button>
              </div>
            ) : null}
          </section>

          <section ref={addonsRef} className={`card col${dropAt === "addon" ? " q-drop" : ""}`} style={{ gap: 10 }} {...(readOnly ? {} : dropProps(null))}>
            <div className="row between">
              <b>Add-ons</b>
              <span className="tiny faint">Extras the customer can tick when they sign</span>
            </div>
            {addons.length ? section(addons) : <span className="small muted">None. Upgrades like air sealing, a garage ceiling or removal go here.</span>}
            {!readOnly ? <div><button type="button" className="btn sm dark" onClick={() => setPicker({ addon: true })}><Plus size={15} /> Add-on</button></div> : null}
          </section>

          <section className="card col" style={{ gap: 10 }}>
            <b>Proposal words</b>
            <label className="field">
              <span className="label">Note at the top (optional)</span>
              <textarea className="textarea" rows={3} disabled={readOnly} maxLength={4000} value={fields.intro ?? ""} placeholder="Thanks for having us out. Here's what we recommend for your attic and walls…" onChange={(e) => setF({ intro: e.target.value })} />
            </label>
            <label className="field">
              <span className="label">Terms</span>
              <textarea className="textarea" rows={4} disabled={readOnly} maxLength={8000} value={fields.terms ?? ""} onChange={(e) => setF({ terms: e.target.value })} />
            </label>
          </section>
        </div>

        {/* ------------------------------------------------ totals and sending */}
        <aside className="col q-side" style={{ gap: 14 }}>
          <section className="card col" style={{ gap: 10 }}>
            <b>{opt.name}</b>
            <div className="q-tot">
              <span>Price</span><b>{money(ot?.price)}</b>
              {ot?.min_adj ? <><span className="tiny faint">incl. minimum job</span><span className="tiny faint">{money(ot.min_adj)}</span></> : null}
              {ot?.discount ? (
                <>
                  <span>{discountName(fields.discount_label)} ({num(fields.discount_pct ?? 0, 2)}%)</span>
                  <b className="q-disc-amt">−{money(ot.discount)}</b>
                </>
              ) : null}
              {ot?.surcharge ? (
                <>
                  <span>
                    {surchargeName(fields.surcharge_label)} ({num(fields.surcharge_pct ?? 0, 2)}%)
                    {fields.surcharge_show === false ? <span className="tiny faint"> · built into their prices</span> : null}
                  </span>
                  <b>{money(ot.surcharge)}</b>
                </>
              ) : null}
              <span>Tax</span><b>{fields.tax_exempt ? "Exempt" : money(ot?.tax)}</b>
              <span className="q-big">Total</span><b className="q-big">{money(ot?.total)}</b>
              {fields.deposit_pct ? <><span>Deposit ({num(fields.deposit_pct, 1)}%)</span><b>{money(ot?.deposit)}</b></> : null}
              <span>Your cost</span><b>{money(ot?.cost)}</b>
              <span>Margin</span><b className={`q-m ${marginCls(ot?.margin ?? null)}`}>{pct(ot?.margin)}</b>
            </div>
            {options.length > 1 ? (
              <div className="q-opts">
                {options.map((o) => (
                  <button key={o.id} type="button" className={o.id === optId ? "on" : ""} onClick={() => setOptId(o.id)}>
                    <span className="ellipsis">{o.name}</span>
                    <b>{money(totals.options[o.id]?.total ?? 0, false)}</b>
                    <i className={`q-m ${marginCls(totals.options[o.id]?.margin ?? null)}`}>{pct(totals.options[o.id]?.margin)}</i>
                  </button>
                ))}
              </div>
            ) : null}
            {addons.length ? <span className="tiny faint">Add-ons: {addons.length}, up to {money(addons.reduce((a, l) => a + (totals.addons[l.id]?.total ?? 0), 0))} more</span> : null}
            {target === null && priced.some((l) => l.kind !== "credit" && l.kind !== "custom" && !l.price_locked && math(l).margin_used === null) ? <div className="alert warn small"><span>No target margin yet, so lines without their own margin are $0 until you set one below (or in Settings &gt; Pricing).</span></div> : null}
            {warnings.length ? (
              <div className="alert warn small">
                <AlertTriangle size={15} style={{ flex: "none", marginTop: 1 }} />
                <span>{warnings.slice(0, 4).join(" ")}</span>
              </div>
            ) : null}
          </section>

          <section className="card col" style={{ gap: 10 }}>
            {link ? (
              <>
                <b>Proposal link</b>
                <div className="q-link">
                  <input className="input sm" readOnly value={link} onFocus={(e) => e.currentTarget.select()} aria-label="Proposal link" />
                  <button type="button" className="btn sm dark" onClick={() => void navigator.clipboard?.writeText(link)} aria-label="Copy link"><Copy size={14} /></button>
                </div>
                <div className="row wrap" style={{ gap: 8 }}>
                  <a className="btn sm dark" href={link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> Open</a>
                  {props.customer?.phone ? <a className="btn sm dark" href={`sms:${props.customer.phone}?&body=${encodeURIComponent(`Here's your proposal: ${link}`)}`}><MessageSquare size={14} /> Text it</a> : null}
                </div>
                <span className="tiny faint">
                  {q.viewed_at ? `Opened ${dateTime(q.viewed_at)}${q.view_count > 1 ? ` (${q.view_count} times)` : ""}.` : q.sent_at ? `Sent ${dateShort(q.sent_at)}; not opened yet.` : ""}
                  {q.valid_until && !signed ? ` Good until ${dateShort(q.valid_until)}.` : ""}
                </span>
              </>
            ) : null}
            {!signed && props.can.edit ? (
              <div className="q-send">
                <button type="button" className="btn q-send-btn" disabled={!priced.some((l) => l.option_id) || (needsOk && !props.can.approve)} onClick={() => setSendOpen(style)}>
                  <Send size={18} />
                  <span className="col tight"><b>{link ? "Send the quote again" : "Send the quote"}</b><span className="tiny">{style === "lump" ? "As a lump sum: one price and one description" : "As line items: a price on every line"}</span></span>
                </button>
              </div>
            ) : null}
            {!signed && status !== "declined" && props.can.edit ? (
              <button type="button" className="btn sm dark" disabled={!priced.some((l) => l.option_id) || (needsOk && !props.can.approve)} onClick={() => setSoldOpen(true)}>
                <Handshake size={15} /> Customer said yes another way
              </button>
            ) : null}
            <a className="btn sm dark" href={`/ops/quotes/${q.id}/pdf?style=${style}`} target="_blank" rel="noopener noreferrer"><FileDown size={15} /> PDF{style === "lump" ? " (lump sum)" : ""}</a>
            {report.id ? (
              <div className="q-report">
                <span className="small">
                  <Layers size={14} style={{ verticalAlign: -2 }} /> Takeoff report attached:{" "}
                  <b>{props.takeoffs.find((t) => t.id === report.id)?.name ?? "a takeoff"}</b>
                </span>
                <div className="row wrap" style={{ gap: 8 }}>
                  <a className="btn sm dark" href={`/ops/quotes/${q.id}/report`} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> See it</a>
                  {props.can.edit ? <button type="button" className="btn sm dark" onClick={() => setReportOpen(true)}>Change</button> : null}
                </div>
              </div>
            ) : props.can.edit ? (
              <button type="button" className="btn sm dark" onClick={() => setReportOpen(true)}><Layers size={15} /> Attach a takeoff report</button>
            ) : null}
            {props.can.order ? (
              <Link className="btn sm dark" href={`/ops/materials?quote=${q.id}&option=${signed && q.signed_option_id ? q.signed_option_id : optId}`}>
                <ShoppingCart size={15} /> Create material order
              </Link>
            ) : null}
          </section>

          <section className="card col" style={{ gap: 10 }}>
            <b>Pricing</b>
            <div className="seg sm" role="radiogroup" aria-label="Price level">
              <button type="button" role="radio" aria-checked={fields.price_level === "retail"} className={fields.price_level === "retail" ? "on" : ""} disabled={readOnly} onClick={() => setF({ price_level: "retail" })}>Retail</button>
              <button type="button" role="radio" aria-checked={fields.price_level === "builder"} className={fields.price_level === "builder" ? "on" : ""} disabled={readOnly} onClick={() => setF({ price_level: "builder" })}>Builder</button>
            </div>
            <div className="grid2">
              <NumBox label={fields.price_level === "builder" && st.builder_margin !== null ? "Target (builder in Settings)" : "Target margin"} value={fields.target_margin} onChange={(v) => setF({ target_margin: v })} suffix="%" disabled={readOnly || (fields.price_level === "builder" && st.builder_margin !== null)} />
              <NumBox label="Lowest margin" value={fields.floor_margin} onChange={(v) => setF({ floor_margin: v })} suffix="%" disabled={readOnly || !props.can.approve} />
              <NumBox label="Labor burden" value={fields.burden_pct} onChange={(v) => setF({ burden_pct: v })} suffix="%" disabled={readOnly} />
              <NumBox label="Deposit" value={fields.deposit_pct} onChange={(v) => setF({ deposit_pct: v })} suffix="%" disabled={readOnly} />
              <NumBox label="Tax rate" value={fields.tax_rate} onChange={(v) => setF({ tax_rate: v })} suffix="%" disabled={readOnly || fields.tax_exempt} />
              <NumBox label="Surcharge" value={fields.surcharge_pct ?? null} onChange={(v) => setF({ surcharge_pct: v })} suffix="%" placeholder="0" disabled={readOnly} />
            </div>
            {fields.surcharge_pct ? (
              <div className="q-sur col" style={{ gap: 8 }}>
                <label className="field">
                  <span className="label">Surcharge name</span>
                  <input className="input sm" maxLength={60} disabled={readOnly} value={fields.surcharge_label ?? ""} placeholder="Surcharge" onChange={(e) => setF({ surcharge_label: e.target.value })} />
                </label>
                <div className="seg sm" role="radiogroup" aria-label="Does the customer see the surcharge?">
                  <button type="button" role="radio" aria-checked={fields.surcharge_show !== false} className={fields.surcharge_show !== false ? "on" : ""} disabled={readOnly} onClick={() => setF({ surcharge_show: true })}>Show on the quote</button>
                  <button type="button" role="radio" aria-checked={fields.surcharge_show === false} className={fields.surcharge_show === false ? "on" : ""} disabled={readOnly} onClick={() => setF({ surcharge_show: false })}>Build into prices</button>
                </div>
                <span className="tiny faint">
                  {fields.surcharge_show === false
                    ? "The customer never sees the surcharge: every price on their quote is raised by it, and the totals match."
                    : `The customer sees "${surchargeName(fields.surcharge_label)} (${num(fields.surcharge_pct, 2)}%)" as its own line above the tax.`}
                </span>
              </div>
            ) : null}
            <div className="q-disc col" style={{ gap: 8 }}>
              <div className="q-disc-row">
                <label className="field grow">
                  <span className="label">Discount description</span>
                  <input className="input sm" maxLength={80} disabled={readOnly} value={fields.discount_label ?? ""} placeholder="Veteran discount" onChange={(e) => setF({ discount_label: e.target.value })} />
                </label>
                <NumBox label="Discount" value={fields.discount_pct ?? null} onChange={(v) => setF({ discount_pct: v === null ? null : Math.max(0, Math.min(100, v)) })} suffix="%" placeholder="0" disabled={readOnly} width={110} />
              </div>
              {fields.discount_pct ? (
                <span className="tiny faint">
                  The customer sees &quot;{discountName(fields.discount_label)} ({num(fields.discount_pct, 2)}%)&quot; taken off as its own line, before the tax{ot?.discount ? ` (−${money(ot.discount)} on ${opt.name})` : ""}. Your margin above is after the discount.
                </span>
              ) : null}
            </div>
            <label className="check small"><input type="checkbox" checked={fields.tax_exempt} disabled={readOnly} onChange={(e) => setF({ tax_exempt: e.target.checked })} /> Customer is tax exempt</label>
            <label className="check small"><input type="checkbox" checked={fields.tax_labor} disabled={readOnly || fields.tax_exempt} onChange={(e) => setF({ tax_labor: e.target.checked })} /> Tax labor too (not just materials)</label>
            <label className="field">
              <span className="label">Sales rep</span>
              <select className="select sm" value={fields.rep_id ?? ""} disabled={readOnly} onChange={(e) => setF({ rep_id: e.target.value || null })}>
                <option value="">Not assigned</option>
                {props.reps.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <span className="tiny faint">Direct margin: materials and labor only, no overhead. Prices follow the target unless a line has its own price.</span>
          </section>

          <section className="card col" style={{ gap: 8 }}>
            {props.can.edit || signed || status === "declined" ? (
              <form action={copyQuote}>
                <input type="hidden" name="id" value={q.id} />
                <Submit className="btn sm dark" pendingText="Copying…"><Layers size={15} /> Make a copy</Submit>
              </form>
            ) : null}
            {props.can.remove && !signed ? (
              <form action={deleteQuote} onSubmit={(e) => { if (!window.confirm("Delete this quote? This can't be undone.")) e.preventDefault(); }}>
                <input type="hidden" name="id" value={q.id} />
                <Submit className="btn sm ghost danger-text" pendingText="…"><Trash2 size={14} /> Delete quote</Submit>
              </form>
            ) : null}
          </section>
        </aside>
      </div>

      {/* ------------------------------------------------ dialogs */}
      {picker ? (
        <Picker
          products={props.products}
          book={book}
          services={props.services}
          addon={picker.addon}
          areas={workAreas}
          area={lastArea}
          setArea={setLastArea}
          onPick={addFor}
          onService={addService}
          onClose={() => setPicker(null)}
          onNewArea={props.can.hub ? () => setNewArea({ lineId: null }) : undefined}
          onNewItem={props.can.hub && book ? (type, name) => { setNewItem({ addon: picker.addon, type, name }); setPicker(null); } : undefined}
          cats={cats}
        />
      ) : null}
      {renderQuick()}
      {note ? (
        <div className="to-toast ok q-note" role="status" key={note.at}>
          <Check size={16} style={{ flex: "none" }} />
          <span className="grow">{note.text}</span>
          {note.go !== undefined && note.go !== optId ? (
            <button
              type="button"
              className="q-note-go"
              onClick={() => {
                if (note.go === null) addonsRef.current?.scrollIntoView({ block: "center", behavior: "smooth" });
                else if (note.go) setOptId(note.go);
                setNote(null);
              }}
            >
              Show me
            </button>
          ) : null}
          <button type="button" onClick={() => setNote(null)} aria-label="Close"><X size={15} /></button>
        </div>
      ) : null}
      {newArea ? <NewAreaDialog onClose={() => setNewArea(null)} onAdded={addArea} /> : null}
      {editItem ? <ItemDialog item={editItem} type={editItem.item_type === "service" ? "service" : "product"} areas={workAreas} categories={cats} depths={book?.depths ?? []} onClose={() => setEditItem(null)} /> : null}
      {newItem ? (
        <ItemDialog
          item={null}
          type={newItem.type}
          areas={workAreas}
          categories={cats}
          depths={book?.depths ?? []}
          startName={newItem.name}
          title={newItem.type === "service" ? "New service (saves to your Cost HUB)" : "New product (saves to your Cost HUB)"}
          onClose={() => setNewItem(null)}
          onSaved={(id) => setPendingAdd({ id, addon: newItem.addon })}
        />
      ) : null}
      {pkgOpen ? (
        <PackageDialog
          packages={packages}
          canSave={optLines.length > 0}
          onUse={addPackage}
          onSave={async (name) => {
            const r = await savePackage(name, optLines);
            if (!r.ok) return r.error ?? "Didn't save.";
            setPackages((p) => [...p, { id: r.id!, name, lines: optLines }].sort((a, b) => a.name.localeCompare(b.name)));
            return null;
          }}
          onDelete={async (id) => {
            await deletePackage(id);
            setPackages((p) => p.filter((x) => x.id !== id));
          }}
          onClose={() => setPkgOpen(false)}
        />
      ) : null}
      {toOpen ? (
        <div className="ops-modal" role="dialog" aria-modal="true" aria-label="From a takeoff" onClick={() => setToOpen(false)}>
          <div className="ops-modal-card col" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
            <div className="row between"><b>Add the work from a takeoff</b><button type="button" className="iconbtn" onClick={() => setToOpen(false)} aria-label="Close"><X size={18} /></button></div>
            <span className="small muted">Each measured item becomes a line in {opt.name}, in its work area, with your product picked. Check depths and R-values after.</span>
            {props.takeoffs.length ? (
              <div className="list">
                {props.takeoffs.map((t) => (
                  <button key={t.id} type="button" className="item" onClick={() => pullTakeoff(t.id)}>
                    <div className="grow" style={{ textAlign: "left", minWidth: 0 }}>
                      <div className="t ellipsis">{t.name}</div>
                      <div className="s ellipsis">{[t.customer, `updated ${dateShort(t.updated_at)}`].filter(Boolean).join(" · ")}</div>
                    </div>
                    <Plus size={16} />
                  </button>
                ))}
              </div>
            ) : (
              <span className="small muted">No takeoffs yet.</span>
            )}
            <Link href="/takeoff" className="btn sm dark"><Ruler size={15} /> Start a takeoff</Link>
          </div>
        </div>
      ) : null}
      {reportOpen ? (
        <ReportDialog
          quoteId={q.id}
          takeoffs={props.takeoffs}
          own={q.takeoff_id}
          current={report}
          onClose={() => setReportOpen(false)}
          onDone={(r) => {
            setReport(r);
            setReportOpen(false);
          }}
        />
      ) : null}
      {soldOpen ? (
        <SoldDialog
          quoteId={q.id}
          options={options}
          addons={priced.filter((l) => l.option_id === null)}
          current={optId}
          dirty={dirty.current || save.state === "saving"}
          flush={doSave}
          onClose={() => setSoldOpen(false)}
        />
      ) : null}
      {sendOpen ? (
        <SendDialog
          style={sendOpen}
          customer={props.customer}
          emailReady={props.emailReady}
          dirty={dirty.current || save.state === "saving"}
          flush={doSave}
          onSend={async (email, to, message) => {
            const r = await sendQuote(q.id, { email, to, message, style: sendOpen });
            if (r.ok) {
              if (r.link) setLink(r.link);
              if (status === "draft") setStatus("sent");
            }
            return r;
          }}
          onClose={() => setSendOpen(false)}
        />
      ) : null}
    </div>
  );
}

// ======================================================================================

function BlownFields({ l, chart: chart0, set, hub }: { l: QLine; chart: ReturnType<typeof chartFor>; set: (p: Partial<QLine>) => void; hub?: { book: CostBook; family: string } | null }) {
  // With the Cost HUB, R-values and framings come from its rows (cellulose has no maker's chart).
  if (hub && !chart0) return <HubBlownFields l={l} set={set} book={hub.book} family={hub.family} />;
  const chart = chart0;
  const walls = !!l.framing;
  const rows = chart && l.framing ? chart.walls.filter((w) => w.framing === l.framing) : [];
  return (
    <div className="q-row">
      <div className="field" style={{ flex: "0 0 auto" }}>
        <span className="label">Where</span>
        <div className="seg sm" role="radiogroup" aria-label="Where">
          <button type="button" role="radio" aria-checked={!walls} className={!walls ? "on" : ""} onClick={() => set({ framing: null, r_value: l.r_value && l.r_value >= 19 ? l.r_value : 38 })}>Attic (open blow)</button>
          <button type="button" role="radio" aria-checked={walls} className={walls ? "on" : ""} onClick={() => set({ framing: wallFramings(chart)[0] ?? "2x4", r_value: null })}>Walls (dense pack / BIBS)</button>
        </div>
      </div>
      {!walls ? (
        <label className="field" style={{ maxWidth: 160 }}>
          <span className="label">R-value</span>
          <select className="select sm" value={l.r_value ?? ""} onChange={(e) => set({ r_value: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Pick</option>
            {atticRs(chart).map((r) => <option key={r} value={r}>R-{r}</option>)}
          </select>
        </label>
      ) : (
        <>
          <label className="field" style={{ maxWidth: 130 }}>
            <span className="label">Framing</span>
            <select className="select sm" value={l.framing ?? ""} onChange={(e) => set({ framing: e.target.value, r_value: null })}>
              {wallFramings(chart).map((f) => <option key={f} value={f}>{f}</option>)}
            </select>
          </label>
          {rows.length > 1 ? (
            <label className="field" style={{ maxWidth: 220 }}>
              <span className="label">R-value / density</span>
              <select className="select sm" value={l.r_value ?? ""} onChange={(e) => set({ r_value: e.target.value ? Number(e.target.value) : null })}>
                <option value="">Densest ({rows[rows.length - 1].pcf} lb/cu ft)</option>
                {rows.map((w) => <option key={`${w.r}-${w.pcf}`} value={w.r}>R-{w.r} at {w.pcf} lb/cu ft</option>)}
              </select>
            </label>
          ) : null}
        </>
      )}
      {!chart ? <span className="tiny warn-text" style={{ alignSelf: "flex-end", paddingBottom: 10 }}>This product has no coverage chart (Settings &gt; Products).</span> : null}
    </div>
  );
}

function HubBlownFields({ l, set, book, family }: { l: QLine; set: (p: Partial<QLine>) => void; book: CostBook; family: string }) {
  const walls = !!l.framing;
  const attic = book.rates.filter((r) => r.family === family).sort((a, b) => a.r_value - b.r_value);
  const dense = book.rates.filter((r) => r.family === (family === "loose_cell" ? "dense_cell" : "dense_fg")).sort((a, b) => a.r_value - b.r_value);
  return (
    <div className="q-row">
      <div className="field" style={{ flex: "0 0 auto" }}>
        <span className="label">Where</span>
        <div className="seg sm" role="radiogroup" aria-label="Where">
          <button type="button" role="radio" aria-checked={!walls} className={!walls ? "on" : ""} onClick={() => set({ framing: null, r_value: attic.find((r) => r.r_value >= 38)?.r_value ?? attic[0]?.r_value ?? null })}>Attic (open blow)</button>
          <button type="button" role="radio" aria-checked={walls} className={walls ? "on" : ""} onClick={() => set({ framing: dense[0]?.framing ?? "2x4", r_value: dense[0]?.r_value ?? null })}>Walls / floors (dense pack)</button>
        </div>
      </div>
      {!walls ? (
        <label className="field" style={{ maxWidth: 200 }}>
          <span className="label">R-value</span>
          <select className="select sm" value={l.r_value ?? ""} onChange={(e) => set({ r_value: e.target.value ? Number(e.target.value) : null })}>
            <option value="">Pick</option>
            {attic.map((r) => <option key={r.id} value={r.r_value}>R-{r.r_value}{r.depth_in ? ` (${r.depth_in}")` : ""}</option>)}
          </select>
        </label>
      ) : (
        <label className="field" style={{ maxWidth: 220 }}>
          <span className="label">Framing</span>
          <select className="select sm" value={l.framing ?? ""} onChange={(e) => { const r = dense.find((x) => x.framing === e.target.value); set({ framing: e.target.value, r_value: r?.r_value ?? null }); }}>
            {dense.map((r) => <option key={r.id} value={r.framing}>{r.framing} · R-{r.r_value}</option>)}
          </select>
        </label>
      )}
      {!attic.length && !dense.length ? <span className="tiny warn-text" style={{ alignSelf: "flex-end", paddingBottom: 10 }}>No {FAMILY_LABEL[family as keyof typeof FAMILY_LABEL] ?? "blown-in"} rows in the Cost HUB yet.</span> : null}
    </div>
  );
}

type ServicePick = { svc: ServiceTemplate; area: { code: string; name: string }; product_id: string | null; depth: number | null; r: number | null; package_id: string | null; description: string };

function Picker({ products, book, services, addon, areas, area, setArea, onPick, onService, onClose, onNewArea, onNewItem, cats = [] }: { products: QProduct[]; book: CostBook | null; services: ServiceTemplate[]; addon: boolean; areas: WorkArea[]; area: string | null; setArea: (a: string | null) => void; onPick: (kind: string, p: QProduct | null, addon: boolean, pkgId?: string) => void; onService: (pick: ServicePick, addon: boolean) => void; onClose: () => void; onNewArea?: () => void; onNewItem?: (type: "product" | "service", name: string) => void; cats?: ProductCategory[] }) {
  const [q, setQ] = useState("");
  const [show, setShow] = useState<"all" | "services" | "products" | "packages">("all");
  const [svc, setSvc] = useState<ServiceTemplate | null>(null);
  const t = q.trim().toLowerCase();
  const words = t.split(/\s+/).filter(Boolean);
  const hit = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  const isService = (p: QProduct) => p.kind === "service";
  const on = products.filter((p) => p.active && (!t || hit(`${p.name} ${p.sku ?? ""}`)) && (show === "all" || (show === "services" ? isService(p) : show === "products" && !isService(p))));
  const pkgs = book && (show === "all" || show === "packages") ? book.packages.filter((x) => x.active && (!t || hit(x.name))) : [];
  const svcs = show === "all" || show === "services" ? services.filter((x) => x.active && (!t || hit(x.name))) : [];
  const perSq = (p: QProduct) => {
    const hp = book?.products.find((x) => x.id === p.id) as HubProduct | undefined;
    if (!book || !hp || hp.kind.startsWith("foam") || hp.family) return null;
    if (usesChart(book, hp)) {
      const rows = chartOf(book, hp.id);
      const rs = rows.map((r) => r.r_value).filter((x): x is number => !!x);
      return `Coverage chart: ${rs.length ? `R-${Math.min(...rs)} to R-${Math.max(...rs)}` : `${rows[0].depth_in}" to ${rows[rows.length - 1].depth_in}"`}`;
    }
    if (hp.item_type === "service") return `${money((hp.labor_rate ?? 0) + (hp.overhead ?? 0))}/${hp.labor_unit === "sqft" ? "sq ft" : hp.labor_unit ?? "unit"} cost`;
    const ps = perSqft(book, hp);
    return ps.material + ps.labor ? `${money(ps.material + ps.labor)}/sq ft cost · ${money(priceAt(ps.material + ps.labor, itemMargin(hp)))} at ${itemMargin(hp)}%` : null;
  };
  const productRow = (p: QProduct) => (
    <button key={p.id} type="button" className="q-pick" onClick={() => onPick(p.kind, p, addon)}>
      <span className="grow col tight" style={{ minWidth: 0, textAlign: "left" }}>
        <b className="ellipsis">{p.name}</b>
        <span className="tiny faint ellipsis">{perSq(p) ?? [p.sku, p.kind === "service" ? null : p.cost === null ? "no cost yet" : `${money(p.cost)}/${p.unit}`, p.yield_bf ? `${num(p.yield_bf)} bd ft/set` : null].filter(Boolean).join(" · ")}</span>
      </span>
      <Plus size={16} />
    </button>
  );
  // Foam first, then services, then packages, then everything else (Jeremiah, Dec 4 2026).
  const foam = on.filter((p) => GROUPS[0].kinds.includes(p.kind));
  const hubServices = on.filter((p) => p.kind === "service");
  // The contractor's own categories get their own groups (before Supplies).
  const base = GROUPS.slice(1).filter((g) => !g.kinds.includes("service"));
  const supplies = base.findIndex((g) => g.kinds.includes("supply"));
  const own = cats.map((c) => ({ title: c.label, kinds: [`cat:${c.key}`] }));
  const rest = supplies < 0 ? [...base, ...own] : [...base.slice(0, supplies), ...own, ...base.slice(supplies)];
  // Loose fill with its own coverage chart sits with the blown-in, not with the air seal items.
  const groupKind = (p: QProduct) => {
    const hp = book?.products.find((x) => x.id === p.id);
    if (hp && p.kind === "coverage" && looseOf(hp)) return "blown";
    if (hp && isOwnCategory(hp.category) && !isFoamKind(p.kind) && p.kind !== "service") return `cat:${hp.category}`;
    return p.kind;
  };
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label={addon ? "Add an add-on" : "Add work"} onClick={onClose}>
      <div className="ops-modal-card col q-picker" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between">
          <b>{svc ? svc.name : addon ? "Add an add-on" : "Add work"}</b>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        {svc ? (
          <ServiceSetup svc={svc} book={book} areas={areas} area={area} onBack={() => setSvc(null)} onAdd={(pick) => onService(pick, addon)} onNewArea={onNewArea} />
        ) : (
          <>
            <div className="field">
              <span className="label">Work area</span>
              <div className="chips wrap">
                {areas.map((a) => (
                  <button key={a.code} type="button" className={`chip sm${(area ?? areas[0]?.code) === a.code ? " on" : ""}`} onClick={() => setArea(a.code)}>{a.code} · {a.name}</button>
                ))}
                {onNewArea ? <button type="button" className="chip sm q-new" onClick={onNewArea}><Plus size={13} /> New work area</button> : null}
              </div>
            </div>
            <input className="input sm" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={book ? "Search products, services and packages" : "Find a product"} aria-label="Find a product" />
            {book || services.length ? (
              <div className="chips wrap">
                {(["all", "services", "products", "packages"] as const).map((k) => (
                  <button key={k} type="button" className={`chip sm${show === k ? " on" : ""}`} onClick={() => setShow(k)}>{k === "all" ? "All" : k[0].toUpperCase() + k.slice(1)}</button>
                ))}
              </div>
            ) : null}
            {onNewItem ? (
              <div className="row wrap" style={{ gap: 6 }}>
                <button type="button" className="btn sm dark q-new" onClick={() => onNewItem("product", q.trim())}><Plus size={14} /> New product</button>
                <button type="button" className="btn sm dark q-new" onClick={() => onNewItem("service", q.trim())}><Plus size={14} /> New service</button>
                <span className="tiny faint" style={{ alignSelf: "center" }}>Set its cost and labor once: it saves to your Cost HUB and goes on this quote.</span>
              </div>
            ) : null}
            <div className="q-pick-list">
              {foam.length ? (
                <div className="col" style={{ gap: 6 }}>
                  <span className="eyebrow">Spray foam</span>
                  {foam.map(productRow)}
                </div>
              ) : null}
              {svcs.length || hubServices.length ? (
                <div className="col" style={{ gap: 6 }}>
                  <span className="eyebrow">Services</span>
                  {svcs.map((x) => (
                    <button key={x.id} type="button" className="q-pick" onClick={() => setSvc(x)}>
                      <span className="grow col tight" style={{ minWidth: 0, textAlign: "left" }}>
                        <b className="ellipsis">{x.name}</b>
                        <span className="tiny faint ellipsis">Pick the work area{x.uses.startsWith("foam") ? " and depth" : x.uses === "batt" || x.uses.startsWith("loose") ? " and R-value" : ""}: the description fills in</span>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  ))}
                  {hubServices.map(productRow)}
                </div>
              ) : null}
              {pkgs.length && book ? (
                <div className="col" style={{ gap: 6 }}>
                  <span className="eyebrow">Item packages</span>
                  {pkgs.map((x) => {
                    const pm = packageMath(book, x);
                    return (
                      <button key={x.id} type="button" className="q-pick" onClick={() => onPick("package", null, addon, x.id)}>
                        <span className="grow col tight" style={{ minWidth: 0, textAlign: "left" }}>
                          <b className="ellipsis">{x.name}</b>
                          <span className="tiny faint ellipsis">{money(pm.cost)}/{x.measure === "lf" ? "lf" : "sq ft"} cost · {money(priceAt(pm.cost, x.margin_pct ?? 40))} at {x.margin_pct ?? 40}%</span>
                        </span>
                        <Plus size={16} />
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {rest.map((g) => {
                const list = on.filter((p) => g.kinds.includes(groupKind(p)));
                if (!list.length) return null;
                if (g.kinds.includes("batt"))
                  return byMaker(list).map((m) => (
                    <div key={`${g.title}-${m.k}`} className="col" style={{ gap: 6 }}>
                      <span className="eyebrow">Batts · {m.label}</span>
                      {[...m.list].sort((a, b) => (a.r_value ?? 0) - (b.r_value ?? 0)).map(productRow)}
                    </div>
                  ));
                return (
                  <div key={g.title} className="col" style={{ gap: 6 }}>
                    <span className="eyebrow">{g.title}</span>
                    {list.map(productRow)}
                  </div>
                );
              })}
              {!t && (show === "all" || show === "services") ? (
                <div className="col" style={{ gap: 6 }}>
                  <span className="eyebrow">Custom, labor and other</span>
                  <button type="button" className="q-pick" onClick={() => onPick("custom", null, addon)}>
                    <span className="grow col tight" style={{ textAlign: "left" }}><b>Custom entry</b><span className="tiny faint">Type a name, SKU, quantity and rate: the total adds up</span></span>
                    <Plus size={16} />
                  </button>
                  {PLAIN.map((x) => (
                    <button key={x.kind} type="button" className="q-pick" onClick={() => onPick(x.kind, null, addon)}>
                      <span className="grow col tight" style={{ textAlign: "left" }}><b>{x.label}</b><span className="tiny faint">{x.hint}</span></span>
                      <Plus size={16} />
                    </button>
                  ))}
                </div>
              ) : null}
              {t && !on.length && !pkgs.length && !svcs.length ? (
                onNewItem ? (
                  <div className="col" style={{ gap: 6 }}>
                    <span className="small muted">Nothing matches &ldquo;{q.trim()}&rdquo;.</span>
                    <button type="button" className="q-pick" onClick={() => onNewItem("product", q.trim())}>
                      <span className="grow col tight" style={{ textAlign: "left" }}><b>Add &ldquo;{q.trim()}&rdquo; as a new product</b><span className="tiny faint">Its cost and labor save to your Cost HUB for every quote</span></span>
                      <Plus size={16} />
                    </button>
                    <button type="button" className="q-pick" onClick={() => onNewItem("service", q.trim())}>
                      <span className="grow col tight" style={{ textAlign: "left" }}><b>Add &ldquo;{q.trim()}&rdquo; as a new service</b><span className="tiny faint">Labor and overhead only (removals, prep, trip charges)</span></span>
                      <Plus size={16} />
                    </button>
                  </div>
                ) : (
                  <span className="small muted">Nothing matches. The owner or office can add it in the Cost HUB, or use Custom entry.</span>
                )
              ) : null}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** A service on a quote: where it goes (work area), the depth or R-value, and its description (editable after). */
function ServiceSetup({ svc, book, areas, area, onBack, onAdd, onNewArea }: { svc: ServiceTemplate; book: CostBook | null; areas: WorkArea[]; area: string | null; onBack: () => void; onAdd: (pick: ServicePick) => void; onNewArea?: () => void }) {
  const allowed = svc.areas.length ? areas.filter((a) => svc.areas.includes(a.code)) : areas;
  const [code, setCode] = useState<string>(allowed.find((a) => a.code === area)?.code ?? allowed[0]?.code ?? "");
  // A work area just added (+ New work area) is picked for you.
  const seen = useRef(areas.length);
  useEffect(() => {
    if (areas.length > seen.current && area && allowed.some((a) => a.code === area)) setCode(area);
    seen.current = areas.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [areas.length, area]);
  const [other, setOther] = useState({ code: "", name: "" });
  const prods = (book?.products ?? []).filter((p) => p.active);
  const candidates =
    svc.uses === "foam_oc" || svc.uses === "foam_cc"
      ? prods.filter((p) => p.kind === svc.uses)
      : svc.uses === "loose_fg" || svc.uses === "loose_cell"
        ? prods
            .filter((p) => p.family === svc.uses || (book && usesChart(book, p) && looseOf(p) === svc.uses))
            .sort((x, y) => Number(stockCost(y) !== null) - Number(stockCost(x) !== null))
        : svc.uses === "service"
          ? prods.filter((p) => p.item_type === "service")
          : svc.uses === "product"
            ? prods.filter((p) => p.id === svc.product_id)
            : [];
  const [productId, setProductId] = useState<string | null>(svc.product_id && candidates.some((p) => p.id === svc.product_id) ? svc.product_id : candidates[0]?.id ?? null);
  const common = svc.uses === "foam_oc" ? FOAM_COMMON.oc : FOAM_COMMON.cc;
  const [depth, setDepth] = useState<number | null>(svc.uses === "foam_oc" ? 5.5 : svc.uses === "foam_cc" ? 2 : null);
  const batts = svc.uses === "batt" ? prods.filter((p) => p.family === "batt" || p.kind === "batt") : [];
  const battRs = [...new Set(batts.map((b) => Number(b.r_value)).filter(Boolean))].sort((a, b) => a - b);
  // R-values: a product with its own coverage chart offers its chart's rows; the others the Blown-in tab's.
  const chartOfId = (id: string | null) => {
    const hp = id ? prods.find((p) => p.id === id) ?? null : null;
    return hp && book && usesChart(book, hp) ? chartOf(book, hp.id) : null;
  };
  const rsFor = (id: string | null) => {
    const ch = chartOfId(id);
    if (ch) return ch.map((x) => x.r_value).filter((x): x is number => !!x);
    return svc.uses === "loose_fg" || svc.uses === "loose_cell" ? (book?.rates ?? []).filter((x) => x.family === svc.uses).map((x) => x.r_value) : [];
  };
  const looseRs = rsFor(productId);
  const pickR = (rs: number[]) => rs.find((x) => x >= 38) ?? rs[0] ?? null;
  const [r, setR] = useState<number | null>(svc.uses === "batt" ? battRs.find((x) => x >= 13) ?? battRs[0] ?? null : pickR(looseRs));
  const [facing, setFacing] = useState<"faced" | "unfaced">("unfaced");
  const battPick = batts.filter((b) => Number(b.r_value) === r);
  const [battId, setBattId] = useState<string | null>(null);
  const battProduct = battPick.find((b) => b.id === battId) ?? battPick.find((b) => b.facing === facing) ?? battPick[0] ?? null;
  const [pkgId, setPkgId] = useState<string | null>(book?.packages.find((x) => x.active)?.id ?? null);
  const [dIdx, setDIdx] = useState(0);
  const [edited, setEdited] = useState<string | null>(null);
  const a = code === "__other" ? { code: other.code.trim().toUpperCase().slice(0, 6) || "OT", name: other.name.trim() || "Other" } : allowed.find((x) => x.code === code) ?? { code, name: code };
  const prod = svc.uses === "batt" ? battProduct : prods.find((p) => p.id === productId) ?? null;
  const pkg = book?.packages.find((x) => x.id === pkgId) ?? null;
  const tpl = svc.descriptions[dIdx] ?? svc.descriptions[0] ?? { label: "Standard", text: "" };
  const chartDepth = svc.uses.startsWith("loose") ? chartRow(chartOfId(productId) ?? [], null, r)?.depth_in ?? null : null;
  const auto = fillDescription(tpl.text, { depth: depth ?? chartDepth, product: prod ? proposalName(prod) : null, area: a.name, code: a.code, r, facing: battProduct?.facing ?? facing, pkg: pkg?.name ?? null });
  const text = edited ?? auto;
  const ready = !!a.code && (svc.uses.startsWith("foam") ? !!depth && !!prod : svc.uses === "batt" ? !!battProduct : svc.uses.startsWith("loose") ? !!r && !!prod : svc.uses === "package" ? !!pkg : svc.uses === "service" ? !!prod : true);
  return (
    <div className="col" style={{ gap: 12 }}>
      <button type="button" className="linkbtn tiny" style={{ alignSelf: "flex-start" }} onClick={onBack}><ChevronLeft size={14} style={{ verticalAlign: -2 }} /> All products and services</button>
      <div className="field">
        <span className="label">Where is it being applied?</span>
        <div className="chips wrap">
          {allowed.map((x) => (
            <button key={x.code} type="button" className={`chip sm${code === x.code ? " on" : ""}`} onClick={() => setCode(x.code)}>{x.name} ({x.code})</button>
          ))}
          <button type="button" className={`chip sm${code === "__other" ? " on" : ""}`} onClick={() => setCode("__other")}>{onNewArea && !svc.areas.length ? "Just this quote…" : "Other…"}</button>
          {onNewArea && !svc.areas.length ? <button type="button" className="chip sm q-new" onClick={onNewArea}><Plus size={13} /> New work area</button> : null}
        </div>
        {code === "__other" ? (
          <div className="row" style={{ gap: 6, marginTop: 6 }}>
            <input className="input sm" style={{ width: 90 }} value={other.code} onChange={(e) => setOther({ ...other, code: e.target.value })} placeholder="Code" aria-label="Work area code" maxLength={6} />
            <input className="input sm grow" value={other.name} onChange={(e) => setOther({ ...other, name: e.target.value })} placeholder="Work area name (e.g. Bonus room walls)" aria-label="Work area name" maxLength={60} />
          </div>
        ) : null}
      </div>
      {candidates.length > 1 ? (
        <label className="field">
          <span className="label">{svc.uses === "service" ? "Which one" : "Product"}</span>
          <select
            className="select sm"
            value={productId ?? ""}
            onChange={(e) => {
              setProductId(e.target.value);
              const rs = rsFor(e.target.value);
              if (svc.uses.startsWith("loose") && (r === null || !rs.includes(r))) setR(pickR(rs));
            }}
          >
            {candidates.map((p) => <option key={p.id} value={p.id}>{p.name}{p.item_type !== "service" && stockCost(p) === null ? " (no cost yet)" : ""}</option>)}
          </select>
        </label>
      ) : null}
      {svc.uses === "foam_oc" || svc.uses === "foam_cc" ? (
        <div className="field">
          <span className="label">Depth (inches)</span>
          <div className="chips wrap">
            {common.map((d) => <button key={d} type="button" className={`chip sm${depth === d ? " on" : ""}`} onClick={() => setDepth(d)}>{d}&quot;</button>)}
            <input className="input sm" style={{ width: 90 }} inputMode="decimal" placeholder="Other" aria-label="Other depth" onChange={(e) => { const v = Number(e.target.value); if (v > 0 && v <= 24) setDepth(v); }} />
          </div>
        </div>
      ) : null}
      {svc.uses === "batt" ? (
        <div className="row wrap" style={{ gap: 8 }}>
          <label className="field">
            <span className="label">R-value</span>
            <select className="select sm" value={r ?? ""} onChange={(e) => { setR(Number(e.target.value)); setBattId(null); }}>
              {battRs.map((x) => <option key={x} value={x}>R-{x}</option>)}
            </select>
          </label>
          <label className="field">
            <span className="label">Facing</span>
            <select className="select sm" value={facing} onChange={(e) => { setFacing(e.target.value as "faced" | "unfaced"); setBattId(null); }}>
              <option value="unfaced">Unfaced</option>
              <option value="faced">Kraft faced</option>
            </select>
          </label>
          {battPick.length > 1 ? (
            <label className="field grow">
              <span className="label">Batt</span>
              <select className="select sm" value={battProduct?.id ?? ""} onChange={(e) => setBattId(e.target.value)}>
                {battPick.map((b) => <option key={b.id} value={b.id}>{b.sku} · {b.name}</option>)}
              </select>
            </label>
          ) : null}
        </div>
      ) : null}
      {svc.uses === "loose_fg" || svc.uses === "loose_cell" ? (
        <label className="field" style={{ maxWidth: 200 }}>
          <span className="label">R-value</span>
          <select className="select sm" value={r ?? ""} onChange={(e) => setR(Number(e.target.value))}>
            {looseRs.map((x) => { const row = chartRow(chartOfId(productId) ?? [], null, x); return <option key={x} value={x}>R-{x}{row ? ` (${row.depth_in}")` : ""}</option>; })}
          </select>
        </label>
      ) : null}
      {svc.uses === "package" && book ? (
        <label className="field">
          <span className="label">Package</span>
          <select className="select sm" value={pkgId ?? ""} onChange={(e) => setPkgId(e.target.value)}>
            {book.packages.filter((x) => x.active).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        </label>
      ) : null}
      {svc.descriptions.length > 1 ? (
        <div className="field">
          <span className="label">Description</span>
          <div className="chips wrap">
            {svc.descriptions.map((d, i) => <button key={i} type="button" className={`chip sm${dIdx === i ? " on" : ""}`} onClick={() => { setDIdx(i); setEdited(null); }}>{d.label}</button>)}
          </div>
        </div>
      ) : null}
      <label className="field">
        <span className="label">Description on the quote (change it for this quote if you need to)</span>
        <textarea className="textarea" rows={3} maxLength={2000} value={text} onChange={(e) => setEdited(e.target.value)} />
      </label>
      <button type="button" className="btn" disabled={!ready} onClick={() => onAdd({ svc, area: a, product_id: svc.uses === "batt" ? battProduct?.id ?? null : svc.uses === "package" ? null : prod?.id ?? null, depth: depth ?? chartDepth, r, package_id: svc.uses === "package" ? pkgId : null, description: text })}>
        <Plus size={16} /> Add to the quote
      </button>
    </div>
  );
}

function PackageDialog({ packages, canSave, onUse, onSave, onDelete, onClose }: { packages: Pkg[]; canSave: boolean; onUse: (p: Pkg) => void; onSave: (name: string) => Promise<string | null>; onDelete: (id: string) => Promise<void>; onClose: () => void }) {
  const [name, setName] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label="Saved line groups" onClick={onClose}>
      <div className="ops-modal-card col" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between"><b>Saved line groups</b><button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <span className="small muted">Your usual setups (&quot;Attic R-49 blown&quot;, &quot;New build open cell&quot;): drop one in, then type the sizes.</span>
        {packages.length ? (
          <div className="list">
            {packages.map((p) => (
              <div key={p.id} className="item">
                <div className="grow" style={{ minWidth: 0 }}>
                  <div className="t ellipsis">{p.name}</div>
                  <div className="s">{p.lines.length} line{p.lines.length === 1 ? "" : "s"}</div>
                </div>
                <button type="button" className="btn sm" onClick={() => onUse(p)}><Plus size={14} /> Use</button>
                <button type="button" className="iconbtn" aria-label={`Delete ${p.name}`} onClick={() => { if (window.confirm(`Delete the package "${p.name}"?`)) void onDelete(p.id); }}><Trash2 size={15} /></button>
              </div>
            ))}
          </div>
        ) : (
          <span className="small muted">No packages yet.</span>
        )}
        {canSave ? (
          <form
            className="col"
            style={{ gap: 8 }}
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              const r = await onSave(name);
              setBusy(false);
              setErr(r);
              if (!r) setName("");
            }}
          >
            <label className="field">
              <span className="label">Save this option&apos;s lines as a package</span>
              <input className="input sm" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Attic R-49 blown" required />
            </label>
            {err ? <span className="small red">{err}</span> : null}
            <button type="submit" className="btn sm dark" disabled={busy}>{busy ? "Saving…" : "Save package"}</button>
          </form>
        ) : null}
      </div>
    </div>
  );
}

function SendDialog({
  style,
  customer,
  emailReady,
  dirty,
  flush,
  onSend,
  onClose,
}: {
  style: "lump" | "lines";
  customer: Customer | null;
  emailReady: boolean;
  dirty: boolean;
  flush: () => Promise<void>;
  onSend: (email: boolean, to: string | null, message: string | null) => Promise<{ ok: boolean; error?: string; link?: string; emailed?: string | null; emailNote?: string | null }>;
  onClose: () => void;
}) {
  const [to, setTo] = useState(customer?.email ?? "");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  const [res, setRes] = useState<{ ok: boolean; error?: string; link?: string; emailed?: string | null; emailNote?: string | null } | null>(null);
  const go = async (email: boolean) => {
    setBusy(true);
    if (dirty) await flush();
    const r = await onSend(email, to || null, msg || null);
    setBusy(false);
    setRes(r);
  };
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label="Send the quote" onClick={onClose}>
      <div className="ops-modal-card col" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between"><b>{style === "lump" ? "Lump sum bid" : "Line-item bid"} to {customer?.name ?? "the customer"}</b><button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        {res?.ok ? (
          <>
            <div className="alert ok small">
              <CircleCheck size={16} style={{ flex: "none", marginTop: 1 }} />
              <span>{res.emailed ? `Emailed to ${res.emailed}.` : "Ready to share."} The lead moved to Quote sent.</span>
            </div>
            {res.emailNote ? <div className="alert warn small"><span>{res.emailNote}</span></div> : null}
            {res.link ? (
              <>
                <div className="q-link">
                  <input className="input sm" readOnly value={res.link} onFocus={(e) => e.currentTarget.select()} aria-label="Proposal link" />
                  <button type="button" className="btn sm dark" onClick={() => void navigator.clipboard?.writeText(res.link!)}><Copy size={14} /> Copy</button>
                </div>
                <div className="row wrap" style={{ gap: 8 }}>
                  {customer?.phone ? <a className="btn sm" href={`sms:${customer.phone}?&body=${encodeURIComponent(`Here's your proposal: ${res.link}`)}`}><MessageSquare size={14} /> Text it</a> : null}
                  <a className="btn sm dark" href={res.link} target="_blank" rel="noopener noreferrer"><ExternalLink size={14} /> See what they see</a>
                </div>
              </>
            ) : null}
            <button type="button" className="btn sm dark" onClick={onClose}>Done</button>
          </>
        ) : (
          <>
            <span className="small muted">
              {style === "lump" ? "They see one price for each option (and each add-on), with every line's description but no line prices." : "They see a price on every line, plus the option totals."} They get a private link: they can look it over on their phone, pick an option and add-ons, and sign. You&apos;ll see when they open it. Product documents you marked go with it.
            </span>
            <label className="field">
              <span className="label">Email</span>
              <input className="input sm" type="email" value={to} onChange={(e) => setTo(e.target.value)} placeholder="customer@email.com" />
            </label>
            <label className="field">
              <span className="label">Message (optional)</span>
              <textarea className="textarea" rows={3} maxLength={1500} value={msg} onChange={(e) => setMsg(e.target.value)} placeholder="Great meeting you today. Here's the proposal we talked about." />
            </label>
            {!emailReady ? <span className="tiny warn-text">Email from the app isn&apos;t working yet. Use &quot;Just get the link&quot; and text or email it yourself.</span> : null}
            {res && !res.ok ? <div className="alert err small"><span>{res.error}</span></div> : null}
            <div className="row wrap" style={{ gap: 8 }}>
              <button type="button" className="btn sm" disabled={busy || !to || !emailReady} onClick={() => void go(true)}><Send size={14} /> {busy ? "Sending…" : "Email it"}</button>
              <button type="button" className="btn sm dark" disabled={busy} onClick={() => void go(false)}><FileSignature size={14} /> Just get the link</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The customer said yes on paper, in person or by phone: record the option and add-ons they chose. */
function SoldDialog({
  quoteId,
  options,
  addons,
  current,
  dirty,
  flush,
  onClose,
}: {
  quoteId: string;
  options: QOption[];
  addons: QLine[];
  current: string;
  dirty: boolean;
  flush: () => Promise<void>;
  onClose: () => void;
}) {
  const [opt, setOpt] = useState(current);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("Signed the paper proposal");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const go = async () => {
    setBusy(true);
    setErr(null);
    if (dirty) await flush();
    const r = await markSold({ quote: quoteId, option: opt, addons: picked, note });
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    window.location.href = r.job ? `/ops/jobs/${r.job}?msg=${encodeURIComponent("Sold. The job is ready to schedule.")}` : `/ops/quotes/${quoteId}`;
  };
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label="Customer said yes" onClick={busy ? undefined : onClose}>
      <div className="ops-modal-card col" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between"><b>The customer said yes</b><button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <span className="small muted">For a signed paper proposal, a yes in person or on the phone. It counts as signed: the lead moves to Won and the job is made, ready to schedule.</span>
        {options.length > 1 ? (
          <div className="field">
            <span className="label">Which option</span>
            {options.map((o) => (
              <label key={o.id} className="check"><input type="radio" name="sold-opt" checked={opt === o.id} onChange={() => setOpt(o.id)} /> {o.name}</label>
            ))}
          </div>
        ) : null}
        {addons.length ? (
          <div className="field">
            <span className="label">Add-ons they want</span>
            {addons.map((a) => (
              <label key={a.id} className="check"><input type="checkbox" checked={picked.includes(a.id)} onChange={() => setPicked((p) => (p.includes(a.id) ? p.filter((x) => x !== a.id) : [...p, a.id]))} /> {a.name} ({money(a.price)})</label>
            ))}
          </div>
        ) : null}
        <label className="field">
          <span className="label">How they said yes</span>
          <input className="input" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
        </label>
        {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
        <button type="button" className="btn" disabled={busy || note.trim().length < 3} onClick={() => void go()}>
          <Handshake size={16} /> {busy ? "Saving…" : "Mark it sold"}
        </button>
      </div>
    </div>
  );
}

/** The line's price, typed: Enter or click away keeps it, Esc leaves it as it was, empty goes back to the Cost HUB's. */
function PriceIn({ value, locked, onDone }: { value: number; locked: boolean; onDone: (v: number | null | undefined) => void }) {
  const [t, setT] = useState(value ? String(Math.round(value * 100) / 100) : "");
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (cancel = false) => {
    if (done.current) return;
    done.current = true;
    if (cancel) return onDone(undefined);
    const raw = t.replace(/[$,\s]/g, "");
    if (raw === "") return onDone(locked ? null : undefined);
    const n = Number(raw);
    onDone(Number.isFinite(n) && n >= 0 ? n : undefined);
  };
  return (
    <span className="q-price-in">
      <span className="faint">$</span>
      <input
        ref={ref}
        className="input sm"
        inputMode="decimal"
        value={t}
        onChange={(e) => setT(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            finish();
          } else if (e.key === "Escape") {
            e.preventDefault();
            finish(true);
          }
        }}
        onBlur={() => finish()}
        aria-label="Your price for this line"
        title={locked ? "Clear it to go back to the Cost HUB price" : "Type any price: the margin follows it"}
      />
    </span>
  );
}

/** + New work area, from the quote: saved to the company's list (owner / office) and picked on the line. */
function NewAreaDialog({ onClose, onAdded }: { onClose: () => void; onAdded: (a: WorkArea) => void }) {
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const auto = name.trim().split(/\s+/).map((w) => w[0] ?? "").join("").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 3);
  const save = () =>
    start(async () => {
      setErr(null);
      const r = await addWorkArea(name, code || undefined);
      if (!r.ok) return setErr(r.error);
      if (r.code && r.name) onAdded({ code: r.code, name: r.name });
    });
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label="New work area" onClick={onClose}>
      <form className="ops-modal-card col" style={{ gap: 12, maxWidth: 440 }} onClick={(e) => e.stopPropagation()} onSubmit={(e) => { e.preventDefault(); if (name.trim()) save(); }}>
        <div className="row between">
          <b>New work area</b>
          <button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button>
        </div>
        <div className="row" style={{ gap: 8, alignItems: "flex-end" }}>
          <label className="field grow">
            <span className="label">Name</span>
            <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Bonus room walls" maxLength={60} autoFocus />
          </label>
          <label className="field" style={{ width: 92 }}>
            <span className="label">Code</span>
            <input className="input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder={auto || "BR"} maxLength={6} aria-label="Short code" />
          </label>
        </div>
        <span className="tiny faint">It&apos;s added to your work areas for every quote (change the list any time in the Cost HUB, Services tab).</span>
        {err ? <div className="alert err small"><span>{err}</span></div> : null}
        <div className="row" style={{ gap: 8 }}>
          <button type="submit" className="btn" disabled={pending || !name.trim()}>{pending ? "Adding…" : "Add work area"}</button>
          <button type="button" className="btn ghost" onClick={onClose}>Cancel</button>
        </div>
      </form>
    </div>
  );
}

/** Attach a takeoff's color-coded report to the quote (0162): the customer opens it from their proposal. */
function ReportDialog({
  quoteId,
  takeoffs,
  own,
  current,
  onClose,
  onDone,
}: {
  quoteId: string;
  takeoffs: { id: string; name: string; customer: string | null; updated_at: string }[];
  /** The takeoff this quote's lines came from, if any (it's listed first). */
  own: string | null;
  current: { id: string | null; measures: boolean };
  onClose: () => void;
  onDone: (r: { id: string | null; measures: boolean }) => void;
}) {
  const list = [...takeoffs].sort((a, b) => (a.id === own ? -1 : b.id === own ? 1 : 0));
  const [pick, setPick] = useState<string | null>(current.id ?? own ?? list[0]?.id ?? null);
  const [measures, setMeasures] = useState(current.measures);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const save = async (id: string | null) => {
    setBusy(true);
    setErr(null);
    const r = await attachReport(quoteId, id, measures);
    setBusy(false);
    if (!r.ok) return setErr(r.error);
    onDone({ id, measures });
  };
  return (
    <div className="ops-modal" role="dialog" aria-modal="true" aria-label="Attach a takeoff report" onClick={busy ? undefined : onClose}>
      <div className="ops-modal-card col" style={{ gap: 12 }} onClick={(e) => e.stopPropagation()}>
        <div className="row between"><b>Attach a takeoff report</b><button type="button" className="iconbtn" onClick={onClose} aria-label="Close"><X size={18} /></button></div>
        <span className="small muted">
          Your customer gets a button on their proposal that opens the color-coded report: the insulated surfaces on the elevations and the 3D envelope,
          with your company&apos;s name on it. (Paint the elevations in the takeoff first.)
        </span>
        {list.length ? (
          <div className="q-to-pick" role="radiogroup" aria-label="Takeoff">
            {list.map((t) => (
              <button key={t.id} type="button" role="radio" aria-checked={pick === t.id} className={pick === t.id ? "on" : ""} onClick={() => setPick(t.id)}>
                <span className="col tight grow" style={{ minWidth: 0 }}>
                  <b className="ellipsis">{t.name}</b>
                  <span className="tiny faint ellipsis">{[t.id === own ? "this quote's takeoff" : null, t.customer, `updated ${dateShort(t.updated_at)}`].filter(Boolean).join(" · ")}</span>
                </span>
                {pick === t.id ? <Check size={16} /> : null}
              </button>
            ))}
          </div>
        ) : (
          <span className="small muted">No takeoffs yet.</span>
        )}
        <label className="check small"><input type="checkbox" checked={measures} onChange={(e) => setMeasures(e.target.checked)} /> Also list what was measured (square feet and lengths)</label>
        {err ? <div className="alert err small" role="alert"><span>{err}</span></div> : null}
        <div className="row wrap" style={{ gap: 8 }}>
          <button type="button" className="btn" disabled={!pick || busy} onClick={() => void save(pick)}>{busy ? "Saving…" : current.id ? "Save" : "Attach"}</button>
          {pick ? <a className="btn dark" href={`/takeoff/${pick}/report`} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} /> Look at it first</a> : null}
          {current.id ? <button type="button" className="btn ghost danger-text" disabled={busy} onClick={() => void save(null)}>Remove it</button> : null}
          {!list.length ? <Link href="/takeoff" className="btn dark"><Ruler size={15} /> Start a takeoff</Link> : null}
        </div>
      </div>
    </div>
  );
}
