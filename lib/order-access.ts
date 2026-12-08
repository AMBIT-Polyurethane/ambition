import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { deskAccess } from "@/lib/order-desk";

// Who can open an order. Customers: row-level security already limits them to their own company's orders.
// AMBIT staff who see every order (admins, the order desk, credit, the warehouse): any order. Sales reps (and anyone
// whose order access is "mine"): orders they placed, orders they're the rep on, and their own customers' orders.
// Other reps' orders and prices stay private.

export type OrderWho = { id: string; role: string; status: string; job_role?: string | null; perms?: string[] | null };
type O = { placed_by: string | null; sales_rep_id?: string | null; company_id: string | null };

export async function orderWho(db: SupabaseClient, userId: string): Promise<OrderWho | null> {
  const { data } = await db.from("profiles").select("id, role, status, job_role, perms").eq("id", userId).maybeSingle<OrderWho>();
  return data ?? null;
}

/** "mine" when this person only sees their own orders (sales reps); null when they see every order they can read. */
export const ordersLimited = (who: OrderWho | null | undefined) =>
  !!who && (who.role === "admin" || who.role === "employee") && deskAccess(who as never) === "mine";

export async function canOpenOrder(db: SupabaseClient, who: OrderWho | null | undefined, order: O | string): Promise<boolean> {
  if (!who) return false;
  if (!ordersLimited(who)) return true;
  const o = typeof order === "string" ? (await db.from("orders").select("placed_by, sales_rep_id, company_id").eq("id", order).maybeSingle<O>()).data : order;
  if (!o) return false;
  if (o.placed_by === who.id || o.sales_rep_id === who.id) return true;
  if (!o.company_id) return false;
  const { data } = await db.from("companies").select("sales_rep_id").eq("id", o.company_id).maybeSingle<{ sales_rep_id: string | null }>();
  return data?.sales_rep_id === who.id;
}

/** The same check for a list of orders at once (for "Jump back in"). */
export async function openableOrders(db: SupabaseClient, who: OrderWho, orders: (O & { id: string })[]): Promise<Set<string>> {
  if (!ordersLimited(who)) return new Set(orders.map((o) => o.id));
  const cos = [...new Set(orders.map((o) => o.company_id).filter((c): c is string => !!c))];
  const { data } = cos.length ? await db.from("companies").select("id, sales_rep_id").in("id", cos) : { data: [] };
  const mineCo = new Set(((data ?? []) as { id: string; sales_rep_id: string | null }[]).filter((c) => c.sales_rep_id === who.id).map((c) => c.id));
  return new Set(orders.filter((o) => o.placed_by === who.id || o.sales_rep_id === who.id || (o.company_id && mineCo.has(o.company_id))).map((o) => o.id));
}
