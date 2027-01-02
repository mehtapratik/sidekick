# Technical documentation

Use ASD-STE100 Simplified Technical English for technical prose. Give each term one meaning. Use the same term for the same thing throughout. Write instructions in the imperative. Put the condition before the action. Give one action per step. Keep commands, identifiers and error messages exact.

## Titles and headings

In Sidekick’s `content/` vaults, write the frontmatter title in Title Case. The site renders it as the H1. Start body headings at H2 and use sentence case for all subheadings. Preserve proper names, acronyms, code identifiers and literal UI labels. Keep the note ID and path stable when improving a title. Give links descriptive labels close to the destination title.

## Decide what belongs

Give each fact one authoritative home. Keep essential instructions where readers need them. Link to details only after checking the destination. Flag gaps and contradictions. Preserve unique guidance and existing rules unless the brief authorizes a change. Check discrepancies against the implementation and flag unresolved conflicts separately.

- **README.** Explain the problem and the product in familiar words. Separate what works today from what is planned. Point readers to common tasks.
- **Agent instructions.** Keep rules that affect everyday decisions, the conditions that trigger them, exceptions and checks. Point to focused references by task. Keep learning history and walkthroughs separate. Before shortening a rule, ask whether an agent could now take a previously forbidden action or miss a required one.
- **Orientation.** Explain the layout, vocabulary and where to find answers. Keep installation and step-by-step lessons in their own guides.
- **Setup and walkthroughs.** Put prerequisites before commands. Say where to run each command, what it changes and how to verify success. Link to official instructions for changing third-party interfaces. Keep project-specific settings and safety warnings close to the action.
- **Design and decisions.** Preserve the problem, decision, constraints and trade-offs needed to understand it. Separate current rules from their history.

## Write a reproducible walkthrough

The reader must be able to repeat the lesson from the page alone. For each step, include the exact path of each file you change. Copy the final code from the lesson’s merge commit. Show the whole file or the exact edit for a small change. Explain the code below it.

Include every command in order. Give the working directory for each command or group of commands. End each step with the verification procedure and the expected result. Never replace code or commands with a prose summary. If the merged source is unavailable, flag the gap instead of reconstructing the code from memory.

## Edit for precision

Use short sentences, familiar verbs and concrete nouns. Name the actor when responsibility matters. Introduce a concept before its project name. Replace vague promises with a specific capability or intention. Use tables for lookups and numbered steps for ordered tasks.

Keep exact identifiers, paths, flags, defaults, scope and exceptions. Preserve the difference between must, may and should. Remove repetition before cutting substance. If a shorter version admits a second interpretation, put the missing detail back.

## Examples

- “Start both apps” → “Start the web app and documentation site.”
- “Enable features” → “Preview the feature grants. Add `--apply` to grant them.”
- “Check permissions for relationship changes” → “Creating or editing a relationship requires access to both ends. Removing it does not.”

## Before handing over

Check capabilities against the current release scope. Verify setup steps against the code and security settings. Preserve symlinks, frontmatter, stable IDs and anchors.

Read each linked page’s title and purpose. Check that the label matches, the audience can access it and the steps follow prerequisite order. A working link can still point to the wrong lesson.

Check rendered links and run relevant checks for file edits. Report only material changes, unresolved questions and anything you could not verify.
