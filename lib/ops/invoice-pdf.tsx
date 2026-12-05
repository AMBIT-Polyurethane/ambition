import "server-only";
import { Document, Font, Image, Link, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { KIND_LABEL, METHODS, termsText } from "@/lib/ops/billing";
import { docAddress, type InvoiceDoc } from "@/lib/ops/invoice-doc";

// The contractor's invoice as a PDF, in their logo and color (not AMBIT's). A pay application prints as the
// application and certificate for payment (summary page) and its continuation sheet (the schedule of values).

Font.registerHyphenationCallback((word) => [word]);

const INK = "#1d1d1f";
const GRAY = "#5b5f66";
const FAINT = "#8a8f97";
const RULE = "#d5d8dd";
const money = (v: number | null | undefined) => (v === null || v === undefined ? "–" : v.toLocaleString("en-US", { style: "currency", currency: "USD" }));
const day = (d: string | null | undefined) => (d ? new Date(d.length === 10 ? `${d}T12:00:00` : d).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "America/Chicago" }) : "");
const pct = (a: number, b: number) => (b ? `${((a / b) * 100).toFixed(1)}%` : "–");

const s = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 54, paddingHorizontal: 40, fontFamily: "Helvetica", fontSize: 9.4, color: INK },
  pageWide: { paddingTop: 30, paddingBottom: 48, paddingHorizontal: 28, fontFamily: "Helvetica", fontSize: 7.6, color: INK },
  bar: { position: "absolute", top: 0, left: 0, right: 0, height: 6 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  logo: { maxWidth: 170, maxHeight: 60, objectFit: "contain" },
  brand: { fontFamily: "Helvetica-Bold", fontSize: 18 },
  contact: { alignItems: "flex-end", fontSize: 8.4, color: GRAY, lineHeight: 1.4 },
  kicker: { fontFamily: "Helvetica-Bold", fontSize: 7.6, letterSpacing: 1.2, marginTop: 18 },
  h1: { fontFamily: "Helvetica-Bold", fontSize: 20, marginTop: 3, lineHeight: 1.1 },
  meta: { flexDirection: "row", marginTop: 14, gap: 18 },
  metaCol: { flex: 1 },
  lbl: { fontFamily: "Helvetica-Bold", fontSize: 7.2, letterSpacing: 1, color: GRAY, marginBottom: 2 },
  val: { fontSize: 9.4, lineHeight: 1.4 },
  facts: { width: 190 },
  fact: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 1.5 },
  thead: { flexDirection: "row", marginTop: 16, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: INK },
  th: { fontFamily: "Helvetica-Bold", fontSize: 7.2, letterSpacing: 0.8, color: GRAY },
  row: { flexDirection: "row", paddingVertical: 5, borderBottomWidth: 0.6, borderBottomColor: RULE },
  detail: { fontSize: 7.8, color: GRAY, marginTop: 1 },
  totals: { marginTop: 12, alignSelf: "flex-end", width: 250 },
  totRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 2.5 },
  totBig: { flexDirection: "row", justifyContent: "space-between", marginTop: 3, paddingTop: 5, borderTopWidth: 1.2, borderTopColor: INK, fontFamily: "Helvetica-Bold", fontSize: 12.5 },
  note: { marginTop: 16, fontSize: 8.6, color: GRAY, lineHeight: 1.45 },
  stamp: { position: "absolute", top: 120, right: 40, borderWidth: 3, borderRadius: 6, paddingVertical: 6, paddingHorizontal: 14, fontFamily: "Helvetica-Bold", fontSize: 26, transform: "rotate(-12deg)", opacity: 0.6 },
  foot: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", fontSize: 7, color: FAINT },
  // pay application
  box: { borderWidth: 0.8, borderColor: INK, padding: 8 },
  sumRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 3.2, borderBottomWidth: 0.5, borderBottomColor: RULE },
  sumN: { width: 18, fontFamily: "Helvetica-Bold" },
  sign: { flexDirection: "row", gap: 18, marginTop: 16 },
  signBox: { flex: 1, borderTopWidth: 0.8, borderTopColor: INK, paddingTop: 3, fontSize: 7.6, color: GRAY },
  cell: { paddingVertical: 3, paddingHorizontal: 3, borderRightWidth: 0.5, borderRightColor: RULE },
});

function Header({ d, logo, color }: { d: InvoiceDoc; logo: string | null; color: string }) {
  const c = d.company;
  return (
    <>
      <View style={[s.bar, { backgroundColor: color }]} fixed />
      <View style={s.head}>
        {/* eslint-disable-next-line jsx-a11y/alt-text */}
        {logo ? <Image src={logo} style={s.logo} /> : <Text style={s.brand}>{c.name}</Text>}
        <View style={s.contact}>
          {logo ? <Text style={{ fontFamily: "Helvetica-Bold", color: INK }}>{c.name}</Text> : null}
          {c.address ? <Text>{c.address}</Text> : null}
          {c.phone ? <Text>{c.phone}</Text> : null}
          {c.email ? <Text>{c.email}</Text> : null}
          {c.website ? <Text>{c.website}</Text> : null}
          {c.license_no ? <Text>License {c.license_no}</Text> : null}
        </View>
      </View>
    </>
  );
}

function InvoicePage({ d, logo, link, color }: { d: InvoiceDoc; logo: string | null; link: string | null; color: string }) {
  const i = d.invoice;
  const where = docAddress(d.property);
  const showQty = d.lines.some((l) => l.qty !== null && l.rate !== null);
  const label = i.kind === "standard" || i.kind === "final" ? "INVOICE" : KIND_LABEL[i.kind].toUpperCase();
  return (
    <Page size="LETTER" style={s.page} wrap>
      <Header d={d} logo={logo} color={color} />
      {i.status === "void" ? <Text style={[s.stamp, { color: "#b42318", borderColor: "#b42318" }]}>VOID</Text> : i.status === "paid" ? <Text style={[s.stamp, { color: "#15803d", borderColor: "#15803d" }]}>PAID</Text> : null}
      <Text style={[s.kicker, { color }]}>{label} #{i.number}</Text>
      <Text style={s.h1}>{i.title || "Invoice"}</Text>
      <View style={s.meta}>
        <View style={s.metaCol}>
          <Text style={s.lbl}>BILL TO</Text>
          <Text style={[s.val, { fontFamily: "Helvetica-Bold" }]}>{d.customer?.name ?? "Customer"}</Text>
          {where ? <Text style={s.val}>Job site: {where}</Text> : null}
          {d.customer?.email ? <Text style={s.val}>{d.customer.email}</Text> : null}
        </View>
        <View style={s.facts}>
          <View style={s.fact}><Text style={{ color: GRAY }}>Invoice date</Text><Text>{day(i.issue_date)}</Text></View>
          <View style={s.fact}><Text style={{ color: GRAY }}>Due</Text><Text style={{ fontFamily: "Helvetica-Bold" }}>{i.due_date && i.due_date !== i.issue_date ? day(i.due_date) : termsText(0)}</Text></View>
          {d.job ? <View style={s.fact}><Text style={{ color: GRAY }}>Job</Text><Text>#{d.job.number}</Text></View> : null}
          {i.po ? <View style={s.fact}><Text style={{ color: GRAY }}>PO</Text><Text>{i.po}</Text></View> : null}
        </View>
      </View>

      <View style={s.thead}>
        <Text style={[s.th, { flex: 1 }]}>DESCRIPTION</Text>
        {showQty ? <Text style={[s.th, { width: 60, textAlign: "right" }]}>QTY</Text> : null}
        {showQty ? <Text style={[s.th, { width: 70, textAlign: "right" }]}>RATE</Text> : null}
        <Text style={[s.th, { width: 86, textAlign: "right" }]}>AMOUNT</Text>
      </View>
      {d.lines.map((l, k) => (
        <View key={k} style={s.row} wrap={false}>
          <View style={{ flex: 1, paddingRight: 8 }}>
            <Text style={l.kind === "less" ? { color: GRAY } : undefined}>{l.name}</Text>
            {l.detail ? <Text style={s.detail}>{l.detail}</Text> : null}
          </View>
          {showQty ? <Text style={{ width: 60, textAlign: "right" }}>{l.qty !== null && l.rate !== null ? `${l.qty.toLocaleString("en-US")}${l.unit ? ` ${l.unit}` : ""}` : ""}</Text> : null}
          {showQty ? <Text style={{ width: 70, textAlign: "right" }}>{l.qty !== null && l.rate !== null ? money(l.rate) : ""}</Text> : null}
          <Text style={{ width: 86, textAlign: "right", fontFamily: "Helvetica-Bold" }}>{money(l.amount)}</Text>
        </View>
      ))}

      <View style={s.totals} wrap={false}>
        <View style={s.totRow}><Text>Subtotal</Text><Text>{money(i.subtotal)}</Text></View>
        {i.tax ? <View style={s.totRow}><Text>Sales tax{i.tax_rate ? ` (${i.tax_rate}%${i.tax_note ? ` ${i.tax_note}` : ""})` : i.tax_note ? ` (${i.tax_note})` : ""}</Text><Text>{money(i.tax)}</Text></View> : null}
        <View style={[s.totRow, { fontFamily: "Helvetica-Bold" }]}><Text>Total</Text><Text>{money(i.total)}</Text></View>
        {d.payments.map((p, k) => (
          <View key={k} style={[s.totRow, { color: GRAY }]}><Text>Paid {day(p.received_on)} ({METHODS.find((m) => m.key === p.method)?.label ?? p.method})</Text><Text>-{money(p.amount)}</Text></View>
        ))}
        <View style={s.totBig}><Text>{i.status === "void" ? "Void" : "Balance due"}</Text><Text>{i.status === "void" ? money(0) : money(i.balance)}</Text></View>
      </View>

      {i.memo ? <Text style={s.note}>{i.memo}</Text> : null}
      {d.company.pay_note ? (
        <View style={s.note} wrap={false}>
          <Text style={s.lbl}>HOW TO PAY</Text>
          <Text>{d.company.pay_note}</Text>
        </View>
      ) : null}
      {i.pay_link && i.balance > 0 && i.status !== "void" ? (
        <Text style={[s.note, { color: INK }]}>Pay online: <Link src={i.pay_link}>{i.pay_link}</Link></Text>
      ) : link ? (
        <Text style={[s.note, { fontSize: 8 }]}>View online: <Link src={link}>{link}</Link></Text>
      ) : null}
      <Text style={[s.note, { textAlign: "center", color: INK, fontFamily: "Helvetica-Bold" }]}>Thank you for your business.</Text>
      <View style={s.foot} fixed>
        <Text>{d.company.name} · Invoice #{i.number}</Text>
        <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
      </View>
    </Page>
  );
}

function PayAppPages({ d, logo, color }: { d: InvoiceDoc; logo: string | null; color: string }) {
  const i = d.invoice;
  const a = i.aia;
  const b = d.billing;
  const where = docAddress(d.property);
  const rows: [string, string, number | null][] = a
    ? [
        ["1", "Original contract sum", a.contract],
        ["2", "Net change by change orders", a.changes],
        ["3", "Contract sum to date (line 1 + 2)", a.contract_to_date],
        ["4", "Total completed and stored to date (column G)", a.completed_to_date],
        ["5a", `Retainage: ${a.ret_pct}% of completed work (columns D + E)`, a.ret_work],
        ["5b", `Retainage: ${a.ret_pct}% of stored material (column F)`, a.ret_stored],
        ["5", "Total retainage (line 5a + 5b)", a.ret_total],
        ["6", "Total earned less retainage (line 4 minus line 5)", a.earned_less_ret],
        ["7", "Less previous certificates for payment (line 6 from the prior application)", a.prev_certs],
        ["8", "Current payment due", a.due],
        ["9", "Balance to finish, including retainage (line 3 minus line 6)", a.balance_to_finish],
      ]
    : [];
  const W = { a: 26, b: 0, c: 66, d: 66, e: 62, f: 58, g: 70, p: 34, h: 62, i: 56 };
  const tot = d.lines.reduce(
    (t, l) => ({ c: t.c + (l.scheduled ?? 0), d: t.d + (l.prev_done ?? 0), e: t.e + (l.this_period ?? 0), f: t.f + (l.stored ?? 0) }),
    { c: 0, d: 0, e: 0, f: 0 },
  );
  const ret = (i.retainage_pct ?? 0) / 100;
  return (
    <>
      <Page size="LETTER" style={s.page}>
        <Header d={d} logo={logo} color={color} />
        {i.status === "void" ? <Text style={[s.stamp, { color: "#b42318", borderColor: "#b42318" }]}>VOID</Text> : null}
        <Text style={[s.kicker, { color }]}>APPLICATION #{i.app_no ?? 1}  ·  INVOICE #{i.number}</Text>
        <Text style={s.h1}>Application and Certificate for Payment</Text>
        <View style={s.meta}>
          <View style={s.metaCol}>
            <Text style={s.lbl}>TO (OWNER)</Text>
            <Text style={s.val}>{b?.owner_name || d.customer?.name || ""}</Text>
            {b?.owner_address ? <Text style={s.val}>{b.owner_address}</Text> : null}
            <Text style={[s.lbl, { marginTop: 8 }]}>PROJECT</Text>
            <Text style={s.val}>{b?.project_name || d.job?.title || ""}</Text>
            {where ? <Text style={s.val}>{where}</Text> : null}
            {b?.architect ? <><Text style={[s.lbl, { marginTop: 8 }]}>ARCHITECT</Text><Text style={s.val}>{b.architect}</Text></> : null}
          </View>
          <View style={{ width: 210 }}>
            <View style={s.fact}><Text style={{ color: GRAY }}>Application no.</Text><Text style={{ fontFamily: "Helvetica-Bold" }}>{i.app_no ?? 1}</Text></View>
            <View style={s.fact}><Text style={{ color: GRAY }}>Period to</Text><Text>{day(i.period_to ?? i.issue_date)}</Text></View>
            <View style={s.fact}><Text style={{ color: GRAY }}>Application date</Text><Text>{day(i.issue_date)}</Text></View>
            {b?.project_no ? <View style={s.fact}><Text style={{ color: GRAY }}>Project no.</Text><Text>{b.project_no}</Text></View> : null}
            {b?.contract_date ? <View style={s.fact}><Text style={{ color: GRAY }}>Contract date</Text><Text>{day(b.contract_date)}</Text></View> : null}
            {b?.contract_for ? <View style={s.fact}><Text style={{ color: GRAY }}>Contract for</Text><Text>{b.contract_for}</Text></View> : null}
            {i.po ? <View style={s.fact}><Text style={{ color: GRAY }}>PO</Text><Text>{i.po}</Text></View> : null}
            {d.job ? <View style={s.fact}><Text style={{ color: GRAY }}>Job</Text><Text>#{d.job.number}</Text></View> : null}
          </View>
        </View>
        <View style={[s.box, { marginTop: 14 }]}>
          <Text style={[s.lbl, { marginBottom: 4 }]}>CONTRACTOR&apos;S APPLICATION FOR PAYMENT</Text>
          {rows.map(([k, label, v]) => (
            <View key={k} style={[s.sumRow, k === "8" ? { borderBottomWidth: 1.2, borderBottomColor: INK, fontFamily: "Helvetica-Bold", fontSize: 11 } : {}]}>
              <Text style={s.sumN}>{k}</Text>
              <Text style={{ flex: 1 }}>{label}</Text>
              <Text style={{ width: 96, textAlign: "right" }}>{money(v)}</Text>
            </View>
          ))}
          <Text style={[s.detail, { marginTop: 4 }]}>The continuation sheet that follows lists each line of the schedule of values.</Text>
        </View>
        <View style={{ marginTop: 12 }} wrap={false}>
          <Text style={s.lbl}>CONTRACTOR&apos;S CERTIFICATION</Text>
          <Text style={{ fontSize: 8.4, lineHeight: 1.45, color: GRAY }}>
            To the best of our knowledge, the work covered by this application has been completed as described in the contract documents, the amounts shown are correct, and all
            amounts from earlier certificates for payment have been paid by us to those we owe for work and materials on this project.
          </Text>
          <View style={s.sign}>
            <View style={{ flex: 1 }}><View style={{ height: 30 }} /><View style={s.signBox}><Text>{d.company.name}, by</Text></View></View>
            <View style={{ width: 140 }}><View style={{ height: 30 }} /><View style={s.signBox}><Text>Date</Text></View></View>
          </View>
        </View>
        <View style={{ marginTop: 14 }} wrap={false}>
          <Text style={s.lbl}>CERTIFICATE FOR PAYMENT</Text>
          <View style={s.sign}>
            <View style={{ flex: 1 }}><View style={{ height: 22 }} /><View style={s.signBox}><Text>Amount certified: $</Text></View></View>
            <View style={{ flex: 1 }}><View style={{ height: 22 }} /><View style={s.signBox}><Text>Architect / owner&apos;s representative, by</Text></View></View>
            <View style={{ width: 110 }}><View style={{ height: 22 }} /><View style={s.signBox}><Text>Date</Text></View></View>
          </View>
        </View>
        {d.company.pay_note ? <Text style={s.note}>{d.company.pay_note}</Text> : null}
        <View style={s.foot} fixed>
          <Text>{d.company.name} · Application #{i.app_no ?? 1} · Invoice #{i.number}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
      <Page size="LETTER" orientation="landscape" style={s.pageWide} wrap>
        <View style={[s.bar, { backgroundColor: color }]} fixed />
        <View style={s.head}>
          <Text style={{ fontFamily: "Helvetica-Bold", fontSize: 13 }}>Continuation Sheet</Text>
          <Text style={{ color: GRAY }}>
            Application #{i.app_no ?? 1} · Period to {day(i.period_to ?? i.issue_date)} · {b?.project_name || d.job?.title || d.customer?.name || ""}
          </Text>
        </View>
        <View style={[s.thead, { marginTop: 8 }]} fixed>
          <Text style={[s.th, { width: W.a }]}>A{"\n"}ITEM</Text>
          <Text style={[s.th, { flex: 1 }]}>B{"\n"}DESCRIPTION OF WORK</Text>
          <Text style={[s.th, { width: W.c, textAlign: "right" }]}>C{"\n"}SCHEDULED VALUE</Text>
          <Text style={[s.th, { width: W.d, textAlign: "right" }]}>D{"\n"}FROM PREVIOUS (D+E)</Text>
          <Text style={[s.th, { width: W.e, textAlign: "right" }]}>E{"\n"}THIS PERIOD</Text>
          <Text style={[s.th, { width: W.f, textAlign: "right" }]}>F{"\n"}STORED</Text>
          <Text style={[s.th, { width: W.g, textAlign: "right" }]}>G{"\n"}DONE + STORED</Text>
          <Text style={[s.th, { width: W.p, textAlign: "right" }]}>%{"\n"}(G÷C)</Text>
          <Text style={[s.th, { width: W.h, textAlign: "right" }]}>H{"\n"}TO FINISH</Text>
          <Text style={[s.th, { width: W.i, textAlign: "right" }]}>I{"\n"}RETAINAGE</Text>
        </View>
        {d.lines.map((l, k) => {
          const c = l.scheduled ?? 0;
          const dd = l.prev_done ?? 0;
          const e = l.this_period ?? 0;
          const f = l.stored ?? 0;
          const g = dd + e + f;
          return (
            <View key={k} style={s.row} wrap={false}>
              <Text style={{ width: W.a }}>{k + 1}</Text>
              <View style={{ flex: 1, paddingRight: 6 }}>
                <Text>{l.name}</Text>
                {l.detail ? <Text style={[s.detail, { fontSize: 6.8 }]}>{l.detail}</Text> : null}
              </View>
              <Text style={{ width: W.c, textAlign: "right" }}>{money(c)}</Text>
              <Text style={{ width: W.d, textAlign: "right" }}>{money(dd)}</Text>
              <Text style={{ width: W.e, textAlign: "right" }}>{money(e)}</Text>
              <Text style={{ width: W.f, textAlign: "right" }}>{money(f)}</Text>
              <Text style={{ width: W.g, textAlign: "right" }}>{money(g)}</Text>
              <Text style={{ width: W.p, textAlign: "right" }}>{pct(g, c)}</Text>
              <Text style={{ width: W.h, textAlign: "right" }}>{money(c - g)}</Text>
              <Text style={{ width: W.i, textAlign: "right" }}>{money(Math.round((dd + e + f) * ret * 100) / 100)}</Text>
            </View>
          );
        })}
        <View style={[s.row, { borderBottomWidth: 1.2, borderBottomColor: INK, fontFamily: "Helvetica-Bold" }]} wrap={false}>
          <Text style={{ width: W.a }} />
          <Text style={{ flex: 1 }}>Totals</Text>
          <Text style={{ width: W.c, textAlign: "right" }}>{money(tot.c)}</Text>
          <Text style={{ width: W.d, textAlign: "right" }}>{money(tot.d)}</Text>
          <Text style={{ width: W.e, textAlign: "right" }}>{money(tot.e)}</Text>
          <Text style={{ width: W.f, textAlign: "right" }}>{money(tot.f)}</Text>
          <Text style={{ width: W.g, textAlign: "right" }}>{money(tot.d + tot.e + tot.f)}</Text>
          <Text style={{ width: W.p, textAlign: "right" }}>{pct(tot.d + tot.e + tot.f, tot.c)}</Text>
          <Text style={{ width: W.h, textAlign: "right" }}>{money(tot.c - tot.d - tot.e - tot.f)}</Text>
          <Text style={{ width: W.i, textAlign: "right" }}>{money(a?.ret_total ?? 0)}</Text>
        </View>
        <View style={[s.foot, { left: 28, right: 28 }]} fixed>
          <Text>{d.company.name} · Application #{i.app_no ?? 1} · Invoice #{i.number}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </>
  );
}

export async function renderInvoicePdf(d: InvoiceDoc, opts: { logo: string | null; link: string | null }): Promise<Buffer> {
  const logo = opts.logo && /\.(png|jpe?g)(\?|$)/i.test(opts.logo) ? opts.logo : null;
  const color = d.company.color && /^#[0-9a-f]{6}$/i.test(d.company.color) ? d.company.color : "#e33527";
  return renderToBuffer(
    <Document title={`Invoice ${d.invoice.number} - ${d.company.name}`} author={d.company.name}>
      {d.invoice.kind === "aia" ? <PayAppPages d={d} logo={logo} color={color} /> : <InvoicePage d={d} logo={logo} link={opts.link} color={color} />}
    </Document>,
  );
}
