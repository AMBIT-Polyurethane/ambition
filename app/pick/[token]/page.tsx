import type { Metadata } from "next";
import { CircleAlert } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import { adcCatalog } from "@/lib/adc";
import { diagramBySlug, diagramSkus } from "@/lib/diagrams";
import { diagramThumb } from "@/lib/diagram-thumbs";
import type { PartInfo } from "@/components/parts-diagram";
import { PICK_GUNS, PICK_WORDS, type PickLang, type PickView } from "@/lib/parts-link";
import { PickParts, type PickGun } from "./pick-parts";

// The link is the key: keep it out of search engines and out of Referer headers.
export const metadata: Metadata = { title: "Pick your gun parts", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

/** The customer's gun parts page (0126): pick the gun, tap the parts, add them to the rep's saved order. No prices. */
export default async function PickPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { token } = await params;
  const sp = await searchParams;
  const supabase = await createClient();
  const { data } = /^[A-Za-z0-9_-]{20,64}$/.test(token) ? await supabase.rpc("parts_link_view", { p_token: token }) : { data: null };
  const view = (data ?? null) as PickView | null;
  const lang: PickLang = sp.lang === "es" || sp.lang === "en" ? sp.lang : view?.lang === "es" ? "es" : "en";

  if (!view || view.state !== "open") {
    const t = PICK_WORDS[lang];
    return (
      <Frame>
        <div className="alert err">
          <CircleAlert size={18} style={{ flex: "none", marginTop: 1 }} />
          <span>
            <b>{view ? t.closed : t.invalid}</b> {view ? t.closedBody(view.rep) : t.invalidBody}
          </span>
        </div>
      </Frame>
    );
  }

  // Which parts are in the catalog (their product, to put on the order) and their pictures. No prices go to the page.
  const { items } = await adcCatalog();
  const bySku = new Map(items.map((x) => [x.sku.toLowerCase(), x]));
  const guns: PickGun[] = PICK_GUNS.map((g) => {
    const d = diagramBySlug(g.slug)!;
    const info: Record<string, PartInfo> = {};
    const images: Record<string, string | null> = {};
    for (const s of diagramSkus(d)) {
      const x = bySku.get(s.toLowerCase());
      if (x) info[s] = { id: x.id, price: null, sale: null, quote: false };
      images[s] = x?.image ?? diagramThumb(s);
    }
    return { slug: g.slug, name: g.name, image: bySku.get(d.forSku.toLowerCase())?.image ?? d.image, info, images };
  });

  return (
    <Frame wide>
      <PickParts token={token} view={view} guns={guns} startLang={lang} />
    </Frame>
  );
}

function Frame({ children, wide }: { children: React.ReactNode; wide?: boolean }) {
  return (
    <div className="theme-light approve-page">
      <main className="shell no-tabs" style={{ maxWidth: wide ? 1180 : 640 }}>
        {wide ? null : (
          <header className="row between" style={{ paddingTop: 6 }}>
            <img src="/brand/logo-dark.png" alt="AMBIT Polyurethane" style={{ height: 34, width: "auto" }} />
            <span className="tiny faint">(817) 677-1200</span>
          </header>
        )}
        {children}
        <p className="tiny faint center" style={{ margin: "8px 0 0" }}>AMBIT Polyurethane · (817) 677-1200 · orders@ambitpu.com · www.AMBITPU.com</p>
      </main>
    </div>
  );
}
