---
publish: true
id: system-design.functional-design.04-synergy.tombstone-visibility
title: Tombstone Visibility
created: 2026-10-31
updated: 2026-12-25
kind: spec
version: 1.4.1
tags:
   - system-design
   - synergy
   - rls
status: accepted
---

**D66** `decision` #synergy #soft-delete #rls: Synergy's soft-deleted rows stay visible to Synergy's own queries, and restoring one is allowed. exception-to [[D11]] derived-from [[D112]] derived-from [[D98]]

## What

Synergy's soft-deleted rows (tombstones) stay visible to Synergy's own queries, and restoring one is allowed. Two existing templates are adjusted for Synergy's tables, and the policy is the one every table uses:

- **RLS policies compare only `user_id`** ([[D340]]). The [[03-system-design/non-functional/security/row-level-security|row-level security]] template for hidden tombstones also had `AND deleted_at IS NULL` in `USING` until Synergy lesson 11 removed it. The repository, Synergy's only access path, filters `deleted_at IS NULL` in each query that wants live rows.
- **Restoring passes the update trigger.** The [[03-system-design/non-functional/database/soft-delete-support|soft-delete]] template's `block_update_on_deleted` refuses any update to a deleted row. Synergy's version allows exactly one: an update that restores the row (`OLD.deleted_at IS NOT NULL AND NEW.deleted_at IS NULL`) and changes nothing else ([[D263]]). Every other update to a tombstone is still refused.
- **The outbox and idempotency keys are non-syncable tables** with hard delete and no soft-delete triggers, so the 90-day pruning and key expiry work. `enforce_soft_delete` stays on the syncable tables.

## Why

- A deleted target still shows its name and status. With `deleted_at IS NULL` in `USING`, the join from a reference to its target's index row would return nothing, and the link couldn't say "deleted".
- Mentions of a removed relationship show "No longer linked", which must differ from an id that never existed.
- Undo and restore (spec stories, and the restore checks) update a tombstone back to live; under the hidden-tombstones template the trigger refuses it.
- A restore trigger that recognises the restoring update needs no session flag that every caller has to remember.

## Consequences

- Every repository query states whether it wants live rows; integration tests cover a deleted target and a "No longer linked" mention, and undo when restore is built (backlog B36).
- `row-level-security.md` and `soft-delete-support.md` describe one template per [[03-system-design/non-functional/database/delete-models|delete model]] (lesson 3); this decision's model is tombstones visible.

## No restore in the MVP

**D323** `decision` #synergy #soft-delete #restore: The MVP has no restore of an entity and no undo of an unlink (Pratik, 2026-12-24, scope review). A deleted row keeps its content, so the owner can still get the text back by hand, and a later feature can offer it as a new entry. To unlink by mistake costs one new link. Restore can be added later without a data migration: the tombstones keep the deletion batch, the reason and the content. The design ([[D306]], [[D307]], [[D312]], [[D313]], [[D315]] to [[D318]]) is kept for backlog B36. derived-from [[D321]] derived-from [[D2]]

The strict trigger below is built and stays: it refuses every other change to a tombstone.

## Strict restore (Synergy lesson 3)

**D263** `decision` #synergy #soft-delete #restore: A restore changes only `deleted_at` and the provenance columns (`updated_at`, `actor_kind`, `actor_id`, `reason`); `synergy_block_update_on_deleted` refuses a restore that changes anything else. derived-from [[D66]]

- **Why:** a restore that also edited content would skip the save path: no `content_seq` stale check, no counter bump, no version log. A restore brings back exactly what was deleted.
- **How:** the trigger compares `to_jsonb(NEW)` and `to_jsonb(OLD)` without the allowed columns. Listing what may change, not what may not, protects every column added later.
- **Restore and edit** is two statements in one transaction: restore, then a normal save.
- **The design-time guard** is a `restoreEntity` that takes no edit fields (backlog B36); the trigger guards every other writer.

## What a restore works out again (planning of Synergy lesson 11)

**D312** `decision` #synergy #soft-delete #restore: Deferred 2026-12-24 by [[D323]] to backlog B36, before it was built. A restored relationship keeps what a person wrote or chose, and the server works out again what it derives (Pratik, 2026-12-23, planning of Synergy lesson 11; revised 2026-12-24 after the plan review). Kept: the ends, type, label, snapshot and `attached`, which is the user's pin; a restore may switch `attached` on, but never off ([[D316]]). Worked out again: `mentioned`, `position`, `anchored_text` and `anchor_removed_in_version`. The restore trigger lets these five columns change for `relationships` only. Without this, some links could never come back: a link that lost its last holder is a tombstone with neither `attached` nor `mentioned`, which a live row may not have. exception-to [[D263]] derived-from [[D291]]

**D313** `decision` #database #soft-delete #restore: Deferred 2026-12-24 by [[D323]] to backlog B36, before it was built. One restore-aware trigger function lives in core, `block_update_on_deleted_except_restore()`, and each table that restores names its extra columns when it binds it (Pratik, 2026-12-23, planning of Synergy lesson 11). `entity_index`, `relationships`, `sandbox_notes` and `sandbox_tasks` use it, and Synergy's own function goes. A provider's row must be able to come back with its entity, so the sandbox tables move to "tombstones visible". The function leaves generated columns out of its comparison. derived-from [[D66]] derived-from [[D264]]

**Why generated columns are left out** (review of the lesson 11 plan, 2026-12-24). `relationships.parent_role` is a stored generated column. PostgreSQL computes it after the `BEFORE` triggers, so it is null in `NEW`. A comparison of the whole row then sees a change in every list member and refuses its restore. PostgreSQL computes these columns itself, so they can't carry a change that the trigger must refuse.

Backlog B36 builds both; until then the trigger is the strict one above.

## Decision history

- 2026-12-25 · corrected · The hidden-tombstones policy lost its `deleted_at` term, so it no longer differs from Synergy's (Synergy lesson 11)
- 2026-12-24 · accepted · No restore in the MVP ([[D323]]); [[D312]] and [[D313]] deferred (scope review)
- 2026-12-24 · revised · `attached` is the user's choice and is kept ([[D312]]); the shared trigger ignores generated columns ([[D313]]) (review of the lesson 11 plan)
- 2026-12-23 · accepted · A restore works out derived columns again ([[D312]]); one restore trigger in core ([[D313]])
- 2026-10-31 · accepted · Tombstone Visibility
- 2026-11-14 · accepted · Strict restore ([[D263]]), Synergy lesson 3
