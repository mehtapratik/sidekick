---
publish: true
id: plan.backlogged-unplanned
title: Backlogged / Unplanned
created: 2026-09-19
updated: 2026-12-26
kind: plan
version: 1.18.0
status: deferred
tags:
   - plan
   - living-plan
   - backlog
   - feature-system
   - taxila
   - zinsser
   - alter-ego
   - parrot
   - rls
   - supabase
---

These items are known, intentional gaps — deferred, not forgotten.

### B1 — Hard-Delete Erasure Job (GDPR / Account Deletion)

**What:** A scheduled or on-demand job that permanently erases user data rows after soft-delete, to satisfy GDPR right-to-erasure or account deletion requests.

**Why deferred:** No external users yet. Compliance obligation does not apply at MVP scale. Tombstones exist via soft-delete; the erasure step is not yet wired up.

**Why it cannot use conventional channels:**

- `DATABASE_URL` connects as `app_runtime` — hard deletes are blocked by the BEFORE DELETE trigger.
- `DATABASE_DIRECT_URL` is reserved for schema migrations — using it for runtime data operations conflates two distinct concerns.
- `createAdminClient().from(...).delete()` bypasses RLS but not triggers — still rejected.

**What it needs:** A dedicated pathway that opens an explicit transaction, sets `SET LOCAL app.allow_hard_delete = 'true'`, executes targeted DELETEs, and records an audit event.

**Options to evaluate when the time comes:**

- **Supabase `pg_cron`** — a scheduled SQL job running inside the database itself, no external process needed
- **Edge Function with privileged connection** — invoked on-demand via a secure internal endpoint, direct database access
- **Dedicated admin Drizzle client** in `packages/core` scoped exclusively to erasure operations, distinct from the runtime `db` instance

**Erasing one entity** (from the planning of Synergy lesson 11, 2026-12-23): the same pathway must also erase a single entity, for example a note that held a password (spec story 48, [[D120]]). It needs its own design. Erasing the index row removes its links by cascade, and a mark in another note then names a link that does not exist, so that note's next save answers 422 `mention_not_allowed`. Something must stay behind so that the mark can say "permanently removed".

**Old tombstones** (review of the lesson 11 plan, 2026-12-24): when every table keeps its tombstones visible, deleted rows stay forever. The same job should also purge tombstones after a fixed age.

**When to implement:** Before the commercial launch: it is a prerequisite ([[D311]]; Pratik, 2026-12-23). Earlier if external users arrive first, or when a compliance review requires a documented erasure process.

### B2 — Zinsser AI Coach (after Phase 6)

**What:** The AI half of Zinsser: a style profile trained on the user's own drafts, point-by-point feedback, repeated-mistake tracking, and "release-ready" copy that sounds like the user — with the coaching goal of needing fewer corrections over time.

**Why deferred:** Depends on the AI foundation (model router, embeddings, structured responses) from Phase 6. The editor (Phase 5) delivers standalone value first.

**When to implement:** After Phase 6, once Alter Ego has proven the AI patterns. Write the Zinsser coach section of the PRD first.

### B3 — Bookmarks / Recipes / Budget (rejected as standalone features, 2026-07-27)

**What:** Three content features from the original plan, cut during the PRD realignment.

- **Bookmarks** — absorbed into Taxila: a bookmark is a knowledge source of `sourceType: 'link'`. Not coming back as a standalone feature.
- **Recipes / Budget** — candidates for future "minions" (PRD: build-vs-buy consolidation features). Revive only if a PRD is written for them.

### B4 — Parrot (voice dictation)

**What:** Voice dictation with gesture support for punctuation and formatting — accent-friendly, replacing $100+/yr subscription services.

**Why deferred:** Explicitly out of MVP scope per the PRD. Tracked as PM.9 in [[#B9 — Post-MVP: Factory extensions, bots and agents|B9 — Post-MVP]].

### B5 — Feature rollout gating

**What:** A switch that decides whether a feature is ready to be seen at all (for everyone, a beta group or a share of users) before anyone's entitlement is checked. Hand-rolled at first; commercial flag services (or the Vercel Flags SDK) are an option once incremental rollout is needed.

**Why deferred:** Decided in Phase 2 lesson 1 (2026-10-18). The feature registry is only a catalog of what exists and changes with a deploy; rollout changes without one, so it doesn't belong in `FeatureManifest`. Entitlements (who is provisioned) still ship in Phase 2.

**When to implement:** Post-MVP. It becomes a check in `withApiGuard` that runs before the entitlement check.

### B6 — Ops command follow-ups

**What:** Three additions to `packages/ops` ([[04-phases/02-gatekeeper/01-contracts#Ops|contracts]]), each waiting on its own trigger:

- **A `revoke` command** (`entitlements revoke`), the mirror of `entitlements grant`. Until then, disabling a feature is a `DELETE` on `user_feature_entitlements` with the privileged role.
- **A dispatcher**, `pnpm ops <noun> <verb>` with `--help`, wrapping the existing scripts rather than rewriting them.
- **A `--target` check**, so a script states which database it means to write and refuses to run against any other.

**Why deferred:** Decided in Phase 2 lesson 7 (2026-10-24). One command doesn't need a dispatcher, nothing needed revoking while `ALL_FEATURES` was empty (it lists the two sandbox features since Synergy lesson 4), and there's one Supabase project, so a script has no second environment to confuse with dev.

**When to implement:** The dispatcher with the second `ops` command (`revoke` is the likely one, once Phase 4 registers Taxila). The `--target` check before any `ops` script runs against a second environment, and with the first break-glass script at the latest.

### B7 — Public liveness probe

**What:** An unauthenticated endpoint a host or uptime monitor can call. `/api/health` requires a session, so it can't serve as one.

**Why deferred:** Decided in Phase 2 lesson 6 (2026-10-23). Every route is guarded by construction, and lint rejects anything else. A public probe means a deliberate exception to `sidekick/require-api-guard`: a security decision for Pratik, recorded in [[04-phases/02-gatekeeper/01-contracts]] with its reason and set in `eslint.config.js`, never an inline disable.

**When to implement:** When a host or monitoring service needs it, at the latest with [[04-phases/10-watchtower/00-plan|Phase 10]].

### B8 — Faster session checks

**What:** Verify the session with `supabase.auth.getClaims()`, which checks the JWT locally against Supabase's signing keys, instead of `getUser()`, which asks Supabase Auth on every request.

**Why deferred:** Found in Phase 2 lesson 6 (2026-10-23). It's the known latency lever for signed-in requests, but a revoked session would keep working until its access token expires. Latency measured from a laptop isn't a reason to take that trade; the proxy's own `getUser()` call on `/api` is part of the same question.

**When to implement:** When production latency, measured next to the database, shows the Auth round trip matters.

### B9 — Post-MVP: Factory extensions, bots and agents

**What:** Factory grows beyond push-button workflows: triggered and recurring automations, inbox management and IoT integrations. External agents interact with your data through the public API. Parrot (B4) is the last item.

**Why deferred:** Exploratory and open-ended; it follows the MVP ([[04-phases/07-war-room/00-plan|War Room]] ships only push-button Factory workflows).

**When to implement:** When you are ready; no phase depends on it. Learning payoff: agent interoperability, webhook-driven automation, workflow design patterns.

| #    | Task                                                                                             | Complexity | Learning |
| ---- | ------------------------------------------------------------------------------------------------ | ---------- | -------- |
| PM.1 | Extend the Factory `workflows` schema with trigger types (schedule, event) beyond manual buttons | 🔴         | 🗄️       |
| PM.2 | Implement a simple recurring workflow — e.g., weekly digest of knowledge sources emailed to self | 🟡         | 🧩       |
| PM.3 | Add webhook ingest endpoint — external services can push events to the app                       | 🔴         | 🔐 🧩    |
| PM.4 | Document the public API surface for agents — OpenAPI spec or equivalent                          | 🟡         | 🖥️       |
| PM.5 | Evaluate Inngest for durable workflows if complexity warrants it                                 | 🟡         |          |
| PM.6 | Add agent-friendly scoped API keys for automation use cases                                      | 🟡         | 🔐       |
| PM.7 | Inbox management automations (email/message triage) per the Factory PRD                          | 🔴         | 🧩       |
| PM.8 | IoT integrations (blinds, garage door) per the Factory PRD                                       | 🔴         | 🧩       |
| PM.9 | **Parrot** — voice dictation with gesture support for punctuation/formatting (own PRD first)     | 🔴         | 📱       |

### B10 — CI runs only what a PR affects

**What:** CI's `checks` job runs `turbo run … --affected`, so Turbo compares the PR with `main` and runs only the tasks of changed packages and their dependents. A content-only PR then builds just the site (with its gates) and runs `check:content`; a code PR runs what it touched. `checks` stays the one required job.

**Why deferred:** Found in Synergy lesson 0 (2026-11-11). CI has no Turbo cache, so every PR lints, type-checks, tests and builds everything. Splitting CI into a content pipeline and a code pipeline, or banning mixed PRs, was rejected: two required checks would block each other's PRs, and D229 wants code and its docs in one PR.

**When to implement:** When CI time on content PRs becomes annoying, or with the first feature package, whichever comes first.

### B12 — Too many `app`s in `apps/app/src/app`

**What:** Revisit the App's folder names. Next.js fixes the routes folder's name (`app`, at the package root or in `src/`), so the options are dropping `src/` (no fewer `app`s), renaming the package folder (against D214), or living with it.

**Why deferred:** Pratik, 2026-11-08, during the rename to `apps/app`: worth a decision, not in lesson 0.

**When to implement:** A future lesson that touches the App's structure, at the latest before Open House.

### B13 — Shared workspaces

**What:** Let several people share one Sidekick workspace (Pratik's example: attorneys at a law firm sharing knowledge). Every table gets a `workspace_id`; policies become "member of this workspace", with a membership table and a role per member (viewer, editor); one user lock per workspace would queue everyone, so writes lock the rows they touch (a delete takes its index row `FOR UPDATE`, a link its target `FOR SHARE`, in a fixed order) and the cycle check runs at `SERIALIZABLE` with retries or keeps a workspace lock for reference creates; a data migration gives each existing user a personal workspace.

**Why deferred:** Pratik asked during Synergy lesson 3 (2026-11-13). No PRD has it. What already helps: one RLS policy helper (`createOwnRowsPolicy`), the user in two helpers (`currentUserId`, the lock), the repository as the only path, and provenance separating who acted (`actor_id`) from whose data it is (`user_id`).

**When to implement:** When users ask for it; it gets its own decision and phase first.

### B14 — A central ownership function for RLS policies

**What:** Every policy calls one SQL function for its ownership check, `USING (app_owns_row(user_id) AND deleted_at IS NULL)`, so a single `CREATE OR REPLACE` changes ownership for every table. A TypeScript helper that writes each table's `pgPolicy` (`deleteModelPolicy(table, self, model)`, generalizing Synergy's `createOwnRowsPolicy`) was discussed alongside it.

**Why deferred:** [[D267]] (Synergy lesson 4, 2026-11-17). The check hasn't changed since Phase 1, the likely changes (sharing, workspaces, agents) differ per table, switching later costs the same, and a policy written out in its migration is easier to know. A procedure that writes policies from parameters was rejected outright: a rebuilt database would replay old migrations against its newest version. Core's catalog test is what catches a table missing its policy.

**When to implement:** When an ownership rule must change across most tables at once, or the same change is about to be made to three or more tables' policies.

### B15 — One style for every error response

**What:** `withApiGuard`'s own errors are `{ error, code }` with an English `error` and an UPPER_CASE code (`FEATURE_DISABLED`), while every other error is `{ code }` in snake_case (`stale_content`, `validation_failed`). Core's codes also have no inventory like Synergy's `SYNERGY_ERROR_CODE`. Also discussed: an `HttpErrorStatus` type (statuses of 400 and above) so `createErrorResponse` can't be given a 200.

**Why deferred:** Raised in Synergy lesson 4 (2026-11-20). No client reads error codes yet, and changing the guard's codes changes a contract Phase 2 documented.

**When to implement:** Before the first client reads error codes (the 3b playground or lesson I1, whichever comes first), as one decision for every package.

### B16 — Writes that survive an error response

**What:** An explicit opt-in for a handler write that must commit even though the response is an error: a failed-attempt counter behind a 429, or an audit row for a denied request. Since [[D268]], any response of 400 or above rolls back the whole transaction.

**Why deferred:** Nothing needs it yet (Synergy lesson 4, 2026-11-19). The default must stay "an error changed nothing".

**When to implement:** With the first such write, likely API-key rate limiting in Phase 9: a guard option, or a write on its own connection.

### B17 — The API's own deployment

**What:** Move the API out of `apps/app` into its own app at its own address, so the UI is structurally just another client.

**Why deferred:** [[D270]] (Synergy lesson 4, 2026-11-20). It would cost cross-origin auth, a network hop for every Server Component that needs data, and two deployments that can drift, with no gain a user feels. [[D269]] already keeps the UI off the data layer, and handlers live in their packages, so a move is one line per route.

**When to implement:** At Phase 9 (Terminal), when the CLI and a public API need their own address and versioning, or earlier if the API must deploy, scale or run separately from the UI.

### B18 — A typed client for the API

**What:** One helper the App's client code uses for every call, such as `apiFetch(url, schema)`, which parses each response with its `/contracts` schema instead of trusting it, and handles conditional requests: it keeps each entity's ETag itself and fetches with `cache: 'no-store'` and its own `If-None-Match`, because the browser's HTTP cache otherwise turns a 304 into a 200. "Page updated" polls on focus, visibility and every 30 seconds and shows a banner, never an automatic reload ([[D210]]).

**Why deferred:** Discussed in Synergy lesson 4 (2026-11-20); no UI calls the API yet.

**When to implement:** With the first UI that calls the API (the 3b playground).

### B19 — Dates in the user's time zone

**What:** Server-rendered dates in the user's zone, so server and browser render the same time: the browser sets a time-zone cookie from `Intl`, a profile preference overrides it, and Vercel's `x-vercel-ip-timezone` covers the first request; next-intl's `timeZone` request setting takes it. Also: a calendar date (a task's due date) is a `date` column, not a timestamp, so "Friday" never becomes Thursday west of UTC. The API accepts only ISO 8601 with a zone and answers in UTC.

**Why deferred:** Discussed in Synergy lesson 4 (2026-11-19); nothing renders dates yet.

**When to implement:** Time zones with i18n in lesson I1; `date` columns with the first entity that has a due date (War Room, Phase 7).

### B20 — Validate large request bodies before the transaction

**What:** `parseRequestBody` runs inside the guard's transaction, under the user lock, so a slow or large body holds up the user's other writes. A route that accepts large bodies (uploads) should validate before the transaction opens.

**Why deferred:** Small JSON bodies parse in microseconds (Synergy lesson 4, 2026-11-18).

**When to implement:** With the first route that accepts large bodies.

### B21 — Test plumbing repeated per package

**What:** `signInAs` is copied into each package's `tests/helpers.ts` (the two sandbox providers and Synergy), because it is typed against core's Supabase client and `@sidekick/test-utils` imports no workspace package ([[D261]]). Route tests also rebuild each route's guard options by hand, which can drift from the route file.

**Why deferred:** Three small copies are cheaper than a new rule for test-utils (Synergy lesson 4, 2026-11-22).

**When to implement:** When a fourth package needs it, or if a route file's options drift from its tests: a test entry in core (`@sidekick/core/testing`), or route definitions exported from each package and mounted by the app.

### B22 — Feature names and descriptions in catalogs

**What:** A feature's `MANIFEST` holds its `name` and `description` as English strings, not keys in the feature's catalog, which every other user-visible word must be.

**Why deferred:** Only the ops grant script reads them today; no user sees them (Synergy lesson 4, 2026-11-15).

**When to implement:** When a screen first shows a feature's name or description, or in lesson I1 when catalogs arrive, whichever comes first.

### B24 — Outbox bookmarks, pruning and a lag alert

**What:** Each outbox reader's bookmark (the last `(xact_id, id)` it processed), reads bounded by `pg_snapshot_xmin`, a job that deletes events behind every bookmark and older than 90 days, an alert when a reader's oldest unprocessed event gets too old, and a deliberate step to retire a reader. `outbox_reader` has no login yet. Old `idempotency_keys` rows wait for the same first pruning job ([[03-system-design/non-functional/api/idempotent-api|Idempotent API]]).

**Why deferred:** Nothing reads the outbox in Phase 3, and one user's events are small ([[03-system-design/functional-design/04-synergy/synergy-store-choices|Synergy store choices]], Synergy lesson 5, 2026-11-23).

**When to implement:** With the first reader (notifications, search indexing or push).

### B25 — `repository/errors.ts` holds one class

**What:** Under the file-naming rule ([[08-ai-coding-harness/architecture-invariants|Architecture invariants]]), Synergy's `repository/errors.ts` holds one concept, `SynergyError`, and would be `synergy-error.ts`.

**Why deferred:** A rename touches imports for no change in behaviour (Synergy lesson 5, 2026-11-24).

**When to implement:** The next time the file changes for another reason.

### B26 — Move the attention rule into SQL

**What:** The roll-up reads every live outgoing reference of an entity with one query and decides each one in TypeScript (`decideRelationshipStaleness`, then `decideRollUp`). The same rule could run inside the query, so the database counts the references that need attention and returns only their ids.

**Why deferred:** The rule has one home in TypeScript, and one entity has few outgoing references. A second copy of the rule in SQL could drift from the first. The roll-up also runs on every entity read and every status change, so it is the first place to look if reads get slow (Synergy lesson 7, 2026-12-13).

**When to implement:** When profiling shows the roll-up query, or the TypeScript loop over its rows, among the slow parts of an entity read. Then pin the SQL copy to the TypeScript rule with a test that runs both on the same rows.

### B27 — Retype a list

**What:** A type change on a list answers 422 `type_fixed`, because every member copies its list's `type` and the composite foreign key refuses a member that differs. A retype would change the list row and all live members in one transaction, and re-run the cycle check for each member.

**Why deferred:** Nothing in Phase 3 needs it; a client can delete the list and create a new one (Synergy lesson 8, 2026-12-19).

**When to implement:** When a screen lets the user change the type of a whole list.

### B28 — The status a removed supersede returns to

**What:** Removing the last `superseded-by` link sets the old entity to `active`, also when it was `deprecated` before the supersede ([[D206]] as written). The previous status is not stored, so it is lost.

**Why deferred:** Storing it needs a column or a lookup in the outbox, and the rule in D206 is simple and predictable (Synergy lesson 8, 2026-12-19).

**When to implement:** When a user reports a deprecated entity coming back as active, or when a status history is added.

### B29 — `Relationship` as a discriminated union on `role`

**What:** `Relationship` has optional `toId`, `toVersion`, `toRevision`, `parentId` and `position`, and `RelationshipWithMembers` an optional `members`. A client that checks `role` must still check each field. A union on `role` (a list has no target and has `members` on a read; a solo has a target; a member has a target, `parentId` and `position`) lets TypeScript narrow by role.

**Why deferred:** A partial fix would add a third pattern beside the optional fields; the whole contract should change at once (Synergy lesson 8, 2026-12-17).

**When to implement:** At Checkpoint 3a, before any 3b screen reads relationships.

### B30 — A read that lists the referencers of an entity

**What:** 409 `confirmation_required` on a supersede carries only `referencedBy`, a count. A paged read, for example `GET /api/synergy/entities/:id/referencers`, would list the entities with a live reference to it, with the entitlement check, reusing the count's query.

**Why deferred:** The confirmation needs only the count, and a list in the 409 body would show names the screen does not need yet (Synergy lesson 8, 2026-12-18).

**When to implement:** When the supersede confirmation screen (Phase 4) or a 3b screen shows who will see the change.

### B31 — Dissolve a list

**What:** One action that turns each live member of a list into a solo relationship in place (same id, same snapshot: `role` becomes `solo`, `parent_id` and `position` become null) and tombstones the list row. Doing it by hand (`POST` solos, then `DELETE` the list) loses data: each new solo takes a fresh snapshot, so an unconfirmed "changed" mark disappears, and each gets a new id, so a target's mark on a member shows "No longer linked".

**Why deferred:** A member has no lifetime of its own ([[D290]], design session 2026-12-19), so this is a convenience, not a gap. The CHECKs and the composite FK already accept the changed rows, so it needs no migration later.

**When to implement:** When a user asks to split a list, or when the 3b links panel gets list editing.

### B32 — Explain a blocked delete

**What:** `delete_blocked` carries only the referencer count. The screen that deletes an entity lists the direct referencers (reusing B30's read), each with an "Unlink" action, and offers the two alternatives that [[D117]] names: **Deprecate** the entity (it stays readable; each referencer gets a dot) or **Supersede** it with another entry (each referencer gets a dot and can point at the replacement, [[D115]]). A referencer that the entity also relies on, directly or through other references, gets a note that the two entries rely on each other, so one link must go before either can be deleted: the mixed loop that [[D295]] allows (B `derived-from` A, A `superseded-by` B).

**Why deferred:** No screen deletes an entity yet, and the count is enough for the API (design session before Synergy lesson 9, 2026-12-20). A full chain with an order of deletes was rejected: only direct referencers block a delete, because deleting an entity tombstones its own outgoing links; the usual fix is an unlink, not more deletes; and a multi-hop plan is a graph search on every refused delete that is stale after the next change.

**When to implement:** With B30, when the 3b or Phase 4 screen that deletes an entity is built. While B1 is open, that screen must not say "permanently", because the row and its content stay ([[D311]]).

### B33 — Choose words at both ends of a link

**What:** One flow in which the author selects words in A, goes to B, selects words there, and then creates the link. The same picker moves an existing link to other words of its target, or to the whole target.

**Why deferred:** In the MVP one end of a link is always a whole entity ([[D299]], 2026-12-22). The result is possible today in two steps: make the link on B's page, then mention it in A's text. The stored data is the same, so no migration is needed later.

**When to implement:** After the shared editor and the link picker exist, when the two steps prove to be a real annoyance.

### B34 — Show the associations a target removed

**What:** The links panel, and later a mention in the source's text, shows an association whose anchored words its target dropped as "removed", with the old words, until the source's author dismisses it or links again. The tombstone already keeps what it needs: the reason `anchor_removed`, the actor `system` and `anchored_text`. It needs a read that returns these tombstones, and a place to store "dismissed".

The same change **removes the `updated_at` write on the source** (Pratik, 2026-12-23). `removeAnchoredAssociations` moves it only because the source has no other sign that a link went; the notice is a better one, and the tombstone has its own `updated_at` for sync. Remove the `UPDATE` on `entity_index`, change the integration test that expects the new date, and correct the pages that state the rule: the PRD's relationships page and spec, the Synergy overview, and Anchors in Content.

**Nothing on the source or the snapshot changes.** The snapshot (`to_version`, `to_revision`) says which state of the target a reference's author has seen, and a removed association has nothing to confirm. The notice is read from the tombstone alone.

**Why deferred:** No screen shows links yet (Pratik's question in Synergy lesson 10, 2026-12-23). A "restore" action beside "dismiss" waits for B36: the MVP has no restore ([[D323]]). To keep the association live with a mark was rejected: an association never asks for attention, and each dropped text would leave a broken link that someone must remove by hand.

**When to implement:** With the 3b links panel.

### B35 — Links that did not come back after a restore

**Waits for B36** ([[D323]], 2026-12-24): the MVP has no restore.

**What:** A read of a source's links that a restore left behind, each with its reason now, and a place on the source's page that shows them with an "Undo" action: an alert card or a lasting notification. Example: note A is restored without its link to task T, because T is deleted. The author closes the message, restores T, and then wants the link back. The undo is designed ([[D306]]), but nothing lists the link: `GET` on a tombstone is 404, and the lists show live links only.

**What is already there:** the tombstones keep the entity's `deletion_batch_id` ([[D315]]), and `entity.restored` records what did not come back ([[D310]]), so this needs no migration.

**Why deferred:** It is a user experience question, and no screen restores an entity yet (Pratik, 2026-12-24).

**When to implement:** With the full restore in B36, in the links panel beside B34.

### B36 — Restore

**What:** Two levels. **Recover the content:** open a deleted entry's text and save it as a new entry, active and with no links. **Full restore:** bring back the entity, its status and its links with their ids, and undo one unlink.

**What is already there:** a tombstone keeps its content, its links keep the deletion batch and the reason `entity_deleted`, and the update trigger allows a strict restore ([[D263]]), so neither level needs a data migration. The full design is done: [[D306]], [[D307]], [[D312]], [[D313]], [[D315]] to [[D318]], and the lesson plan in git history (`git show 8a8238e:content/docs/04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/00-brief.md`). `untyped` links are associations since then ([[D325]]), so read `untyped` as an association there. [[D315]] needs a `deletion_batch_id` column on `entity_index`, which lesson 11 did not add: an entity's delete took exactly the links with its id in `from_id` and the reason `entity_deleted`, so the migration that adds the column can fill it from them.

**Tags** (lesson 12): a restored entity brings back only the tags that are still live. `deleteEntity` leaves the entity's tag applications live, and a tag that is only on deleted entities counts as unused ([[D329]]), so a later rename onto its name makes it a tombstone while the application stays live. The restore must check that the tag is still live before it shows the tag on the entity.

**Why deferred:** One user rarely needs it, and the full restore was the larger part of lesson 11 (Pratik, 2026-12-24, [[D323]]).

**When to implement:** The first level when Pratik first misses a deleted entry. The second only when recovered text without its links proves too little.

### B38 — The rest of tags

**What:** Aliases, merging one tag into another, deprecating a tag, an optional description of a tag, and tags on relationships ([[D92]], [[D106]], [[D107]]). Each is a new column or a new route; no existing row changes.

**Why deferred:** A single user has few tags and can rename or remove one by hand (Pratik, 2026-12-24, [[D326]]). No MVP screen shows a description (Pratik, 2026-12-25).

**When to implement:** When Pratik has duplicate tags that a rename can't fix.

### B39 — Phase 3b features left out of the MVP

**What** ([[D326]]):

- **A mention of an incoming link in a target's text**, for display only. The API accepts it; the editor does not offer it. Without it, relink has no use.
- **Relink:** a target's text that says "No longer linked" offers the live link between the same two entities, and the target's save rewrites the mark ([[D98]]).
- **A dot on a mention of a list** when one of its members needs attention.
- **The render cache** for card and live preview data ([[D208]]).
- **Links by type across the graph** ([[D166]]): `GET /api/synergy/relationships?type=violates`, on the `(user_id, type)` index, which migration `0014` already made.

**Considered for relink: make the old tombstone live again when the pair is linked again** (Pratik, 2026-12-24). Not in the MVP. It is the "undo one unlink" half of restore (B36), and three things are missing:

1. The client chooses a link's id and writes it into the mark before the save, so the server can't answer with the old id without a rewrite of the source's content.
2. A link that lived only in the text becomes a tombstone with no holder. The update trigger lets a restore change only `deleted_at` and the provenance columns, and `relationships_live_check` refuses a live row with no holder. So the reuse needs a migration of the trigger function ([[D313]]).
3. One pair can have several old links, of different types. The server would have to guess which one the target's text means.

**Also considered: a mark that finds its link by the two entities, not by the link's id** (Pratik, 2026-12-24), so that a new link between the same pair repairs old marks by itself. The first proposal was the key (`from_id`, `to_id`, `type`, `to_version`, `to_revision`). That key does not work: it is not unique (one note can link twice to one task with the same type), and three of its parts change on a live link (a retype, and "Still holds", which moves both counters), so each change would break the marks. What can work: the mark keeps the id and also stores the other entity's id. When the id is dead, the reader looks for a live link between the two entities. This is the better design if mentions of incoming links come back, because it needs neither a relink button nor a tombstone made live.

**When to implement:** Links by type when a violations page is wanted. The render cache with the first card. The others when Pratik misses them.

### B40 — Show a tag as the user typed it

**What:** Keep the spelling of a tag's first use (`ML`, `Area:Health`) and compare names without case, so `ML`, `Ml` and `ml` are one tag (Pratik, 2026-12-26). It needs a CHECK on `lower(name)` in place of the lowercase rule, a unique index on `(user_id, lower(name))`, and a sort and cursor on `lower(name)`. Each is a new constraint or index; no existing row changes, because every name is lowercase today ([[D330]]).

**Why deferred:** Today a name is made lowercase on input, so the three spellings are already one tag. What is missing is only the display. One tag is shared by every entity, so the spelling shown is the first one the user typed: a later `ml` on another note shows `ML`. That is a decision for a user who has the problem (Pratik, 2026-12-26, [[D321]]).

**When to implement:** When Pratik wants capitals in a tag, for example an acronym.

### B41 — A lint rule for a package's own entry point

**What:** `sidekick/no-barrel-imports` ([[D275]]) checks only imports of files named `index`. An import of a package's own entry point from inside the package, such as `import { LinkableTypes } from '../server'` in `api/remove-tag.ts`, passes lint, and it makes a circular import because `server.ts` imports that file. Lesson 12 made it by hand and the coach found it in review. The rule should also refuse a relative import of the package's `server` file from inside the package.

**Why deferred:** Three cases in seven lessons (6, 11 and 12), each caught in review. The rule lives in `packages/eslint-plugin-sidekick`.

**When to implement:** With the next change to that plugin, or when a fourth case appears.
