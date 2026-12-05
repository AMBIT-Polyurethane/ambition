import type { Metadata, Viewport } from "next";
import { notFound } from "next/navigation";
import { getPartner, partnerMe } from "@/lib/partner-store";
import { adcLang } from "@/lib/adc-lang";
import { PartnerProvider, type PWho } from "@/components/partner/ctx";
import { partnerColors, partnerVars } from "@/lib/partner-theme";

// A distributor's own store, built on AMBIT Intelligence but walled off from AMBIT (supabase/migrations/0096).
// The shop pages are in (shop); the owner's desk is in desk.
export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const p = await getPartner((await params).slug);
  return {
    title: { default: p?.name ?? "Store", template: `%s · ${p?.name ?? "Store"}` },
    description: p?.tagline ?? undefined,
    applicationName: p?.name,
    appleWebApp: { capable: false, title: p?.short ?? "Store" },
  };
}
export async function generateViewport({ params }: { params: Promise<{ slug: string }> }): Promise<Viewport> {
  const p = await getPartner((await params).slug);
  return { themeColor: partnerColors(p ?? {}).color };
}
export const dynamic = "force-dynamic";

export default async function PartnerLayout({ params, children }: { params: Promise<{ slug: string }>; children: React.ReactNode }) {
  const { slug } = await params;
  const [partner, me, lang] = await Promise.all([getPartner(slug), partnerMe(slug), adcLang()]);
  if (!partner) notFound();
  const first = (me.kind !== "guest" ? me.name : null)?.trim().split(/\s+/)[0] ?? null;
  const who: PWho = {
    kind: me.kind,
    first,
    company: me.kind === "customer" ? me.customer.company : null,
    terms: me.kind === "customer" ? me.customer.terms : null,
  };
  const { color, color2, accent } = partnerColors(partner);
  return (
    <PartnerProvider
      store={{
        slug, name: partner.name, short: partner.short, phone: partner.phone ?? "", email: partner.email ?? "", logo: partner.logo_url, color, color2, accent,
        shipFlat: partner.ship_flat === null || partner.ship_flat === undefined ? null : Number(partner.ship_flat),
        shipFreeOver: partner.ship_free_over === null || partner.ship_free_over === undefined ? null : Number(partner.ship_free_over),
        shipNote: partner.ship_note ?? null,
      }}
      lang={lang}
      who={who}
    >
      <div className={`adc ptn${accent ? " acc" : ""}`} lang={lang} style={partnerVars(partner) as React.CSSProperties}>
        {children}
      </div>
    </PartnerProvider>
  );
}
