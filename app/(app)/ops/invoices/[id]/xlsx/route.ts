import { NextResponse } from "next/server";
import { getWorkspace } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { docFromFull, loadInvoice } from "@/lib/ops/billing-server";
import { payAppXlsx } from "@/lib/ops/aia-xlsx";
import { docFileName } from "@/lib/ops/invoice-doc";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A pay application as an Excel workbook (summary page and continuation sheet, with formulas). */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const s = await getWorkspace();
  if (!s || !opsCan.billing(s.ws.role)) return new NextResponse("Not allowed", { status: 403 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new NextResponse("Not found", { status: 404 });
  const f = await loadInvoice(s.supabase, id);
  if (!f || f.invoice.kind !== "aia") return new NextResponse("Not found", { status: 404 });
  const { doc } = docFromFull(f, s.ws);
  return new NextResponse(new Uint8Array(payAppXlsx(doc)), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${docFileName(doc, "xlsx")}"`, "Cache-Control": "private, no-store" },
  });
}
