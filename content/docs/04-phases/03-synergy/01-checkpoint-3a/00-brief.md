---
publish: true
id: plan.phase-3.checkpoint-3a
title: "Synergy Checkpoint 3a: Prove the Store, Plan 3b"
created: 2026-11-01
updated: 2027-01-01
kind: plan
version: 1.4.1
tags:
   - plan
   - phase-3
   - checkpoint
   - guidance
status: planned
---

> **Checkpoint after lesson 14.** Before this: [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief|lesson 14]]. Next: the [[04-phases/03-synergy/00-plan#Native UI lesson|native UI lesson M1]], then the [[04-phases/03-synergy/00-plan#i18n lessons|i18n lessons I1 and I2]], then the [[04-phases/03-synergy/00-plan#Site lessons (the redesign)|site lessons]], then the first 3b lesson, planned here. The coach follows the plan's [[04-phases/03-synergy/00-plan#How we build|how we build]].

**What gets built:** no code. 3a is proven on `main`, and 3b is planned from what 3a actually built (Pratik, 2026-11-01: what 3b needs depends on how 3a gets built and the decisions made on the way).

**Learning payoff:** reading fourteen lessons as one system (the save path from a provider route to an outbox row); planning from what was built rather than from the design; deciding what to carry forward versus fix now.

## Handover from lesson 13

Lesson 13 ([[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief#As built|brief, "As built"]], [sidekick#112](https://github.com/mehtapratik/sidekick/pull/112)) was agent-driven. The races for the lock-first rule and the stale-write check are green, the lock was seen to matter, and the cycle check needs no closure table for the MVP (numbers in [[03-system-design/functional-design/04-synergy/synergy-store-choices|Synergy store choices]]). Open: the walk that visits each entity once, and a tags race if Pratik asks.

## Handover from lesson 14

Pratik reviewed everything built so far, and decided 27 ideas one by one. [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief|Lesson 14]] has the list, the results and the rules that came out of it ([[D331]] to [[D338]]). Synergy has one folder for each noun and one file for each operation, each endpoint is a definition, and a feature makes four calls: `createEntity`, `saveEntity`, `deleteEntity` and `getEntity`. Two things are due before the first real note: Taxila stores the text of each version, and a backup exists (B42). Open: Pratik's final look at Synergy, and the pull request that can come from it.

**Coach reads first:** [[04-phases/03-synergy/00-plan|the Phase 3 plan]] (exit criteria, decisions, the 3b candidate list), the walkthroughs of lessons 0 to 14 in each lesson's folder under `04-phases/03-synergy/00-lessons/`, the Synergy overview at its current version, and every change it went through in 3a.

## Steps

One document or decision at a time: the coach drafts or recommends, Pratik edits and agrees, then the next.

1. **Re-prove 3a on `main`.** Fill the plan's exit-criteria table with the test that proves each 3a row (file and test name), and run the integration suites with Turbo `--force`. Anything that doesn't hold becomes a fix before 3b.
2. **Reconcile the design.** List where 3a departed from the overview and the decisions, and check each departure is recorded (overview version, decision notes, post notes).
3. **Settle the deferred questions**, one at a time, each with a recommendation:
   - **Editor order.** Passages need Tiptap, planned for Phase 5, while Taxila's passages are in Phase 4. Move the shared editor ahead of Taxila's passages, or move the passages to Phase 5? The editor lesson also owns the 409 auto-merge and the "Page updated" banner, and three rules that keep dead links out of the text ([[D326]], [[03-system-design/functional-design/04-synergy/anchors-in-content|Anchors in content]]): a target's text offers an anchor only, an anchor with no live link shows as plain text, and an undo after an autosave makes the link again with a new id. The same lesson builds the rule that an editor never saves a note that it could not read ([[D338]]).
   - **Retiring the sandbox providers.** Name the lessons that delete `packages/features/_sandbox/notes` and `/tasks` (for example when Taxila's notes and War Room's second real type land), and where their renderers live on as Synergy test fixtures.
   - **Backlog items that come due** ([[backlogged-unplanned]]). B15 (one error style) is done (2026-12-31, the Synergy review). Give B18 (a typed client) one with the 3b playground. B30, B32 and B34 come with the 3b screens that need them.
   - **What a delete dialog says.** While erasure (B1) is open, a deleted row and its content stay in the database, so no dialog may say "permanently" ([[D311]]). Give this rule to the first 3b or editor lesson that has a delete button.
4. **Plan 3b.** First ask of each candidate the three questions in [[00-principles/sidekick/principle.smallest-useful-mvp|Smallest Useful MVP]], and drop what fails. 3b ships the inline and minimal display types only ([[D326]]). Then turn the plan's 3b candidate list into Lessons-table rows and one brief per lesson in this folder, in the same format as 3a's briefs, ending with a Phase 3 close-out lesson like [[04-phases/02-gatekeeper/lessons/lesson-8-close-out/00-brief|Phase 2's lesson 8]].
5. **Brief lesson M1** from the plan's native UI table, [[03-system-design/non-functional/css/native-ui|Native UI]] and [[03-system-design/non-functional/css/design-tokens|Design tokens]], since it runs next ([[D255]]); I1, I2 and the site lessons are briefed as each one starts.
6. **Update "Current state" in the [[04-phases/03-synergy/00-plan#Current state|Phase 3 plan]]** with M1 and 3b's first lesson, so a new thread can begin without asking.

**Done when:** one docs PR carries the filled exit-criteria table, the answers to the deferred questions, the 3b Lessons table and briefs, and Pratik has approved it. `pnpm turbo run build --filter=@sidekick/www` passes.
