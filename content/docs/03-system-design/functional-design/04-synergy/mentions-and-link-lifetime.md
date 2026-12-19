---
publish: true
id: system-design.functional-design.04-synergy.mentions-and-link-lifetime
title: Mentions and Link Lifetime
created: 2026-10-30
updated: 2026-12-19
kind: spec
version: 1.4.0
tags:
   - system-design
   - synergy
status: accepted
---

**D67** `decision` #synergy: A link lives while its source mentions it in any way, and it is soft-deleted when the source drops its last mention. derived-from [[D96]]

## What

**Terms** (Pratik, 2026-10-30) are defined in the [[02-prd/03-features/01-synergy/02.prd.features.synergy.relationships#Terms: link and mention]].

**Rules:**

- **Display type belongs to the mention, not the link.** The source and the target can show the same link in different ways. This overrides the PRD, where the author picked one display type per link.
- **A link lives while its source mentions it in any way.** It is soft-deleted (tombstone with actor and reason) when the source drops its last direct, alias or attached mention. Target mentions never keep a link alive. Synergy tracks this with two booleans on the link: `attached` (set and cleared by a field, the links panel or the API) and `mentioned` (at least one direct or alias mention in the source's content). Synergy maintains `mentioned` itself from the current set of mentions each save reports, kept in `entity_mentions`; a save may only mention links with one end at that entity.
- **Linking from selected text starts mentioned, not attached.** The editor generates the relationship id, writes it into the mark, and the save that carries the mark declares the new link; Synergy creates it with `mentioned = true` and `attached = false` in that transaction. Otherwise the link would start attached and survive in the links panel after its text was deleted. A link created through the API (`POST /links`), a field or the links panel without a content mention is a cited one.
- **Only references carry the rules about change.** Staleness dots, the delete block, passage protection and the cycle check apply to references. Associations never show a dot, never block, may cycle, and are removed with a passage they point into. Lifetime, anchors, locked and deleted states and backlinks work the same for both kinds.
- **Supersede is a reference, stored from the old entity to each replacement** (Pratik, 2026-10-31): `superseded-by`, inverse `supersedes`. The old entry relies on its replacements, so the dot lands on the old entry when a replacement changes, and a replacement can't be deleted while an old entry sends readers to it. An entity may have any number of successors (one retired guide can point to two recommended ones); "point to the new entry" lists them. The cycle check rules out loops. Creating the first one marks the source superseded after the confirmation; removing the last one sets it back to active. This overrides the PRD, which stored the link from new to old and marked its target.
- **Roll-up on the source.** An entity's title shows a dot when any of its outgoing references needs attention (attention `urgent` for changed, deprecated, superseded or deleted; `standard` for edited), with the references at the strongest level as the reason. It is computed on read, one indexed query, and ships in the Phase 3 API as `rollUp` on `GET /entities/:id` (built in lesson 7).

**D283** `rule` #synergy #api #staleness: Synergy's API returns how much attention a reference needs as a level, `urgent` or `standard`, and what moved as a mark, `changed` or `edited`; it never returns a colour (Pratik, 2026-12-11, Synergy lesson 7). The user interface picks the colour and the shape, so a dark theme, a screen reader and an AI agent each present the level their own way. A reference with no reason for attention carries neither field. An association, a `locked` target and an `unknown` target never carry them. derived-from [[D110]]

**D288** `decision` #synergy #api: A write that needs the user's confirmation answers 409 `confirmation_required`, with the facts the client must show beside the code (`referencedBy` for a supersede), and writes nothing; the same request with `confirm: true` does the work (Pratik, 2026-12-18, Synergy lesson 8). The server asks only while the action is new (the first `superseded-by` from an entity that is not superseded yet), and runs every other check first, so a refused request never asks. A 200 with a flag, a preview endpoint and 428 were rejected: the first lies to `res.ok`, the second trusts the client, the third is for conditional headers. derived-from [[D206]]

**D289** `rule` #synergy #supersede: An entity's status is `superseded` exactly while a live `superseded-by` link leaves it, and only creating and removing that link move it (Pratik, 2026-12-13 and 2026-12-18, Synergy lesson 8). The status `PATCH` on a superseded entity answers 409 `entity_superseded`; a retype to or from `superseded-by` answers 422 `type_fixed`; removing the last link, by `DELETE` or `PATCH { attached: false }`, sets `active`, also after `deprecated` (backlog B28). derived-from [[D206]]

## Why

- Without the attached kind, a link held only by a field would be deleted when the last content mention went, or would linger as an orphan when every mention was gone. One rule over three kinds of mention covers both.
- Per-mention display types let each side of a link show it the way its own text needs.
- A link held only in a field would otherwise never tell its source that the target moved.

## Decision History

- 2026-12-19 · accepted · Confirm-then-act ([[D288]]) and the superseded status owned by its links ([[D289]]) (Synergy lesson 8)
- 2026-10-30 · accepted · Mentions and Link Lifetime
