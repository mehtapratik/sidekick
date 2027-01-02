---
publish: true
id: harness.lesson-and-phase-completion
title: Running Lessons
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.5.0
tags:
   - guidance
   - agent-guidance
   - plan
---

## Before the lesson

Find the current phase in the [[04-phases/living-plan|Living implementation plan]]. Read its `00-plan.md`, the relevant product requirements and the lesson’s `00-brief.md`, including the previous handover. Identify the expected result and checks. Use the [[08-engineering/overview|engineering overview]] to select standards, including the feature’s own rules.

## During the lesson

Follow `kitarp` and the phase’s teaching instructions. In a paired session, agree on who implements each piece. Explain one concept, work through the change and verify it before continuing. For unattended work, follow the agreed scope and record unresolved decisions for review.

In a paired lesson:

- Start with a short briefing before any decision or code: what we build, the problem it solves, the scope, the rules it inherits and the steps.
- Use one session if the lesson fits. Split a larger lesson into segments in its brief, and run each segment in a new session that starts from the brief and the earlier handovers.
- When a function changes, give its complete new body, not a list of edits. Leave out the imports. The walkthrough still shows the final code in full.

Run the brief’s checks and the relevant [[08-engineering/workflows/running-tests|tests]]. Follow the [[08-engineering/agent-guide#Verification and delivery|delivery rules]]. Update affected contracts with the code. If work pauses, record the last verified result and next step in the lesson notes.

Keep each phase in its numbered folder under `content/docs/04-phases/`, for example `03-synergy/`. Number prefixes control the site’s folder order and drop out of URLs. Check the phase plan for additional requirements.

## At the end of a lesson

1. Open the lesson’s `00-brief.md` in `00-lessons/lesson-N-slug/` (`lessons/` in Phase 2). Verify the result against the brief.
2. Write `01-walkthrough.md` using the checklist below. Follow the [[04-phases/03-synergy/00-lessons/lesson-3-entity-index/01-walkthrough|Synergy Lesson 3 walkthrough]] as a model.
3. Record what you learned in `02-notes.md` with `publish: false`.
4. Mark the lesson complete in the phase’s `00-plan.md`. Leave the phase open until its objectives are met.
5. Update any current documentation the lesson made inaccurate, including the README. If a later change affects a completed walkthrough, add a dated post note. Keep the original steps intact. Do not rewrite a retired document, such as an old ticket: it records how a decision was made. Put the new decision in the current page.
6. Add a “Handover from lesson N” section to the next lesson’s brief when there is a next lesson.

## At the end of a phase

1. Verify all objectives in `00-plan.md` and review the [[04-phases/living-plan#Architectural invariants to review after every phase|architectural invariants]].
2. Write the phase walkthrough in `02-walkthrough.md`. Record lessons learned in `03-notes.md` with `publish: false`.
3. Record outstanding work and deferred decisions. Mark the phase complete in its plan and update the [[04-phases/living-plan|Living implementation plan]].

## Check every walkthrough

Use the reproducibility checklist in `.agents/skills/zinser/references/technical-writing.md` under “Write a reproducible walkthrough”. Check each step against the merged Sidekick code. A reader must be able to repeat the lesson from the page alone.

Link each walkthrough in [[09-guides/02-building-sidekick|Building Sidekick]]. Check that the label matches the walkthrough and its prerequisites appear first.
