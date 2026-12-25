---
publish: true
id: system-design.functional-design.04-synergy.anchors-in-content
title: Anchors in Content
created: 2026-10-30
updated: 2026-12-25
kind: spec
version: 2.4.1
tags:
   - system-design
   - synergy
   - anchors
status: accepted
---

**D61** `decision` #synergy #anchors: A link can point at a passage of its target, identified by an anchor stored in the target's content with a quote as the safety net. derived-from [[D123]]

**D299** `decision` #synergy #anchors: In the MVP one end of a link is always a whole entity, and a passage is chosen on its own page: a mention in A points at the whole of B, and an anchor in B is the target of a link from the whole of A (Pratik, 2026-12-22, planning of Synergy lesson 10). derived-from [[D61]] derived-from [[D123]]

**D300** `decision` #synergy #anchors #database: An anchor works like a mention: a mark in the target's content that holds only the relationship's id. A passage has no id of its own, and the relationship's row keeps only the quote and the version that removed the passage (Pratik, 2026-12-22, planning of Synergy lesson 10). derived-from [[D61]] derived-from [[D291]]

**D301** `decision` #synergy #anchors #api #save: A link into a passage is declared in the target's own save, in one transaction with the anchor, and the save's base `content_seq` guards both: a stale save writes neither the text nor the link (Pratik, 2026-12-22, planning of Synergy lesson 10). exception-to [[D292]] supersedes [[D205]] derived-from [[D63]]

**D302** `rule` #synergy #anchors #save: When a save drops the anchor of a live link, a reference refuses the save with 409 `anchor_referenced`, or shows "passage removed" when the save is a new version; an association becomes a tombstone. An anchor that comes back clears "passage removed" and never revives a tombstone (Pratik, 2026-12-22, planning of Synergy lesson 10). derived-from [[D125]] derived-from [[D127]] derived-from [[D296]]

**D304** `decision` #synergy #anchors #save: The stored text (`anchored_text`) follows the anchor: a save updates it when the words under the anchor changed. So a link can move to another passage of the same target, in a normal save of that target (Pratik, 2026-12-22, Synergy lesson 10). derived-from [[D300]] derived-from [[D302]]

**D305** `decision` #synergy #anchors: "Anchor" is the term for the target's side of a link to words, in code, columns, codes and events (`anchoredText`, `anchor_referenced`, `anchor_removed`). "Passage" is a plain English word for any text, and never names a thing in code (Pratik, 2026-12-22, Synergy lesson 10). derived-from [[D300]] derived-from [[D277]]

**D318** `rule` #synergy #anchors #restore: Deferred 2026-12-24 by [[D323]] to backlog B36, before it was built. When the anchor is gone, a restored reference comes back marked `anchor_removed`, and an association does not come back (Pratik, 2026-12-23, planning of Synergy lesson 11; revised 2026-12-24 after the plan review). `anchor_removed_in_version` keeps the version it had, or takes the target's version at the restore when it had none. While the link was a tombstone, any save of the target could drop the words, a revision too, so there may be no version that removed them. When the anchor is there, `anchored_text` takes the words under it now. derived-from [[D302]] derived-from [[D306]]

[[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/01-walkthrough|Synergy lesson 10]] built the API part of this page; the editor part waits for the editor lesson. [[D318]] waits in backlog B36.

## What

A link can point at a **passage** of its target: some words, a sentence or a whole paragraph. An **anchor** in the target's own content marks the passage.

| The author is on | Selects words in | The mark          | Source                 | Target                 |
| ---------------- | ---------------- | ----------------- | ---------------------- | ---------------------- |
| A                | A                | `relationship`    | A, mentioned by A      | the whole of B         |
| B                | B                | `anchor`          | the whole of A         | the selected words of B |

- **The anchor is a mark,** `anchor`, with one attribute, `relationshipId`, on the text it covers. A whole paragraph is the mark on all its text, as for a mention. One link has one passage, so the link's id is enough. Two links to the same words are two marks on them.
- **It is not the `relationship` mark.** A target may carry that one for display only ([[D291]]), and a mark that is only for display must not protect a passage.
- **B's save makes the link.** The body carries the anchor, and `newAnchoredRelationships` declares the link: a solo from A, or one more member of an existing list of A. The declared link has no `toId`, because the target is always the saved entity. It is `attached`, because A holds it and A's text does not mention it. `superseded-by` is refused ([[D293]]).
- **`POST /relationships` can't name a passage.** Its target is a whole entity.
- **The relationship stores two values.** `anchored_text` is the text under the anchor at the last save that had it (null: the link targets the whole entity). `anchor_removed_in_version` is the target's version that removed the passage (null: the passage is there).
- **Words in A to words in B** takes two steps: make the link on B's page, then mention that link in A's text. One flow that walks the author through both pages comes later, and needs no change to stored data (backlog B33).

## What a save does

Each save of B reports the anchors its content still has (`extractRefs`). Synergy compares them with the live links into passages of B:

| The anchor of a live link | The save           | A reference                                            | An association                                                                              |
| ------------------------- | ------------------ | ------------------------------------------------------ | ------------------------------------------------------------------------------------------- |
| is gone                   | is a revision      | the save is refused, 409 `anchor_referenced`          | becomes a tombstone; only its source's `updated_at` moves (actor `system`, with the reason) |
| is gone                   | is a new version   | stays live and shows "passage removed"                 | becomes a tombstone, as above                                                               |
| comes back                | is of either kind  | "passage removed" goes away                            | stays a tombstone; the MVP has no restore ([[D323]])                      |

- **The refusal names each link** with its source and its anchored text: `anchors: [{ relationshipId, fromId, anchoredText }]`. The editor shows the list, and a bot repairs its document from it.
- **Editing the words inside the anchor is allowed.** The passage is still there, and the stored text is updated ([[D304]]).
- **A link can move to other words of the same target.** The author takes the anchor off the old words and puts it on the new ones in one save. Synergy asks only whether the link's id is still in the content, so nothing is refused, and the stored text is updated. The save can be a revision: the source then shows the quiet "edited" dot.
- **`anchor_removed` is the strongest mark, and `urgent`.** "Still holds" confirms the new version, but the passage is still gone, so the mark stays. The source can always unlink ([[D281]]).
- **A save is refused** when an anchor names a link that does not end at a passage of this entity (`anchor_not_allowed`), or when a declared link has no anchor in the body (`relationship_not_anchored`). Both are 422. An anchor that names a tombstone is kept and changes nothing ([[D296]]).
- **The outbox records `relationship.anchor_removed` and `relationship.anchor_restored`,** because a link someone relies on broke, or works again. It records nothing about anchors: they are storage.

## Why

- **The target's own save writes the anchor.** The first design let an author on A's page pick words in B, so the server had to write into B's content. That one requirement needed a provider method (`addAnchor`), a text search, block ids as addresses, an `entity_anchors` table, a receipt for open editors and a merge after a 409. Without it, an anchor is one more mark in a normal save.
- **One transaction,** by [[D292]]'s own rule: use one where two requests can leave a wrong state. After a `POST`, the link would point at the whole of B until B's save. That save would also move B's revision and mark the new link "edited" at once.
- **The base `content_seq` guards the link too.** If B moved on, the author's selection may be of old text. The save answers 409 `stale_content`, and there is no link to clean up.
- **The anchored text is a column.** Once the passage is gone, B's body no longer has the words, and "passage removed" needs them. They can't be filled in later (Cost to Add Later).
- **Current set, not changes.** Each save reports every anchor it has, so a missed or buggy save is repaired by the next one, and the comparison is written once, in Synergy.
- **The content owns its anchors.** Tools that own their content anchor inside it (Notion, Google Docs, Word); the [[03-system-design/functional-design/04-synergy/anchors-survey|survey]] compares the algorithms. ProseMirror carries marks through every edit, and they survive whole-document saves from bots and the API (One Interface).

## Consequences

- **A paragraph that is deleted and typed again has lost its anchor,** even in the same place. A block id would survive that. A reference refuses the save first, so nothing is lost without a warning.
- **Adding an anchor is a normal save of B,** so B's other referencers see the quiet "edited" dot, as they do when B gains a mention.
- **Text without words can't be a passage:** an image can't carry a mark on text.
- **A link can't move to another entity.** Its target never changes: unlink and link again. The control that moves an anchor within one entity is the editor's work.
- Passages need Tiptap. The plans put Tiptap in Phase 5 and Taxila's passages in Phase 4; [[04-phases/03-synergy/01-checkpoint-3a/00-brief|Checkpoint 3a]] resolves the order.
- Markdown export drops anchors; importing re-attaches them by quote. The quote re-matcher asks the user when the best match is weak. The words around a quote (prefix and suffix) are not stored: while the anchor is in the content, they can be read there.
- A bot that drops an anchor mark gets `anchor_referenced` with the quotes, never silent loss.
- **Pasted text loses its links in the MVP** ([[D326]]): the editor strips `relationship` and `anchor` marks on paste, and the author links again. Cutting words that a typed reference points at is a removal, so the save is refused until the author undoes it or saves a new version.
- **Undo after an autosave:** the author deletes a paragraph, autosave removes its links, and Ctrl+Z brings the marks back with dead ids ([[D296]]). In the MVP the editor makes those links again with new ids, through the links a save declares (Pratik, 2026-12-24). That is the editor lesson's work and needs no change in Synergy.
- **Why the two columns stay** when `entity_mentions` went ([[D314]], reviewed 2026-12-24). `anchored_text` and `anchor_removed_in_version` can't be worked out from the content. The words are in the target's content, which only its provider can read, and after a removal they are nowhere else. The column also tells a save which live links must still have an anchor. Without the second column, a reference whose words version 5 removed would refuse every later revision, because Synergy could not know that the removal was accepted.
- **An anchor whose link its source removed** shows as plain text in the MVP: the editor hides an anchor mark that no live link uses, and drops it at the next save ([[D326]]).
- For the editor: the `anchor` mark needs `inclusive: false` (typing at its edge does not extend it) and `excludes: ''` (two links on the same words).

## Options not taken

- **Block ids and an anchor id** (the first design, 2026-10-30 to 2026-12-22). They serve a server that writes anchors for someone else's link, and links that share an anchor. In the MVP neither exists.
- **An `entity_anchors` table.** One link has one passage, so the row would repeat the relationship.
- **The `relationship` mark for both ends.** See "It is not the `relationship` mark" above.

## Decision History

- 2026-12-24 · accepted · Anchors stay in the MVP; pasted text loses its links ([[D326]]); [[D318]] deferred with restore (scope review)
- 2026-12-24 · revised · Which version a restored reference names ([[D318]]) (review of the lesson 11 plan)
- 2026-12-23 · accepted · What a restore does when the anchor is gone ([[D318]]) (planning of Synergy lesson 11)
- 2026-12-22 · accepted · "Anchor" replaces "passage" in every name in code; `quote` becomes `anchoredText` ([[D305]]) (Synergy lesson 10)
- 2026-12-22 · accepted · The stored text follows the anchor, so a link can move within its target ([[D304]]) (Synergy lesson 10)
- 2026-12-22 · accepted · Anchors work like mentions: a passage is chosen on its own page ([[D299]]), the mark holds the relationship's id ([[D300]]), the target's save declares the link ([[D301]]), and one rule for a passage that goes or comes back ([[D302]]); replaces `addAnchor`, block ids, `entity_anchors` and the anchor receipt (planning of Synergy lesson 10)
- 2026-10-30 · accepted · Anchors in Content
