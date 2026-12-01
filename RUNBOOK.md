# Leaf runbook

What to do when something goes wrong, and how to stop everything. Owner: Srish Kulkarni (GitHub `Ksrish018`).

Supabase project: **leaf** (`ihfghoanrdlddgkaubco`), dashboard: https://supabase.com/dashboard/project/ihfghoanrdlddgkaubco

## Stop everything (the brake)

| To stop | Do this |
|---|---|
| **All shared AI, for everyone, now** | SQL editor: `update public.usage_limits set value = 0 where key = 'global_tokens';` Calls are refused at once; people with their own key are unaffected. Undo: set it back to `5000000`. |
| One person's shared AI | `insert into public.usage_daily (user_id, day, calls) values ('<user id>', (now() at time zone 'utc')::date, 999999) on conflict (user_id, day) do update set calls = 999999;` |
| All sign-ins | Authentication → Sign In / Providers → turn off Email. Local notes keep working. |
| One shared note | The owner opens the note → Leaf tab → Share → Remove. Or SQL: `delete from public.shares where note_id = '<id>';` |
| The leaked Gemini key | Google AI Studio → delete the key → create a new one → Supabase → Edge Functions → Secrets → replace `GEMINI_API_KEY`. No app update needed. |

## Daily limits

Stored in `public.usage_limits` (numbers, not code). Defaults: `per_user_calls` 40, `per_user_tokens` 400,000, `global_tokens` 5,000,000 per UTC day (resets 05:30 IST).

See today's use:

```sql
select u.email, d.calls, d.tokens from public.usage_daily d join auth.users u on u.id = d.user_id
where d.day = (now() at time zone 'utc')::date order by d.tokens desc;
```

Most expensive calls today: `select feature, model, tokens_in + tokens_out as tokens, ms from public.ai_calls where created_at > now() - interval '1 day' order by tokens desc limit 20;`

The audit table holds counts only, never what was said.

## When something fails

| Symptom | Likely cause | Fix |
|---|---|---|
| "Leaf's shared AI isn't set up yet." | `GEMINI_API_KEY` secret missing | Add it in Edge Functions → Secrets. |
| "Sign in to use Leaf's shared AI." for a signed-in person | Their session expired or was signed out | Settings → Account → sign out and in again. |
| "You've used today's shared AI limit." | Cap reached (working as designed) | Wait for 05:30 IST, add own key, or raise `per_user_calls`. |
| Notes wait with "Add your Gemini key…" | No key and not signed in | Settings → AI. |
| Gemini 429 / 503 | Google rate limit or outage | Leaf retries 1 s, 2 s, 4 s; jobs stay queued, nothing is lost. If it persists, check https://aistudio.google.com/status. |
| Sign-in email never arrives | Supabase free email limit (a few per hour) or spam folder | Wait; check spam. For more users, add custom SMTP (Authentication → Emails → SMTP). |
| "port 47613 is busy" on sign-in | Another Leaf copy is running | Close it and try again. |
| A friend can't see a shared note | They signed in with a different email than the one shared to | Share again to the email they use. |

Function logs: Edge Functions → gemini-proxy → Logs.

## Changes and releases

- Database changes go in `supabase/migrations/` (run in the SQL editor in order). Never edit an applied file; add a new one.
- The function source is `supabase/functions/gemini-proxy/index.ts`; deploy by pasting it in the dashboard editor (or `supabase functions deploy gemini-proxy`).
- Release: `sh app/scripts/release.sh X.Y.Z` tags and pushes; GitHub Actions builds the installers. Installed copies update from https://github.com/Ksrish018/leaf/releases.
- Before any release: `pnpm -C app typecheck`, `pnpm -C app test`, `pnpm -C app exec playwright test e2e/leaf.spec.ts`. Any Critical kill criterion (PRD section 13) failing means no release.

## Known limits

- The cloud test that needs a real inbox (clicking the emailed sign-in link) is manual: sign in once after each auth change.
- `test/systemCerts.test.ts` fails on machines whose certificate store differs from upstream's CI; it fails identically on unmodified Yogurt.
