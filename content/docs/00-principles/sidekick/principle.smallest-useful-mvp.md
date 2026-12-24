---
id: principle.smallest-useful-mvp
title: Smallest Useful MVP
created: 2026-12-24
updated: 2026-12-24
kind: guidance
version: 1.0.0
tags:
   - principle
   - product
   - planning
publish: true
---

**D321** `principle` #product #planning: A requirement enters the MVP only when its single user will use it in the first month, or when adding it later costs a data migration or a rewrite. Everything else goes to the backlog. derived-from [[D2]]

[[principle.cost-to-add-later|Cost to Add Later]] protects the foundations. This principle protects the time. The two work as one test, asked of every requirement before it is planned:

1. **Will the user use it in the first month?** Name the moment. "I delete a note by mistake" is a moment. "A user may want" is not.
2. **What happens without it?** If the answer is "one more click" or "link it again", it waits.
3. **What does it cost to add later?** If the answer is a new route, a new column or a new screen, it waits. If existing data must change, it may enter now.

A coach or an agent that plans work says so directly when a requirement fails this test, before it writes the plan. Pratik asked for this (2026-12-24).

## Where it comes from

**D322** `learning` #synergy #planning: Synergy's MVP was too elaborate for one user, because each edge case was solved completely instead of first asking whether one user would meet it (Pratik, 2026-12-24, scope review before Synergy lesson 11). derived-from [[D321]]

What Pratik would leave out or make simpler, if Synergy started today:

| Item | The simpler MVP | What happened |
| --- | --- | --- |
| Restore of an entity with its status, links and metadata | At most, get the content back | Planned in detail, then cut before it was built ([[D323]]) |
| A status on relationship types | All types are active | Built; stays unused |
| List links and their members | Single links only | Built; no screens in the MVP |
| Cut, copy and paste of text with links | Pasted text loses its links | Cut before it was built |
| Entitlements per module, with locked links | All modules or none | Built; the API keeps them, the interface offers all or none ([[D324]]) |

The cost shows in one example. Restore began as "undo a delete". It then needed rules for a deleted target, a locked target, a removed anchor, a new cycle, a taken list position and a second confirmation: seven reasons why a link can't come back, for an action that one user takes a few times a year.
