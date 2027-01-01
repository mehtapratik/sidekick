---
publish: true
id: guides.local-development-setup
title: Local Development Setup
created: 2026-12-31
updated: 2027-01-01
kind: guidance
version: 1.1.1
tags:
   - guidance
---

You need Git, Node.js 24 and Corepack. Only the web app needs Supabase.

## Install dependencies

```bash
git clone https://github.com/mehtapratik/sidekick.git
cd sidekick
corepack enable
pnpm install
```

Corepack reads the pnpm version from `package.json`. Run the remaining commands from the repository root.

**Only working on the docs?** Run `pnpm -C apps/www dev` and open [the documentation site](http://localhost:4321). You can skip the remaining steps.

## Create a Supabase development project

[Sign up for Supabase](https://supabase.com/dashboard/sign-up) or sign in. [Create a project](https://database.new) for local development and save the database password. Disable the [Data API](https://supabase.com/docs/guides/api/securing-your-api) for this project. Sidekick connects directly to PostgreSQL through the pooler. Keep the database empty. Sidekick’s migrations create the tables.

## Configure the web app

```bash
cp .env.example .env.local
```

Keep `.env.local` at the repository root. Never commit it. Open your development project in the Supabase dashboard.

| Variable | Where to find the value |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | **Connect** → Project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | **Settings → API Keys** → Publishable key (`sb_publishable_…`) |
| `SUPABASE_SECRET_KEY` | **Settings → API Keys** → Secret key (`sb_secret_…`). Keep it server-side. |
| `DATABASE_DIRECT_URL` | **Connect → Session pooler** → Connection string for `postgres` on port 5432 |
| `DATABASE_URL` | **Connect → Transaction pooler** → Port 6543. Set this after running the migrations below. |
| `NEXT_PUBLIC_APP_URL` | Set this yourself to `http://localhost:3000`. |

Replace the password placeholder in `DATABASE_DIRECT_URL` with your database password. URL-encode any special characters in the password. Leave the AI and billing variables empty.

For help, see Supabase’s guides to [API keys](https://supabase.com/docs/guides/getting-started/api-keys#find-your-keys) and [database connections](https://supabase.com/docs/guides/database/connecting-to-postgres).

## Apply Sidekick’s migrations

Check that `DATABASE_DIRECT_URL` points to your development project. Run the migrations once for a new project and again when new migrations land.

```bash
pnpm db:migrate
```

The migrations create the restricted `app_runtime` role with login disabled. On first setup, choose a unique password and replace the placeholder below. Run this statement in your development project’s Supabase SQL editor.

```sql
ALTER ROLE app_runtime WITH LOGIN PASSWORD 'replace-with-a-strong-password';
```

Set `DATABASE_URL` in `.env.local` using the transaction pooler on port 6543. Use the project reference and host from the Supabase connection string and the password you just set.

```text
postgresql://app_runtime.<project-ref>:<encoded-password>@<pooler-host>:6543/postgres
```

## Start and verify

```bash
pnpm dev
```

Open the [web app](http://localhost:3000) and the [documentation site](http://localhost:4321). To test authentication, create a confirmed test user in your development project under Supabase Authentication. Sign in at [the local login page](http://localhost:3000/login).

Open [the health endpoint](http://localhost:3000/api/health) in the same browser. A signed-in request should return `{"status":"ok"}`.

## Run tests

Run `pnpm test` for unit tests. For integration tests, install the PostgreSQL 17 command-line tools (on macOS, run `brew install postgresql@17`). Then run `pnpm test:integration`. The script creates a temporary local database.

See [[08-ai-coding-harness/commands-and-environment|Commands and Environment]] for package-specific tests and feature access.
