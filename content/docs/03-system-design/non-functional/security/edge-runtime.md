---
publish: true
id: system-design.non-functional.security.edge-runtime
title: Edge Runtime
created: 2026-09-19
updated: 2026-12-24
kind: spec
version: 1.1.1
tags:
   - system-design
   - security
   - supabase
---

**D38** `decision` #supabase #edge: `proxy.ts` creates its Supabase client with `createProxyClient`, and nothing else does.

Sidekick to have a dedicated `createProxyClient(request, response)` Supabase client for `proxy.ts`.

**Why:** the proxy refreshes the session, so its client writes the new cookies to two places: the request, for the Server Components that run next, and the response, for the browser. `createServerClient()` (the standard server client) works through `cookies()` from `next/headers` and has neither object.

`createProxyClient` receives the incoming `Request` and outgoing `Response` objects directly, reads/writes cookies from those objects, and never calls `next/headers`. It must be used exclusively in `proxy.ts`.

**The runtime is Node.js, not Edge.** Next.js 16 renamed `middleware.ts` to `proxy.ts` and always runs it on Node.js; the `edge` runtime is not supported there ([upgrade guide](https://nextjs.org/docs/app/guides/upgrading/version-16)). This page used to give the Edge runtime as the reason for the separate client. The rule is the same; the reason is the cookies.

## Decision History

- 2026-09-19 · accepted · Edge Runtime
- 2026-12-24 · corrected · The proxy runs on Node.js since Next.js 16; the separate client is for the request and response cookies
