import { readSheetAi, readTileAi, type ReadInput, type TileInput } from "@/app/(app)/takeoff/ai-actions";

// The plan-reading calls from the takeoff page (Dec 30, 2026). The browser used to call the reading as server actions,
// and Next.js runs a page's server actions one at a time, so "4 readings at a time" really went one after another.
// A plain request per reading lets the browser keep several going at once. Same checks and logging as before.
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: { kind?: string; takeoffId?: string; input?: unknown } | null = null;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "The sheet's picture didn't come through. Try again." }, { status: 400 });
  }
  const takeoffId = String(body?.takeoffId ?? "");
  if (body?.kind === "tile") return Response.json(await readTileAi(takeoffId, body.input as TileInput));
  if (body?.kind === "sheet") return Response.json(await readSheetAi(takeoffId, body.input as ReadInput));
  return Response.json({ ok: false, error: "Unknown reading." }, { status: 400 });
}
