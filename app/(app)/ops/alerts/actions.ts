"use server";

import { revalidatePath } from "next/cache";
import { requireOps } from "@/lib/ops/server";
import { opsCan } from "@/lib/ops/roles";
import { pushOpsAlerts } from "@/lib/ops/alerts";

/** After the crew's phone sends material: push any new material alerts to the owner and office. */
export async function flushOpsAlerts(): Promise<void> {
  const { ws } = await requireOps();
  await pushOpsAlerts(ws.company.id).catch(() => 0);
}

/** The owner or office has seen these alerts (they leave the OPS home page). */
export async function seeOpsAlerts(f: FormData) {
  const { supabase } = await requireOps(opsCan.costingOrDispatch);
  const ids = String(f.get("ids") ?? "")
    .split(",")
    .map((x) => Number(x))
    .filter((x) => Number.isInteger(x) && x > 0)
    .slice(0, 200);
  if (ids.length) await supabase.from("ops_alerts").update({ seen_at: new Date().toISOString() }).in("id", ids).is("seen_at", null);
  revalidatePath("/ops");
}
