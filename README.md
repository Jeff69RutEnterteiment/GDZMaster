# GDZMaster

Vite + React + TypeScript frontend, Supabase Auth/Postgres, and an Edge Function that calls an OpenAI-compatible chat-completions API.

## GitHub Pages
1. Upload the contents of this folder to the root of your GitHub repository.
2. In Settings → Secrets and variables → Actions → Variables, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`.
3. In Settings → Pages, set Build and deployment source to **GitHub Actions**.
4. Push to `main`; the workflow builds and deploys the site.

## Supabase database
Run `supabase/migrations/0001_init.sql` in the Supabase SQL Editor. If you already created the same table and policies manually, do not run it again.

## Edge Function
The function source is `supabase/functions/solve-task/index.ts`. It should be deployed as `solve-task`. Set Edge Function secrets:
- `AI_API_KEY` = your AI provider API key
- optional `AI_BASE_URL` (defaults to `https://api.openai.com/v1`)
- optional `AI_MODEL` (defaults to `gpt-4o-mini`)

## Auth redirects
In Supabase Authentication → URL Configuration, set Site URL to your GitHub Pages URL and add it to Redirect URLs. If email confirmation is enabled, users must confirm their email.

## Security
Never put an AI API key, Supabase Secret key, or `service_role` key in frontend code or GitHub Actions Variables. Only the Supabase publishable key belongs in the browser. The AI key belongs in Supabase Edge Function Secrets. Never commit `.env` files.
