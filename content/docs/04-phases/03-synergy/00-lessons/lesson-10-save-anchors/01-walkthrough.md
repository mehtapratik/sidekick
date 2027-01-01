---
publish: true
id: build.phase-3.lesson-10
title: "Synergy Lesson 10 Walkthrough: Save Call, Anchors"
created: 2026-12-23
updated: 2027-01-01
kind: guidance
version: 1.0.2
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - api
   - postgresql
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/00-brief]]"
---

# Synergy Lesson 10 Walkthrough — Save Call, Anchors

This guide reproduces [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/00-brief|lesson 10]] of [[04-phases/03-synergy/00-plan|Phase 3]] step by step. Until now a link pointed at a whole entity. This lesson lets a link point at **words** of its target. The author of note B selects words on B's own page and picks a source A. B's save carries an `anchor` mark on those words and declares the link. Every later save of B reports the anchors its text still has, so Synergy can refuse a save that drops words a reference relies on.

You build: the `anchor` mark and its reader; two columns on `relationships`; links that B's save declares; the rule that protects the words (a pure `decideEntityAnchorChanges` and the write that applies it); tombstones for associations whose words go; the `anchor_removed` mark on reads; and the scenario tests.

It implements [[03-system-design/functional-design/04-synergy/anchors-in-content|Anchors in content]] ([[D299]] to [[D305]]) and the overview's Write path, "Save content" steps 2 to 4 ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]).

It shipped as [sidekick#101](https://github.com/mehtapratik/sidekick/pull/101), one squash-merged PR from the branch `feat/synergy/save-anchors`, built in one session of nine commits. What was learned along the way is in [[04-phases/03-synergy/00-lessons/lesson-10-save-anchors/02-notes|the notes]].

Run every command from the Sidekick repo root (`~/Projects/sidekick`) unless a step says otherwise.

> **Post note (2026-12-30):** Synergy now has one folder for each noun and one file for each operation ([[D332]]). This page keeps the code and the paths of the lesson, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|one page]] says where each file is now. Follow the lessons in order, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|lesson 14]] brings your code to the code of today.

## How to read this page

- **Each file appears once, in its final form, at the step that first needs it.** A file that several steps extend (`repository/entity-refs.ts`, `repository/relationships.ts`) is shown one declaration at a time. Type the final form of a declaration when you first meet it, unless the step says a later step changes it.
- **Imports.** In a file that already exists, add the imports your editor offers and remove the ones the linter calls unused; Prettier sorts them. A new file is shown with its imports.
- **Paths.** `SYN` below means `packages/platform/synergy`. Every path in a step is written in full.
- **Names.** The code is shown with its final names. The build used earlier names (`passage`, `quote`, `newRelationships`, `createRelationshipsFromContent`) and renamed them in the commits of steps 2 and 7. You type the final names at once.
- **Who typed what.** Pratik typed the production code of steps 1 to 6 and the rename of step 7 was done by the coach at Pratik's ask. The coach wrote the tests that the steps mark "written by the coach", and the integration tests of every step. Pratik wrote `decideEntityAnchorChanges` and chose its local names.

## Where the build differs from the brief

The brief's Decisions were agreed on 2026-12-22. The session then changed these things:

- **Names ([[D305]]).** "Anchor" is the word for the target's side, and "passage" stays a plain English word. `quote` became `anchoredText`, and `passage_referenced` became `anchor_referenced`. The columns are `anchored_text` and `anchor_removed_in_version`, the mark is `anchor_removed`, and the events are `relationship.anchor_removed` and `relationship.anchor_restored`. The brief's text was changed to match.
- **`EntityRefs` names both sets.** `{ mentions: [{ relationshipId }], anchors: [{ relationshipId, anchoredText }] }`, not `relationshipIds` beside `anchors` (Pratik's proposal).
- **The stored text follows the anchor ([[D304]]).** A save updates `anchored_text` when the words under an anchor changed, so the author of B can move an anchor to other words of B in a normal save.
- **A line break inside a paragraph is a line break in the anchored text.** Without it "ships in" and "May" become "ships inMay".
- **`ApiErrorDetails` can carry a list.** `anchor_referenced` names each broken link.
- **`superseded-by` has one definition.** `typeExceptSupersededBySchema` replaces two copies of the refinement (three would have been the third).
- **The step 3 split.** Unit 3 of the brief ran as three steps (3a, 3b, 3c), so that each one compiles and passes alone.
- **`updateAnchoredRelationships` has its own payload,** with the batch id, because every function takes `(tx, payload)`. It is not on `SaveEntityRefsPayload`, which the provider fills.
- **A name sweep** closes the lesson: mention and anchor names pair ([[D305]] and Pratik, 2026-12-23).
- **`removeUnheldRelationships` takes the batch id** instead of making one, so one save that drops a mention and an anchor uses one batch ([[D297]]).

## Before you start

The branch comes from `main` after the plan PR ([sidekick#100](https://github.com/mehtapratik/sidekick/pull/100)) merged. The dev database is migrated through Synergy `0020`.

```bash
git switch main && git pull
git switch -c feat/synergy/save-anchors
pnpm install
pnpm test:integration --output-logs=errors-only
```

Expected: green. To see the counts:

```bash
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

At this point: **core 43, synergy 195, sandbox-notes 36, sandbox-tasks 11**. The Synergy unit tests (`pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`) count **146**.

Every step's Verify ends with the closing check:

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm prettier:check
```

Expected: every task passes and Prettier is clean.

Five rules from the brief decide what the code does:

1. **A passage is chosen on its own page** ([[D299]]). On A's page a mention points at all of B. On B's page an anchor points back at all of A: the link is A to B, and B's selected words are its target. `POST /relationships` can't name words.
2. **An anchor works like a mention** ([[D300]]). The `anchor` mark holds only the link's id, so the id is the only identifier: no block ids, no `anchor_id`, no `entity_anchors` table.
3. **B's save declares the link** ([[D301]]), in one transaction with the anchor, under B's `content_seq`. If B moved on, the answer is 409 `stale_content` and neither the text nor the link is written.
4. **The protection rule** ([[D302]]): a live reference whose anchor is gone refuses a revision with 409 `anchor_referenced`, or is marked removed by a new version. An association whose anchor is gone becomes a tombstone.
5. **No entity links to itself** ([[D303]]).

---

# Step 1 — The anchor mark and the contracts

**Goal:** a pure, unit-tested reader of `anchor` marks, and the zod shapes and error codes the save path needs. No database change. The commit is `feat(synergy): read anchors from content, and the contracts for passage links` (its names are replaced in step 2).

## Step 1.1 — The concept, shown

> **What and why:** an anchor is a mark in the target's text. Look at one before you write code that reads it.

Link R goes from A to B. In A's body, R is a `relationship` mark and points at all of B. In B's body, R is an `anchor` mark and points at those words. Both marks hold only R's id. This paragraph of B has one anchored phrase:

```json
{
   "type": "doc",
   "content": [
      {
         "type": "paragraph",
         "content": [
            { "type": "text", "text": "The launch " },
            {
               "type": "text",
               "text": "ships in May",
               "marks": [
                  {
                     "type": "anchor",
                     "attrs": { "relationshipId": "4f6d3c1e-0b9a-4d52-8c7e-2a1f9b6e5d10" }
                  }
               ]
            }
         ]
      }
   ]
}
```

**How:** a mark sits on each text node it covers, so bold text in the middle of the phrase splits it into several text nodes that all carry the same `anchor` mark. `extractRefs` puts the pieces together. It is not the `relationship` mark: a target may carry that one for display only ([[D291]]), and display must not protect words.

## Step 1.2 — `extractRefs` reads anchors

> **What and why:** each save can now tell Synergy which anchors the text still has, and the words under each. Every later step reads this list.

File: `SYN/src/contracts/entity-refs.ts`

```ts
import { z } from 'zod';

/**
 * The Tiptap mark that links a stretch of text to a relationship. Not `link`:
 * Tiptap's own `link` mark is for URLs (D277: one noun in code).
 */
export const TIPTAP_MARK_TYPE_FOR_RELATIONSHIP = 'relationship';

/**
 * The Tiptap mark on the target's words that a relationship points at (D300). Not the
 * `relationship` mark: a target may carry that one for display only, and
 * display must not protect the words.
 */
export const TIPTAP_MARK_TYPE_FOR_ANCHOR = 'anchor';

/** The longest anchored text that a relationship keeps, in characters */
export const ANCHORED_TEXT_MAX_LENGTH = 500;

/**
 * What an entity's content refers to, as a save reports it to Synergy: every
 * relationship it mentions, and every anchor with the text under it.
 */
export const entityRefsSchema = z.object({
   mentions: z.array(z.object({ relationshipId: z.uuid() })),
   anchors: z.array(
      z.object({ relationshipId: z.uuid(), anchoredText: z.string() }),
   ),
});

/** What an entity's content refers to */
export interface EntityRefs extends z.infer<typeof entityRefsSchema> {}

/** An anchor in an entity's content, and the text under it */
export type EntityAnchor = EntityRefs['anchors'][number];

// Any JSON value read as a Tiptap node. A missing or malformed `marks` or
// `content` reads as empty, so a strange document gives fewer ids, never an
// error.
const tiptapNodeSchema = z.object({
   marks: z.array(z.unknown()).catch([]),
   content: z.array(z.unknown()).catch([]),
});

// A piece of an anchored text. A line break inside a paragraph is a node of
// its own, so it reads as the text it stands for.
const tiptapAnchorableNodeSchema = z.union([
   z.object({
      type: z.literal('text'),
      text: z.string(),
      marks: z.array(z.unknown()).catch([]),
   }),
   z
      .object({
         type: z.literal('hardBreak'),
         marks: z.array(z.unknown()).catch([]),
      })
      .transform(({ marks }) => ({ text: '\n', marks })),
]);

const tiptapMarkSchema = z.object({
   type: z.string(),
   attrs: z.object({ relationshipId: z.string() }),
});

// The relationship ids that the marks of one type name
function readRelationshipIds(
   marks: ReadonlyArray<unknown>,
   markType: string,
): string[] {
   return marks.flatMap((mark) => {
      const parsed = tiptapMarkSchema.safeParse(mark);
      return parsed.success && parsed.data.type === markType
         ? [parsed.data.attrs.relationshipId]
         : [];
   });
}

// The relationship ids a node and its descendants mention, in document order,
// with repeats
function collectMentionedIds(value: unknown): string[] {
   const node = tiptapNodeSchema.safeParse(value);
   if (!node.success) return [];

   return [
      ...readRelationshipIds(
         node.data.marks,
         TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
      ),
      ...node.data.content.flatMap(collectMentionedIds),
   ];
}

// Joins the anchored texts of each relationship into one, in the order given
function mergeAnchors(
   anchors: ReadonlyArray<EntityAnchor>,
   separator: string,
): EntityAnchor[] {
   const texts = new Map<string, string>();
   for (const { relationshipId, anchoredText } of anchors) {
      const previous = texts.get(relationshipId);
      texts.set(
         relationshipId,
         previous === undefined
            ? anchoredText
            : previous + separator + anchoredText,
      );
   }
   return [...texts].map(([relationshipId, anchoredText]) => ({
      relationshipId,
      anchoredText,
   }));
}

// The anchors directly inside one node: bold text splits an anchor into
// several text nodes, and here they become one text again
function readOwnAnchors(content: ReadonlyArray<unknown>): EntityAnchor[] {
   const pieces = content.flatMap((child) => {
      const node = tiptapAnchorableNodeSchema.safeParse(child);
      if (!node.success) return [];

      return readRelationshipIds(
         node.data.marks,
         TIPTAP_MARK_TYPE_FOR_ANCHOR,
      ).map((relationshipId) => ({
         relationshipId,
         anchoredText: node.data.text,
      }));
   });
   return mergeAnchors(pieces, '');
}

// The anchors in a node and its descendants, in document order: one for each
// block that an anchor covers
function collectAnchors(value: unknown): EntityAnchor[] {
   const node = tiptapNodeSchema.safeParse(value);
   if (!node.success) return [];

   return [
      ...readOwnAnchors(node.data.content),
      ...node.data.content.flatMap(collectAnchors),
   ];
}

// Cuts by code point, so that an emoji at the limit is never split in half
function cutAnchoredText(anchoredText: string): string {
   return Array.from(anchoredText).slice(0, ANCHORED_TEXT_MAX_LENGTH).join('');
}

/**
 * Reads the refs out of an entity's content: one mention for each relationship
 * that its text mentions, and one anchor for each relationship that points at
 * words of this content, with the text under it (a line break between blocks). Both are
 * in the order they first appear. Walks any JSON and never throws; it does not
 * check the ids, so the caller parses the result with `entityRefsSchema`.
 */
export function extractRefs(content: unknown): EntityRefs {
   return {
      mentions: [...new Set(collectMentionedIds(content))].map(
         (relationshipId) => ({ relationshipId }),
      ),
      anchors: mergeAnchors(collectAnchors(content), '\n').map((anchor) => ({
         ...anchor,
         anchoredText: cutAnchoredText(anchor.anchoredText),
      })),
   };
}
```

**How:** in one paragraph the pieces of a link join with nothing between them. Across paragraphs they join with a line break. The text is cut at `ANCHORED_TEXT_MAX_LENGTH` (500) by code point, so an emoji at the limit is never split. `mentions` lists each mentioned relationship once, in document order.

File: `SYN/src/contracts/index.ts`. In the export block from `./entity-refs`:

```ts
export {
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
   TIPTAP_MARK_TYPE_FOR_ANCHOR,
   ANCHORED_TEXT_MAX_LENGTH,
   entityRefsSchema,
   type EntityRefs,
   type EntityAnchor,
   extractRefs,
} from './entity-refs';
```

## Step 1.3 — Unit tests for `extractRefs`

Written by the coach. File: `SYN/src/contracts/entity-refs.test.ts`

```ts
import { describe, expect, it } from 'vitest';

import {
   ANCHORED_TEXT_MAX_LENGTH,
   entityRefsSchema,
   extractRefs,
   TIPTAP_MARK_TYPE_FOR_ANCHOR,
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
} from './entity-refs';

const first = '0198a1f0-0000-7000-8000-000000000001';
const second = '0198a1f0-0000-7000-8000-000000000002';

// A text node carrying a relationship mark, as the editor writes it
const linkedText = (text: string, relationshipId: string) => ({
   type: 'text',
   text,
   marks: [
      { type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP, attrs: { relationshipId } },
   ],
});

const anchorMark = (relationshipId: string) => ({
   type: TIPTAP_MARK_TYPE_FOR_ANCHOR,
   attrs: { relationshipId },
});

// A text node under an anchor, with any other marks beside the anchor
const anchoredNode = (
   text: string,
   relationshipId: string,
   ...otherMarks: unknown[]
) => ({
   type: 'text',
   text,
   marks: [anchorMark(relationshipId), ...otherMarks],
});

const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });

const doc = (...content: unknown[]) => ({ type: 'doc', content });

describe('extractRefs', () => {
   it('finds nothing in an empty document', () => {
      expect(extractRefs({ type: 'doc' }).mentions).toEqual([]);
      expect(extractRefs(doc()).mentions).toEqual([]);
   });

   it('reads the id of one marked word', () => {
      const body = doc(
         paragraph(
            { type: 'text', text: 'See ' },
            linkedText('pricing', first),
         ),
      );
      expect(extractRefs(body).mentions).toEqual([{ relationshipId: first }]);
   });

   it('gives an id once, in the order it first appears', () => {
      const body = doc(
         paragraph(linkedText('pricing', second)),
         paragraph(linkedText('roadmap', first)),
         paragraph(linkedText('pricing again', second)),
      );
      expect(extractRefs(body).mentions).toEqual([
         { relationshipId: second },
         { relationshipId: first },
      ]);
   });

   it('finds marks nested in a list item and in a table cell', () => {
      const body = doc(
         {
            type: 'bulletList',
            content: [
               {
                  type: 'listItem',
                  content: [paragraph(linkedText('a', first))],
               },
            ],
         },
         {
            type: 'table',
            content: [
               {
                  type: 'tableRow',
                  content: [
                     {
                        type: 'tableCell',
                        content: [paragraph(linkedText('b', second))],
                     },
                  ],
               },
            ],
         },
      );
      expect(extractRefs(body).mentions).toEqual([
         { relationshipId: first },
         { relationshipId: second },
      ]);
   });

   it('reads the relationship mark beside other marks, and ignores the others', () => {
      const body = doc(
         paragraph({
            type: 'text',
            text: 'bold and linked',
            marks: [
               { type: 'bold' },
               { type: 'link', attrs: { href: 'https://example.com' } },
               {
                  type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
                  attrs: { relationshipId: first },
               },
            ],
         }),
      );
      expect(extractRefs(body).mentions).toEqual([{ relationshipId: first }]);
   });

   it('ignores a relationship mark without attrs', () => {
      const body = doc(
         paragraph({
            type: 'text',
            text: 'broken',
            marks: [{ type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP }],
         }),
      );
      expect(extractRefs(body).mentions).toEqual([]);
   });

   it('gives no ids for input that is not an object', () => {
      for (const input of [null, undefined, 'doc', 42, [doc()]]) {
         expect(extractRefs(input).mentions).toEqual([]);
      }
   });

   it('returns the id as written: checking it is the caller’s job', () => {
      const body = doc(paragraph(linkedText('odd', 'not-a-uuid')));
      expect(extractRefs(body).mentions).toEqual([
         { relationshipId: 'not-a-uuid' },
      ]);
   });
});

describe('extractRefs, anchors', () => {
   it('reads one anchor with the words it covers, and no mention', () => {
      const body = doc(
         paragraph(
            { type: 'text', text: 'It ' },
            anchoredNode('ships in May', first),
            { type: 'text', text: '.' },
         ),
      );
      expect(extractRefs(body)).toEqual({
         mentions: [],
         anchors: [{ relationshipId: first, anchoredText: 'ships in May' }],
      });
   });

   it('joins the plain and the bold text of one anchor', () => {
      const body = doc(
         paragraph(
            anchoredNode('ships in ', first),
            anchoredNode('May', first, { type: 'bold' }),
         ),
      );
      expect(extractRefs(body).anchors).toEqual([
         { relationshipId: first, anchoredText: 'ships in May' },
      ]);
   });

   it('puts a line break between blocks and for a hard break', () => {
      const body = doc(
         paragraph(
            anchoredNode('one', first),
            { type: 'hardBreak', marks: [anchorMark(first)] },
            anchoredNode('two', first),
         ),
         paragraph(anchoredNode('three', first)),
      );
      expect(extractRefs(body).anchors).toEqual([
         { relationshipId: first, anchoredText: 'one\ntwo\nthree' },
      ]);
   });

   it('gives each link its own anchor when two cover the same words', () => {
      const body = doc(
         paragraph(anchoredNode('May', first, anchorMark(second))),
      );
      expect(extractRefs(body).anchors).toEqual([
         { relationshipId: first, anchoredText: 'May' },
         { relationshipId: second, anchoredText: 'May' },
      ]);
   });

   it('keeps an anchor and a mention on the same words apart', () => {
      const body = doc(
         paragraph(
            anchoredNode('May', first, {
               type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
               attrs: { relationshipId: second },
            }),
         ),
      );
      expect(extractRefs(body)).toEqual({
         mentions: [{ relationshipId: second }],
         anchors: [{ relationshipId: first, anchoredText: 'May' }],
      });
   });

   it('cuts a long anchoredText, and never through an emoji', () => {
      const body = doc(
         paragraph(
            anchoredNode('🙂'.repeat(ANCHORED_TEXT_MAX_LENGTH + 1), first),
         ),
      );
      expect(extractRefs(body).anchors).toEqual([
         {
            relationshipId: first,
            anchoredText: '🙂'.repeat(ANCHORED_TEXT_MAX_LENGTH),
         },
      ]);
   });

   it('ignores an anchor on a node with no text', () => {
      const body = doc(
         paragraph({ type: 'image', marks: [anchorMark(first)] }),
      );
      expect(extractRefs(body).anchors).toEqual([]);
   });

   it('reports a bad anchor id, which the schema then refuses', () => {
      const refs = extractRefs(doc(paragraph(anchoredNode('odd', 'nope'))));
      expect(refs.anchors).toEqual([
         { relationshipId: 'nope', anchoredText: 'odd' },
      ]);
      expect(entityRefsSchema.safeParse(refs).success).toBe(false);
   });
});
```

## Step 1.4 — The request schema for a link into words

> **What and why:** the shape B's save accepts for each new link into its words. It has no `toId`: B's save is the target.

File: `SYN/src/contracts/relationship.ts`. Add after `relationshipLabelSchema`:

```ts
// A supersede is a workflow of its own (D293): always a solo, and never
// declared by a save
const typeExceptSupersededBySchema = z
   .string()
   .min(1)
   .refine((type) => type !== SUPERSEDED_BY_RELATIONSHIP_TYPE);
```

In `createListRelationshipRequestSchema` and in `createMentionedRelationshipSchema`, `type` now uses it (`type: typeExceptSupersededBySchema` and `type: typeExceptSupersededBySchema.default('untyped')`). Add after `CreateMentionedRelationship`:

```ts
/**
 * A new link to anchored text, declared by the save of its target (D301): a solo
 * from another entity, or one more member of a list. It has no `toId`, because
 * the target is always the saved entity. Strict, so a body that sends `toId`
 * is refused (400), never quietly ignored.
 */
export const createAnchoredRelationshipSchema = z.discriminatedUnion('role', [
   z.strictObject({
      role: z.literal('solo'),
      // Client-generated, and also the `relationshipId` of the body's anchor
      id: z.uuid(),
      fromId: z.uuid(),
      type: typeExceptSupersededBySchema.default('untyped'),
      label: relationshipLabelSchema.optional(),
   }),
   z.strictObject({
      role: z.literal('member'),
      id: z.uuid(),
      // The list gives the member its `fromId` and `type`
      parentId: z.uuid(),
      // Left out: last in the list. `null`: first. A member's id: right after it.
      after: z.uuid().nullable().optional(),
   }),
]);
```

```ts
/** A new link to anchored text, declared by the save of its target */
export type CreateAnchoredRelationship = z.infer<
   typeof createAnchoredRelationshipSchema
>;
```

**How:** `z.strictObject` refuses a body that sends `toId`, so a client can never name the wrong note. The member variant takes its source and type from its list, so it sends neither.

Add the exports to `SYN/src/contracts/index.ts` (the last two lines of the block from `./relationship`):

```ts
   createMentionedRelationshipSchema,
   type CreateMentionedRelationship,
   createAnchoredRelationshipSchema,
   type CreateAnchoredRelationship,
```

Written by the coach: the schema tests in `SYN/src/contracts/relationship.test.ts`:

```ts
describe('createAnchoredRelationshipSchema', () => {
   const parseAnchored = (body: unknown) =>
      createAnchoredRelationshipSchema.safeParse(body);
   const solo = { role: 'solo', id, fromId };
   const member = { role: 'member', id, parentId };

   it('gives a solo without a type the type `untyped`', () => {
      expect(parseAnchored(solo).data).toEqual({ ...solo, type: 'untyped' });
   });

   it('reads a member, with `after` left out, null or a member id', () => {
      expect(parseAnchored(member).data).toEqual(member);
      for (const after of [null, memberId]) {
         const body = { ...member, after };
         expect(parseAnchored(body).data).toEqual(body);
      }
   });

   it('refuses a `toId`: the target is always the saved entity', () => {
      expect(parseAnchored({ ...solo, toId }).success).toBe(false);
      expect(parseAnchored({ ...member, toId }).success).toBe(false);
   });

   it('refuses a member that sends the `fromId` or `type` of its list', () => {
      expect(parseAnchored({ ...member, fromId }).success).toBe(false);
      expect(parseAnchored({ ...member, type: 'cites' }).success).toBe(false);
   });

   it('refuses `superseded-by`, a list, and a body without a role', () => {
      expect(parseAnchored({ ...solo, type: 'superseded-by' }).success).toBe(
         false,
      );
      expect(parseAnchored({ ...solo, role: 'list' }).success).toBe(false);
      expect(parseAnchored({ id, fromId }).success).toBe(false);
   });
});
```

## Step 1.5 — The error codes

> **What and why:** each refusal has its own code. `anchor_referenced` carries the list of links that block the save.

File: `SYN/src/contracts/errors.ts`. In `SYNERGY_ERROR_CODE`, after `RELATIONSHIP_NOT_MENTIONED`:

```ts
   ANCHOR_NOT_ALLOWED: 'anchor_not_allowed',
   RELATIONSHIP_NOT_ANCHORED: 'relationship_not_anchored',
   ANCHOR_REFERENCED: 'anchor_referenced',
   SELF_RELATIONSHIP: 'self_relationship',
```

At the end of `SYNERGY_ERROR_STATUS`:

```ts
   [SYNERGY_ERROR_CODE.ANCHOR_NOT_ALLOWED]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_ANCHORED]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.ANCHOR_REFERENCED]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.SELF_RELATIONSHIP]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
```

At the end of the file:

```ts
/**
 * The body of 409 `anchor_referenced`: the save drops anchors that live
 * references rely on. One item for each link, with its source and the text it
 * relies on, so an editor can show them and a bot can put them back.
 */
export const anchorReferencedBodySchema = z.object({
   code: z.literal(SYNERGY_ERROR_CODE.ANCHOR_REFERENCED),
   anchors: z
      .array(
         z.object({
            relationshipId: z.uuid(),
            fromId: z.uuid(),
            anchoredText: z.string(),
         }),
      )
      .min(1),
});
```

```ts
/** The body of 409 `anchor_referenced` */
export interface AnchorReferencedBody extends z.infer<
   typeof anchorReferencedBodySchema
> {}
```

Export both from `SYN/src/contracts/index.ts`, after `type SupersedeConfirmationBody,`:

```ts
   anchorReferencedBodySchema,
   type AnchorReferencedBody,
```

File: `packages/foundation/core/src/api/error-response.ts`. `ApiErrorDetails` took only strings, numbers and booleans. It may now also hold a list of such objects:

```ts
type ApiErrorFacts = Readonly<Record<string, string | number | boolean>>;
```

```ts
/**
 * Facts a client needs to act on an error: a value, such as a count to show,
 * or a list of items, such as the links that block a save. Values only, never
 * locale-specific copies (D201).
 */
export type ApiErrorDetails = Readonly<
   Record<string, ApiErrorFacts[string] | ReadonlyArray<ApiErrorFacts>>
>;
```

Written by the coach, in `packages/foundation/core/src/api/error-response.test.ts`:

```ts
   it('answers a list of items beside the code', async () => {
      const items = [{ id: 'a', count: 1 }];
      const response = createErrorResponse(
         'anchor_referenced',
         HTTP_STATUS.CONFLICT,
         { items },
      );

      expect(await response.json()).toEqual({
         code: 'anchor_referenced',
         items,
      });
   });
```

## Verify step 1

```bash
pnpm turbo test --filter=@sidekick/synergy --filter=@sidekick/core --output-logs=errors-only
```

Expected (the counts in the session at this point): **synergy unit 159, core unit 44**. Run the closing check. Commit: `feat(synergy): read anchors from content, and the contracts for passage links`.

---

# Step 2 — Two columns, two outbox kinds, one migration

**Goal:** a link can store the words it points at, and the version that removed them. No new table: one link has at most one anchored place, so both values are facts about the link.

Before you generate the migration, make sure every name is final (step 1 used `passage` and `quote` first and was renamed in this step). The names stay cheap to change until `db:migrate` runs.

## Step 2.1 — The columns and the CHECK

File: `SYN/src/db/schema/relationships.ts`. After `toRevision`:

```ts
      // The words of the target that the relationship points at. Null: it points
      // at the whole target. Kept here because the target's body no longer has
      // them once the anchor is removed.
      anchoredText: text('anchored_text'),
      // The target's version that removed the anchor. Null: it is still there.
      anchorRemovedInVersion: integer('anchor_removed_in_version'),
```

After the `relationships_snapshot_check` check:

```ts
      // Only a relationship with a target can have an anchor in it, and only
      // an anchor can be removed.
      check(
         'relationships_anchor_check',
         sql`(
            (${self.anchoredText} IS NULL OR ${self.toId} IS NOT NULL)
            AND
            (${self.anchorRemovedInVersion} IS NULL OR ${self.anchoredText} IS NOT NULL)
         )`,
      ),
```

**How:** the CHECK refuses two impossible rows: an anchor on a row with no target (a list), and a removed anchor that never existed. A row with a removed version keeps its text on purpose: B no longer has the words, and "anchor removed: ships in May" needs them.

| `anchored_text` | `anchor_removed_in_version` | Meaning |
| --- | --- | --- |
| null | null | the link points at all of the target |
| "ships in May" | null | the anchor is there |
| "ships in May" | 4 | version 4 removed the anchor |
| null | 4 | refused |

## Step 2.2 — Two outbox kinds

File: `SYN/src/db/schema/outbox.ts`. At the end of `OUTBOX_EVENT_KINDS`:

```ts
/**
 * Every kind of event Synergy writes. Keys only (D201). Each lesson adds the
 * events for what it builds, from the overview's list.
 */
export const OUTBOX_EVENT_KINDS = [
   'entity.created',
   'entity.content_saved',
   'entity.version_bumped',
   'entity.status_changed',
   'relationship.created',
   'relationship.updated',
   'relationship.attached',
   'relationship.detached',
   'relationship.deleted',
   'relationship.snapshot_moved',
   'relationship.anchor_removed',
   'relationship.anchor_restored',
] as const;
```

File: `SYN/src/repository/outbox.ts`. At the end of the `OutboxPayloads` interface:

```ts
   // A new version of the target removed the anchor the relationship relies
   // on, or a later save brought it back
   'relationship.anchor_removed': RelationshipEnds;
   'relationship.anchor_restored': RelationshipEnds;
```

There is no event for an anchor itself: that is storage. An association's removal is already `relationship.deleted`.

## Step 2.3 — The migration

From the repo root:

```bash
pnpm db:generate --filter=@sidekick/synergy -- --name=relationship_anchors
```

Expected: `SYN/src/db/migrations/0021_relationship_anchors.sql` with five statements: drop `outbox_kind_check`, add `anchored_text`, add `anchor_removed_in_version`, add `outbox_kind_check` with the two new kinds, and add `relationships_anchor_check`. Read it:

```sql
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "anchored_text" text;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "anchor_removed_in_version" integer;--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_kind_check" CHECK ("outbox"."kind" IN ('entity.created', 'entity.content_saved', 'entity.version_bumped', 'entity.status_changed', 'relationship.created', 'relationship.updated', 'relationship.attached', 'relationship.detached', 'relationship.deleted', 'relationship.snapshot_moved', 'relationship.anchor_removed', 'relationship.anchor_restored'));--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_anchor_check" CHECK ((
            ("relationships"."anchored_text" IS NULL OR "relationships"."to_id" IS NOT NULL)
            AND
            ("relationships"."anchor_removed_in_version" IS NULL OR "relationships"."anchored_text" IS NOT NULL)
         ));
```

If it matches, apply it:

```bash
pnpm db:migrate
```

No new table, so no RLS or catalog change. `relationships_to_id_idx` already serves the check.

## Step 2.4 — The tests for the CHECK

Written by the coach, in `SYN/tests/integration/relationship-lists-schema.test.ts`:

```ts
describe('relationships table: anchors', () => {
   it('accepts an anchor on a solo, and the version that removed it', async () => {
      const fromId = await registerNewEntity();
      const toId = await registerNewEntity();
      const anchored: Parameters<typeof insertRow>[0] = {
         role: 'solo',
         fromId,
         ...pointAt(toId),
         anchoredText: 'ships in May',
      };

      await insertRow(anchored);
      await insertRow({ ...anchored, anchorRemovedInVersion: 2 });
   });

   it('refuses an anchor on a list, and a removed version without an anchor', async () => {
      const fromId = await registerNewEntity();
      const toId = await registerNewEntity();

      await expect(
         insertRow({ role: 'list', fromId, anchoredText: 'ships in May' }),
      ).rejects.toMatchObject(refusedBy('relationships_anchor_check'));
      await expect(
         insertRow({
            role: 'solo',
            fromId,
            ...pointAt(toId),
            anchorRemovedInVersion: 2,
         }),
      ).rejects.toMatchObject(refusedBy('relationships_anchor_check'));
   });
});
```

## Verify step 2

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 43, sandbox-notes 36, sandbox-tasks 11, **synergy 197** (195 + 2). Run the closing check. Commit: `feat(synergy): store the anchored text of a link, and call it anchor everywhere`.

---

# Step 3 — Links into words

**Goal:** B's save creates a link whose target is words of B, through the real note routes. Nothing protects those words yet (step 4). The brief's unit 3 ran as three commits.

## Step 3.1 — The create functions store the text and refuse a link to itself

> **What and why:** the two functions that create a link can store the words it points at, and every create path refuses a link from an entity to itself ([[D303]]). Before this step a reference to itself answered `cycle` and an association to itself was allowed, so a note appeared in its own backlinks.

File: `SYN/src/repository/relationships.ts`.

```ts
/** Throws SynergyError `self_relationship` for a link from an entity to itself (D303) */
function requireDifferentEnds({ fromId, toId }: ReferenceEnds): void {
   if (fromId === toId) {
      throw new SynergyError(SYNERGY_ERROR_CODE.SELF_RELATIONSHIP);
   }
}
```

```ts
/**
 * Checks the target of a member about to be created: it is not the list's own
 * source, the entity is live and the caller may link it, and a member of a
 * reference list closes no loop. Returns the target's index row, which the
 * member snapshots.
 * Throws SynergyError `self_relationship`, `not_found`, `locked` or `cycle`.
 */
async function requireLinkableTarget(
   tx: RlsTx,
   ends: ReferenceEnds,
   relationshipType: RelationshipTypeRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityIndexRow> {
   requireDifferentEnds(ends);

   const target = await requireLiveEnd(
      tx,
      ends.toId,
      linkableTypes,
      enabledFeatures,
   );

   // Associations may cycle; only a reference can close a loop.
   if (
      relationshipType.kind === 'reference' &&
      (await wouldCloseCycle(tx, ends, relationshipType.sourceKey))
   ) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return target;
}
```

```ts
/** What createRelationship needs to create a relationship */
export interface CreateRelationshipPayload {
   /** The relationship's id, generated by the client */
   id: string;
   /** The entity the relationship starts at */
   fromId: string;
   /** The entity the relationship points to */
   toId: string;
   /** A relationship type's source key, such as `violates` */
   type: string;
   /** Optional text that says what the target answers from the source's view */
   label?: string;
   /** The words of the target the relationship points at; left out, it points at the whole target */
   anchoredText?: string;
   /** For `superseded-by`: the user has seen how many entities reference the source */
   confirm?: boolean;
   /** What keeps the new relationship live: attached by the user, or mentioned in the source's content */
   holder: 'attached' | 'mentioned';
   /** Who is creating the relationship */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}
```

```ts
/**
 * Creates a relationship with one holder, `attached` or `mentioned`. Under the user
 * lock it checks, in this order: the ends are two entities, both are live and the
 * caller may link them, the type exists and is active, and a reference does not
 * close a loop. It then snapshots the target's version and revision and records
 * the event.
 *
 * The first `superseded-by` from an entity that is not superseded yet waits for
 * `confirm`, then marks that entity superseded in the same transaction.
 *
 * Throws SynergyError `self_relationship`, `not_found`, `locked`,
 * `deprecated_vocabulary`, `cycle`, `confirmation_required` (with
 * `referencedBy`) or `id_in_use` (the id is taken, by any relationship of any
 * user): the handler decides beforehand whether a repeated create is a replay.
 */
export const createRelationship = withUserLock(
   async function createRelationship(
      tx: RlsTx,
      payload: CreateRelationshipPayload,
   ): Promise<RelationshipRow> {
      const {
         id,
         fromId,
         toId,
         type,
         label,
         anchoredText,
         confirm,
         holder,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      requireDifferentEnds({ fromId, toId });

      const { source, target } = await requireLiveEnds(
         tx,
         fromId,
         toId,
         linkableTypes,
         enabledFeatures,
      );

      const relationshipType = await requireActiveRelationshipType(tx, type);

      // Associations may cycle; only a reference can close a loop.
      if (
         relationshipType.kind === 'reference' &&
         (await wouldCloseCycle(tx, { fromId, toId }, type))
      ) {
         throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
      }

      const startsSupersede =
         type === SUPERSEDED_BY_RELATIONSHIP_TYPE &&
         source.status !== 'superseded';
      if (startsSupersede && !confirm) {
         throw new SynergyError(SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED, {
            referencedBy: await countReferencers(tx, fromId),
         });
      }

      const [createdRow] = await tx
         .insert(relationships)
         .values({
            id,
            fromId,
            toId,
            type,
            label,
            anchoredText,
            // What "the target changed since" compares against
            toVersion: target.version,
            toRevision: target.revision,
            userId: currentUserId,
            attached: holder === 'attached',
            mentioned: holder === 'mentioned',
            ...toActorColumns(actor),
         })
         .onConflictDoNothing({ target: relationships.id })
         .returning();

      if (!createdRow) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      await recordEvent(tx, {
         subjectId: id,
         actor,
         kind: 'relationship.created',
         payload: {
            ...toRelationshipEnds(createdRow),
            type: createdRow.type,
         },
      });

      if (startsSupersede) {
         await markEntitySuperseded(tx, { id: fromId, actor });
      }

      return createdRow;
   },
);
```

```ts
/** What addListMember needs to add one member to a list */
export interface AddListMemberPayload {
   /** The member's id, generated by the client */
   id: string;
   /** The list to add to */
   parentId: string;
   /** The entity the member points to */
   toId: string;
   /** The words of the target the member points at; left out, it points at the whole target */
   anchoredText?: string;
   /** Where to put it: left out, last; `null`, first; a member's id, right after it */
   after?: string | null;
   /** Who is adding the member */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}
```

```ts
/**
 * Adds one member to a live list, as a complete edge with the list's `fromId`
 * and `type`. Under the user lock it checks, in this order: the list is live,
 * and a list; the source may be linked; the type is still active; the target
 * (requireLinkableTarget); and `after` is one of the list's live members.
 * It then writes one row, with a key between its two neighbours, and records
 * `relationship.created`. No other member changes.
 * Throws SynergyError `not_found` (also for a deleted list or someone else's),
 * `not_a_list`, `self_relationship`, `locked`, `deprecated_vocabulary`,
 * `cycle`, `not_a_member` or `id_in_use`: the handler decides beforehand
 * whether a repeated create is a replay.
 */
export const addListMember = withUserLock(async function addListMember(
   tx: RlsTx,
   payload: AddListMemberPayload,
): Promise<MemberRelationshipRow> {
   const {
      id,
      parentId,
      toId,
      anchoredText,
      after,
      actor,
      linkableTypes,
      enabledFeatures,
   } = payload;

   const list = await requireLiveRelationship(tx, parentId);
   if (list.role !== 'list') {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_LIST);
   }

   const { fromId, type } = list;
   await requireLiveEnd(tx, fromId, linkableTypes, enabledFeatures);
   const relationshipType = await requireActiveRelationshipType(tx, type);
   const target = await requireLinkableTarget(
      tx,
      { fromId, toId },
      relationshipType,
      linkableTypes,
      enabledFeatures,
   );

   const neighbours = findRelationshipNeighbourPositions(
      await listMembers(tx, parentId),
      after,
   );
   if (!neighbours) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_MEMBER);
   }

   const [row] = await tx
      .insert(relationships)
      .values({
         id,
         role: 'member',
         fromId,
         toId,
         parentId,
         position: createRelationshipPositionBetween(
            neighbours.before,
            neighbours.after,
         ),
         type,
         anchoredText,
         // What "the target changed since" compares against
         toVersion: target.version,
         toRevision: target.revision,
         userId: currentUserId,
         attached: true,
         ...toActorColumns(actor),
      })
      .onConflictDoNothing({ target: relationships.id })
      .returning();

   if (!row) {
      throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
   }

   await recordEvent(tx, {
      subjectId: id,
      actor,
      kind: 'relationship.created',
      payload: { ...toRelationshipEnds(row), type },
   });

   return requireMember(row);
});
```

**How:** the self check has two call sites. `createRelationship` calls it directly, before any database read. `requireLinkableTarget` covers the members of a new list and of an existing list. The text goes only through the repository: `POST /relationships` has no `anchoredText` in its schema, so a client can't send it.

File: `SYN/src/contracts/relationship.ts`, in `relationshipSchema`, after `toRevision`:

```ts
   toRevision: z.int().optional(),
   // The words of the target it points at. Left out: it points at the whole
   // target.
   anchoredText: z.string().optional(),
```

File: `SYN/src/api/relationship.ts`, in `toRelationship`, after `toRevision`:

```ts
      anchoredText: row.anchoredText ?? undefined,
```

Written by the coach: the self-link tests.

```ts
   it.each(['cites', 'related-to'])(
      'refuses a link of type %s from an entity to itself',
      async (type) => {
         signInAs(owner);
         const note = await newEntity(owner);

         const response = await create({ fromId: note, toId: note, type });

         expect(response.status).toBe(422);
         expect(await response.json()).toEqual({ code: 'self_relationship' });
      },
   );
```

```ts
   it('refuses the source as a member, in a new list and in an existing one', async () => {
      const note = await newEntity();
      const refused = { code: SYNERGY_ERROR_CODE.SELF_RELATIONSHIP };

      await expect(
         createList(note, [note], { type: 'related-to' }),
      ).rejects.toMatchObject(refused);

      const { list } = await createList(note, [await newEntity()], {
         type: 'related-to',
      });
      await expect(addMember(list.id, note)).rejects.toMatchObject(refused);
   });
```

**Verify:** integration synergy **199**, core 43, sandbox-notes 36, sandbox-tasks 11. Commit: `feat(synergy): a create stores the anchored text, and refuses a link to itself`.

## Step 3.2 — Two pure decisions: replay, and refusal

> **What and why:** the rules that step 3.3 needs, as pure functions: when a repeated save is a safe repeat, and when an anchor does not belong in this note.

File: `SYN/src/api/relationship-replay.ts`. The whole file in its final form (the mention names are from step 7):

```ts
import type {
   CreateAnchoredRelationship,
   CreateRelationshipRequest,
} from '../contracts/relationship';
import type { RelationshipRow } from '../repository/relationships';

/** The fields of a stored row that decide whether a repeated create replays */
type StoredRelationship = Pick<
   RelationshipRow,
   | 'role'
   | 'deletedAt'
   | 'attached'
   | 'fromId'
   | 'toId'
   | 'parentId'
   | 'type'
   | 'label'
   | 'anchoredText'
>;

/** A stored list and its live members in position order */
export interface StoredList {
   list: StoredRelationship;
   members: Pick<RelationshipRow, 'id' | 'toId'>[];
}

/** What a repeated solo create asks for, with the type resolved */
export interface SoloCreate {
   fromId: string;
   toId: string;
   type: string;
   label?: string;
}

/** What a repeated member create asks for */
export interface MemberCreate {
   parentId: string;
   toId: string;
}

// A live solo with the same ends, type and label, whatever it points at in
// its target and whatever holds it
function matchesSolo(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return (
      existing.role === 'solo' &&
      existing.deletedAt === null &&
      existing.fromId === request.fromId &&
      existing.toId === request.toId &&
      existing.type === request.type &&
      existing.label === (request.label ?? null)
   );
}

// A live member of the same list with the same target, whatever it points at
// in its target
function matchesMember(
   existing: StoredRelationship,
   request: MemberCreate,
): boolean {
   return (
      existing.role === 'member' &&
      existing.deletedAt === null &&
      existing.attached &&
      existing.parentId === request.parentId &&
      existing.toId === request.toId
   );
}

function pointsAtWholeTarget(existing: StoredRelationship): boolean {
   return existing.anchoredText === null;
}

/**
 * Whether the row stored under a new link's id is what a repeated save of the
 * same content would create (D272): a live solo to the whole target, with the
 * same ends, type and label. `attached` is not compared: the save creates the
 * link with only its mark holding it, and the user may have attached it since.
 * Anything else is `id_in_use`.
 */
export function matchesMentionedCreate(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return matchesSolo(existing, request) && pointsAtWholeTarget(existing);
}

/**
 * Whether the row stored under an anchored link's id is what a repeated save
 * of its target would create (D272): the same live solo or member, pointing at
 * words of the target. The words are not compared: they follow the anchor, so
 * they may have changed since (D304).
 * @param toId The saved entity: the target of every link the save declares
 */
export function matchesAnchoredCreate(
   existing: StoredRelationship,
   toId: string,
   request: CreateAnchoredRelationship,
): boolean {
   const matchesRequest =
      request.role === 'solo'
         ? matchesSolo(existing, { ...request, toId })
         : matchesMember(existing, { ...request, toId });

   return matchesRequest && !pointsAtWholeTarget(existing);
}

/**
 * Whether the row stored under the request's id is what a repeated solo
 * create would make (D272): the same live solo as a mentioned create, and attached.
 * Anything else is `id_in_use`.
 */
export function matchesSoloCreate(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return existing.attached && matchesMentionedCreate(existing, request);
}

/**
 * Whether the stored list is what a repeated list create would make (D272):
 * a live, attached list with the same source, type and label, and live
 * members that are the request's members, in the request's order. A list
 * whose members changed since is not a replay.
 */
export function matchesListCreate(
   existing: StoredList,
   request: Extract<CreateRelationshipRequest, { role: 'list' }>,
): boolean {
   const { list, members } = existing;

   return (
      list.role === 'list' &&
      list.deletedAt === null &&
      list.attached &&
      list.fromId === request.fromId &&
      list.type === request.type &&
      list.label === (request.label ?? null) &&
      members.length === request.members.length &&
      members.every(
         (member, index) =>
            member.id === request.members[index]?.id &&
            member.toId === request.members[index]?.toId,
      )
   );
}

/**
 * Whether the row stored under the request's id is what a repeated member
 * create would make (D272): a live member of the same list with the same
 * whole target. Its place is the server's choice and it may have moved since,
 * so the place is not compared.
 */
export function matchesMemberCreate(
   existing: StoredRelationship,
   request: MemberCreate,
): boolean {
   return matchesMember(existing, request) && pointsAtWholeTarget(existing);
}
```

**How,** two stories:

- **A lost response.** B's save creates link R to "ships in May", but the response is lost. The editor reloads, the author changes the words to "ships in June", and the editor declares R again. It is still the same link, so the words are not compared. But if R points at all of the note, it is a different link and the answer is `id_in_use`.
- **A paste.** An author copies anchored text from B into C. The mark comes along and still names R, but R points at B. C's save answers `anchor_not_allowed`. Without that, C would show an anchor that no link points at.

File: `SYN/src/repository/entity-anchor-plan.ts` (new). The first function of the file; the second comes in step 4:

```ts
/** What decideEntityAnchorRefusal reads of a relationship an anchor names */
export type EntityAnchoredRelationship = Pick<
   RelationshipRow,
   'id' | 'toId' | 'anchoredText'
>;
```

```ts
/**
 * Decides whether a save may report these anchors, with no database access:
 * `anchor_not_allowed` when one names a relationship that the caller can't see,
 * or one that does not point at words of this entity, such as text pasted from
 * another note. `undefined`: the save may go ahead.
 *
 * @param found - The relationships the anchors name, as the caller can see
 * them, live or tombstone: an anchor on a tombstone stays in the content and
 * changes nothing (D296).
 */
export function decideEntityAnchorRefusal(
   entityId: string,
   reportedRelationshipIds: ReadonlyArray<string>,
   found: ReadonlyArray<EntityAnchoredRelationship>,
): SynergyErrorCode | undefined {
   const isTargetAnchored = (relationship: EntityAnchoredRelationship) =>
      relationship.toId === entityId && relationship.anchoredText !== null;
   const allowedRelationshipIds = new Set(
      found.filter(isTargetAnchored).map((relationship) => relationship.id),
   );

   return reportedRelationshipIds.every((id) => allowedRelationshipIds.has(id))
      ? undefined
      : SYNERGY_ERROR_CODE.ANCHOR_NOT_ALLOWED;
}
```

Written by the coach: `SYN/src/api/relationship-replay.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import {
   matchesAnchoredCreate,
   matchesListCreate,
   matchesMemberCreate,
   matchesMentionedCreate,
   matchesSoloCreate,
   type StoredList,
} from './relationship-replay';

const solo = {
   role: 'solo' as const,
   deletedAt: null,
   attached: true,
   fromId: 'a',
   toId: 'b',
   parentId: null,
   type: 'cites',
   label: 'why',
   anchoredText: null,
};

describe('matchesSoloCreate', () => {
   const request = { fromId: 'a', toId: 'b', type: 'cites', label: 'why' };

   it('matches the solo the request would create', () => {
      expect(matchesSoloCreate(solo, request)).toBe(true);
   });

   it('matches a request with no label to a row with none', () => {
      expect(
         matchesSoloCreate(
            { ...solo, label: null },
            { ...request, label: undefined },
         ),
      ).toBe(true);
   });

   it.each([
      ['another end', { ...solo, toId: 'c' }],
      ['another type', { ...solo, type: 'derived-from' }],
      ['another label', { ...solo, label: null }],
      ['a tombstone', { ...solo, deletedAt: new Date() }],
      ['a detached row', { ...solo, attached: false }],
      ['a link to words of the target', { ...solo, anchoredText: 'May' }],
      ['a member of a list', { ...solo, role: 'member' as const }],
   ])('does not match %s', (_name, existing) => {
      expect(matchesSoloCreate(existing, request)).toBe(false);
   });
});

describe('matchesMentionedCreate', () => {
   const request = { fromId: 'a', toId: 'b', type: 'cites', label: 'why' };
   const mentionedOnly = { ...solo, attached: false };

   it.each([
      ['a link only its mark holds', mentionedOnly],
      ['a link attached since', solo],
   ])('matches %s', (_name, existing) => {
      expect(matchesMentionedCreate(existing, request)).toBe(true);
   });

   it('matches a request with no label to a row with none', () => {
      expect(
         matchesMentionedCreate(
            { ...mentionedOnly, label: null },
            { ...request, label: undefined },
         ),
      ).toBe(true);
   });

   it.each([
      ['another source', { ...mentionedOnly, fromId: 'c' }],
      ['a link to words', { ...mentionedOnly, anchoredText: 'May' }],
      ['another target', { ...mentionedOnly, toId: 'c' }],
      ['another type', { ...mentionedOnly, type: 'derived-from' }],
      ['another label', { ...mentionedOnly, label: null }],
      ['a tombstone', { ...mentionedOnly, deletedAt: new Date() }],
      ['a member of a list', { ...mentionedOnly, role: 'member' as const }],
   ])('does not match %s', (_name, existing) => {
      expect(matchesMentionedCreate(existing, request)).toBe(false);
   });
});

describe('matchesListCreate', () => {
   const request = {
      role: 'list' as const,
      id: 'list-1',
      fromId: 'a',
      type: 'cites',
      label: 'why',
      members: [
         { id: 'm1', toId: 'x' },
         { id: 'm2', toId: 'y' },
      ],
   };
   const stored: StoredList = {
      list: { ...solo, role: 'list', toId: null },
      members: [
         { id: 'm1', toId: 'x' },
         { id: 'm2', toId: 'y' },
      ],
   };

   it('matches the list and members the request would create', () => {
      expect(matchesListCreate(stored, request)).toBe(true);
   });

   it.each([
      [
         'members in another order',
         { ...stored, members: [...stored.members].reverse() },
      ],
      [
         'a member removed since',
         { ...stored, members: stored.members.slice(1) },
      ],
      [
         'a member added since',
         { ...stored, members: [...stored.members, { id: 'm3', toId: 'z' }] },
      ],
      [
         'a member with another target',
         {
            ...stored,
            members: [
               { id: 'm1', toId: 'x' },
               { id: 'm2', toId: 'q' },
            ],
         },
      ],
      ['another type', { ...stored, list: { ...stored.list, type: 'next' } }],
      [
         'a tombstone',
         { ...stored, list: { ...stored.list, deletedAt: new Date() } },
      ],
      [
         'a solo',
         { ...stored, list: { ...stored.list, role: 'solo' as const } },
      ],
   ])('does not match %s', (_name, existing) => {
      expect(matchesListCreate(existing, request)).toBe(false);
   });
});

describe('matchesMemberCreate', () => {
   const request = {
      role: 'member' as const,
      id: 'm1',
      parentId: 'list-1',
      toId: 'x',
   };
   const member = {
      ...solo,
      role: 'member' as const,
      parentId: 'list-1',
      toId: 'x',
   };

   it('matches a live member of the same list with the same target', () => {
      expect(matchesMemberCreate(member, request)).toBe(true);
   });

   it.each([
      ['another list', { ...member, parentId: 'list-2' }],
      ['a member that points at words', { ...member, anchoredText: 'May' }],
      ['another target', { ...member, toId: 'y' }],
      ['a tombstone', { ...member, deletedAt: new Date() }],
      ['a solo', { ...member, role: 'solo' as const }],
   ])('does not match %s', (_name, existing) => {
      expect(matchesMemberCreate(existing, request)).toBe(false);
   });
});

describe('matchesAnchoredCreate', () => {
   const target = 'b';
   const soloRequest = {
      role: 'solo' as const,
      id: 'r1',
      fromId: 'a',
      type: 'cites',
      label: 'why',
   };
   const memberRequest = {
      role: 'member' as const,
      id: 'm1',
      parentId: 'list-1',
   };
   const anchoredSolo = { ...solo, anchoredText: 'ships in May' };
   const anchoredMember = {
      ...anchoredSolo,
      role: 'member' as const,
      parentId: 'list-1',
   };

   it('matches the solo and the member that the save created', () => {
      expect(matchesAnchoredCreate(anchoredSolo, target, soloRequest)).toBe(
         true,
      );
      expect(matchesAnchoredCreate(anchoredMember, target, memberRequest)).toBe(
         true,
      );
   });

   it('matches a solo that only a mention holds now', () => {
      expect(
         matchesAnchoredCreate(
            { ...anchoredSolo, attached: false },
            target,
            soloRequest,
         ),
      ).toBe(true);
   });

   it.each([
      ['a link to the whole target', { ...anchoredSolo, anchoredText: null }],
      ['another source', { ...anchoredSolo, fromId: 'c' }],
      ['another target', { ...anchoredSolo, toId: 'c' }],
      ['a tombstone', { ...anchoredSolo, deletedAt: new Date() }],
      ['a member', anchoredMember],
   ])('does not match a solo request to %s', (_name, existing) => {
      expect(matchesAnchoredCreate(existing, target, soloRequest)).toBe(false);
   });

   it.each([
      ['another list', { ...anchoredMember, parentId: 'list-2' }],
      ['the whole target', { ...anchoredMember, anchoredText: null }],
      ['a solo', anchoredSolo],
   ])('does not match a member request to %s', (_name, existing) => {
      expect(matchesAnchoredCreate(existing, target, memberRequest)).toBe(
         false,
      );
   });
});
```

**Verify:** unit synergy **178**. Commit: `feat(synergy): decide the replay and the refusal of an anchor`.

## Step 3.3 — `saveEntityRefs` creates the declared links, and the note routes pass them

File: `SYN/src/repository/entity-refs.ts`. The payload (it also holds `isNewVersion`, which step 4 uses):

```ts
/** What saveEntityRefs needs to bring an entity's refs up to date */
export interface SaveEntityRefsPayload {
   /** The entity whose content was just created or saved */
   entityId: string;
   /** Everything the content refers to now, from extractRefs */
   refs: EntityRefs;
   /** Whether the save is a new version: only that may remove an anchor a reference relies on */
   isNewVersion: boolean;
   /** The links this save creates from the entity; each one's id is also in `refs.mentions` */
   newMentionedRelationships: ReadonlyArray<CreateMentionedRelationship>;
   /** The links this save creates to the entity's words; each one's id is also in `refs.anchors` */
   newAnchoredRelationships: ReadonlyArray<CreateAnchoredRelationship>;
   /** Who saved */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}
```

Two new functions, after `createMentionedRelationships`:

```ts
/**
 * Creates the links to the entity's words that a save declares (D301): a solo,
 * or one more member of a list, attached by its source, with the text under
 * its anchor. A link an earlier save already created is a replay and writes
 * nothing (matchesAnchoredCreate).
 *
 * Throws SynergyError `relationship_not_anchored` for a link with no anchor,
 * `id_in_use` for an id that names anything else, and what createRelationship
 * and addListMember throw.
 */
async function createAnchoredRelationships(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const {
      entityId,
      refs,
      newAnchoredRelationships,
      actor,
      linkableTypes,
      enabledFeatures,
   } = payload;

   const anchoredTexts = new Map(
      refs.anchors.map(({ relationshipId, anchoredText }) => [
         relationshipId,
         anchoredText,
      ]),
   );

   // One at a time: an id sent twice must find the row its first copy created
   for (const request of newAnchoredRelationships) {
      const anchoredText = anchoredTexts.get(request.id);
      if (anchoredText === undefined) {
         throw new SynergyError(SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_ANCHORED);
      }

      const target = {
         toId: entityId,
         anchoredText,
         actor,
         linkableTypes,
         enabledFeatures,
      };
      const result = await createOrReplay({
         find: () => getRelationship(tx, request.id),
         matches: (existing) =>
            matchesAnchoredCreate(existing, entityId, request),
         create: () =>
            request.role === 'solo'
               ? createRelationship(tx, {
                    ...request,
                    ...target,
                    holder: 'attached',
                 })
               : addListMember(tx, { ...request, ...target }),
      });

      if (!result.ok) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }
   }
}
```

```ts
/**
 * Refuses a save whose content has an anchor that no link to this entity's
 * words stands behind. Throws SynergyError `anchor_not_allowed`.
 */
async function requireAllowedAnchors(
   tx: RlsTx,
   { entityId, refs }: SaveEntityRefsPayload,
): Promise<void> {
   const anchorRelationshipIds = refs.anchors.map(
      ({ relationshipId }) => relationshipId,
   );
   const found = await tx
      .select({
         id: relationships.id,
         toId: relationships.toId,
         anchoredText: relationships.anchoredText,
      })
      .from(relationships)
      .where(inArray(relationships.id, anchorRelationshipIds));

   const refusalErrorCode = decideEntityAnchorRefusal(
      entityId,
      anchorRelationshipIds,
      found,
   );
   if (refusalErrorCode) {
      throw new SynergyError(refusalErrorCode);
   }
}
```

In `saveEntityRefs`, after the update of step 4 and `createMentionedRelationships`, the calls are `await createAnchoredRelationships(tx, payload);` and `await requireAllowedAnchors(tx, payload);`. The whole function is shown in step 5.

File: `packages/features/_sandbox/notes/src/contracts.ts`. `noteBodySchema` already refuses a body with a non-uuid mark (400), and its refinement now covers `anchor` marks too. Both request schemas get the two lists:

```ts
/** What `POST /api/sandbox/notes` accepts */
export const createNoteRequestSchema = z.object({
   // Client-generated, so the editor knows the id before the first save
   id: z.uuid(),
   title: z.string().trim().min(1).max(200),
   body: noteBodySchema,
   // The links this save creates from the body's marks (D292). The marks
   // themselves are read from the body on the server, never sent apart.
   newMentionedRelationships: z
      .array(createMentionedRelationshipSchema)
      .default([]),
   // The links this save creates to the words under the body's anchors (D301)
   newAnchoredRelationships: z
      .array(createAnchoredRelationshipSchema)
      .default([]),
});
```

```ts
/** What `PUT /api/sandbox/notes/:id` accepts */
export const saveNoteRequestSchema = z.object({
   title: z.string().trim().min(1).max(200),
   body: noteBodySchema,
   // The contentSeq the editor started from: a save based on anything older
   // is stale and answers 409
   baselineContentSeq: z.int().nonnegative(),
   // The author flags a version; every other save is a revision
   bump: z.enum(['version', 'revision']).default('revision'),
   // An optional note logged with a version bump
   changeNote: z.string().trim().max(500).optional(),
   // The links this save creates from the body's marks (D292)
   newMentionedRelationships: z
      .array(createMentionedRelationshipSchema)
      .default([]),
   // The links this save creates to the words under the body's anchors (D301)
   newAnchoredRelationships: z
      .array(createAnchoredRelationshipSchema)
      .default([]),
});
```

File: `packages/features/_sandbox/notes/src/server.ts`. `createCreateNoteHandler` and `createSaveNoteHandler` read the two lists and pass them on:

```ts
/**
 * `POST /api/sandbox/notes`: creates a note, registers its entity with Synergy
 * and creates the links its body declares, in the guard's transaction. Answers
 * 201 with the note. The route gives it the registry's map of linkable types.
 *
 * Repeat-safe (D272): a repeated id answers 201 with the stored note and writes
 * nothing when the title, the body and every new link it sends match what is
 * stored; otherwise it answers 409 `id_in_use`.
 */
export function createCreateNoteHandler(
   linkableTypes: LinkableTypes,
): ApiHandler {
   return async function handleCreateNote({
      tx,
      caller,
      req,
      readEnabledFeatures,
   }) {
      const parsed = await parseRequestBody(req, createNoteRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }
      const {
         id,
         title,
         body,
         newMentionedRelationships,
         newAnchoredRelationships,
      } = parsed.data;

      try {
         const result = await createOrReplay({
            find: () => findNote(tx, id),
            matches: (existing) =>
               existing.title === title &&
               isDeepStrictEqual(existing.body, body),
            create: () => insertNote(tx, caller, parsed.data),
         });

         if (!result.ok) {
            return createSynergyErrorResponse(
               new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE),
            );
         }

         // Also for a replay: a mark holds only its link's id, so two bodies
         // can be equal while their new links differ. This compares the links.
         await saveEntityRefs(tx, {
            entityId: id,
            refs: extractRefs(body),
            newMentionedRelationships,
            newAnchoredRelationships,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
            isNewVersion: false,
         });

         return Response.json(result.row, { status: HTTP_STATUS.CREATED });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

```ts
/**
 * `PUT /api/sandbox/notes/:id`: saves a note's title and body and bumps its
 * entity in Synergy, then reports the body's marks and creates the links it
 * declares (saveEntityRefs). Answers 200 with the note, 404 when there's no
 * such note for the caller, 409 `stale_content` when someone saved since the
 * editor's baseline, or a Synergy error for a mark or a new link it refuses.
 * The route gives it the registry's map of linkable types.
 */
export function createSaveNoteHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<NoteRouteParams> {
   return async function handleSaveNote({
      tx,
      params,
      req,
      caller,
      readEnabledFeatures,
   }) {
      // An id that isn't a uuid can't name a note: not found, never a 500
      const { id } = params;

      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, saveNoteRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      const {
         body,
         newMentionedRelationships,
         newAnchoredRelationships,
         bump,
      } = parsed.data;

      try {
         const note = await updateNote(tx, caller, id, parsed.data);

         await saveEntityRefs(tx, {
            entityId: id,
            refs: extractRefs(body),
            newMentionedRelationships,
            newAnchoredRelationships,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
            isNewVersion: bump === 'version',
         });

         return Response.json(note, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

**How,** when B's author selects "ships in May" and picks A:

1. `updateNote` checks the baseline and saves B. If B moved on, the answer is 409 and there is no link.
2. `createAnchoredRelationships` creates A to B, with the words it finds under the anchor. The client never sends the words apart from the body, so they can't disagree with the text.
3. The link takes B's new version and revision as its snapshot, because step 1 ran first. So A does not see "edited" for the save that made the link.
4. `requireAllowedAnchors` runs last, so an anchor of a link from step 2 finds its row. A pasted anchor is refused, and the error rolls back everything ([[D268]]).

**Verify:** the integration tests of this step are in the test file of step 8 (the "creates" and "refuses" groups). Expected then: core 43, synergy 199, sandbox-tasks 11, **sandbox-notes 48**. Commit: `feat(synergy): a note's save creates links to its words`.

---

# Step 4 — The protection rule

**Goal:** B can no longer break A's reference by accident. A revision that drops "ships in May" gets a 409 that names each link and its words. A new version may drop them, and the link records which version did it. Pratik wrote `decideEntityAnchorChanges` and chose its local names.

## Step 4.1 — `decideEntityAnchorChanges`

> **What and why:** the main rule of the lesson, as a pure function. It decides what happens to each live link into B's words when a save reports its anchors.

File: `SYN/src/repository/entity-anchor-plan.ts`. The second half of the file:

```ts
/** What decideEntityAnchorChanges reads of a live relationship to words of the saved entity */
export interface LiveAnchoredRelationship {
   id: string;
   fromId: string;
   kind: RelationshipKind;
   anchoredText: string;
   anchorRemovedInVersion: number | null;
}
```

```ts
/** What one save does to the live relationships that point at its entity's words */
export interface EntityAnchorPlan {
   /** References whose anchor is gone, in a save that may not remove it: the save is refused */
   refusedAnchors: AnchorReferencedBody['anchors'];
   /** References whose anchor this new version removes */
   anchorRemovedIds: string[];
   /** References whose removed anchor is back */
   anchorRestoredIds: string[];
   /** Relationships whose anchor now covers other words */
   changedAnchors: EntityAnchor[];
   /** Associations whose anchor is gone: tombstones */
   tombstoneIds: string[];
}
```

```ts
/**
 * Decides, with no database access, what a save does to the live relationships
 * that point at its entity's words (D302, D304). A repeated save plans nothing.
 *
 * | The anchor | A reference                                      | An association |
 * | ---------- | ------------------------------------------------ | -------------- |
 * | is gone    | refuses the save, or is removed by a new version | is tombstoned  |
 * | is there   | is restored if it was removed                    | nothing        |
 *
 * A reference that an earlier version already removed never refuses a save.
 */
export function decideEntityAnchorChanges(
   relationships: ReadonlyArray<LiveAnchoredRelationship>,
   reportedAnchors: ReadonlyArray<EntityAnchor>,
   isNewVersion: boolean,
): EntityAnchorPlan {
   const relationshipIdsInAnchors = new Set(
      reportedAnchors.map(({ relationshipId }) => relationshipId),
   );

   const isPresentInReportedAnchors = ({ id }: LiveAnchoredRelationship) =>
      relationshipIdsInAnchors.has(id);
   const isAnchorRemoved = ({
      anchorRemovedInVersion,
   }: LiveAnchoredRelationship) => anchorRemovedInVersion !== null;
   const isReference = ({ kind }: LiveAnchoredRelationship) =>
      kind === 'reference';
   const getId = ({ id }: LiveAnchoredRelationship) => id;

   const presentInReportedAnchors = relationships.filter(
      isPresentInReportedAnchors,
   );
   const missingInReportedAnchors = relationships.filter(
      (relationship) => !isPresentInReportedAnchors(relationship),
   );
   const referencesLosingAnchor = missingInReportedAnchors.filter(
      (relationship) =>
         isReference(relationship) && !isAnchorRemoved(relationship),
   );
   const presentAnchoredTexts = new Map(
      presentInReportedAnchors.map(({ id, anchoredText }) => [
         id,
         anchoredText,
      ]),
   );

   const refusedAnchors = isNewVersion
      ? []
      : referencesLosingAnchor.map(
           ({ id: relationshipId, fromId, anchoredText }) => ({
              relationshipId,
              fromId,
              anchoredText,
           }),
        );
   const anchorRemovedIds = isNewVersion
      ? referencesLosingAnchor.map(getId)
      : [];

   const anchorRestoredIds = presentInReportedAnchors
      .filter(isAnchorRemoved)
      .map(getId);

   const changedAnchors = reportedAnchors.filter(
      ({ relationshipId, anchoredText }) =>
         presentAnchoredTexts.has(relationshipId) &&
         presentAnchoredTexts.get(relationshipId) !== anchoredText,
   );

   const tombstoneIds = missingInReportedAnchors
      .filter((relationship) => !isReference(relationship))
      .map(getId);

   return {
      refusedAnchors,
      anchorRemovedIds,
      anchorRestoredIds,
      changedAnchors,
      tombstoneIds,
   };
}
```

Details to know:

- **`!isRemoved` in the refused and the removed lists.** Without it one removed anchor would refuse every later revision of B, because that anchor is still gone each time.
- **An anchor with no live link is ignored here.** It can belong to a link that this same save creates, or to a tombstone. `requireAllowedAnchors` refuses the bad ones.
- **The three lists of ids are named for what happens.** `anchorRemovedIds` and `anchorRestoredIds`, not "removed relationships": in this package, removing a relationship means a tombstone.

Written by the coach: `SYN/src/repository/entity-anchor-plan.test.ts`:

```ts
import { describe, expect, it } from 'vitest';

import {
   decideEntityAnchorChanges,
   decideEntityAnchorRefusal,
   type LiveAnchoredRelationship,
} from './entity-anchor-plan';

const note = 'note';
const other = 'other';

describe('decideEntityAnchorRefusal', () => {
   const anchored = { id: 'anchored', toId: note, anchoredText: 'May' };

   it('allows no anchors, and an anchor whose link points at words of the entity', () => {
      expect(decideEntityAnchorRefusal(note, [], [])).toBeUndefined();
      expect(
         decideEntityAnchorRefusal(note, ['anchored'], [anchored]),
      ).toBeUndefined();
   });

   it.each([
      ['the caller cannot see', []],
      [
         'that points at words of another entity',
         [{ ...anchored, toId: other }],
      ],
      [
         'that points at the whole entity',
         [{ ...anchored, anchoredText: null }],
      ],
      ['that is a list', [{ ...anchored, toId: null, anchoredText: null }]],
   ])('refuses an anchor on a link %s', (_name, found) => {
      expect(decideEntityAnchorRefusal(note, ['anchored'], found)).toBe(
         'anchor_not_allowed',
      );
   });

   it('refuses when one of several anchors is not allowed', () => {
      expect(
         decideEntityAnchorRefusal(note, ['anchored', 'missing'], [anchored]),
      ).toBe('anchor_not_allowed');
   });
});

describe('decideEntityAnchorChanges', () => {
   const reference: LiveAnchoredRelationship = {
      id: 'reference',
      fromId: other,
      kind: 'reference',
      anchoredText: 'May',
      anchorRemovedInVersion: null,
   };
   const association: LiveAnchoredRelationship = {
      ...reference,
      id: 'association',
      kind: 'association',
   };
   const removed: LiveAnchoredRelationship = {
      ...reference,
      id: 'removed',
      anchorRemovedInVersion: 4,
   };
   const reported = (relationshipId: string, anchoredText = 'May') => ({
      relationshipId,
      anchoredText,
   });
   const nothing = {
      refusedAnchors: [],
      anchorRemovedIds: [],
      anchorRestoredIds: [],
      changedAnchors: [],
      tombstoneIds: [],
   };

   it.each([true, false])(
      'plans nothing when every anchor is there with its words (new version: %s)',
      (isNewVersion) => {
         expect(
            decideEntityAnchorChanges(
               [reference, association],
               [reported('reference'), reported('association')],
               isNewVersion,
            ),
         ).toEqual(nothing);
      },
   );

   it('refuses a revision that drops the anchor of a reference', () => {
      expect(decideEntityAnchorChanges([reference], [], false)).toEqual({
         ...nothing,
         refusedAnchors: [
            { relationshipId: 'reference', fromId: other, anchoredText: 'May' },
         ],
      });
   });

   it('removes the anchor of a reference in a new version', () => {
      expect(decideEntityAnchorChanges([reference], [], true)).toEqual({
         ...nothing,
         anchorRemovedIds: ['reference'],
      });
   });

   it.each([true, false])(
      'tombstones an association whose anchor is gone (new version: %s)',
      (isNewVersion) => {
         expect(
            decideEntityAnchorChanges([association], [], isNewVersion),
         ).toEqual({
            ...nothing,
            tombstoneIds: ['association'],
         });
      },
   );

   it.each([true, false])(
      'leaves a reference that an earlier version removed (new version: %s)',
      (isNewVersion) => {
         expect(decideEntityAnchorChanges([removed], [], isNewVersion)).toEqual(
            nothing,
         );
      },
   );

   it('restores a removed anchor that is back, and takes its new words', () => {
      expect(
         decideEntityAnchorChanges(
            [removed],
            [reported('removed', 'June')],
            false,
         ),
      ).toEqual({
         ...nothing,
         anchorRestoredIds: ['removed'],
         changedAnchors: [reported('removed', 'June')],
      });
   });

   it('takes the new words of an anchor, and ignores an anchor on no live link', () => {
      expect(
         decideEntityAnchorChanges(
            [reference],
            [reported('reference', 'June'), reported('new or tombstone')],
            false,
         ),
      ).toEqual({
         ...nothing,
         changedAnchors: [reported('reference', 'June')],
      });
   });
});
```

## Step 4.2 — `saveEntityRefs` applies the plan

File: `SYN/src/repository/entity-refs.ts`.

```ts
/** What updateAnchoredRelationships needs: the save, and the batch saveEntityRefs made for it */
interface UpdateAnchoredRelationshipsPayload extends SaveEntityRefsPayload {
   /** The save's one deletion batch */
   deletionBatchId: string;
}
```

```ts
/**
 * Brings the live links to the entity's words in line with the anchors its
 * content still has (decideEntityAnchorChanges). It runs before the save's own new
 * links exist, so it sees only links from earlier saves.
 *
 * Throws SynergyError `anchor_referenced`, with one item for each reference
 * the save would break.
 */
const updateAnchoredRelationships = withUserLock(
   async function updateAnchoredRelationships(
      tx: RlsTx,
      payload: UpdateAnchoredRelationshipsPayload,
   ): Promise<void> {
      const { entityId, refs, isNewVersion, actor, deletionBatchId } = payload;

      const anchoredRelationships = await tx
         .select({
            id: relationships.id,
            fromId: relationships.fromId,
            kind: relationshipTypes.kind,
            // Never null here: the WHERE keeps only rows that have it
            anchoredText: sql<string>`${relationships.anchoredText}`,
            anchorRemovedInVersion: relationships.anchorRemovedInVersion,
         })
         .from(relationships)
         .innerJoin(
            relationshipTypes,
            eq(relationshipTypes.sourceKey, relationships.type),
         )
         .where(
            and(
               eq(relationships.toId, entityId),
               isNotNull(relationships.anchoredText),
               isNull(relationships.deletedAt),
            ),
         );

      const plan = decideEntityAnchorChanges(
         anchoredRelationships,
         refs.anchors,
         isNewVersion,
      );

      if (plan.refusedAnchors.length > 0) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ANCHOR_REFERENCED, {
            anchors: plan.refusedAnchors,
         });
      }

      const changeColumns = {
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      };

      for (const { relationshipId, anchoredText } of plan.changedAnchors) {
         await tx
            .update(relationships)
            .set({ anchoredText, ...changeColumns })
            .where(eq(relationships.id, relationshipId));
      }

      const removed = await tx
         .update(relationships)
         .set({
            // The version this save just made
            anchorRemovedInVersion: sql`(
               SELECT ${entityIndex.version} FROM ${entityIndex}
               WHERE ${entityIndex.id} = ${entityId}
            )`,
            ...changeColumns,
         })
         .where(inArray(relationships.id, plan.anchorRemovedIds))
         .returning({ id: relationships.id, fromId: relationships.fromId });

      const restored = await tx
         .update(relationships)
         .set({ anchorRemovedInVersion: null, ...changeColumns })
         .where(inArray(relationships.id, plan.anchorRestoredIds))
         .returning({ id: relationships.id, fromId: relationships.fromId });

      await recordEvents(tx, [
         ...removed.map(({ id, fromId }): OutboxEvent => ({
            kind: 'relationship.anchor_removed',
            subjectId: id,
            actor,
            payload: { fromId, toId: entityId },
         })),
         ...restored.map(({ id, fromId }): OutboxEvent => ({
            kind: 'relationship.anchor_restored',
            subjectId: id,
            actor,
            payload: { fromId, toId: entityId },
         })),
      ]);

      await removeAnchoredAssociations(tx, {
         relationshipIds: plan.tombstoneIds,
         deletionBatchId,
      });
   },
);
```

Details to know:

- **The user lock.** Lint requires `withUserLock` on every function that writes (`sidekick/require-user-lock`), even one that only `saveEntityRefs` calls. It takes the same lock again in the same transaction, so it does not wait.
- **The version a save removes in** is read in the same statement from `entity_index`: the provider's `saveEntityContent` has already bumped it.
- **The order.** The update runs first, so a refused save stops before it creates any link. The last part, `removeAnchoredAssociations`, is step 5.
- **The anchored text follows the anchor** ([[D304]]): `plan.changedAnchors` writes the new words for each anchor whose words changed, so a move to other words of B is a normal save.

## Step 4.3 — The note routes say whether the save is a new version

`isNewVersion` is required on `SaveEntityRefsPayload`, with no default: nothing is defaulted silently. A note create passes `false`, because a new note has no links to its words yet. A note save passes `bump === 'version'`. Both are in the handlers shown in step 3.3 (`createCreateNoteHandler` and `createSaveNoteHandler`).

**Verify:** unit synergy 190 after step 6's tests. Integration tests are in step 8. Break it once: remove the call to `updateAnchoredRelationships` in `saveEntityRefs`. **10 of the 59 sandbox-notes tests fail.** Put it back. Commit with step 5.

---

# Step 5 — Associations whose anchor is gone

**Goal:** when B drops words that only a `related-to` link points at, the save succeeds and the link goes. Nothing in A relies on those words, so there is nothing to protect.

File: `SYN/src/repository/relationships.ts`:

```ts
/**
 * The columns that turn a live relationship into a tombstone: when it was deleted,
 * and the batch it belongs to (a restore brings back one whole batch).
 */
function createTombstone(deletionBatchId: string) {
   return {
      deletedAt: sql`now()`,
      deletionBatchId,
   };
}
```

Its callers in `createUpdateColumns` and `deleteRelationship` pass `createTombstone(randomUUID())`.

```ts
/** What removeUnheldRelationships needs */
export interface RemoveUnheldRelationshipsPayload {
   /** The live relationships a save left with neither `attached` nor `mentioned` */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
   /** Who saved */
   actor: Actor;
}
```

`removeUnheldRelationships` takes `deletionBatchId` from its payload and passes it to `createTombstone`. Then:

```ts
/** What removeAnchoredAssociations needs */
export interface RemoveAnchoredAssociationsPayload {
   /** The live associations whose anchor the target's save dropped */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
}
```

```ts
/** The system removes these: the target's author changed words, and deleted no link */
const ANCHOR_REMOVED_ACTOR: Actor = { kind: 'system' };
```

```ts
/**
 * Tombstones the associations whose anchored words a save of their target
 * dropped (D302). `attached` and `mentioned` stay as they were, because the
 * source did not change. Each source's `updated_at` moves, and nothing else of
 * the source, so that its readers see that a link is gone.
 */
export const removeAnchoredAssociations = withUserLock(
   async function removeAnchoredAssociations(
      tx: RlsTx,
      payload: RemoveAnchoredAssociationsPayload,
   ): Promise<void> {
      const { relationshipIds, deletionBatchId } = payload;

      const removed = await tx
         .update(relationships)
         .set({
            ...createTombstone(deletionBatchId),
            updatedAt: sql`now()`,
            ...toActorColumns(ANCHOR_REMOVED_ACTOR),
            reason: 'anchor_removed',
         })
         .where(inArray(relationships.id, relationshipIds))
         .returning();

      await tx
         .update(entityIndex)
         .set({ updatedAt: sql`now()` })
         .where(
            and(
               inArray(
                  entityIndex.id,
                  removed.map(({ fromId }) => fromId),
               ),
               isNull(entityIndex.deletedAt),
            ),
         );

      await recordEvents(
         tx,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            actor: ANCHOR_REMOVED_ACTOR,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(tx, {
            removed: relationship,
            actor: ANCHOR_REMOVED_ACTOR,
         });
      }
   },
);
```

File: `SYN/src/repository/entity-refs.ts`. The whole `saveEntityRefs`, final:

```ts
/**
 * Brings Synergy in line with what an entity's content refers to, from the full
 * set of its marks (not the changes), so a repeated save changes nothing and a
 * lost one is repaired by the next. The provider calls it after registerEntity
 * or saveEntityContent, in the same transaction:
 *
 * 1. Brings the live links to the entity's words in line with its anchors, or
 *    refuses the save (updateAnchoredRelationships).
 * 2. Creates the links the save declares, from the entity
 *    (createMentionedRelationships) and to its words
 *    (createAnchoredRelationships), so that their marks name rows that exist.
 * 3. Refuses marks it must refuse (requireAllowedAnchors,
 *    decideEntityMentionRefusal). The error response rolls back the links of
 *    step 2 (D268).
 * 4. Makes `entity_mentions` equal the marks: inserts the new, deletes the gone.
 * 5. Sets `mentioned` on the entity's own live relationships (D291); one that
 *    ends with no holder becomes a tombstone (removeUnheldRelationships).
 *
 * A mark on a tombstone is kept in `entity_mentions` and changes nothing on it.
 *
 * Throws SynergyError `anchor_referenced`, `anchor_not_allowed`,
 * `mention_not_allowed`, `member_not_mentionable`, or what the two create
 * functions throw.
 */
export const saveEntityRefs = withUserLock(async function saveEntityRefs(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { entityId, refs, actor } = payload;
   const mentionedRelationshipIds = refs.mentions.map(
      ({ relationshipId }) => relationshipId,
   );
   // Everything this save removes shares one batch, whichever step removes it
   const deletionBatchId = randomUUID();

   await updateAnchoredRelationships(tx, { ...payload, deletionBatchId });
   await createMentionedRelationships(tx, payload);
   await createAnchoredRelationships(tx, payload);
   await requireAllowedAnchors(tx, payload);

   const mentionedRelationships = await tx
      .select({
         id: relationships.id,
         fromId: relationships.fromId,
         toId: relationships.toId,
         role: relationships.role,
      })
      .from(relationships)
      .where(inArray(relationships.id, mentionedRelationshipIds));

   const refusalErrorCode = decideEntityMentionRefusal(
      entityId,
      mentionedRelationshipIds,
      mentionedRelationships,
   );
   if (refusalErrorCode) {
      throw new SynergyError(refusalErrorCode);
   }

   // reported − stored: the primary key skips the ones already there
   await tx
      .insert(entityMentions)
      .select(
         tx
            .select({
               userId: relationships.userId,
               entityId: sql<string>`${entityId}::uuid`.as('entity_id'),
               relationshipId: relationships.id,
               createdAt: sql<Date>`now()`.as('created_at'),
            })
            .from(relationships)
            .where(inArray(relationships.id, mentionedRelationshipIds)),
      )
      .onConflictDoNothing();

   // stored − reported
   await tx
      .delete(entityMentions)
      .where(
         and(
            eq(entityMentions.entityId, entityId),
            notInArray(entityMentions.relationshipId, mentionedRelationshipIds),
         ),
      );

   // The entity's own live relationships whose flag disagrees with the marks
   const sourceRelationships = await tx
      .select({
         id: relationships.id,
         attached: relationships.attached,
         mentioned: relationships.mentioned,
      })
      .from(relationships)
      .where(
         and(
            eq(relationships.fromId, entityId),
            isNull(relationships.deletedAt),
            sql`${relationships.mentioned} <> ${inArray(relationships.id, mentionedRelationshipIds)}`,
         ),
      );

   const plan = decideEntityMentionChanges(
      sourceRelationships,
      mentionedRelationshipIds,
   );

   await tx
      .update(relationships)
      .set({
         mentioned: inArray(relationships.id, mentionedRelationshipIds),
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(inArray(relationships.id, plan.flipIds));

   await removeUnheldRelationships(tx, {
      relationshipIds: plan.tombstoneIds,
      deletionBatchId,
      actor,
   });
});
```

Details to know:

- **Why not a flag on `removeUnheldRelationships`?** That function sets `mentioned` to false, because the source removed its mark. Here A's mark is still in its text, so the flag stays as it was.
- **One batch for the save.** One save of B can drop an incoming association and an outgoing mention. A restore brings back a whole batch, so both share it ([[D297]]).
- **The link does not come back by itself** when the words do. Only a restore does that (lesson 11).
- **`completeRelationshipRemoval` does nothing here today.** An anchored link is a solo or a member, never a list, and `superseded-by` is a reference so it is never tombstoned here. It stays, because it is the one place that says how a removal ends.
- **The source's `updated_at` moves,** and nothing else of the source. An association has no marks, so the date is the one sign on the source that something happened. Pratik asked why; the answer is that the PRD asks for it, and backlog B34 may remove the write when the links panel shows removed associations from the tombstone itself.

**Verify:** integration (with the tests of step 8): sandbox-notes grows by the tests of the "protects" and "drops" groups. Commit steps 4 and 5 together: `feat(synergy): a save protects referenced words and removes associations to dropped ones`.

---

# Step 6 — The reader sees that the words are gone

**Goal:** when B's new version removes "ships in May", A's reader sees an urgent mark that names the exact problem, not only "changed".

File: `SYN/src/contracts/relationship-marks.ts`:

```ts
/**
 * What happened to a reference's target, strongest first; only the strongest
 * one shows:
 *
 * - `anchor_removed`: a new version removed the words the reference points at.
 *   Confirming "still holds" does not clear it; only the words coming back do.
 * - `changed`: the author flagged a new version since the snapshot.
 * - `edited`: any other save since the snapshot.
 */
export const RELATIONSHIP_MARKS = [
   'anchor_removed',
   'changed',
   'edited',
] as const;
```

File: `SYN/src/api/relationship-staleness.ts`. In `RelationshipStalenessInput`, after `snapshot`:

```ts
   // Whether a new version of the target removed the words it points at
   isAnchorRemoved: boolean;
```

and the three functions:

```ts
/**
 * Decides a relationship's mark and attention by comparing its snapshot with
 * the target's current counters. Pure: no database. A removed anchor wins over
 * both counters. The two counters are independent (a version save keeps
 * `revision`), so the version is checked first and `changed` wins over `edited`.
 *
 * An association, and a `locked` or `unknown` target, get no marks: an urgent dot
 * on a locked target would tell the caller it changed or was deleted.
 */
export function decideRelationshipStaleness(
   input: RelationshipStalenessInput,
): RelationshipStaleness {
   const { kind, state: relationshipState, target } = input;

   if (
      kind !== 'reference' ||
      !RELATIONSHIP_STATES_TO_MARK.includes(relationshipState)
   ) {
      return {};
   }

   const mark = decideMark(input);
   const attention = decideAttention(mark, target.status, relationshipState);

   return {
      mark,
      attention,
   };
}
```

```ts
function decideMark({
   isAnchorRemoved,
   snapshot,
   target,
}: RelationshipStalenessInput): RelationshipMark | undefined {
   if (isAnchorRemoved) {
      return 'anchor_removed';
   }
   if (target.version > snapshot.version) {
      return 'changed';
   }

   return target.revision > snapshot.revision ? 'edited' : undefined;
}
```

```ts
function decideAttention(
   mark: RelationshipMark | undefined,
   targetStatus: EntityStatus,
   relationshipState: RelationshipState,
): RelationshipAttentionLevel | undefined {
   if (
      mark === 'anchor_removed' ||
      mark === 'changed' ||
      relationshipState === 'deleted' ||
      ENTITY_STATUSES_TO_MARK_URGENT.includes(targetStatus)
   ) {
      return 'urgent';
   }

   return mark === 'edited' ? 'standard' : undefined;
}
```

File: `SYN/src/api/relationship.ts`. Both calls of `decideRelationshipStaleness` (`toRelationshipListItem` and `toRollUpItem`) get `isAnchorRemoved: relationship.anchorRemovedInVersion !== null` after `snapshot`:

```ts
      isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
```

**How:** the list and the roll-up already read the row, so they need no new join. **"Still holds" does not clear this mark.** It moves the snapshot to B's new version, but the words are still gone. The mark goes when the words come back (the next save of B that reports the anchor), or when A's author unlinks, which nothing blocks ([[D281]]).

Written by the coach: in `SYN/src/api/relationship-staleness.test.ts`:

```ts
   it('is anchor_removed and urgent whatever the counters say', () => {
      const expected = { mark: 'anchor_removed', attention: 'urgent' };

      expect(decide({ isAnchorRemoved: true })).toEqual(expected);
      expect(
         decide({
            isAnchorRemoved: true,
            target: { version: 3, revision: 4 },
         }),
      ).toEqual(expected);
   });
```

**Verify:** unit synergy 190 (final). Commit: `feat(synergy): show a reference whose anchored words are gone`.

---

# Step 7 — The name sweep, and comments the lesson made false

**Goal:** each mention name has an anchor name of the same form, because "from content" no longer separates the two kinds of declared link: an anchored link is in the content too. The coach did the sweep in one commit, including tests, comments and the live docs. Review it in the PR as `refactor(synergy): pair the mention names with the anchor names`.

| Before | After | Its pair |
| --- | --- | --- |
| `createRelationshipsFromContent` | `createMentionedRelationships` | `createAnchoredRelationships` |
| `CreateRelationshipFromContent`, `createRelationshipFromContentSchema` | `CreateMentionedRelationship`, `createMentionedRelationshipSchema` | `CreateAnchoredRelationship`, `createAnchoredRelationshipSchema` |
| `matchesSoloCreateFromContent` | `matchesMentionedCreate` | `matchesAnchoredCreate` |
| `newRelationships` (payload and both note requests) | `newMentionedRelationships` | `newAnchoredRelationships` |
| `decideEntityMentionFlags` | `decideEntityMentionChanges` | `decideEntityAnchorChanges` |
| `EntityMentionFlagPlan` | `EntityMentionPlan` | `EntityAnchorPlan` |

The error codes already pair, so they stay. The lesson 9 walkthrough keeps the old names: it records what was merged then.

File: `SYN/src/registration/linkable-type.ts`. A comment promised `addAnchor`. It now says:

```ts
 * `resolve` arrives in part 3b. An anchor needs nothing from the provider here:
 * the provider's own save carries it (D301).
```

---

# Step 8 — The scenario tests, the exit check and the PR

**Goal:** every case of the brief's test list has a test, then the code PR. The coach wrote the integration tests at Pratik's ask, step by step as the steps above show.

File: `packages/features/_sandbox/notes/tests/integration/note-anchors.test.ts` (new). It reuses the helpers of `note-mentions.test.ts`:

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import {
   anchorReferencedBodySchema,
   entityReadSchema,
   relationshipsPageSchema,
   TIPTAP_MARK_TYPE_FOR_ANCHOR,
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
} from '@sidekick/synergy/contracts';
import {
   buildLinkableTypeKey,
   createCreateRelationshipHandler,
   createListRelationshipsHandler,
   createMoveRelationshipSnapshotHandler,
   createReadEntityHandler,
   deleteRelationshipHandler,
   type LinkableTypes,
} from '@sidekick/synergy/server';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { FEATURE_KEY } from '../../src';
import { noteSchema } from '../../src/contracts';
import {
   createCreateNoteHandler,
   createSaveNoteHandler,
   LINKABLE_TYPES,
} from '../../src/server';
import { signInAs } from '../helpers';

// A link can point at words of a note: the note's own save carries the anchor
// and declares the link (lesson 10). In these tests A is the source and B the
// target. Every call goes through the real guard, handlers and database; only
// the Supabase session is faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const owner = randomUUID();
const stranger = randomUUID();

// What the features registry builds for the app, from this package's own
// types: the notes package may not import the registry
const LINKABLE: LinkableTypes = new Map(
   LINKABLE_TYPES.map((linkable) => [
      buildLinkableTypeKey(linkable.provider, linkable.type),
      linkable,
   ]),
);

// The same guard options as apps/app's route files
const POST_NOTE = withApiGuard(createCreateNoteHandler(LINKABLE), {
   feature: FEATURE_KEY,
   lockUser: true,
});
const PUT_NOTE = withApiGuard(createSaveNoteHandler(LINKABLE), {
   feature: FEATURE_KEY,
   lockUser: true,
});
const POST_RELATIONSHIP = withApiGuard(
   createCreateRelationshipHandler(LINKABLE),
   { lockUser: true },
);
const LIST_RELATIONSHIPS = withApiGuard(
   createListRelationshipsHandler(LINKABLE),
);
const READ_ENTITY = withApiGuard(createReadEntityHandler(LINKABLE));
const MOVE_SNAPSHOT = withApiGuard(
   createMoveRelationshipSnapshotHandler(LINKABLE),
   { lockUser: true },
);
const DELETE_RELATIONSHIP = withApiGuard(deleteRelationshipHandler, {
   lockUser: true,
});

/** Text under the anchor of one or more links */
const anchored = (text: string, ...relationshipIds: string[]) => ({
   type: 'text',
   text,
   marks: relationshipIds.map((relationshipId) => ({
      type: TIPTAP_MARK_TYPE_FOR_ANCHOR,
      attrs: { relationshipId },
   })),
});

/** Text that mentions a link */
const mentioning = (text: string, relationshipId: string) => ({
   type: 'text',
   text,
   marks: [
      { type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP, attrs: { relationshipId } },
   ],
});

/** A note body with one paragraph: some plain text, then the pieces given */
const bodyOf = (...pieces: object[]) => ({
   type: 'doc',
   content: [
      {
         type: 'paragraph',
         content: [{ type: 'text', text: 'Plain text. ' }, ...pieces],
      },
   ],
});

/** A note the test saves again and again: its id and its last contentSeq */
interface SavedNote {
   id: string;
   contentSeq: number;
}

/** What a save sends beside the title and the body */
interface SaveOptions {
   newMentionedRelationships?: object[];
   newAnchoredRelationships?: object[];
   bump?: 'version' | 'revision';
   baselineContentSeq?: number;
}

function postNote(id: string, body: object, options: SaveOptions = {}) {
   return POST_NOTE(
      new Request('http://localhost/api/sandbox/notes', {
         method: 'POST',
         body: JSON.stringify({ id, title: 'A note', body, ...options }),
      }),
      NO_ROUTE_CONTEXT,
   );
}

async function createNote(): Promise<SavedNote> {
   const id = randomUUID();
   const response = await postNote(id, bodyOf());
   expect(response.status).toBe(201);

   return {
      id,
      contentSeq: noteSchema.parse(await response.json()).contentSeq,
   };
}

/** Saves a note on its last baseline; on 200 the note moves to the new one */
async function save(
   note: SavedNote,
   body: object,
   options: SaveOptions = {},
): Promise<Response> {
   const response = await PUT_NOTE(
      new Request(`http://localhost/api/sandbox/notes/${note.id}`, {
         method: 'PUT',
         body: JSON.stringify({
            title: 'A note',
            body,
            baselineContentSeq: note.contentSeq,
            ...options,
         }),
      }),
      { params: Promise.resolve({ id: note.id }) },
   );
   if (response.status === 200) {
      note.contentSeq = noteSchema.parse(
         await response.clone().json(),
      ).contentSeq;
   }

   return response;
}

/** Links A to words of B, in a save of B */
async function anchorLink(
   source: SavedNote,
   target: SavedNote,
   text = 'ships in May',
   type = 'cites',
): Promise<string> {
   const id = randomUUID();
   const response = await save(target, bodyOf(anchored(text, id)), {
      newAnchoredRelationships: [{ role: 'solo', id, fromId: source.id, type }],
   });
   expect(response.status).toBe(200);

   return id;
}

async function postRelationship(body: object): Promise<void> {
   const response = await POST_RELATIONSHIP(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);
}

/** A's outgoing links, as the API lists them */
async function listOutgoing(entityId: string) {
   const response = await LIST_RELATIONSHIPS(
      new Request(
         `http://localhost/api/synergy/entities/${entityId}/relationships?direction=out`,
      ),
      { params: Promise.resolve({ id: entityId }) },
   );
   expect(response.status).toBe(200);

   return relationshipsPageSchema.parse(await response.json()).relationships;
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function storedRelationship(id: string) {
   const [row] = await testAdminDb`
      SELECT
         role, from_id, to_id, parent_id, type, attached, mentioned,
         anchored_text, anchor_removed_in_version, to_version, to_revision,
         deleted_at IS NOT NULL AS deleted, deletion_batch_id,
         actor_kind, reason
      FROM relationships
      WHERE id = ${id}
   `;

   return row;
}

async function storedCounters(entityId: string) {
   const [row] = await testAdminDb`
      SELECT version, revision, content_seq, updated_at FROM entity_index
      WHERE id = ${entityId}
   `;

   return row;
}

async function relationshipEventKinds(
   relationshipId: string,
): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${relationshipId} ORDER BY id
   `;

   return rows.map((row) => row.kind);
}

async function errorCode(response: Response): Promise<string> {
   const body: { code: string } = await response.json();
   return body.code;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'anchors-owner@example.com'),
         (${stranger}, 'anchors-stranger@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${FEATURE_KEY}), (${stranger}, ${FEATURE_KEY})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('a note save links another note to its words', () => {
   it('creates an attached link with the text and the new version and revision of the note', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await anchorLink(a, b);

      const counters = await storedCounters(b.id);
      expect(await storedRelationship(id)).toMatchObject({
         role: 'solo',
         from_id: a.id,
         to_id: b.id,
         type: 'cites',
         attached: true,
         mentioned: false,
         anchored_text: 'ships in May',
         anchor_removed_in_version: null,
         to_version: counters?.version,
         to_revision: counters?.revision,
      });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);

      // The save that made the link is not a change since the link was made
      const [item] = await listOutgoing(a.id);
      expect(item).toMatchObject({ id, anchoredText: 'ships in May' });
      expect(item?.mark).toBeUndefined();
   });

   it('adds a member to a list of the other note', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const c = await createNote();
      const listId = randomUUID();
      await postRelationship({
         role: 'list',
         id: listId,
         fromId: a.id,
         type: 'cites',
         members: [{ id: randomUUID(), toId: c.id }],
      });

      const id = randomUUID();
      const options = {
         newAnchoredRelationships: [{ role: 'member', id, parentId: listId }],
      };
      const body = bodyOf(anchored('ships in May', id));

      expect((await save(b, body, options)).status).toBe(200);
      expect((await save(b, body, options)).status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         role: 'member',
         parent_id: listId,
         from_id: a.id,
         to_id: b.id,
         type: 'cites',
         anchored_text: 'ships in May',
      });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('creates the link with the note itself, and a repeat writes nothing', async () => {
      signInAs(owner);
      const a = await createNote();
      const noteId = randomUUID();
      const id = randomUUID();
      const create = () =>
         postNote(noteId, bodyOf(anchored('ships in May', id)), {
            newAnchoredRelationships: [
               { role: 'solo', id, fromId: a.id, type: 'cites' },
            ],
         });

      expect((await create()).status).toBe(201);
      expect((await create()).status).toBe(201);
      expect(await storedRelationship(id)).toMatchObject({ to_id: noteId });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('writes neither the text nor the link on an old baseline, and accepts the save on the new one', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const oldBaseline = b.contentSeq;
      await save(b, bodyOf());

      const id = randomUUID();
      const body = bodyOf(anchored('ships in May', id));
      const newAnchoredRelationships = [
         { role: 'solo', id, fromId: a.id, type: 'cites' },
      ];
      const stale = await save(b, body, {
         newAnchoredRelationships,
         baselineContentSeq: oldBaseline,
      });

      expect(stale.status).toBe(409);
      expect(await errorCode(stale)).toBe('stale_content');
      expect(await storedRelationship(id)).toBeUndefined();

      const fresh = await save(b, body, { newAnchoredRelationships });
      expect(fresh.status).toBe(200);
      expect(await storedRelationship(id)).toBeDefined();
   });

   it('accepts a repeated declaration, and refuses its id for another source', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const other = await createNote();
      const id = await anchorLink(a, b);
      const body = bodyOf(anchored('ships in May', id));
      const declare = (fromId: string) => ({
         newAnchoredRelationships: [
            { role: 'solo', id, fromId, type: 'cites' },
         ],
      });

      expect((await save(b, body, declare(a.id))).status).toBe(200);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);

      const taken = await save(b, body, declare(other.id));
      expect(taken.status).toBe(409);
      expect(await errorCode(taken)).toBe('id_in_use');
   });

   it('lets the source mention the link in its text, and it stays one link', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await anchorLink(a, b);

      const response = await save(a, bodyOf(mentioning('the date', id)));

      expect(response.status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         attached: true,
         mentioned: true,
         anchored_text: 'ships in May',
      });
      expect(await listOutgoing(a.id)).toHaveLength(1);
   });
});

describe('a note save refuses an anchor it may not have', () => {
   it('refuses anchored text pasted into another note, a link to the whole note, and an unknown id', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const c = await createNote();
      const pasted = await anchorLink(a, b);
      const whole = randomUUID();
      await postRelationship({ id: whole, fromId: a.id, toId: c.id });

      for (const id of [pasted, whole, randomUUID()]) {
         const response = await save(c, bodyOf(anchored('words', id)));
         expect(response.status).toBe(422);
         expect(await errorCode(response)).toBe('anchor_not_allowed');
      }
   });

   it('refuses an anchor on a link of another user', async () => {
      signInAs(stranger);
      const foreign = await anchorLink(await createNote(), await createNote());

      signInAs(owner);
      const response = await save(
         await createNote(),
         bodyOf(anchored('words', foreign)),
      );

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('anchor_not_allowed');
   });

   it('refuses a declared link with no anchor, and keeps nothing of the save', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const before = await storedCounters(b.id);
      const id = randomUUID();

      const response = await save(b, bodyOf(), {
         newAnchoredRelationships: [{ role: 'solo', id, fromId: a.id }],
      });

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('relationship_not_anchored');
      expect(await storedRelationship(id)).toBeUndefined();
      expect(await storedCounters(b.id)).toEqual(before);
   });

   it.each(['cites', 'related-to'])(
      'refuses a link of type %s from the note to its own words',
      async (type) => {
         signInAs(owner);
         const b = await createNote();
         const id = randomUUID();

         const response = await save(b, bodyOf(anchored('words', id)), {
            newAnchoredRelationships: [
               { role: 'solo', id, fromId: b.id, type },
            ],
         });

         expect(response.status).toBe(422);
         expect(await errorCode(response)).toBe('self_relationship');
      },
   );

   it('answers 400 for `superseded-by`, a `toId`, or an anchor whose id is not a uuid', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = randomUUID();
      const declared = { role: 'solo', id, fromId: a.id };
      const body = bodyOf(anchored('words', id));

      for (const link of [
         { ...declared, type: 'superseded-by' },
         { ...declared, toId: b.id },
      ]) {
         const response = await save(b, body, {
            newAnchoredRelationships: [link],
         });
         expect(response.status).toBe(400);
      }

      const badId = await save(b, bodyOf(anchored('words', 'not-a-uuid')));
      expect(badId.status).toBe(400);
   });
});

describe('a note save protects the words a reference relies on', () => {
   it('refuses a revision that drops them, names the link, and writes nothing', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await anchorLink(a, b);
      const before = await storedCounters(b.id);

      const response = await save(b, bodyOf());

      expect(response.status).toBe(409);
      expect(anchorReferencedBodySchema.parse(await response.json())).toEqual({
         code: 'anchor_referenced',
         anchors: [
            { relationshipId: id, fromId: a.id, anchoredText: 'ships in May' },
         ],
      });
      expect(await storedCounters(b.id)).toEqual(before);
   });

   it('follows the anchor when its words change, or when it moves to other words', async () => {
      signInAs(owner);
      const b = await createNote();
      const id = await anchorLink(await createNote(), b);

      for (const text of ['ships in June', 'release date: May 12']) {
         const response = await save(b, bodyOf(anchored(text, id)));
         expect(response.status).toBe(200);
         expect(await storedRelationship(id)).toMatchObject({
            anchored_text: text,
            anchor_removed_in_version: null,
         });
      }
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('lets a new version remove them once, and restores the link when they come back', async () => {
      signInAs(owner);
      const b = await createNote();
      const id = await anchorLink(await createNote(), b);

      expect((await save(b, bodyOf(), { bump: 'version' })).status).toBe(200);
      const removedIn = (await storedCounters(b.id))?.version;
      expect(await storedRelationship(id)).toMatchObject({
         deleted: false,
         anchored_text: 'ships in May',
         anchor_removed_in_version: removedIn,
      });

      // Later saves of either kind are not refused and don't move the version
      expect((await save(b, bodyOf())).status).toBe(200);
      expect((await save(b, bodyOf(), { bump: 'version' })).status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         anchor_removed_in_version: removedIn,
      });

      const back = bodyOf(anchored('ships in June', id));
      expect((await save(b, back)).status).toBe(200);
      expect((await save(b, back)).status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         anchored_text: 'ships in June',
         anchor_removed_in_version: null,
      });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.anchor_removed',
         'relationship.anchor_restored',
      ]);
   });

   it('lets a revision drop them after the source unlinks', async () => {
      signInAs(owner);
      const b = await createNote();
      const id = await anchorLink(await createNote(), b);

      const deleted = await DELETE_RELATIONSHIP(
         new Request(`http://localhost/api/synergy/relationships/${id}`, {
            method: 'DELETE',
         }),
         { params: Promise.resolve({ id }) },
      );
      expect(deleted.status).toBe(200);

      expect((await save(b, bodyOf())).status).toBe(200);
   });
});

describe('a note save drops the words an association points at', () => {
   it.each(['revision', 'version'] as const)(
      'tombstones the association in a new %s, as the system, and changes only the date of its source',
      async (bump) => {
         signInAs(owner);
         const a = await createNote();
         const b = await createNote();
         const id = await anchorLink(a, b, 'ships in May', 'related-to');
         await save(a, bodyOf(mentioning('the date', id)));
         const before = await storedCounters(a.id);

         expect((await save(b, bodyOf(), { bump })).status).toBe(200);

         expect(await storedRelationship(id)).toMatchObject({
            deleted: true,
            attached: true,
            mentioned: true,
            actor_kind: 'system',
            reason: 'anchor_removed',
            anchor_removed_in_version: null,
         });
         expect(await relationshipEventKinds(id)).toEqual([
            'relationship.created',
            'relationship.deleted',
         ]);
         expect(await listOutgoing(a.id)).toEqual([]);

         const after = await storedCounters(a.id);
         expect(after).toEqual({ ...before, updated_at: after?.updated_at });
         expect(after?.updated_at.getTime()).toBeGreaterThan(
            before?.updated_at.getTime(),
         );
      },
   );

   it('does not bring the association back when the anchor comes back', async () => {
      signInAs(owner);
      const b = await createNote();
      const id = await anchorLink(
         await createNote(),
         b,
         'ships in May',
         'related-to',
      );
      await save(b, bodyOf());

      const back = await save(b, bodyOf(anchored('ships in May', id)));

      expect(back.status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({ deleted: true });
   });

   it('removes nothing when the same save would break a reference', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const association = randomUUID();
      const reference = randomUUID();
      await save(b, bodyOf(anchored('ships in May', association, reference)), {
         newAnchoredRelationships: [
            {
               role: 'solo',
               id: association,
               fromId: a.id,
               type: 'related-to',
            },
            { role: 'solo', id: reference, fromId: a.id, type: 'cites' },
         ],
      });

      expect((await save(b, bodyOf())).status).toBe(409);
      expect(await storedRelationship(association)).toMatchObject({
         deleted: false,
      });
   });

   it('puts everything one save removes in one batch', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const incoming = randomUUID();
      const outgoing = randomUUID();
      await save(
         b,
         bodyOf(
            anchored('ships in May', incoming),
            mentioning('see also', outgoing),
         ),
         {
            newMentionedRelationships: [
               { id: outgoing, toId: a.id, type: 'related-to' },
            ],
            newAnchoredRelationships: [
               { role: 'solo', id: incoming, fromId: a.id, type: 'related-to' },
            ],
         },
      );

      expect((await save(b, bodyOf())).status).toBe(200);

      const rows = await Promise.all(
         [incoming, outgoing].map(storedRelationship),
      );
      expect(rows.map((row) => row?.deleted)).toEqual([true, true]);
      expect(rows[0]?.deletion_batch_id).toBe(rows[1]?.deletion_batch_id);
   });
});

describe('a reader of the source sees that the words are gone', () => {
   async function rollUpOf(entityId: string) {
      const response = await READ_ENTITY(
         new Request(`http://localhost/api/synergy/entities/${entityId}`),
         { params: Promise.resolve({ id: entityId }) },
      );
      expect(response.status).toBe(200);

      return entityReadSchema.parse(await response.json()).rollUp;
   }

   it('marks the reference in the list and the roll-up until the words come back', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const id = await anchorLink(a, b);
      const removed = { mark: 'anchor_removed', attention: 'urgent' };

      await save(b, bodyOf(), { bump: 'version' });
      expect(await listOutgoing(a.id)).toMatchObject([{ id, ...removed }]);
      expect(await rollUpOf(a.id)).toEqual({
         attention: 'urgent',
         relationshipIds: [id],
      });

      // "Still holds" accepts B's new version, but the words are still gone
      const counters = await storedCounters(b.id);
      const confirmed = await MOVE_SNAPSHOT(
         new Request(
            `http://localhost/api/synergy/relationships/${id}/snapshot`,
            {
               method: 'PATCH',
               body: JSON.stringify({
                  toVersion: counters?.version,
                  toRevision: counters?.revision,
               }),
            },
         ),
         { params: Promise.resolve({ id }) },
      );
      expect(confirmed.status).toBe(200);
      expect(await listOutgoing(a.id)).toMatchObject([{ id, ...removed }]);

      // The words are back: only the edit that brought them back shows
      await save(b, bodyOf(anchored('ships in May', id)));
      expect(await listOutgoing(a.id)).toMatchObject([
         { id, mark: 'edited', attention: 'standard' },
      ]);
   });

   it('keeps a list and its other members when one association in it goes', async () => {
      signInAs(owner);
      const a = await createNote();
      const b = await createNote();
      const listId = randomUUID();
      const otherMember = randomUUID();
      await postRelationship({
         role: 'list',
         id: listId,
         fromId: a.id,
         type: 'related-to',
         members: [{ id: otherMember, toId: (await createNote()).id }],
      });
      const id = randomUUID();
      await save(b, bodyOf(anchored('ships in May', id)), {
         newAnchoredRelationships: [{ role: 'member', id, parentId: listId }],
      });

      expect((await save(b, bodyOf())).status).toBe(200);

      const rows = await Promise.all(
         [id, listId, otherMember].map(storedRelationship),
      );
      expect(rows.map((row) => row?.deleted)).toEqual([true, false, false]);
   });
});
```

**How:** every scenario goes through the real guard and handlers. The five groups are: a save links another note to its words; a save refuses an anchor it may not have; a save protects the words a reference relies on; a save drops the words an association points at; a reader of the source sees that the words are gone.

## Verify step 8

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core **43**, synergy **199**, sandbox-notes **59**, sandbox-tasks **11**; unit synergy **190**. Run the closing check.

Break it once more: remove the call to `requireAllowedAnchors` and see the `anchor_not_allowed` tests fail. Put it back.

Open the code PR `feat(synergy): links to words of a note, protected by its saves`. Its `checks` job green in CI is the exit check. Deploy order: migration `0021` before the new code.

---

# After the lesson

1. The squash-merged PR is [sidekick#101](https://github.com/mehtapratik/sidekick/pull/101). The plan row of lesson 10 is ✅. It builds what the restore of lesson 11 stands on.
2. The dev database is migrated through Synergy `0021`. Tests: integration core 43, synergy 199, sandbox-notes 59, sandbox-tasks 11; unit synergy 190.
3. What stays open:
   - **Lesson 11's restore must know whether an anchor is still in the target.** A tombstone can't be updated, so a save of B can't record that the anchor went while the link was unlinked. Decide at the planning of lesson 11 whether the restore re-checks B's body or an `entity_anchors` table answers it.
   - **B33** (choose words at both ends of a link, a guided flow) and **B34** (show the associations a target removed, and drop the `updated_at` write) in [[backlogged-unplanned]].
   - **B32** (explain a blocked delete), **direct mentions** (Tiptap nodes, not marks), and **`LINKABLE_TYPES`** copied into the integration test files.
   - **The editor** and its merge on 409 are decided at Checkpoint 3a.
