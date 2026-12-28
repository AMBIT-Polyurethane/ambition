"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, Minus, Plus, ShoppingCart } from "lucide-react";
import { useAdcCart } from "@/components/adc/cart";
import { useAdc } from "@/components/adc/lang";
import { useMyPrices } from "@/components/adc/my-prices";
import { longDay, unitName } from "@/lib/adc-i18n";
import { usdEach, type AdcPack } from "@/lib/adc-pack";

const usd = (v: number) => v.toLocaleString("en-US", { style: "currency", currency: "USD" });


/** Price line: the sale price with the old one crossed out, the list price, or "Request a quote". */
export function AdcPrice({ id, list, sale, quote, big = false, msrp = false, pack = null }: { id?: string; list: number | null; sale: number | null; quote: boolean; big?: boolean; msrp?: boolean; pack?: AdcPack }) {
  const { t, lang } = useAdc();
  const mine = useMyPrices();
  // Guns & parts (0105): the public page shows the maker's MSRP only. Signed in, the shopper sees their real price.
  const real = msrp && id ? mine.prices[id] : undefined;
  if (msrp && real && (list === null || real.price < list)) {
    return (
      <span className={`adc-price${big ? " big" : ""}`}>
        <b className="now">{usd(real.price)}</b>
        {list !== null ? <s title={t.msrpTitle}>{usd(list)}</s> : null}
        <span className="off">{t.yourPrice}</span>
      </span>
    );
  }
  if (msrp && !quote && list !== null) {
    return (
      <span className={`adc-price${big ? " big" : ""}`}>
        <b>{usd(list)}</b>
        <abbr className="adc-msrp" title={t.msrpTitle}>{t.msrp}</abbr>
        {!mine.signedIn ? <Link href="/adc/account" className="adc-msrp-in">{t.signInPrice}</Link> : null}
      </span>
    );
  }
  // On sale with no everyday list price (fiberglass, blow hoses): the sale price is the price.
  if (!quote && list === null && sale !== null) {
    return (
      <span className={`adc-price${big ? " big" : ""}`}>
        <b className="now">{usd(sale)}</b>
        <span className="off">{t.salePrice}</span>
      </span>
    );
  }
  if (quote || list === null) return <span className={`adc-price quote${big ? " big" : ""}`}>{t.quote}</span>;
  // A pack (bundle of 50): the pack price, and the price of one piece.
  if (pack) {
    const on = sale !== null && sale < list;
    return (
      <span className={`adc-price${big ? " big" : ""}`}>
        <b className={on ? "now" : undefined}>{usd((on ? sale : list) * pack.n)}</b>
        {on ? <s>{usd(list * pack.n)}</s> : null}
        <span className="adc-per">/ {t.packOf(unitName(pack.unit, lang), pack.n)} · {t.each(usdEach(on ? sale : list))}</span>
      </span>
    );
  }
  if (sale !== null && sale < list) {
    return (
      <span className={`adc-price${big ? " big" : ""}`}>
        <b className="now">{usd(sale)}</b>
        <s>{usd(list)}</s>
        <span className="off">{t.save(Math.round(((list - sale) / list) * 100))}</span>
      </span>
    );
  }
  return <span className={`adc-price${big ? " big" : ""}`}><b>{usd(list)}</b></span>;
}

/** The cart button in the header, with the count and a short "Added" note. */
export function AdcCartButton() {
  const { count, flash, ready } = useAdcCart();
  const { t } = useAdc();
  return (
    <span className="adc-cartwrap">
      <Link href="/adc/cart" className="adc-cartbtn" aria-label={`${t.cart}, ${t.items(count)}`}>
        <ShoppingCart size={20} aria-hidden="true" />
        {ready && count ? <span className="adc-badge">{count > 99 ? "99+" : count}</span> : null}
      </Link>
      {flash ? (
        <span className="adc-flash" role="status">
          <Check size={14} strokeWidth={3} aria-hidden="true" /> {t.added}: {flash.length > 40 ? `${flash.slice(0, 40)}...` : flash}
        </span>
      ) : null}
    </span>
  );
}

/** "Add to cart" on a product card. */
export function AdcAddButton({ id, sku, name, image, quote = false, pack = null }: { id: string; sku: string; name: string; image: string | null; quote?: boolean; pack?: AdcPack }) {
  const { add } = useAdcCart();
  const { t } = useAdc();
  const label = quote ? t.addToQuote : t.addToCart;
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1500);
    return () => clearTimeout(t);
  }, [done]);
  return (
    <button
      type="button"
      className={`adc-add${done ? " done" : ""}`}
      onClick={() => {
        // A pack item adds one whole pack (50 vents); the cart and the product page can change it.
        add({ id, sku, name, image, pack: pack?.n }, pack ? pack.n : 1);
        setDone(true);
      }}
    >
      {done ? <><Check size={17} strokeWidth={3} /> {t.added}</> : label}
    </button>
  );
}

/** The product page's quantity and Add to cart. */
export function AdcBuyBox({ id, sku, name, image, quote, pack = null }: { id: string; sku: string; name: string; image: string | null; quote: boolean; pack?: AdcPack }) {
  const { add } = useAdcCart();
  const { t, lang } = useAdc();
  const [qty, setQty] = useState(1);
  // A pack item: buy whole packs (the default) or single pieces.
  const [by, setBy] = useState<"pack" | "each">("pack");
  const per = pack && by === "pack" ? pack.n : 1;
  const [done, setDone] = useState(false);
  useEffect(() => {
    if (!done) return;
    const t = setTimeout(() => setDone(false), 1800);
    return () => clearTimeout(t);
  }, [done]);
  const box = (
    <div className="adc-buy">
      <div className="adc-qty" role="group" aria-label={t.qty}>
        <button type="button" onClick={() => setQty((q) => Math.max(1, q - 1))} aria-label={t.less}><Minus size={18} /></button>
        <input inputMode="numeric" value={qty} onChange={(e) => setQty(Math.max(1, Math.min(9999, Number(e.target.value.replace(/\D/g, "")) || 1)))} aria-label={t.qty} />
        <button type="button" onClick={() => setQty((q) => Math.min(9999, q + 1))} aria-label={t.more}><Plus size={18} /></button>
      </div>
      <button
        type="button"
        className={`adc-cta${done ? " done" : ""}`}
        onClick={() => {
          add({ id, sku, name, image, pack: pack?.n }, qty * per);
          setDone(true);
        }}
      >
        {done ? <><Check size={19} strokeWidth={3} /> {t.addedToCart}</> : quote ? t.addToQuote : t.addToCart}
      </button>
    </div>
  );
  if (!pack) return box;
  return (
    <div className="adc-packbuy">
      <div className="adc-seg" role="radiogroup" aria-label={t.buyBy}>
        <button type="button" role="radio" aria-checked={by === "pack"} className={by === "pack" ? "on" : undefined} onClick={() => setBy("pack")}>{t.packOf(unitName(pack.unit, lang), pack.n)}</button>
        <button type="button" role="radio" aria-checked={by === "each"} className={by === "each" ? "on" : undefined} onClick={() => setBy("each")}>{t.eachOpt}</button>
      </div>
      {box}
      {by === "pack" ? <span className="adc-muted small">{t.piecesTotal(qty * pack.n)}</span> : null}
    </div>
  );
}

/** Black Friday: the banner with a live countdown to the last day (11:59 PM Central). */
export function AdcSaleBanner({ name, endsOn }: { name: string; endsOn: string }) {
  const { t, lang } = useAdc();
  const end = new Date(`${endsOn}T23:59:59-06:00`).getTime();
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const left = now === null ? null : Math.max(0, end - now);
  const parts = left === null ? null : [Math.floor(left / 86400000), Math.floor(left / 3600000) % 24, Math.floor(left / 60000) % 60, Math.floor(left / 1000) % 60];
  const endText = longDay(endsOn, lang);
  return (
    <Link href="/adc?sale=1" className="adc-sale">
      <span className="adc-sale-tag">{name.toUpperCase()}</span>
      <span className="adc-sale-t"><b>{t.saleLive(name)}</b> <span>{t.ends(endText)}</span></span>
      {parts ? (
        <span className="adc-clock" aria-label={t.left(parts[0], parts[1])}>
          {[["d", parts[0]], ["h", parts[1]], ["m", parts[2]], ["s", parts[3]]].map(([u, v]) => (
            <span key={u as string}><b>{String(v).padStart(2, "0")}</b>{u}</span>
          ))}
        </span>
      ) : null}
      <span className="adc-sale-go">{t.shopSale}</span>
    </Link>
  );
}
