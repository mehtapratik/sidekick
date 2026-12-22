---
publish: false
id: glossary.anchor
title: Anchor
created: 2026-10-30
updated: 2026-12-22
kind: glossary
version: 0.3.0
tags:
   - glossary
   - synergy
---

The words of a target that a [[relationship|link]] points at, marked by the `anchor` [[mark]] in the target's own content (`TIPTAP_MARK_TYPE_FOR_ANCHOR`). Only a target has an anchor; the words in a source that carry a link are a [[mention]]. The author sets it on the target's own page.

The mark holds only the link's id. The link keeps a copy of the words (`anchoredText`), updated when they change. An anchor that a reference points at is protected: a save that removes it is refused (`anchor_referenced`) unless it is a new version, and the link then shows `anchor_removed`.

"Passage" is not a term here: it is a plain English word for any stretch of text, in a source or a target.
