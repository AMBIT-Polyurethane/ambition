"use server";

import { redirect } from "next/navigation";
import type { EmailOtpType } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { safeNext } from "@/lib/origin";

const TYPES = ["recovery", "signup", "email", "email_change", "magiclink", "invite"];

/** The person tapped the button: now the one-time link is used, they're signed in, and they go where it was headed. */
export async function confirmLink(form: FormData) {
  const tokenHash = String(form.get("token_hash") ?? "");
  const type = String(form.get("type") ?? "");
  const next = safeNext(form.get("next"));
  if (!tokenHash || !TYPES.includes(type)) redirect("/signin?error=link");
  const supabase = await createClient();
  const { error } = await supabase.auth.verifyOtp({ type: type as EmailOtpType, token_hash: tokenHash });
  if (error) redirect(`/signin?error=link`);
  // AMBIT staff become active employees automatically (same as the old link landing).
  await supabase.rpc("sync_microsoft_employee");
  redirect(next);
}
