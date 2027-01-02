---
publish: true
id: system-design.non-functional.monorepo.env-vars-in-turbo-json
title: Env Vars in Turbo JSON
created: 2026-09-19
updated: 2027-01-01
kind: spec
version: 1.2.0
tags:
   - system-design
   - monorepo
   - turborepo
   - vercel
---

**D39** `decision` #monorepo #env: Every environment variable the build reads is listed in the `build` task's `env` array in `turbo.json`.

A variable that only another task needs goes in that task's `passThroughEnv`: `DATABASE_DIRECT_URL` is passed to `db:migrate` and `db:generate` only.

[[turborepo]] caches builds by hashing source files. Without declaring environment variables, Turbo has no way to know that a change to `NEXT_PUBLIC_APP_URL` should invalidate the cached build. Declaring variables in `env` includes their values in the cache hash. If a value changes, the cache is invalidated and the app is rebuilt.

[[03-system-design/non-functional/monorepo/vercel]]'s build system reads `turbo.json` and warns if environment variables are configured in the Vercel dashboard but not declared in `turbo.json`.

## Decision history

- 2026-09-19 · accepted · Env Vars in Turbo JSON

**D27** `rule` #monorepo #env: Retired on 2027-01-01 as a duplicate of [[D39]]. It said: list every environment variable the build reads in the `env` array of the `build` task in `turbo.json`. Its value goes in the Vercel dashboard, but that alone is not enough: Turbo would reuse a stale build after a change. superseded-by [[D39]]
