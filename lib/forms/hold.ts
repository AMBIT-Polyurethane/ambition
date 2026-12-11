import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";

// A form AMBIT is still testing before customers use it (the Credit Application, Dec 2026: Accounting checks it
// against the legal requirements first). While it's held, only admins can send it or send one in; everyone else
// is told to use the Jotform for now. An admin turns it on for customers on the form's page (app_settings).

export const HELD_FORMS: Record<string, string> = { credit_app: "credit_app_live" };

export const HOLD_MSG =
  "The app's Credit Application is being tested by Accounting before customers use it. For now, send the customer the Jotform credit application.";

export type Live = { on: boolean; by: string | null; at: string | null };

/** Whether a held form is on for customers (a form that isn't held always is). */
export async function formLive(db: SupabaseClient, key: string): Promise<Live> {
  const setting = HELD_FORMS[key];
  if (!setting) return { on: true, by: null, at: null };
  const { data } = await db.from("app_settings").select("value, updated_at, updated_by_name").eq("key", setting).maybeSingle<{ value: { on?: boolean } | null; updated_at: string | null; updated_by_name: string | null }>();
  return { on: data?.value?.on === true, by: data?.updated_by_name ?? null, at: data?.updated_at ?? null };
}
