/**
 * Leaf's Supabase project. Both values are public by design: the anon key only lets a signed-in person reach their own
 * rows, because every table has row-level security (supabase/migrations). The service role key and Leaf's Gemini key
 * are never in the app; they live in the Edge Function's secrets.
 * A development build can point elsewhere with LEAF_SUPABASE_URL / LEAF_SUPABASE_ANON_KEY in app/.env.local.
 */
export const SUPABASE_URL = 'https://ihfghoanrdlddgkaubco.supabase.co'
/** the publishable key: safe in the app because every table has row-level security */
export const SUPABASE_ANON_KEY = 'sb_publishable_hoOVxBM4uJA6rZKElwZw0w_cDSQ6Zpr'
/** where the emailed sign-in link comes back to: Leaf itself, on this computer only (allowed in Supabase's redirect list) */
export const AUTH_CALLBACK_PORT = 47613
