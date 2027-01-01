---
publish: true
id: harness.reference.environment
title: Environment
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - guidance
   - environment
   - security
   - cli
---

Use [[09-guides/01-local-development-setup#Configure the web app|local setup]] for values and connection strings. Keep `.env.local` at the repository root. Never commit secrets.

| Variable | Used for |
| --- | --- |
| `NEXT_PUBLIC_APP_URL` | Web app origin |
| `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Public Supabase client configuration |
| `SUPABASE_SECRET_KEY` | Server-only Supabase access |
| `DATABASE_URL` | Restricted `app_runtime` connection through the transaction pooler |
| `DATABASE_DIRECT_URL` | Privileged migration and operations connection |

Root `db:*` and `ops:*` scripts require `.env.local`. Use [[03-system-design/non-functional/config/dotenv-cli|dotenv CLI]]. Do not pass `--env-file` through `NODE_OPTIONS`.

Only root database scripts load the file. Package scripts call Drizzle Kit directly so the test database cannot fall back to development. Turbo runs in strict mode and passes `DATABASE_DIRECT_URL` only to `db:migrate` and `db:generate`.

**D27** `rule` #monorepo #env: List every environment variable the build reads in the `env` array of the `build` task in `turbo.json`. Its value goes in the Vercel dashboard, but that alone is not enough: Turbo would reuse a stale build after a change. [[03-system-design/non-functional/monorepo/env-vars-in-turbo-json|Why?]] derived-from [[D39]]
