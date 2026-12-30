// Central place for environment settings.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export const MICROSOFT_SIGNIN = process.env.NEXT_PUBLIC_MICROSOFT_SIGNIN === "true";

export const ORDERS_EMAIL = process.env.ORDERS_EMAIL || "orders@ambitpu.com";
export const ADMIN_NOTIFY_EMAIL = process.env.ADMIN_NOTIFY_EMAIL || "";
// Who sets up new customers in QuickBooks. Falls back to the admin notice address, then orders@.
export const ACCOUNTING_EMAIL = process.env.ACCOUNTING_EMAIL || ADMIN_NOTIFY_EMAIL || ORDERS_EMAIL;
// Every drop-ship order is emailed here the moment it's placed (0176, Al Rearick's request), so a NetSuite PO is set up.
export const PAYABLES_EMAIL = process.env.PAYABLES_EMAIL || "payables@ambitpu.com";

export function siteUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_SITE_URL;
  if (explicit) return explicit.replace(/\/$/, "");
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (vercel) return `https://${vercel}`;
  return "http://localhost:3000";
}
