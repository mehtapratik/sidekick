---
publish: false
id: glossary.mark
title: Mark
created: 2026-12-22
updated: 2026-12-22
kind: glossary
version: 0.2.0
tags:
   - glossary
   - synergy
---

A piece of formatting on a stretch of text in a Tiptap document. Synergy reads one: the `relationship` mark (`TIPTAP_MARK_TYPE_FOR_RELATIONSHIP`), whose attribute `relationshipId` names a [[relationship|link]]. A word that carries it is an alias [[mention]] of that link. A mark sits on each text node it covers, so it has no start or end tag, and one word can carry it together with `bold`. Every save reports the ids of all such marks in the body (`extractRefs`).

Not the staleness mark (`changed` or `edited`, `RELATIONSHIP_MARKS`), which says how the target of a link moved. Not Tiptap's own `link` mark, which holds a URL. The `anchor` mark of lesson 10 sits in the target's text and marks a [[passage]]. It holds the same attribute, `relationshipId`, but it protects the text; a `relationship` mark in a target is for display only.
