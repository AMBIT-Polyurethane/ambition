import { notFound } from "next/navigation";
import { requirePerm } from "@/lib/session";
import { can } from "@/lib/access";
import { DraftReview, type DraftView, type PickProduct } from "@/components/intake/draft-review";
import { ORDER_CUSTOMER_COLUMNS, type OrderCustomer } from "@/lib/customers";
import type { CustomerMatch } from "@/lib/intake/read";
import type { Branch } from "@/lib/types";
import { carriedByBranch } from "@/lib/inventory/carried";
import { PartsLinkCard, type PartsLinkInfo } from "@/components/intake/parts-link-card";
import { smsReady } from "@/lib/sms";
import { usPhone } from "@/lib/sms-text";
import { siteUrl } from "@/lib/env";
import { pickPath } from "@/lib/parts-link";

export const metadata = { title: "Check the order" };
export const dynamic = "force-dynamic";

export default async function DraftPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { id } = await params;
  const sp = await searchParams;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const { supabase, profile } = await requirePerm("ordering");
  const { data: d } = await supabase.from("order_drafts").select("*").eq("id", id).maybeSingle();
  if (!d) notFound();

  const [{ data: prods }, { data: comps }, { data: branchRows }] = await Promise.all([
    supabase.from("products").select("id, sku, name, unit, sqft_per_unit, drop_ship_partner").eq("active", true).order("sort").order("name"),
    supabase.from("companies").select(ORDER_CUSTOMER_COLUMNS).eq("active", true).order("name"),
    supabase.from("branches").select("*").eq("active", true).order("sort"),
  ]);
  const companies = (comps ?? []) as OrderCustomer[];
  const branches = (branchRows ?? []) as Branch[];
  // Each location's item list (its inventory spreadsheet): the product picker only offers those.
  const carried = await carriedByBranch(supabase, branches.map((b) => b.id));
  const photos = ((d.images ?? []) as string[]).length
    ? ((await supabase.storage.from("photos").createSignedUrls(d.images as string[], 60 * 60)).data ?? []).map((s) => s.signedUrl).filter((u): u is string => !!u)
    : [];

  // Other customers it could be, for one-tap switching.
  const suggestions = ((d.matches ?? []) as CustomerMatch[]).filter((m) => companies.some((c) => c.id === m.id));

  const draft: DraftView = {
    id: d.id,
    status: d.status,
    source_text: d.source_text,
    photos,
    customer_text: d.customer_text,
    company_id: d.company_id,
    branch_id: d.branch_id,
    delivery_method: d.delivery_method,
    ship_address: d.ship_address,
    po_number: d.po_number,
    needed_by: d.needed_by,
    notes: d.notes,
    items: d.items ?? [],
    questions: d.questions,
    order_id: d.order_id,
    created_by_name: d.created_by_name,
    created_at: d.created_at,
  };

  // Saved orders (0126): the gun parts link the customer picks parts on. The customer's email and texting number fill in.
  const linked = Boolean(d.parts_token) || d.source_text === "Saved order";
  let link: PartsLinkInfo | null = null;
  if (linked) {
    const co = companies.find((c) => c.id === d.company_id) ?? null;
    const { data: ok } = d.company_id
      ? await supabase.from("sms_consent").select("phone").eq("company_id", d.company_id).order("consented_at", { ascending: false }).limit(1).maybeSingle<{ phone: string }>()
      : { data: null };
    const phone = usPhone(ok?.phone ?? co?.phone ?? "") ?? "";
    link = {
      id: d.id,
      url: d.parts_token ? `${siteUrl()}${pickPath(d.parts_token)}` : null,
      lang: d.parts_lang === "es" ? "es" : "en",
      sentAt: d.parts_sent_at ?? null,
      sentTo: d.parts_sent_to ?? null,
      pickedAt: d.parts_picked_at ?? null,
      pickedN: Number(d.parts_picked_n ?? 0),
      email: co?.email ?? "",
      phone,
      phoneOk: Boolean(ok?.phone && usPhone(ok.phone) === phone),
      smsReady: smsReady(),
      placed: d.status === "sent",
      fresh: sp.link === "1",
    };
  }

  return (
    <DraftReview
      top={link ? <PartsLinkCard info={link} /> : null}
      draft={draft}
      products={(prods ?? []) as PickProduct[]}
      companies={companies}
      branches={branches}
      carried={carried}
      suggestions={suggestions.slice(0, 4)}
      canAddCustomers={can(profile, "add_customers")}
    />
  );
}
