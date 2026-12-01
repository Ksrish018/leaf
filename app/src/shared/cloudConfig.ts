/**
 * Leaf's Supabase project. Both values are public by design: the anon key only lets a signed-in person reach their own
 * rows, because every table has row-level security (supabase/migrations). The service role key and Leaf's Gemini key
 * are never in the app; they live in the Edge Function's secrets.
 * A development build can point elsewhere with LEAF_SUPABASE_URL / LEAF_SUPABASE_ANON_KEY in app/.env.local.
 */
export const SUPABASE_URL = ''
export const SUPABASE_ANON_KEY = ''
