---
publish: true
id: system-design.non-functional.offline-ready
title: Offline Ready
created: 2026-09-19
updated: 2026-12-25
kind: spec
version: 1.1.2
tags:
   - system-design
   - api
   - pwa
   - offline
   - soft-delete
   - idempotency
---

1. Offline capabilities aren’t in MVP scope
2. But we want to design architecture for offline support so it can be done easily in later phases.
3. Rules
   1. Clients to generate UUIDs to prevent collision issues later
   2. We need [[idempotent-api]] so repeated request with same ID produce same result. This is critical for sync reliability.
   3. Every request to funnel through [[repository-client]] to prevent sync challenges later.
   4. Soft-delete only on [[syncable-tables]].
   5. Timestamp columns are mandatory for [[syncable-tables]].

Why do we need offline-ready capabilities?

- [[build-for-today-designed-for-future]]
- [[many-clients-and-many-consumers]] (one of the client is native app with PWA)

**Open questions:**

1. Support a user decides to close their account. This triggers hard deletion of associated user profile row since `profiles` is non-syncable table. But, user also has content on various syncable tables. What should happen to them? Deleting user profile but leaving their content on other tables is merely waste of space and source of confusion. It may also introduce privacy and user rights issues in certain countries where users have right to permanently wipe out their data.

   **Answered in part** ([[D311]], 2026-12-23): closing an account is an erasure, not a delete, and an erasure removes the rows for good in every table. How it runs is backlog B1, a prerequisite for the commercial launch.
2. **How does Synergy sync a write made offline that conflicts with a later write on another device?** (Pratik, 2026-12-20, Synergy lesson 9 planning.) Example: on a phone in airplane mode, the user links A to B. The next day, on the laptop, the user deletes B (or deprecates it). The phone then comes online.

   **Proposed answer (not decided; decide when the offline phase starts):** sync Synergy by replaying queued requests against the server, never by merging rows.
   1. The phone keeps each write as a request in a queue, with the client-generated ids it already uses.
   2. When online, it sends the requests in order. The server is the only authority: it runs every check again under the user lock, as for any request, and the idempotent API ([[D272]]) makes a resent request safe.
   3. In the example, the laptop's delete succeeds first (no reference to B exists yet). The phone's `POST /relationships` then answers `not_found`, because B is a tombstone, and the phone tells the user that the link was not made. If the phone's request arrives first, the delete of B answers `delete_blocked` instead. A deprecated B accepts the link, and the link shows its dot.
   4. Content conflicts already have their path: 409 `stale_content`, then fetch, merge and save again.

   **Why not merge rows** (last write wins, per table): Synergy's rules span rows and tables (no cycles, the delete block, a member's list, the superseded status). A row merge can break each of them with no error, for example a live reference to a deleted entity. Data derived from content on the server (`relationships.mentioned`, `anchored_text`) needs no sync: devices sync the content, and the server works it out again from each save.

   **Still open:** how the client shows a refused queued write, and what it does with later queued requests that depend on it (for example, a mark in a note that names the link that was not made).
