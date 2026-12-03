import "server-only";
import { Document, Font, Image, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import { LOGO_ASPECT, LOGO_PNG } from "@/lib/order-doc/logo";
import { NDA_TITLE, ndaSections } from "@/lib/ops/nda";

// The signed beta NDA as a PDF: emailed to the signer and to AMBIT right after signing (0131).

Font.registerHyphenationCallback((word) => [word]);
const RED = "#E33527";
const s = StyleSheet.create({
  page: { paddingTop: 36, paddingBottom: 46, paddingHorizontal: 44, fontFamily: "Helvetica", fontSize: 9, color: "#18181b", lineHeight: 1.4 },
  head: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderBottomWidth: 2, borderBottomColor: RED, paddingBottom: 8, marginBottom: 12 },
  kicker: { fontFamily: "Helvetica-Bold", fontSize: 7.5, letterSpacing: 1.3, color: RED },
  title: { fontFamily: "Helvetica-Bold", fontSize: 14, marginBottom: 2 },
  sub: { fontSize: 8, color: "#52525b", marginBottom: 10 },
  h: { fontFamily: "Helvetica-Bold", fontSize: 9.5, marginTop: 8, marginBottom: 3 },
  p: { marginBottom: 4, textAlign: "justify" },
  sigBox: { marginTop: 16, borderWidth: 1, borderColor: "#d4d4d8", borderRadius: 4, padding: 12 },
  sigRow: { flexDirection: "row", marginTop: 3 },
  sigK: { width: 110, color: "#52525b" },
  sigV: { flex: 1, fontFamily: "Helvetica-Bold" },
  foot: { position: "absolute", bottom: 20, left: 44, right: 44, fontSize: 7, color: "#a1a1aa", textAlign: "center" },
});

export type SignedNda = {
  id: string;
  company: string;
  full_name: string;
  title: string | null;
  email: string;
  signed_at: string;
  ip: string | null;
  user_agent: string | null;
  version: string;
  sha: string;
  signature_png: string;
};

function NdaPdf({ n }: { n: SignedNda }) {
  const when = new Date(n.signed_at).toLocaleString("en-US", { timeZone: "America/Chicago", dateStyle: "long", timeStyle: "short" }) + " Central";
  return (
    <Document title={`${NDA_TITLE} - ${n.full_name}`} author="AMBIT Polyurethane LLC">
      <Page size="LETTER" style={s.page}>
        <View style={s.head} fixed>
          <Image src={LOGO_PNG} style={{ width: 110, height: 110 * LOGO_ASPECT }} />
          <Text style={s.kicker}>CONFIDENTIAL · SIGNED COPY</Text>
        </View>
        <Text style={s.title}>{NDA_TITLE}</Text>
        <Text style={s.sub}>Version {n.version} · {n.company}</Text>
        {ndaSections(n.company).map((sec) => (
          <View key={sec.h} wrap>
            <Text style={s.h}>{sec.h}</Text>
            {sec.p.map((p, i) => (
              <Text key={i} style={s.p}>{p}</Text>
            ))}
          </View>
        ))}
        <View style={s.sigBox} wrap={false}>
          <Text style={s.kicker}>SIGNED</Text>
          <Image src={n.signature_png} style={{ width: 240, height: 73, marginTop: 6, marginBottom: 6 }} />
          {[
            ["Name", n.full_name],
            ["Title", n.title || "—"],
            ["Company", n.company],
            ["Email", n.email],
            ["Signed", when],
            ["From", [n.ip, n.user_agent].filter(Boolean).join(" · ") || "—"],
            ["Record", `${n.id} · text fingerprint ${n.sha.slice(0, 16)}…`],
          ].map(([k, v]) => (
            <View key={k} style={s.sigRow}>
              <Text style={s.sigK}>{k}</Text>
              <Text style={s.sigV}>{v}</Text>
            </View>
          ))}
        </View>
        <Text style={s.foot} render={({ pageNumber, totalPages }) => `AMBIT Polyurethane LLC · Confidential · Page ${pageNumber} of ${totalPages}`} fixed />
      </Page>
    </Document>
  );
}

export async function renderNdaPdf(n: SignedNda): Promise<Buffer> {
  return renderToBuffer(<NdaPdf n={n} />);
}
