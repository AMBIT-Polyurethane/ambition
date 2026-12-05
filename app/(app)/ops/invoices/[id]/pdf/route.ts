import { NextResponse } from "next/server";
import { currentOrigin } from "@/lib/origin";
import { getWorkspace } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { docFromFull, loadInvoice } from "@/lib/ops/billing-server";
import { renderInvoicePdf } from "@/lib/ops/invoice-pdf";
import { docFileName } from "@/lib/ops/invoice-doc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The contractor's own copy of an invoice or pay application (drafts too). */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await getWorkspace();
  if (!s || !opsCan.billing(s.ws.role)) return new NextResponse("Not allowed", { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const f = await loadInvoice(s.supabase, id);
  if (!f) return new NextResponse("Not found", { status: 404 });
  const { doc, logo } = docFromFull(f, s.ws);
  const pdf = await renderInvoicePdf(doc, { logo, link: f.invoice.public_token ? `${await currentOrigin()}/i/${f.invoice.public_token}` : null });
  const dl = new URL(req.url).searchParams.has("download");
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `${dl ? "attachment" : "inline"}; filename="${docFileName(doc)}"`, "Cache-Control": "private, no-store" },
  });
}
