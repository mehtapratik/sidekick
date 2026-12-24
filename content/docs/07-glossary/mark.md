---
publish: false
id: glossary.mark
title: Mark
created: 2026-12-22
updated: 2026-12-24
kind: glossary
version: 0.3.1
tags:
   - glossary
   - synergy
---

A piece of formatting on a stretch of text in a Tiptap document. Synergy reads two, and each names a [[relationship|link]] in its attribute `relationshipId`. The **`relationship` mark** (`TIPTAP_MARK_TYPE_FOR_RELATIONSHIP`) makes a word an alias [[mention]] of that link. The **`anchor` mark** (`TIPTAP_MARK_TYPE_FOR_ANCHOR`) sits in the target's text and marks the words that the link points at ([[anchor]]). A mark sits on each text node it covers, so it has no start or end tag, and one word can carry it together with `bold`. Every save reports both kinds of mark in the body (`extractRefs`).

Not the staleness mark (`anchor_removed`, `changed` or `edited`, `RELATIONSHIP_MARKS`), which says how the target of a link moved. Not Tiptap's own `link` mark, which holds a URL. An `anchor` mark protects its text; a `relationship` mark in a target is for display only.
