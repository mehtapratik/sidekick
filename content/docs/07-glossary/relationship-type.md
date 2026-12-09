---
publish: false
id: glossary.relationship-type
title: Relationship type
created: 2026-12-09
updated: 2026-12-09
kind: glossary
version: 0.1.0
tags:
   - glossary
   - synergy
---

The vocabulary row that gives a [[relationship]] its type: a `source_key` (how the source reads it, the identity), a `target_key` (how the target reads it), a kind (reference or association), a status (active or deprecated) and a system flag. Stored in the global table `relationship_types`, seeded by a migration, read-only for the app. Words for the keys come from catalogs, not from the table.
