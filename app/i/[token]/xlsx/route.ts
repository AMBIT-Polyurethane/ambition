import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { docFileName, docOf } from "@/lib/ops/invoice-doc";
import { payAppXlsx } from "@/lib/ops/aia-xlsx";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** A pay application as an Excel workbook, for whoever holds the private link. */
export async function GET(_req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!/^[\w-]{20,80}$/.test(token)) return new NextResponse("This link isn't valid.", { status: 404 });
  const supabase = await createClient();
  const { data } = await supabase.rpc("ops_invoice_view", { p_token: token, p_count: false });
  const d = docOf(data);
  if (!d || d.invoice.kind !== "aia") return new NextResponse("This link isn't valid.", { status: 404 });
  return new NextResponse(new Uint8Array(payAppXlsx(d)), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${docFileName(d, "xlsx")}"`, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex" },
  });
}
