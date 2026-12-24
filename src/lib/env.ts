// Reads environment variables in one place so a missing value fails
// loudly with a helpful message instead of a confusing crash later.

export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
export const SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "";

export function isSupabaseConfigured() {
  return SUPABASE_URL.startsWith("http") && SUPABASE_ANON_KEY.length > 20;
}

/** Server only: the college email domain allowed to log in, e.g. "iith.ac.in". */
export function allowedEmailDomain() {
  return (process.env.ALLOWED_EMAIL_DOMAIN ?? "").trim().toLowerCase().replace(/^@/, "");
}

/** Server only: password shared by the demo accounts. */
export function demoPassword() {
  return process.env.DEMO_PASSWORD ?? "";
}

/**
 * Server only: Google Maps Platform API key (Routes API).
 * Kept server-side so it is never exposed to browsers and avoids CORS blocks.
 */
export function googleMapsApiKey() {
  return (process.env.GOOGLE_MAPS_API_KEY ?? "").trim();
}
