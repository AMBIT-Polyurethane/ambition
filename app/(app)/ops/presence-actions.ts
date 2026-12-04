"use server";

import { createClient } from "@/lib/supabase/server";
import { logoUrl } from "@/lib/ops/server";

// Who's online in the AMBIT-OPS beta (0138): a heartbeat while someone has AMBIT-OPS open, and the list the
// community board shows. Quiet before database update 0138.

export async function pingPresence(page: string): Promise<void> {
  const supabase = await createClient();
  await supabase.rpc("ops_ping", { p_page: String(page ?? "").slice(0, 60) }).then(() => null, () => null);
}

export type BetaCompany = { id: string; name: string; logo: string | null; city: string | null; state: string | null; color: string | null; joined: string | null };
export type OnlinePerson = { id: string; name: string; org: string; logo: string | null; ambit: boolean; seen: string };
export type BetaPeople = { companies: BetaCompany[]; online: OnlinePerson[] };

export async function betaPeople(): Promise<BetaPeople | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("ops_beta_people");
  if (error || !data) return null;
  type C = { id: string; name: string; logo_path: string | null; city: string | null; state: string | null; color: string | null; joined: string | null };
  type O = { id: string; name: string; company_id: string | null; org: string; logo_path: string | null; seen: string };
  const d = data as { companies: C[]; online: O[] };
  const seen = new Set<string>();
  return {
    companies: (d.companies ?? []).map((c) => ({ id: c.id, name: c.name, logo: logoUrl(c.logo_path), city: c.city, state: c.state, color: c.color, joined: c.joined })),
    online: (d.online ?? [])
      .filter((o) => (seen.has(o.id) ? false : (seen.add(o.id), true)))
      .map((o) => ({ id: o.id, name: o.name, org: o.org, logo: logoUrl(o.logo_path), ambit: !o.company_id, seen: o.seen })),
  };
}
