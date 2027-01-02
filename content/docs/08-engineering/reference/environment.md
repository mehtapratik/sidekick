---
publish: true
id: harness.reference.environment
title: Environment Variables
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.1.0
tags:
   - guidance
   - environment
   - security
   - cli
---

See [[09-guides/01-local-development-setup#Configure the web app|local development setup]] for variable values and connection strings.

> [!CAUTION]
> Never commit secrets. Keep `.env.local` at the repository root and make sure Git ignores it.

| Variable | Used for |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | Web app origin |
| `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public Supabase client configuration |
| `SUPABASE_SECRET_KEY` | Server-only Supabase access |
| `DATABASE_URL` | Restricted `app_runtime` connection through the transaction pooler |
| `DATABASE_DIRECT_URL` | Privileged migration and operations connection |

Root `db:*` and `ops:*` scripts require `.env.local`. Use [[03-system-design/non-functional/config/dotenv-cli|dotenv CLI]]. Do not pass `--env-file` through `NODE_OPTIONS`.

Only root database scripts load the file. Package scripts call Drizzle Kit directly so the test database cannot fall back to development. Turbo runs in strict mode and passes `DATABASE_DIRECT_URL` only to `db:migrate` and `db:generate`.

When the build reads a new variable, add it to `tasks.build.env` in `turbo.json` ([[D39]]). Setting it in Vercel alone can leave a stale build in Turbo’s cache.
