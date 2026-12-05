import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { partnerCatalog, toPItem } from "@/lib/partner-store";
import { diagramBySlug, diagramSkus } from "@/lib/diagrams";
import { adcLang } from "@/lib/adc-lang";
import { pdict } from "@/lib/partner-i18n";
import { PDiagram } from "@/components/partner/ui";

export async function generateMetadata({ params }: { params: Promise<{ slug: string; gun: string }> }): Promise<Metadata> {
  const { gun } = await params;
  return { title: diagramBySlug(gun)?.title ?? "Parts drawing" };
}

/** A gun's exploded parts drawing, full width (like ADC's /adc/parts): click a part to add it to this store's cart. */
export default async function PartnerParts({ params }: { params: Promise<{ slug: string; gun: string }> }) {
  const { slug, gun } = await params;
  const d = diagramBySlug(gun);
  if (!d) notFound();
  const [all, lang] = await Promise.all([partnerCatalog(slug), adcLang()]);
  const t = pdict(lang);
  const base = `/store/${slug}`;
  const items = all.map(toPItem);
  const bySku = new Map(items.map((x) => [x.sku.toLowerCase(), x]));
  const own = diagramSkus(d).map((s) => bySku.get(s.toLowerCase())).filter((x): x is NonNullable<typeof x> => Boolean(x));
  if (!own.length) notFound();
  const gunItem = bySku.get(d.forSku.toLowerCase());
  return (
    <div className="adc-wrap adc-pad adc-stack">
      <nav className="adc-crumbs" aria-label="Breadcrumb">
        <Link href={base}>{t.homeCrumb}</Link><span aria-hidden="true">›</span>
        {gunItem ? <><Link href={`${base}/p/${encodeURIComponent(gunItem.sku)}`}>{gunItem.name}</Link><span aria-hidden="true">›</span></> : null}
        <span>{t.partsDiagram}</span>
      </nav>
      <div className="adc-sec-h">
        <h1 className="adc-h1">{d.title}</h1>
        <span className="adc-muted">{t.everyPartHint}</span>
      </div>
      <PDiagram slug={d.slug} items={own} />
    </div>
  );
}
