---
publish: true
id: system-design.non-functional.database.delete-models
title: Delete Models
created: 2026-11-14
updated: 2027-01-01
kind: spec
version: 1.8.0
tags:
   - system-design
   - database
   - soft-delete
   - rls
status: accepted
---

For implementation rules, see [[08-engineering/standards/database|Database]].

**D264** `decision` #database #soft-delete: Every table chooses one of four delete models (hard delete, soft delete with tombstones hidden, soft delete with tombstones visible, append-only), names it in its schema file, and appears in both the table list below and Core’s catalog test. derived-from [[D11]] related-to [[D66]]

A delete model says what happens to a row when it is deleted, and who can still see or change it. It decides the table's columns, its row-level security policy and its triggers, so it is chosen when the table is designed, never drifted into (Pratik, 2026-11-01).

## Choosing a model

Ask in order:

0. **Does a row record an event that never changes?** A log of what happened (a version bump with its note). Then **append-only**: no updates, and deletes only by erasure.
1. **Can a deleted row be gone for good?** No offline device needs to learn it was deleted, and nothing undoes the delete. Then **hard delete**.
2. **Otherwise, soft delete.** Does anything need to read a deleted row? An id elsewhere that must say "deleted", a Trash, undo or restore. If not, **tombstones hidden** (the default for syncable tables).
3. **Only if something must read or restore it: tombstones visible.** It costs a repository as the only access path (every query states whether it wants live rows), tests that read a deleted row, and an entry in the table list below with its reason.

## The four models

| Model | On delete | Who sees a deleted row | Restore | RLS policy | Triggers |
| ----- | --------- | ---------------------- | ------- | ---------- | -------- |
| **Hard delete** | The row is removed. | Nobody. | None. | Own rows ([[03-system-design/non-functional/security/row-level-security#Hard delete and tombstones visible|template]]) | None. |
| **Soft delete, tombstones hidden** | `deleted_at` is set. The row stays for sync and is pruned later. | Nobody. Every query filters it ([[D11]]). The policy must allow the soft delete ([[D340]]). | None. The row is frozen. | Own rows, no `deleted_at` term ([[03-system-design/non-functional/security/row-level-security#Tombstones hidden|template]]) | `enforce_soft_delete`, `block_update_on_deleted` ([[03-system-design/non-functional/database/soft-delete-support|soft-delete support]]) |
| **Soft delete, tombstones visible** | `deleted_at` is set. | The table’s repository, which asks for tombstones explicitly ([[D66]], [[D340]]). | Allowed: an update that only clears `deleted_at` (and the provenance columns). | Own rows, no `deleted_at` term ([[03-system-design/non-functional/security/row-level-security#Hard delete and tombstones visible|template]]) | `enforce_soft_delete`, a restore-aware update trigger such as `synergy_block_update_on_deleted` |
| **Append-only** | Never deleted, except by erasure. No `updated_at` or `deleted_at` columns. | Not applicable. | None. Updates are refused too. | Own rows ([[03-system-design/non-functional/security/row-level-security#Hard delete and tombstones visible|template]]), plus `REVOKE UPDATE, DELETE` from `app_runtime` | `enforce_soft_delete`, an update-refusing trigger such as `synergy_refuse_update` |

A soft-deleted row under either soft model is never hard-deleted by the app. Erasure (account deletion, GDPR) removes it on purpose, with `SET LOCAL app.allow_hard_delete = 'true'`, and that also applies to rows reached through `ON DELETE CASCADE`, which fire the same `BEFORE DELETE` trigger.

**D311** `decision` #database #soft-delete #gdpr: Delete and erase are two operations. A delete sets `deleted_at` and keeps the content; an erase removes the row for good. Lesson 11 built the delete, and erasure waits in backlog B1, as a prerequisite for the commercial launch (Pratik, 2026-12-23, planning of Synergy lesson 11). A soft delete does not satisfy a user's right to have their data removed. derived-from [[D264]] derived-from [[D120]]

## Every table

| Table | Package | Model | Why |
| ----- | ------- | ----- | --- |
| `profiles` | core | Hard delete | Goes with its auth user (`ON DELETE CASCADE`); nothing syncs it offline or restores it. |
| `user_feature_entitlements` | core | Hard delete | Revoking a feature deletes its row; only ops scripts write it. |
| `entity_index` | Synergy | Tombstones visible | A link to a deleted entity still shows its name and status ([[03-system-design/functional-design/04-synergy/tombstone-visibility|Tombstone visibility]]). |
| `version_log` | Synergy | Append-only | Each row records one version bump; a later change is a new row, never an edit (Pratik, 2026-11-14). |
| `outbox` | Synergy | Hard delete | Non-syncable: no device reads it, and the pruning job (with the first reader) deletes events every reader has processed. `app_runtime` only inserts: an insert-only policy and a `REVOKE` of `SELECT`, `UPDATE` and `DELETE` (Synergy lesson 5). |
| `idempotency_keys` | Synergy | Hard delete | [[03-system-design/non-functional/database/non-syncable-tables\|Non-syncable]]: no device reads it, and a pruning job (with the first one) deletes old keys ([[03-system-design/non-functional/api/idempotent-api\|Idempotent API]]). |
| `relationship_types` | Synergy | Hard delete | The vocabulary every link's type points at, the same for every user. Rows come from migrations, `app_runtime` may only read them, and a type is deprecated by its status, never deleted (Synergy lesson 6). |
| `relationships` | Synergy | Tombstones visible | A mention must be able to say that its link is gone and why, and a later restore (backlog B36, not in the MVP) finds the links one delete removed ([[D66]], Synergy lesson 6). |
| `tags` | Synergy | Tombstones visible | A rename can make an unused tag a tombstone, and a later restore (backlog B36, not in the MVP) must tell a tag that was renamed away from one that is live (Synergy lesson 12). |
| `tag_applications` | Synergy | Tombstones visible | Removing a tag writes a tombstone and adding it again a new row; restore (B36) reads the tombstones to bring the tags back that are still live (Synergy lesson 12). |
| `sandbox_notes` | `@sidekick/sandbox-notes` | Tombstones hidden | A mock provider's notes; nothing reads or restores a deleted one, and its entity in `entity_index` keeps the tombstone links need. |
| `sandbox_tasks` | `@sidekick/sandbox-tasks` | Tombstones hidden | A mock provider's tasks, for the same reason. |

Core's catalog test (`packages/foundation/core/tests/integration/catalog.test.ts`) holds the same list and fails when a table is missing from it, or lacks the RLS, triggers or policy term its model needs (Synergy lesson 4). Add a new table to both. Synergy's later tables join this list in the lessons that add them.

## Restores are strict

Under tombstones visible, a restore changes only `deleted_at`, the provenance columns and the columns the server derives, which the table names ([[D312]]). A restore that also edits is two statements in one transaction: restore, then a normal save ([[D263]]).

## Decision history

- 2027-01-01 · clarified · [[D264]] names both places that already record each table’s delete model.

- 2026-12-25 · corrected · The "tombstones hidden" policy has no `deleted_at` term; `entity_mentions` left the list ([[D314]]) (Synergy lesson 11)
- 2026-12-24 · corrected · `relationships` and `relationship_types` added to the list; both exist since Synergy lesson 6 and are in the catalog test
- 2026-12-24 · revised · The MVP restores nothing ([[D323]]); the sandbox tables stay "tombstones hidden", and lesson 11 corrects that model's policy (scope review)
- 2026-12-23 · accepted · Delete and erase are two operations; erasure is a prerequisite for the commercial launch ([[D311]]) (planning of Synergy lesson 11)
- 2026-11-14 · accepted · Delete Models (Synergy lesson 3)
- 2026-11-14 · accepted · A fourth model, append-only, for logs; `version_log` moves to it (D264 revised)
- 2026-11-24 · accepted · `outbox` listed: hard delete, insert-only for `app_runtime` (Synergy lesson 5)
- 2026-12-21 · accepted · `idempotency_keys` and `entity_mentions` listed: hard delete, non-syncable (Synergy lesson 9)
