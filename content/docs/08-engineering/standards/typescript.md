---
publish: true
id: notes.coding-standards
title: TypeScript
created: 2026-10-20
updated: 2027-01-01
kind: guidance
version: 1.11.0
tags:
   - guidance
   - typescript
   - validation
---

Write declarative code for current requirements. Give exported members explicit types. Let TypeScript infer internal types. Prefer `undefined` for an absent value unless the contract specifies `null`.

- Name an inferred type as an interface (`export interface EntityIndexRow extends InferSelectModel<typeof entityIndex> {}`), so editors show its name instead of every field. Lint allows an empty interface that extends exactly one type. A union cannot be an interface, so it stays a `type`.
- Take the whole type as a parameter (`RelationshipRow`), not a cut of it (`Pick<RelationshipRow, 'fromId' | 'toId'>`). A cut adds one more type to read, and it helps no caller that has the whole row. Use `Pick` only when the whole value does not exist at that point, such as a partial `select` or the columns of a row that is not inserted yet.

## Name the condition

Write code that reads like an English sentence. Before adding a comment to explain a condition, try naming the decision.

```ts
const canSendShipmentEmail = !inFlight && !error && !invalid;
if (canSendShipmentEmail) sendShipmentEmail();
```

When several rules interact, give the decision a function name. For example, an order qualifies for rush delivery if the customer paid for it or qualifies for free expedited delivery.

```ts
function isRushOrder(cart: Cart, user: User) {
   const minimum = MIN_AMOUNT_FOR_EXPEDITED_ORDER[user.homeCountry];
   const qualifiesForFreeRush =
      user.isActive && user.isPrimeMember && minimum !== undefined &&
      Number.isFinite(cart.amount) && cart.amount > minimum;

   return cart.isPaidToExpedite || qualifiesForFreeRush;
}
```

## Make invalid states hard to represent

For a time range, derive the end from a start and a validated duration. A plain `number` permits negative values. Validate the input before using it.

```ts
const timeRangeSchema = z.object({
   start: z.date(),
   durationMs: z.number().nonnegative(),
});
```

**D25** `rule` #validation: Validate every external input at the boundary (request bodies, query parameters, external API responses, database rows) with Zod; TypeScript types are erased at runtime. [[03-system-design/non-functional/runtime-validations|Why?]] derived-from [[D49]]

## Decide, then act

**D276** `rule` #typescript #architecture: A write that has rules to apply is split in two. A pure function decides (given the current row and the requested change it returns the next row, the events and the verdicts) and a thin shell reads, checks, writes and records. `createRelationshipUpdatePlan` and `createRelationshipUpdateEvents` in Synergy are the model. Write the rules as data (`filter` and `map` over a list of `{ when, event }` entries) and use native array methods; no `let`, no `push`, no Ramda and no home-made combinators. A generic helper is extracted only when a third real case needs it (rule of three): `createOrReplay` and `createPage` each waited for their second or third caller. A `require*` function only checks and throws; what the caller needs afterwards comes from a `read*` function. A guard clause is the one `if` we keep. A decision rule stays visible in the shell, not hidden in a helper. Related: [[D273]].

## Comments

- Give every exported member a short JSDoc comment (`/** … */`) that says what it does, so an editor shows it on hover. One line is usually enough; add a second only for a caveat a caller must know. No `@param`, `@returns` or examples for now. When a plain `//` comment already sits above an export, turn it into the JSDoc instead of adding a second one. A re-export (`export { x } from './x'`) carries the source's comment, so it needs none. Config files a tool loads by default export (`*.config.ts`) are exempt.
- Write a comment only where it helps a reader, and make it say why. No comment that repeats the code or points at a constant or file somewhere else.
