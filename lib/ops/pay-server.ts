import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { cleanPay, isPiece, piecePay, splits, type PayLine, type PayWork } from "@/lib/ops/pay";

// A trip's piece-rate pay (0134): the trip's work (what the crew logged, else what was sold), each piece-rate
// installer's own rates, and the split the scheduler set (even when not set). Hourly installers aren't listed.
// RLS decides what comes back: the office sees everyone's; an installer only gets their own pay row (the split
// still counts everyone on the trip who's paid by the piece).

export type PieceShare = { crew_id: string; name: string; pay_type: string; pct: number; total: number; amount: number; lines: PayLine[]; unpriced: string[] };
export type TripPay = { basis: "logged" | "sold"; shares: PieceShare[]; hourly: string[] };

const n = (v: unknown) => (v === null || v === undefined || v === "" ? 0 : Number(v) || 0);

export async function tripPiecePay(supabase: SupabaseClient, tripId: string): Promise<TripPay | null> {
  // Who's on the trip, who's paid by the piece and the split (ops_trip_piece_crew, 0134). Rates come from
  // ops_crew_pay under RLS, so an installer only ever gets their own.
  const { data: crewRows, error } = await supabase.rpc("ops_trip_piece_crew", { p_trip: tripId });
  if (error) return null; // before database update 0134
  const crew = ((crewRows ?? []) as { crew_id: string; name: string | null; piece: boolean; pay_pct: number | string | null }[]).map((c) => ({
    ...c,
    pay_pct: c.pay_pct === null ? null : Number(c.pay_pct),
  }));
  if (!crew.length) return { basis: "sold", shares: [], hourly: [] };
  const { data: payRows } = await supabase.from("ops_crew_pay").select("*").in("crew_id", crew.filter((c) => c.piece).map((c) => c.crew_id));
  const pay = new Map(((payRows ?? []) as Record<string, unknown>[]).map((p) => [String(p.crew_id), cleanPay(p)]));

  // The work: each job line on this trip; the crew's logged areas and sets replace the sold numbers when there are some.
  const [{ data: lines }, { data: wo }] = await Promise.all([
    supabase.rpc("ops_trip_work", { p_trip: tripId }), // the trip's lines, no prices (an installer can't read them directly)
    supabase.from("ops_work_orders").select("id").eq("trip_id", tripId).maybeSingle<{ id: string }>(),
  ]);
  const [{ data: areas }, { data: mats }] = wo
    ? await Promise.all([
        supabase.from("ops_wo_areas").select("job_line_id, kind, sqft, thick_in, bf").eq("wo_id", wo.id).eq("deleted", false),
        supabase.from("ops_wo_materials").select("kind, qty").eq("wo_id", wo.id).eq("deleted", false),
      ])
    : [{ data: [] }, { data: [] }];
  const logged = ((areas ?? []) as { job_line_id: string | null; kind: string | null; sqft: number | null; thick_in: number | null; bf: number | null }[]).map((a) => ({ ...a, thick: a.thick_in }));
  const setsUsed = new Map<string, number>();
  for (const m of (mats ?? []) as { kind: string; qty: number }[]) setsUsed.set(m.kind, (setsUsed.get(m.kind) ?? 0) + n(m.qty));
  const rows = (lines ?? []) as Record<string, unknown>[];
  const sameKind = (k: string) => rows.filter((r) => r.kind === k).length;
  let usedLogged = false;
  const work: PayWork[] = rows.map((l) => {
    const kind = String(l.kind);
    const la = logged.filter((a) => a.job_line_id === l.id && n(a.sqft) > 0);
    const soldArea = l.measure === "lf" ? n(l.lf) * n(l.height_ft) : n(l.sqft);
    const sqft = la.length ? la.reduce((s, a) => s + n(a.sqft), 0) : soldArea;
    const depth = la.length && la.some((a) => n(a.thick) > 0) ? la.reduce((s, a) => s + n(a.thick) * n(a.sqft), 0) / Math.max(1, sqft) : l.depth_in === null ? null : n(l.depth_in);
    const bf = la.length ? la.reduce((s, a) => s + (n(a.bf) || n(a.sqft) * n(a.thick)), 0) : n(l.bf);
    const units = setsUsed.has(kind) && sameKind(kind) === 1 ? setsUsed.get(kind)! : n(l.units);
    if (la.length || (setsUsed.has(kind) && sameKind(kind) === 1)) usedLogged = true;
    return { kind, name: String(l.name ?? kind), sqft, depth: depth === null ? null : Math.round(depth * 100) / 100, r: l.r_value === null ? null : n(l.r_value), units, unit: (l.unit as string | null) ?? null, bf, hours: n(l.hours), framing: (l.framing as string | null) ?? null };
  });

  const split = splits(crew);
  const shares: PieceShare[] = [];
  const hourly: string[] = [];
  for (const c of crew) {
    const name = c.name ?? "Installer";
    if (!c.piece) {
      hourly.push(name);
      continue;
    }
    const p = pay.get(c.crew_id);
    if (!p || !isPiece(p.pay_type)) continue; // someone else's pay (an installer only sees their own)
    const r = piecePay(p, work);
    const pct = split.get(c.crew_id) ?? 0;
    shares.push({ crew_id: c.crew_id, name, pay_type: p.pay_type, pct, total: r.total, amount: Math.round(r.total * pct) / 100, lines: r.lines, unpriced: r.unpriced });
  }
  return { basis: usedLogged ? "logged" : "sold", shares, hourly };
}
