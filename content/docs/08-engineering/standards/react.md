---
publish: true
id: harness.standards.react
title: React and Interface Copy
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.1.0
tags:
   - guidance
   - react
   - css
   - copy
---

**D15** `rule` #react: Server Components are preferred for data-fetching.

**D16** `rule` #react: Client Components should only exist where interactivity is required.

**D28** `rule` #css: Style with CSS modules only. No Mantine style props, no Tailwind, no utility classes. Existing Mantine components may use behavioural props. Add no new Mantine components. Lesson M1 removes Mantine. [[03-system-design/non-functional/css/css—modules|Why?]] derived-from [[D47]]

**D23** `rule` #copy: Do not hardcode user-visible strings. Until lesson I1, define and use them from `@sidekick/copy` (`packages/foundation/copy`); from I1, from the owning package's catalog. derived-from [[D36]] derived-from [[D243]]

**D339** `rule` #product #ui: Show a notification only for an error, or for something the user cannot see in the UI. Never show one for the normal flow. derived-from [[D1]]

For example, tell the user when the target of a link was deleted on another page. Say nothing when the user deletes a paragraph that holds a link, because the user sees the result.

Keep Drizzle on the server. Apply the copy rule to all user-visible text, including text outside React. Structural HTML, CSS classes, internal identifiers and server-only logs are exempt.

See [[03-system-design/non-functional/css/native-ui|Native UI]] and [[03-system-design/non-functional/content/internationalization|Internationalization]].
