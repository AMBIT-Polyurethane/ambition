import { NextResponse } from "next/server";
import { currentOrigin } from "@/lib/origin";
import { createClient } from "@/lib/supabase/server";
import { logoUrl } from "@/lib/ops/server";
import { docFileName, docOf } from "@/lib/ops/invoice-doc";
import { renderInvoicePdf } from "@/lib/ops/invoice-pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The invoice PDF for whoever holds the private link. */
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[\w-]{20,80}$/.test(token)) return new NextResponse("This link isn't valid.", { status: 404 });
  const supabase = await createClient();
  const { data } = await supabase.rpc("ops_invoice_view", { p_token: token, p_count: false });
  const d = docOf(data);
  if (!d) return new NextResponse("This link isn't valid.", { status: 404 });
  const pdf = await renderInvoicePdf(d, { logo: logoUrl(d.company.logo_path), link: `${await currentOrigin()}/i/${token}` });
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="${docFileName(d)}"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
  });
}
