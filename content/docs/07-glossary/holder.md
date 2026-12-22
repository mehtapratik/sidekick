---
publish: false
id: glossary.holder
title: Holder
created: 2026-12-22
updated: 2026-12-22
kind: glossary
version: 0.1.0
tags:
   - glossary
   - synergy
---

One of the two reasons a [[relationship]] stays live, each its own column on the row. **`attached`**: the source holds the link outside its content, in a field, the links panel or the API ([[attached]]). **`mentioned`**: the source's content has a [[mark]] for it, as the last save reported ([[mention]]). A relationship with neither is **unheld** and becomes a tombstone (`isRelationshipUnheld`; `relationships_live_check` refuses a live row that is unheld). Both flags describe the source: a mark in the target's text never sets either.
