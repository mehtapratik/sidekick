---
publish: true
id: system-design.non-functional.api.idempotent-api
title: Idempotent API
created: 2026-09-19
updated: 2026-12-31
kind: spec
version: 1.5.1
tags:
   - system-design
   - api
   - idempotency
---

**Idempotent** operations that produces the same result no matter how many times you apply it (after the first time). Running it once or a hundred times leaves the system in the same state.

Sidekick’s API endpoints will be idempotent. This makes system safe to retry in case of suspected failures or parallel attempts.

## The standard (Synergy lesson 6)

**D272** `rule` #api #idempotency: Every mutation is safe to repeat (Pratik, 2026-12-01 and 2026-12-09, Synergy lesson 6). derived-from [[D9]]

- **A create** carries a client-generated `id`. The same `id` with the same content answers 201 with the stored row, and nothing is written twice. The same `id` with other content, a deleted row or another user's row all answer 409 `id_in_use`, with one body, so a caller learns "taken" and nothing more. A create with no client `id` sends an `Idempotency-Key` header (any string up to 255 characters, otherwise 400 `invalid_idempotency_key`): the same key and body replays the stored response, the same key with another body answers 422 `idempotency_key_reused`. The replay is the answer of that time, word for word, also when the row has changed or is deleted since: it tells the client that its request arrived, and a `GET` tells it what is there now (review before 3b, 2026-12-31). Only 201 responses are stored, because the guard rolls back every error response ([[D268]]). A create whose content is its own unique key needs neither: the same tag name on the same entity finds the row that is there and answers the same 201 ([[D328]], from Synergy lesson 12).
- **An update** is `PATCH` with the absolute end state, never the step. A request the server completes by itself, from values it decides, is a `POST`; a request that sends the end state the client saw is a `PATCH`, even when it is an action (`PATCH /relationships/:id/snapshot` sends `{ toVersion, toRevision }`). A repeat that changes nothing writes nothing: no new event, no `updated_at`, no version bump.
- **A delete** of your own tombstone answers 200 and writes no new event. `not_found` is for a missing or another user's id only.
- **A read** writes nothing.
- **An effect outside the database** (an email, a webhook, an index update) happens only through the outbox, and every outbox reader tolerates a repeat.
- **A test** for every mutation runs it twice and checks the second answer and what was written.

In code: `createOrReplay({ find, matches, create })` in `@sidekick/core/api` makes the repeat-safe decision for a create endpoint: it returns the new or the stored row, or throws an `ApiError` that answers 409 `id_in_use` ([[D334]]). A feature's create of an entity calls it through `createEntity` from `@sidekick/synergy/server` ([[D337]]), which takes the same `find` and `matches`, an `insert` for the feature's row in place of `create`, and the content's `refs`, which it saves also for a replay; an endpoint without an entity calls `createOrReplay` in its `handle`. Only the operation knows how to find and compare its row ([[D333]]); the repository only refuses a taken id (`INSERT … ON CONFLICT DO NOTHING`, then `id_in_use`), so a provider that forgets the helper gets a safe 409, never a duplicate. The `Idempotency-Key` path (`idempotency_keys` table, request hash) is for creates with no client id. Pruning old keys waits for the first pruning job. A rate limit on failed creates, the real defence against probing ids, belongs to the hardening phase.
