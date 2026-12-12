import "server-only";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { dateTime } from "@/lib/format";
import { LOGO_ASPECT, LOGO_PNG } from "@/lib/order-doc/logo";
import { answer, files, isShown, str, visibleSteps, type Data, type Field } from "@/lib/forms/engine";
import { LEGAL_VERSIONS, legalText, legalVersion } from "@/lib/forms/legal";
import type { Spec } from "@/lib/forms/engine";

// A submitted in-app form (Credit Application, Account Setup, RMA ...) as a printable PDF, for the file: every answer,
// the signatures, and the legal wording exactly as the signers saw it (the version they signed, lib/forms/legal.ts).
// Private numbers print masked (•••• 1234), except a bank account an admin or Accounting asks for in full; files print by name.

const INK = "#1d1d1f";
const GRAY = "#5b5f66";
const RULE = "#d5d8dd";
const RED = "#e31e24";
const GREEN = "#15803d";
const AMBER = "#b45309";

Font.registerHyphenationCallback((word) => [word]);

const s = StyleSheet.create({
  page: { paddingTop: 34, paddingBottom: 52, paddingHorizontal: 36, fontFamily: "Helvetica", fontSize: 8.6, color: INK },
  topbar: { position: "absolute", top: 0, left: 0, right: 0, height: 6.5, backgroundColor: RED },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  logo: { width: 140, height: 140 * LOGO_ASPECT },
  ident: { alignItems: "flex-end", maxWidth: 330 },
  kicker: { fontFamily: "Helvetica-Bold", fontSize: 7.4, letterSpacing: 1.3, color: RED, textAlign: "right" },
  h1: { fontFamily: "Helvetica-Bold", fontSize: 17, marginTop: 2, marginBottom: 5, lineHeight: 1.1, textAlign: "right" },
  stamp: { borderWidth: 1.2, borderRadius: 3, paddingVertical: 2.5, paddingHorizontal: 7, fontFamily: "Helvetica-Bold", fontSize: 7, letterSpacing: 0.7 },
  from: { flexDirection: "row", justifyContent: "space-between", marginTop: 11, paddingBottom: 5, borderBottomWidth: 2, borderBottomColor: INK, fontSize: 7.4, lineHeight: 1.35, color: GRAY },
  b: { fontFamily: "Helvetica-Bold", color: INK },
  facts: { flexDirection: "row", marginTop: 11, borderWidth: 0.7, borderColor: RULE, borderRadius: 2.5 },
  fact: { paddingVertical: 4.5, paddingHorizontal: 6.5 },
  factL: { fontFamily: "Helvetica-Bold", fontSize: 6, letterSpacing: 0.8, color: GRAY },
  factV: { fontFamily: "Helvetica-Bold", fontSize: 8.4, marginTop: 1 },
  secHead: { marginTop: 14, paddingBottom: 3, borderBottomWidth: 1.2, borderBottomColor: INK },
  secT: { fontFamily: "Helvetica-Bold", fontSize: 7.4, letterSpacing: 1.1, color: RED },
  sub: { marginTop: 7, fontFamily: "Helvetica-Bold", fontSize: 7.6, color: GRAY },
  row: { flexDirection: "row", borderBottomWidth: 0.6, borderBottomColor: RULE },
  cell: { flex: 1, paddingVertical: 4.5, paddingRight: 8, fontSize: 8.6, lineHeight: 1.35 },
  cellL: { fontSize: 6.9, color: GRAY, marginBottom: 1.2, lineHeight: 1.25 },
  cellV: { fontFamily: "Helvetica-Bold", fontSize: 8.7, lineHeight: 1.35 },
  sig: { height: 44, width: 190, objectFit: "contain", objectPosition: "left", marginTop: 2 },
  legal: { marginTop: 6, borderLeftWidth: 2, borderLeftColor: INK, paddingLeft: 8, paddingVertical: 2, fontSize: 7.9, lineHeight: 1.45 },
  info: { marginTop: 6, fontSize: 7.6, lineHeight: 1.4, color: GRAY },
  fine: { fontSize: 6.8, color: GRAY, marginTop: 10, lineHeight: 1.4 },
  foot: { position: "absolute", left: 36, right: 36, bottom: 20, borderTopWidth: 0.7, borderTopColor: RULE, paddingTop: 4, paddingRight: 64, fontSize: 6.6, color: GRAY },
  cont: { position: "absolute", left: 36, right: 36, top: 15, fontSize: 6.6, color: GRAY, fontFamily: "Helvetica-Bold", letterSpacing: 0.8 },
  pageNo: { position: "absolute", left: 36, right: 36, bottom: 20, paddingTop: 4.7, fontSize: 6.6, color: GRAY, textAlign: "right" },
});

const up = (t: string) => t.toUpperCase();

export type FormPdfInput = {
  spec: Spec;
  data: Data;
  ref: string | null;
  id: number;
  status: string;
  statusLabel: string;
  submittedName: string | null;
  submittedAt: string | null;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  /** Names for "staff" (people) and "customer" (company) answers, by id. */
  names: Map<string, string>;
  /** Private numbers printed in full (the bank account, for a bank reference), by field key. Everything else stays masked. */
  reveal?: Record<string, string>;
};

type Item = { kind: "head"; text: string } | { kind: "legal" | "info"; text: string } | { kind: "field"; label: string; value: string; sig?: string; wide: boolean };

/** One step's printable items: answers (two to a row), sub-headings, and the legal wording in the signed version. */
function itemsOf(d: FormPdfInput, fields: Field[], version: string | null): Item[] {
  const out: Item[] = [];
  for (const f of fields) {
    if (!isShown(f, d.data)) continue;
    if (f.t === "note") {
      const t = legalText(d.spec.key, version, f.k);
      const text = t === undefined ? f.text : t;
      if (text) out.push({ kind: f.tone === "legal" ? "legal" : "info", text });
      continue;
    }
    if (f.t === "head") {
      out.push({ kind: "head", text: f.text });
      continue;
    }
    const a = answer(f, d.data);
    if (!a) continue;
    const raw = str(d.data[f.k]);
    if (f.t === "signature") out.push({ kind: "field", label: f.label || "Signature", value: "", sig: raw.startsWith("data:image/") ? raw : undefined, wide: true });
    else if (f.t === "file") out.push({ kind: "field", label: f.label, value: files(d.data[f.k]).map((x) => x.name).join("\n"), wide: true });
    else if (f.t === "staff" || f.t === "customer") out.push({ kind: "field", label: f.label, value: d.names.get(raw) ?? a, wide: false });
    else if (f.t === "secret" && d.reveal?.[f.k]) out.push({ kind: "field", label: f.label, value: d.reveal[f.k], wide: false });
    else out.push({ kind: "field", label: f.label || "Agreed", value: a, wide: f.t === "textarea" || f.w === 6 || a.length > 60 });
  }
  // A sub-heading with nothing under it (an optional third reference, say) is left out.
  return out.filter((x, i) => {
    if (x.kind !== "head") return true;
    for (let j = i + 1; j < out.length; j++) {
      if (out[j].kind === "head") return false;
      if (out[j].kind === "field") return true;
    }
    return false;
  });
}

function Cell({ it }: { it: Extract<Item, { kind: "field" }> }) {
  return (
    <View style={s.cell}>
      <Text style={s.cellL}>{it.label}</Text>
      {it.sig ? (
        <>
          <Image src={it.sig} style={s.sig} />
          <Text style={{ fontSize: 6.6, color: GRAY }}>Signed electronically in AMBIT Intelligence</Text>
        </>
      ) : (
        <Text style={s.cellV}>{it.value}</Text>
      )}
    </View>
  );
}

/** The step's rows: answers two to a row (wide ones alone), sub-headings and wording. */
function blockNodes(items: Item[]): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  let pending: Extract<Item, { kind: "field" }> | null = null;
  const flush = (k: string) => {
    if (pending) out.push(<View key={k} style={s.row} wrap={false}><Cell it={pending} /><View style={s.cell} /></View>);
    pending = null;
  };
  items.forEach((it, i) => {
    if (it.kind === "head") {
      flush(`p${i}`);
      out.push(<Text key={i} style={s.sub}>{it.text}</Text>);
    } else if (it.kind !== "field") {
      flush(`p${i}`);
      out.push(<Text key={i} style={it.kind === "legal" ? s.legal : s.info}>{it.text}</Text>);
    } else if (it.wide) {
      flush(`p${i}`);
      out.push(<View key={i} style={s.row} wrap={false}><Cell it={it} /></View>);
    } else if (pending) {
      const a: Extract<Item, { kind: "field" }> = pending;
      pending = null;
      out.push(<View key={i} style={s.row} wrap={false}><Cell it={a} /><Cell it={it} /></View>);
    } else pending = it;
  });
  flush("end");
  return out;
}

export async function renderFormPdf(d: FormPdfInput): Promise<Buffer> {
  const version = legalVersion(d.spec.key, d.data as Record<string, unknown>);
  const lv = LEGAL_VERSIONS[d.spec.key];
  const vLabel = version && lv ? lv.versions[version]?.label ?? null : null;
  const stamp =
    d.status === "approved" ? { text: `APPROVED  ·  ${up(dateTime(d.decidedAt))}`, color: GREEN }
      : d.status === "denied" ? { text: `DENIED  ·  ${up(dateTime(d.decidedAt))}`, color: RED }
        : { text: up(d.statusLabel), color: d.status === "submitted" ? AMBER : GRAY };
  const company = str(d.data.company_name) || d.submittedName || "";
  const ref = d.ref ?? `#${d.id}`;
  const facts: [string, string, number][] = [
    ["SUBMITTED", d.submittedAt ? dateTime(d.submittedAt) : "Not yet", 1.4],
    ["BY", d.submittedName ?? "-", 1.2],
    ["REFERENCE", ref, 1],
  ];
  const steps = visibleSteps(d.spec, d.data, true);

  return renderToBuffer(
    <Document title={`${d.spec.title} ${ref}${company ? ` - ${company}` : ""}`} author="AMBIT Polyurethane" creator="AMBIT Intelligence" producer="AMBIT Intelligence">
      <Page size="LETTER" style={s.page}>
        <View style={s.topbar} fixed />
        <Text style={s.cont} fixed render={({ pageNumber }) => (pageNumber > 1 ? up(`${d.spec.title} · ${ref}${company ? ` · ${company}` : ""}`) : "")} />
        <View style={s.head}>
          <Image src={LOGO_PNG} style={s.logo} />
          <View style={s.ident}>
            <Text style={s.kicker}>{up(d.spec.title)}</Text>
            <Text style={s.h1}>{company || d.spec.title}</Text>
            <Text style={[s.stamp, { color: stamp.color, borderColor: stamp.color }]}>{stamp.text}</Text>
          </View>
        </View>
        <View style={s.from}>
          <Text><Text style={s.b}>AMBIT Polyurethane</Text>  ·  2925 Galleria Drive, Arlington, TX 76011  ·  (817) 677-1200  ·  Info@AmbitPU.com</Text>
        </View>
        <View style={s.facts}>
          {facts.map(([k, v, f], i) => (
            <View key={k} style={[s.fact, { flex: f }, i ? { borderLeftWidth: 0.7, borderLeftColor: RULE } : {}]}>
              <Text style={s.factL}>{k}</Text>
              <Text style={s.factV}>{v}</Text>
            </View>
          ))}
        </View>
        {steps.map((st) => {
          const items = itemsOf(d, st.fields, version);
          if (!items.some((x) => x.kind === "field" || x.kind === "legal")) return null;
          const nodes = blockNodes(items);
          // The heading travels with the step's first row, so it never sits alone at the bottom of a page.
          return (
            <View key={st.key}>
              <View wrap={false}>
                <View style={s.secHead}><Text style={s.secT}>{up(st.title)}</Text></View>
                {nodes[0]}
              </View>
              {nodes.slice(1)}
            </View>
          );
        })}
        {d.decidedBy ? (
          <Text style={s.fine}>{`${d.status === "approved" ? "Approved" : d.status === "denied" ? "Denied" : "Decided"} by ${d.decidedBy}${d.decidedAt ? `, ${dateTime(d.decidedAt)}` : ""}${d.decisionNote ? `: ${d.decisionNote}` : ""}`}</Text>
        ) : null}
        {vLabel ? <Text style={s.fine}>{`Signed on ${vLabel}. The wording above is exactly what the signers were shown.`}</Text> : null}
        <View style={s.foot} fixed>
          <Text>{`${d.spec.title} ${ref} · filled in and signed electronically in AMBIT Intelligence · ${d.reveal && Object.keys(d.reveal).length ? "bank account # in full for a bank reference, other private numbers masked" : "private numbers are masked"}`}</Text>
        </View>
        <Text style={s.pageNo} fixed render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </Page>
    </Document>,
  );
}

export const formPdfName = (title: string, ref: string | null, company: string) =>
  `${title} ${ref ?? ""} ${company}`.replace(/[^\w .()-]+/g, "").replace(/\s+/g, " ").trim() + ".pdf";
