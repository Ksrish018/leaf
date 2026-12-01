-- New Supabase projects don't grant table access to the API roles by default.
-- Signed-in people get exactly what the app needs; row-level security still decides which rows (K3).
-- Signed-out (anon) gets nothing.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.notes to authenticated;
grant select, insert, update, delete on public.shares to authenticated;
grant select, update on public.profiles to authenticated;
grant select on public.usage_daily, public.usage_limits, public.ai_calls to authenticated;
grant execute on function public.leaf_my_email(), public.leaf_shared_with_me(uuid), public.leaf_owns(uuid) to authenticated;
revoke all on public.notes, public.shares, public.profiles, public.usage_daily, public.usage_limits, public.ai_calls from anon;
