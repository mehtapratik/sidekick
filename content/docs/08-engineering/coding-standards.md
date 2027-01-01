---
publish: false
id: notes.coding-standards
title: Coding Standards
created: 2026-10-20
updated: 2027-01-01
kind: notes
version: 1.9.0
tags:
   - guidance
   - typescript
---

Use the conventions below alongside the implementation checklist at the end of this note. When reading Markdown directly, open [[08-engineering/best-practices|Best Practices]] for the checklist.

## Coding conventions

1. Prefer `undefined` over `null` for typing since not assigning value in JavaScript already defaults to `undefined`, leading to a convention that aligns with JavaScript’s default behavior.
2. Write declarative code
3. Code for today’s needs not for tomorrow’s anticipation.
4. Rely on explicitly typing for exported members only. Internal functions, variables, etc can rely on implicit typing based on what it does and stores.
5. Which source to trust vs which source to filter and validate thoroughly?
6. Name variables and exports by their full qualifier, so the name says what a thing is wherever it's read: `MOCK_SESSION_CALLER` (even inside `mocks.ts`), `createMockHttpRequest`, `mockHandler`, `consoleErrorSpy`, `testAdminDb`.
7. Variables and functions use camelCase, as CSS class names do. SCREAMING_SNAKE_CASE is only for configuration constants read from the environment or fixed at module level, such as `DATABASE_URL` or `MOCK_SESSION_CALLER` (Pratik, 2026-11-11).
8. Name a type by its layer (Pratik, 2026-11-14). A database row is `<Table>Row` (`EntityIndexRow`, a Drizzle `InferSelectModel`); the contract that crosses a package or API boundary keeps the plain noun (`Entity`, inferred from its zod schema in `/contracts`); a component's props are `<Component>Props`. A small mapper turns a row into its contract, so a column rename never reaches the UI. A composite of rows ends in `Rows` (`RelationshipDetailRows`) ([[08-engineering/architecture-invariants|D284]]).
9. Name an inferred type as an interface (`export interface EntityIndexRow extends InferSelectModel<typeof entityIndex> {}`), so editors show its name instead of every field (Pratik, 2026-11-14). Lint allows an empty interface that extends exactly one type. A union cannot be an interface, so it stays a `type`.
10. Give every exported member a short JSDoc comment (`/** … */`) that says what it does, so an editor shows it on hover (Pratik, 2026-11-14). One line is usually enough; add a second only for a caveat a caller must know. No `@param`, `@returns` or examples for now. When a plain `//` comment already sits above an export, turn it into the JSDoc instead of adding a second one. A re-export (`export { x } from './x'`) carries the source's comment, so it needs none. Config files a tool loads by default export (`*.config.ts`) are exempt.
11. Name every function as a verb phrase (Pratik, 2026-12-02): `create*` builds, `to*` converts. The rule and its exceptions are in [[08-engineering/architecture-invariants|Function names]] (D273).
12. Write a comment only where it helps a reader, and make it say why (Pratik, 2026-12-08). No comment that repeats the code or points at a constant or file somewhere else.
13. A test earns its place by failing for a mistake no other test catches (Pratik, 2026-12-09). Check it: plant the mistake (remove `ON CONFLICT`, drop a `?? null`, force a comparison to `true`) and watch which tests fail. A test that no mutation needs is a candidate to delete.
14. When the rows of one table have different shapes, make the type a union on the column that names the shape, not one type with optional fields (Pratik, 2026-12-30). The rule and its model are in [[08-engineering/architecture-invariants|Rows with different shapes]] (D331).
15. Take the whole type as a parameter (`RelationshipRow`), not a cut of it (`Pick<RelationshipRow, 'fromId' | 'toId'>`) (Pratik, 2026-12-30). A cut adds one more type to read, and it helps no caller that has the whole row. Use `Pick` only when the whole value does not exist at that point, such as a partial `select` or the columns of a row that is not inserted yet.
16. An acronym in a name counts as one word: `RlsTx`, `ApiCaller`, `parseJsonBody` (Pratik, 2026-12-30). `withRLS` is older than this rule and keeps its name.

## Implementation checklist

![[08-engineering/best-practices]]
