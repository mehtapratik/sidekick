---
publish: true
id: build.phase-3.lesson-9
title: "Synergy Lesson 9 Walkthrough: Save Call, Mentions"
created: 2026-12-22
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
   - "[[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/00-brief]]"
---

> **Post note (2026-12-25):** [[04-phases/03-synergy/00-lessons/lesson-11-delete-and-restore/01-walkthrough|Lesson 11]] dropped the `entity_mentions` table ([[D314]]; migration `0022`), because no application code read it. `relationships.mentioned` stays and works as described here. The code below shows the lesson as it was merged.

> **Post note (2026-12-30):** Synergy now has one folder for each noun and one file for each operation ([[D332]]). This page keeps the code and the paths of the lesson, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|one page]] says where each file is now. Follow the lessons in order, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|lesson 14]] brings your code to the code of today.

<span id="synergy-lesson-9-walkthrough--save-call-mentions"></span>

This guide reproduces [[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/00-brief|lesson 9]] of [[04-phases/03-synergy/00-plan|Phase 3]] step by step. Until now a link was something a user made in a panel. This lesson lets a link live in a note's text: a word in the note carries a **mark** that names a relationship, and every save of the note tells Synergy which relationships its body mentions. Synergy keeps its own record equal to that list, creates the links the save declares, and removes a link once nothing holds it.

You build: a pure reader of the marks (`extractRefs`) and the contracts around it; the two cycle graphs; the `entity_mentions` table and one tombstone rule; the save's comparison (`saveEntityRefs`) and the note routes that report their marks; links created from content; and the scenario tests.

It implements [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]], the "one save call, reporting the current set" decision of [[03-system-design/functional-design/04-synergy/anchors-in-content|Anchors in content]], and the overview's Write path ("Save content" steps 5 and 6, "Link from content") ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]). Anchors and block ids are lesson 10.

It shipped as [sidekick#97](https://github.com/mehtapratik/sidekick/pull/97), one squash-merged PR from the branch `feat/synergy/save-mentions`, built in six segments. What was learned along the way is in [[04-phases/03-synergy/00-lessons/lesson-9-save-mentions/02-notes|the notes]].

Run every command from the Sidekick repo root (`~/Projects/sidekick`) unless a step says otherwise.

## How to read this page

- **Each file appears once, in its final form, at the step that first needs it.** A file that several segments extend (such as `repository/relationships.ts` or `repository/entity-refs.ts`) is shown one declaration at a time, or in full with a note on which part belongs to a later segment. Type the later part when you reach its segment, or type the final form at once: the tests of the earlier segment still pass unless the step says otherwise.
- **Imports.** In a file that already exists, add the imports your editor offers and remove the ones the linter calls unused; Prettier sorts them. A new file is shown with its imports.
- **Paths.** `SYN` below means `packages/platform/synergy`. Every path in a step is written in full.
- **Counts.** The test counts come from the segment Handovers in the brief. They are the counts after each segment.
- **Who typed what.** Pratik typed the production code of segments 1 to 5, and the comparison SQL of segment 4 and the walk of segment 2 in particular. The coach (Claude) wrote the tests that the steps mark "written by the coach": the cycle tests of segment 2, the plan tests of segment 3, the integration tests of segments 4 and 5, and all of segment 6, where no production code changed. The Handovers do not record who wrote the unit tests of segment 1 and 4; this page does not claim it.

## Where the build differs from the brief

The brief's "Decisions settled before the segments" already replaced its Steps in some places (one `saveEntityRefs` function, the route extracts the marks, a new link has no `fromId`). The segments then changed these things:

- **Names.** The file is `entity-refs.ts`, not `refs.ts`; the mark constant is `TIPTAP_MARK_TYPE_FOR_RELATIONSHIP`; the new-link schema is `createRelationshipFromContentSchema` (the brief said `newRelationshipFromContentSchema`). `createRelationship` takes a required `holder: 'attached' | 'mentioned'`, not an optional `held`. The replay rule is `matchesSoloCreateFromContent`, not `matchesContentCreate`.
- **The tombstone rule has two parts.** `isRelationshipUnheld(next)` says the row ends with neither holder. A write applies it only when it changed a holder. The brief's `!changesNothing && …` would tombstone a tombstone again on a `{ label }` change.
- **The comparison is not one `UPDATE`.** `relationships_live_check` is checked for each row inside a statement and cannot be deferred, so a row that loses its last holder fails if one `UPDATE` clears `mentioned` first. The save reads the rows whose flag disagrees, then flips the survivors and tombstones the rest in two statements.
- **The uuid check is in the body's schema**, not in a second parse in the route, so a bad mark answers 400 with `issues`.
- **"Refusals first, writes after" does not hold for the marks.** The declared links are created before the marks are checked, so their marks name rows that exist. The error response rolls the links back ([[D268]]).
- **A repeated note `POST` compares its declared links too**, because a mark holds only a link's id.
- **A declared link with a `fromId` answers 400, not 422** (the schema is strict). [[D292]]'s text said 422 and is corrected.
- **`createCreateNoteHandler(linkableTypes)` and `createSaveNoteHandler(linkableTypes)`** replace `createNote` and `saveNote`, as Synergy's own handlers take the registry's map. `updateNote` was split out of the save handler, beside `insertNote`.

## Before you start

The branch comes from `main` after lesson 8 merged. The dev database is migrated through Synergy `0019`.

```bash
git switch main && git pull
git switch -c feat/synergy/save-mentions
pnpm install
pnpm test:integration --output-logs=errors-only
```

Expected: green. `--output-logs=errors-only` hides the pass counts. To see them:

```bash
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

At this point: **core 41, synergy 189, sandbox-notes 11, sandbox-tasks 11**. The Synergy unit tests (`pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`) count **117**.

Every segment's Verify ends with the closing check:

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm prettier:check
```

Expected: every task passes and Prettier is clean. `next build` catches route typing that `typecheck` misses.

Four rules from the brief decide what the code does:

1. **A save sends the current set, not the changes.** The route reads every `relationship` mark in the body and Synergy compares that set with what it stored. A repeated save changes nothing, and a lost save is repaired by the next one.
2. **A link has two holders**, `attached` (the source holds it outside its text) and `mentioned` (the source's text has a mark for it). Both describe the source. Only a save writes `mentioned`. A link with neither holder is a tombstone ([[D291]], [[D297]]).
3. **A source mentions only a `solo` or a `list`, never a `member`** ([[D290]]). A target's mark is for display only: it never sets `mentioned`.
4. **A link made from the source's text is created in that save**, as `mentioned: true, attached: false`. A link made from the target's text is a `POST`, then the target's save ([[D292]]).

---

## Segment 1 — the mark, `extractRefs` and the save contracts

**Goal:** a pure, unit-tested way to read the marks out of a note body, and the zod shapes the save path needs. No database change.

### Step 1.1 — the concept, shown

> **What and why:** a Tiptap document is a tree, and a link in text is a mark on a text node. Look at one before you write code that walks it.

A note body is JSON. Nodes (`doc`, `paragraph`, `text`) hold `content`; a `text` node holds `marks`; a mark has a `type` and `attrs`. This paragraph has one marked word:

```json
{
   "type": "doc",
   "content": [
      {
         "type": "paragraph",
         "content": [
            { "type": "text", "text": "See " },
            {
               "type": "text",
               "text": "the pricing note",
               "marks": [
                  {
                     "type": "relationship",
                     "attrs": { "relationshipId": "4f6d3c1e-0b9a-4d52-8c7e-2a1f9b6e5d10" }
                  }
               ]
            }
         ]
      }
   ]
}
```

**How:** a mark sits on each text node it covers, so it has no start or end tag. The same word can carry `relationship` and `bold` at once, which a node could not do. The mark is named `relationship` (one noun in code, [[D277]]) and not `link`, because Tiptap's own `link` mark holds a URL and would collide in the editor later.

### Step 1.2 — `extractRefs`

> **What and why:** one function every provider uses to turn a body into the ids it mentions. It never throws and does not check the ids.

File: `SYN/src/contracts/entity-refs.ts` (new)

```ts
import { z } from 'zod';

/**
 * The Tiptap mark that links a stretch of text to a relationship. Not `link`:
 * Tiptap's own `link` mark is for URLs (D277: one noun in code).
 */
export const TIPTAP_MARK_TYPE_FOR_RELATIONSHIP = 'relationship';

/**
 * What an entity's content refers to, as a save reports it to Synergy: every
 * relationship its marks name. Lesson 10 adds block and anchor ids.
 */
export const entityRefsSchema = z.object({
   relationshipIds: z.array(z.uuid()),
});

/** What an entity's content refers to */
export interface EntityRefs extends z.infer<typeof entityRefsSchema> {}

// Any JSON value read as a Tiptap node. A missing or malformed `marks` or
// `content` reads as empty, so a strange document gives fewer ids, never an
// error.
const tiptapNodeSchema = z.object({
   marks: z.array(z.unknown()).catch([]),
   content: z.array(z.unknown()).catch([]),
});

const tiptapMarkSchemaForRelationship = z.object({
   type: z.literal(TIPTAP_MARK_TYPE_FOR_RELATIONSHIP),
   attrs: z.object({ relationshipId: z.string() }),
});

// The relationship ids a node and its descendants name, in document order,
// with repeats
function collectRelationshipIds(value: unknown): string[] {
   const node = tiptapNodeSchema.safeParse(value);
   if (!node.success) return [];

   const ownIds = node.data.marks.flatMap((mark) => {
      const relationshipMark = tiptapMarkSchemaForRelationship.safeParse(mark);
      return relationshipMark.success
         ? [relationshipMark.data.attrs.relationshipId]
         : [];
   });
   return [...ownIds, ...node.data.content.flatMap(collectRelationshipIds)];
}

/**
 * Reads the refs out of an entity's content: each relationship id once, in
 * the order it first appears. Walks any JSON and never throws; it does not
 * check the ids, so the caller parses the result with `entityRefsSchema`.
 */
export function extractRefs(content: unknown): EntityRefs {
   return { relationshipIds: [...new Set(collectRelationshipIds(content))] };
}
```

File: `SYN/src/contracts/index.ts`. Add to the exports:

```ts
export {
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
   entityRefsSchema,
   type EntityRefs,
   extractRefs,
} from './entity-refs';
```

**How:** `tiptapNodeSchema` reads any JSON as a node with `marks` and `content` lists; a malformed one reads as empty (`.catch([])`), so a strange document gives fewer ids and never an error. That is why the schema must not be reused as a validator. `extractRefs` collects the ids in document order and a `Set` keeps each once. The result is an array, because zod and JSON need one and segment 4's SQL takes one.

### Step 1.3 — unit tests for `extractRefs`

File: `SYN/src/contracts/entity-refs.test.ts` (new)

```ts
import { describe, expect, it } from 'vitest';

import { extractRefs, TIPTAP_MARK_TYPE_FOR_RELATIONSHIP } from './entity-refs';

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

const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });

const doc = (...content: unknown[]) => ({ type: 'doc', content });

describe('extractRefs', () => {
   it('finds nothing in an empty document', () => {
      expect(extractRefs({ type: 'doc' })).toEqual({ relationshipIds: [] });
      expect(extractRefs(doc())).toEqual({ relationshipIds: [] });
   });

   it('reads the id of one marked word', () => {
      const body = doc(
         paragraph(
            { type: 'text', text: 'See ' },
            linkedText('pricing', first),
         ),
      );
      expect(extractRefs(body)).toEqual({ relationshipIds: [first] });
   });

   it('gives an id once, in the order it first appears', () => {
      const body = doc(
         paragraph(linkedText('pricing', second)),
         paragraph(linkedText('roadmap', first)),
         paragraph(linkedText('pricing again', second)),
      );
      expect(extractRefs(body)).toEqual({ relationshipIds: [second, first] });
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
      expect(extractRefs(body)).toEqual({ relationshipIds: [first, second] });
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
      expect(extractRefs(body)).toEqual({ relationshipIds: [first] });
   });

   it('ignores a relationship mark without attrs', () => {
      const body = doc(
         paragraph({
            type: 'text',
            text: 'broken',
            marks: [{ type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP }],
         }),
      );
      expect(extractRefs(body)).toEqual({ relationshipIds: [] });
   });

   it('gives no ids for input that is not an object', () => {
      for (const input of [null, undefined, 'doc', 42, [doc()]]) {
         expect(extractRefs(input)).toEqual({ relationshipIds: [] });
      }
   });

   it('returns the id as written: checking it is the caller’s job', () => {
      const body = doc(paragraph(linkedText('odd', 'not-a-uuid')));
      expect(extractRefs(body)).toEqual({ relationshipIds: ['not-a-uuid'] });
   });
});
```

### Step 1.4 — the new-link schema

> **What and why:** a save may declare new links. A declared link has no `fromId`, because its source is always the saved entity, so a strict object refuses a body that sends one.

File: `SYN/src/contracts/relationship.ts`. Add below `CreateRelationshipRequest`:

```ts
/**
 * A new link a save declares from its content (D292): always solo, and its
 * source is always the saved entity, so it has no `fromId`. Strict, so a body
 * that sends `fromId` is refused (400), never quietly ignored.
 */
export const createRelationshipFromContentSchema = z.strictObject({
   // Client-generated, and also the `relationshipId` of the body's mark
   id: z.uuid(),
   toId: z.uuid(),
   // A supersede is a workflow, never a mark in content (D293)
   type: z
      .string()
      .min(1)
      .refine((type) => type !== SUPERSEDED_BY_RELATIONSHIP_TYPE)
      .default('untyped'),
   label: relationshipLabelSchema.optional(),
});
```

```ts
/** A new link a save declares from its content */
export interface CreateRelationshipFromContent extends z.infer<
   typeof createRelationshipFromContentSchema
> {}
```

File: `SYN/src/contracts/index.ts`. Add `createRelationshipFromContentSchema` and `type CreateRelationshipFromContent` to the export from `./relationship`.

File: `SYN/src/contracts/relationship.test.ts`. Import `createRelationshipFromContentSchema` and add:

```ts
describe('createRelationshipFromContentSchema', () => {
   const parseNew = (body: unknown) =>
      createRelationshipFromContentSchema.safeParse(body);

   it('gives a link without a type the type `untyped`', () => {
      expect(parseNew({ id, toId }).data).toEqual({
         id,
         toId,
         type: 'untyped',
      });
   });

   it('refuses a `fromId`: the source is always the saved entity', () => {
      expect(parseNew({ id, fromId, toId }).success).toBe(false);
   });

   it('refuses `superseded-by`: a supersede is never a mark', () => {
      expect(parseNew({ id, toId, type: 'superseded-by' }).success).toBe(false);
   });
});
```

### Step 1.5 — the three error codes

> **What and why:** three refusals of a well-formed save, each its own 422 code ([[D287]]).

File: `SYN/src/contracts/errors.ts`. Add to `SYNERGY_ERROR_CODE`:

```ts
   MENTION_NOT_ALLOWED: 'mention_not_allowed',
   MEMBER_NOT_MENTIONABLE: 'member_not_mentionable',
   RELATIONSHIP_NOT_MENTIONED: 'relationship_not_mentioned',
```

and to `SYNERGY_ERROR_STATUS`:

```ts
   [SYNERGY_ERROR_CODE.MENTION_NOT_ALLOWED]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.MEMBER_NOT_MENTIONABLE]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_MENTIONED]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
```

| Code | Means |
| ---- | ----- |
| `mention_not_allowed` | a mark names a relationship the caller cannot see, or one with neither end at this entity |
| `member_not_mentionable` | a source mark names a list member ([[D290]]) |
| `relationship_not_mentioned` | a declared link has no mark in the body |

### Step 1.6 — the note requests carry the new links

File: `packages/features/_sandbox/notes/src/contracts.ts`. Add `newRelationships` to both request schemas (the file's final form, with `noteBodySchema`, is shown in step 4.5):

```ts
/** What `POST /api/sandbox/notes` accepts */
export const createNoteRequestSchema = z.object({
   // Client-generated, so the editor knows the id before the first save
   id: z.uuid(),
   title: z.string().trim().min(1).max(200),
   body: noteBodySchema,
   // The links this save creates from the body's marks (D292). The marks
   // themselves are read from the body on the server, never sent apart.
   newRelationships: z.array(createRelationshipFromContentSchema).default([]),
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
   newRelationships: z.array(createRelationshipFromContentSchema).default([]),
});
```

**How:** the client sends only the new links. The route reads the marks from the body it stores, so the set can never differ from the content ([[D292]]). The routes ignore `newRelationships` until segment 5.

### Verify segment 1

```bash
pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only
```

Expected: **synergy unit 128** (117 + 8 `extractRefs` + 3 schema). Integration is unchanged (core 41, synergy 189, sandbox-notes 11, sandbox-tasks 11). Run the closing check. Commit and push: `feat(synergy): a pure function reads relationship marks from content`.

---

## Segment 2 — two cycle graphs

**Goal:** a `superseded-by` link is checked only against `superseded-by` links, and any other reference only against other references ([[D295]]). Pratik typed the walk; the coach wrote the tests.

### Step 2.1 — the concept, shown

> **What and why:** one graph refuses a real case. Draw both graphs before you change the query.

"Pricing v2 `derived-from` Pricing v1", then "v1 `superseded-by` v2". With one graph the new edge v1 → v2 plus the existing v2 → v1 is a loop, and the create answers `cycle`. With two graphs the `superseded-by` graph has only v1 → v2, so there is no loop. "A `superseded-by` B", then "B `superseded-by` A" is still a loop inside the `superseded-by` graph and still answers `cycle`.

### Step 2.2 — `wouldCloseCycle` takes the new edge's type

File: `SYN/src/repository/cycle-check.ts`

```ts
import { sql } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from '../contracts/relationship-type';

/** The two ends of a reference about to be created or retyped */
export interface ReferenceEnds {
   /** The entity the reference starts at */
   fromId: string;
   /** The entity the reference points to */
   toId: string;
}

/**
 * True when the new reference of `type` would close a loop: a path of live
 * references in the same graph already leads from its target back to its
 * source. There are two graphs (D295): `superseded-by` links, and every other
 * reference. So "B derived-from A, then A superseded-by B" is allowed, while
 * a loop inside either graph is not. Associations are never walked, so they
 * may cycle.
 */
export async function wouldCloseCycle(
   tx: RlsTx,
   ends: ReferenceEnds,
   type: string,
): Promise<boolean> {
   const { fromId, toId } = ends;

   // The walk starts from the edges leaving the target, so it can't see that
   // an entity linked to itself is already a loop
   if (fromId === toId) {
      return true;
   }

   // One condition for both parts of the walk, so they can't walk different graphs
   const isInSameGraph =
      type === SUPERSEDED_BY_RELATIONSHIP_TYPE
         ? sql`relationships.type = ${SUPERSEDED_BY_RELATIONSHIP_TYPE}`
         : sql`relationship_types.kind = 'reference' AND relationships.type <> ${SUPERSEDED_BY_RELATIONSHIP_TYPE}`;

   const [firstRow] = await tx.execute<{ forms_cycle: boolean }>(sql`
        WITH RECURSIVE relationship_cycle_traversal AS 
        (
                SELECT 
                    relationships.from_id, 
                    relationships.to_id
                FROM  
                    relationships
                JOIN 
                    relationship_types ON relationship_types.source_key = relationships.type
                WHERE 
                    relationships.from_id = ${toId}::uuid AND 
                    relationships.deleted_at IS NULL AND 
                    ${isInSameGraph}

            UNION ALL

                SELECT 
                    relationships.from_id, 
                    relationships.to_id
                FROM 
                    relationships
                JOIN 
                    relationship_types ON relationship_types.source_key = relationships.type
                JOIN 
                    relationship_cycle_traversal ON relationships.from_id = relationship_cycle_traversal.to_id
                WHERE 
                    relationships.deleted_at IS NULL AND 
                    ${isInSameGraph}
        ) CYCLE from_id SET is_cycle USING path

        SELECT EXISTS (
            SELECT 1
            FROM relationship_cycle_traversal
            WHERE to_id = ${fromId}::uuid
        ) AS forms_cycle;
    `);

   return firstRow?.forms_cycle ?? false;
}
```

**How:** `isInSameGraph` is one `sql` fragment that both halves of the recursive query use, so the first step and the later steps cannot walk different graphs. The first version filtered only the first half; a test with a supersede in the middle of a path caught the wrong `cycle` on the second hop. The function takes the type key and decides the graph in one place, because the link picker ([[D94]]) and restore ([[D207]]) will hold a type, not a flag.

### Step 2.3 — every caller passes the type

File: `SYN/src/repository/relationships.ts`. Two callers are shown here in full. The third, `createRelationship`, is shown in step 5.2 with its final `wouldCloseCycle(tx, { fromId, toId }, type)` call.

```ts
/**
 * Checks the target of a member about to be created: the entity is live and
 * the caller may link it, and a member of a reference list closes no loop.
 * Returns the target's index row, which the member snapshots.
 * Throws SynergyError `not_found`, `locked` or `cycle`.
 */
async function requireLinkableTarget(
   tx: RlsTx,
   ends: ReferenceEnds,
   relationshipType: RelationshipTypeRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityIndexRow> {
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
/**
 * Checks a change that adds or changes something:
 * 1) the new type is active,
 * 2) both ends are live and unlocked, and
 * 3) a new reference closes no loop.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary` or `cycle`.
 */
async function requireAllowedChange(
   tx: RlsTx,
   current: RelationshipRow,
   plan: RelationshipUpdatePlan,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<AllowedChange> {
   // A list has no target: only its source can be checked
   if (!hasTarget(current)) {
      await requireLiveEnd(tx, current.fromId, linkableTypes, enabledFeatures);
      return { target: undefined, newType: undefined };
   }

   const { fromId, toId } = current;
   const typeChanges = plan.changedFields.includes('type');
   const newType = typeChanges
      ? await requireActiveRelationshipType(tx, plan.next.type)
      : undefined;
   const { target } = await requireLiveEnds(
      tx,
      fromId,
      toId,
      linkableTypes,
      enabledFeatures,
   );

   const closesCycle =
      newType?.kind === 'reference' &&
      (await wouldCloseCycle(
         tx,
         {
            fromId,
            toId,
         },
         newType.sourceKey,
      ));
   if (closesCycle) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return { target, newType };
}
```

### Step 2.4 — the tests

> Written by the coach at Pratik's request.

File: `SYN/tests/integration/cycle-graphs.test.ts` (new)

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { getEntity, registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// Proves the two cycle graphs (D295) through the real guard, handlers and
// database, with only the Supabase session faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';

const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
]);

const owner = randomUUID();

// The same guard options as apps/app's route files
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
function post(body: object) {
   return POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify(body),
      }),
      NO_ROUTE_CONTEXT,
   );
}

const PATCH = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
function patch(id: string, body: object) {
   return PATCH(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'PATCH',
         body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
   );
}

// A solo relationship of `type` from `fromId` to `toId`. `confirm` is only
// read for the first superseded-by link of an entity.
function link(fromId: string, toId: string, type: string) {
   return post({ id: randomUUID(), fromId, toId, type, confirm: true });
}

// A link that must be created; returns its id
async function createLink(
   fromId: string,
   toId: string,
   type: string,
): Promise<string> {
   const response = await link(fromId, toId, type);
   expect(response.status).toBe(201);
   return (await response.json()).id;
}

async function newNotes(count: number): Promise<string[]> {
   const ids = Array.from({ length: count }, () => randomUUID());
   await withRLS(owner, async (tx) => {
      for (const id of ids) {
         await registerEntity(tx, {
            id,
            provider: NOTES,
            type: 'note',
            displayName: 'A note',
            actor: { kind: 'human', id: owner },
         });
      }
   });
   return ids;
}

async function statusOf(id: string) {
   const entity = await withRLS(owner, (tx) =>
      getEntity(tx, id, { includeDeleted: true }),
   );
   return entity?.status;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'cycle-graphs-owner@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES})
   `;
   signInAs(owner);
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('a superseded-by link walks only superseded-by links', () => {
   it('supersedes an entity that its replacement derives from', async () => {
      const [pricingV1 = '', pricingV2 = ''] = await newNotes(2);
      await createLink(pricingV2, pricingV1, 'derived-from');

      const response = await link(pricingV1, pricingV2, 'superseded-by');

      expect(response.status).toBe(201);
      expect(await statusOf(pricingV1)).toBe('superseded');
   });

   it('answers cycle for a loop of three supersedes', async () => {
      const [a = '', b = '', c = ''] = await newNotes(3);
      await createLink(a, b, 'superseded-by');
      await createLink(b, c, 'superseded-by');

      const response = await link(c, a, 'superseded-by');

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'cycle' });
      expect(await statusOf(c)).toBe('active');
   });
});

describe('any other reference walks only the other references', () => {
   it('allows a reference back along a supersede', async () => {
      const [pricingV1 = '', pricingV2 = ''] = await newNotes(2);
      await createLink(pricingV1, pricingV2, 'superseded-by');

      const response = await link(pricingV2, pricingV1, 'derived-from');

      expect(response.status).toBe(201);
   });

   it('does not walk through a supersede in the middle of a path', async () => {
      const [a = '', b = '', c = ''] = await newNotes(3);
      await createLink(a, b, 'cites');
      await createLink(b, c, 'superseded-by');

      const response = await link(c, a, 'cites');

      expect(response.status).toBe(201);
   });

   it('allows a list and a new member back along supersedes', async () => {
      const [replacement = '', oldA = '', oldB = ''] = await newNotes(3);
      await createLink(oldA, replacement, 'superseded-by');
      await createLink(oldB, replacement, 'superseded-by');
      const listId = randomUUID();

      const list = await post({
         role: 'list',
         id: listId,
         fromId: replacement,
         type: 'cites',
         members: [{ id: randomUUID(), toId: oldA }],
      });
      const member = await post({
         role: 'member',
         id: randomUUID(),
         parentId: listId,
         toId: oldB,
      });

      expect([list.status, member.status]).toEqual([201, 201]);
   });

   it('allows a retype to a reference back along a supersede', async () => {
      const [pricingV1 = '', pricingV2 = ''] = await newNotes(2);
      await createLink(pricingV1, pricingV2, 'superseded-by');
      const related = await createLink(pricingV2, pricingV1, 'related-to');

      const response = await patch(related, { type: 'derived-from' });

      expect(response.status).toBe(200);
   });
});
```

### Verify segment 2

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 41, **synergy 195** (189 + 6), sandbox-notes 11, sandbox-tasks 11. Unit unchanged (synergy 128).

Prove the tests: against the old walk, 5 of the 6 fail (the loop of three supersedes also failed before). Run the closing check. Commit and push: `feat(synergy): the cycle check walks two graphs, superseded-by and other references (D295)`.

---

## Segment 3 — `entity_mentions` and one tombstone rule

**Goal:** the table exists with its RLS, and one pure rule and one helper decide and finish every tombstone, so the save in segment 4 reuses them. No behaviour change for existing routes.

### Step 3.1 — the table

> **What and why:** one row per relationship an entity's content mentions, as the last save reported. It is an index derived from the content, so it is hard delete and not synced ([[D264]]).

File: `SYN/src/db/schema/entity-mentions.ts` (new)

```ts
import { index, pgTable, primaryKey, uuid } from 'drizzle-orm/pg-core';

import { toUtcTimestamp } from '@sidekick/core/db/columns';
import { profiles } from '@sidekick/core/db/schema';

import { entityIndex } from './entity-index';
import { createOwnRowsPolicy } from './policies';
import { relationships } from './relationships';

/**
 * One row per relationship an entity's content mentions, as its provider last
 * reported on save. Derived from the content: each save inserts and deletes rows
 * so the table matches the marks, and `relationships.mentioned` stays true while
 * the relationship's source has a row here.
 *
 * A row may name a tombstone: the mark stays in the content, the target shows
 * "No longer linked", and the mark never brings the relationship back.
 *
 * Delete model: hard delete. Non-syncable: the marks sync inside the content,
 * and the server rebuilds this index from every save, so no device reads or
 * writes it. Rows are only inserted and deleted, so no updated_at or provenance.
 */
export const entityMentions = pgTable(
   'entity_mentions',
   {
      userId: uuid('user_id')
         .notNull()
         .references(() => profiles.id, { onDelete: 'cascade' }),
      entityId: uuid('entity_id')
         .notNull()
         .references(() => entityIndex.id, { onDelete: 'cascade' }),
      relationshipId: uuid('relationship_id')
         .notNull()
         .references(() => relationships.id, { onDelete: 'cascade' }),
      createdAt: toUtcTimestamp('created_at').notNull().defaultNow(),
   },
   (self) => [
      primaryKey({ columns: [self.entityId, self.relationshipId] }),
      index('entity_mentions_relationship_id_idx').on(self.relationshipId),
      createOwnRowsPolicy('entity_mentions', self),
   ],
);
```

File: `SYN/src/db/schema/index.ts`. Add:

```ts
export * from './entity-mentions';
```

### Step 3.2 — the migration

```bash
pnpm db:generate --filter=@sidekick/synergy -- --name=entity_mentions
```

Read the generated `0020_entity_mentions.sql`. drizzle-kit writes the policy but not `FORCE ROW LEVEL SECURITY`. Add the last statement by hand to the new, unapplied migration, as `0014` and `0016` do. The file ends like this:

File: `SYN/src/db/migrations/0020_entity_mentions.sql`

```sql
CREATE TABLE "entity_mentions" (
	"user_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"relationship_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entity_mentions_entity_id_relationship_id_pk" PRIMARY KEY("entity_id","relationship_id")
);
--> statement-breakpoint
ALTER TABLE "entity_mentions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "entity_mentions" ADD CONSTRAINT "entity_mentions_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_mentions" ADD CONSTRAINT "entity_mentions_entity_id_entity_index_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity_index"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_mentions" ADD CONSTRAINT "entity_mentions_relationship_id_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."relationships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entity_mentions_relationship_id_idx" ON "entity_mentions" USING btree ("relationship_id");--> statement-breakpoint
CREATE POLICY "entity_mentions_own_rows" ON "entity_mentions" AS PERMISSIVE FOR ALL TO public USING ("entity_mentions"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("entity_mentions"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);

--> statement-breakpoint

-- Hard delete, non-syncable (as idempotency_keys, 0016): no soft-delete
-- triggers, because each save deletes the rows its content no longer mentions.
-- FORCE makes the policy bind the table owner too (see 0003).
ALTER TABLE entity_mentions FORCE ROW LEVEL SECURITY;
```

Then apply it:

```bash
pnpm db:migrate
```

**How:** without the `FORCE` line, core's catalog test fails with "has row-level security enabled and forced". If `db:migrate` ends with a bare "exit code 1", read the line above it: once it was Supabase's pooler saying "tenant/user not found" because the dev project was paused.

### Step 3.3 — the catalog test

File: `packages/foundation/core/tests/integration/catalog.test.ts`. Add the table to the list of delete models:

```ts
   entity_mentions: 'hard delete',
```

The same lesson updated two docs: [[03-system-design/non-functional/database/delete-models|Delete models]] (the table in the list and a Decision History line) and the overview (it names `entity_mentions` among the non-syncable, hard-delete tables).

### Step 3.4 — one tombstone rule

> **What and why:** a tombstone has two parts. The row ends with no holder (`isRelationshipUnheld`), and this write changed a holder. The first part is shared; the second belongs to each write.

File: `SYN/src/repository/relationship-update-plan.ts`

```ts
/** What a PATCH will do to one relationship, decided from the row and the request alone */
export interface RelationshipUpdatePlan {
   /** The relationship's fields after the update */
   next: Pick<
      RelationshipRow,
      'label' | 'type' | 'attached' | 'mentioned' | 'position'
   >;
   /** Fields that truly changed from its original value in database
    * triggering `relationship.updated` outbox event */
   changedFields: RelationshipUpdatedField[];
   /** `attached` really changes */
   attachedChanges: boolean;
   /** Nothing changes: write nothing, record nothing (D272) */
   changesNothing: boolean;
   /** The only change is a removal, which needs no entitlement */
   onlyRemoves: boolean;
   /** The only change is a member's place in its list, which changes no end */
   onlyMoves: boolean;
   /**
    * The request changes a type that must not change: a list's or a member's
    * (the members copy the list's type), or to or from `superseded-by` (only
    * creating and removing that link moves the source's status)
    */
   retypesFixedType: boolean;
   /** Relationship is soft-deleted (tombstoned) if update succeeds */
   becomesTombstone: boolean;
}
```

```ts
/**
 * True when nothing holds the relationship any more: no field or panel attaches
 * it, and its source's content does not mention it. Such a row must become a
 * tombstone (`relationships_live_check`). Every write that can drop a holder
 * (a PATCH, a save) checks the row's state after the write with this one rule.
 */
export function isRelationshipUnheld(
   next: Pick<RelationshipRow, 'attached' | 'mentioned'>,
): boolean {
   return !next.attached && !next.mentioned;
}
```

```ts
/**
 * Decides what a PATCH does, with no database access.
 *
 * @param movedPosition - The key the member has after the move, from
 * `createMovedRelationshipPosition`; `undefined` when the request does not move it.
 */
export function createRelationshipUpdatePlan(
   current: RelationshipRow,
   changes: UpdateRelationshipRequest,
   movedPosition?: string,
): RelationshipUpdatePlan {
   const next = {
      label: changes.label !== undefined ? changes.label : current.label,
      type: changes.type ?? current.type,
      attached: changes.attached ?? current.attached,
      // Only a save of the source's content writes `mentioned` (D291)
      mentioned: current.mentioned,
      position: movedPosition ?? current.position,
   };
   const changedFields = RELATIONSHIP_UPDATED_FIELDS.filter(
      (field) => next[field] !== current[field],
   );
   const attachedChanges = next.attached !== current.attached;
   const typeChanges = changedFields.includes('type');
   const touchesSupersede = [current.type, next.type].includes(
      SUPERSEDED_BY_RELATIONSHIP_TYPE,
   );
   const changesNothing = changedFields.length === 0 && !attachedChanges;

   return {
      next,
      changedFields,
      attachedChanges,
      changesNothing,
      onlyRemoves: changedFields.length === 0 && !next.attached,
      becomesTombstone: attachedChanges && isRelationshipUnheld(next),
      onlyMoves:
         changedFields.length === 1 &&
         changedFields[0] === 'position' &&
         !attachedChanges,
      retypesFixedType:
         typeChanges && (current.role !== 'solo' || touchesSupersede),
   };
}
```

**How:** the plan's `next` gains `mentioned`, always the current value, because no request writes it ([[D291]]). `becomesTombstone` is `attachedChanges && isRelationshipUnheld(next)`. On a live row this agrees with `!changesNothing && unheld`, because `relationships_live_check` gives every live row a holder. They differ only on a tombstone sent `{ label }`, where only the second form is right.

File: `SYN/src/repository/relationship-update-plan.test.ts`. Import `isRelationshipUnheld`, add the first block below, and extend the two existing tests (the plan's `next` now holds `mentioned: false`, and a detach of a mentioned row records only `relationship.detached`):

```ts
describe('isRelationshipUnheld', () => {
   it.each([
      { attached: true, mentioned: true, unheld: false },
      { attached: true, mentioned: false, unheld: false },
      { attached: false, mentioned: true, unheld: false },
      { attached: false, mentioned: false, unheld: true },
   ])(
      'is $unheld when attached is $attached and mentioned is $mentioned',
      ({ attached, mentioned, unheld }) => {
         expect(isRelationshipUnheld({ attached, mentioned })).toBe(unheld);
      },
   );
});
```

File: `SYN/src/contracts/relationship.ts`. A comment records that no `PATCH` field writes `mentioned`:

```ts
/**
 * The body of `PATCH /api/synergy/relationships/:id`: the end state of the fields the
 * client wants to change (D272), never a step. A field left out stays as it
 * is. `label: null` clears the label. `fromId` and `toId` can't change.
 */
export const updateRelationshipRequestSchema = z
   .object({
      label: relationshipLabelSchema.nullable(),
      // A relationship type's source key
      type: z.string().min(1),
      attached: z.boolean(),
      // No `mentioned`: only a save of the source's content writes it (D291)
      // Move a member of a list: right after this member, or `null` for first
      after: z.uuid().nullable(),
   })
   .partial()
   // No message: the issue's key is `common.validation.custom` (D252)
   .refine((body) => Object.keys(body).length > 0);
```

### Step 3.5 — one helper finishes every removal

> **What and why:** a `DELETE`, a `PATCH` that detaches and (in segment 4) a save all end a relationship the same way. A list takes its live members; the last `superseded-by` marks the source active again.

File: `SYN/src/repository/relationships.ts`

```ts
/** What completeRelationshipRemoval needs to finish one removal */
interface CompleteRelationshipRemovalPayload {
   /** The relationship, already a tombstone */
   removed: RelationshipRow;
   /** Who removed it */
   actor: Actor;
}
```

```ts
/**
 * Finishes every removal the same way, whichever write made the tombstone
 * (a DELETE, a PATCH that detaches, a save that drops the last mark):
 *
 * 1. A list takes its live members with it, in its deletion batch.
 * 2. The source's last live `superseded-by` gone marks the source active again.
 *
 * It takes the user lock like every write; the caller holds it already.
 */
const completeRelationshipRemoval = withUserLock(
   async function completeRelationshipRemoval(
      tx: RlsTx,
      payload: CompleteRelationshipRemovalPayload,
   ): Promise<void> {
      const { removed, actor } = payload;

      if (removed.role === 'list') {
         await deleteListMembers(tx, { list: removed, actor });
      }

      await markSourceActiveIfLastSupersedeRemoved(tx, removed, actor);
   },
);
```

Both removal paths now call it in place of the two calls each made:

```ts
/**
 * Changes a relationship's label, type, `attached` flag or, for a member, its
 * place in its list to the end state in `changes` (D272). The plan decides what
 * happens; this function only reads, checks, writes and records:
 *
 * 1. A change that matches the row writes nothing.
 * 2. A change that only removes (`attached: false`) or only moves a member needs
 *    no entitlement: neither changes an end.
 * 3. Any other change is checked by requireAllowedChange, and a relationship that
 *    becomes a reference may move its snapshot (readMovedSnapshot).
 * 4. A relationship left with neither `attached` nor `mentioned` becomes a tombstone.
 * 5. When it was its source's last live `superseded-by`, the source is active again.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`,
 * `not_a_member` or `type_fixed`.
 */
export const updateRelationship = withUserLock(
   async function updateRelationship(
      tx: RlsTx,
      payload: UpdateRelationshipPayload,
   ): Promise<RelationshipRow> {
      const { relationshipId, changes, actor, linkableTypes, enabledFeatures } =
         payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const plan = createRelationshipUpdatePlan(
         current,
         changes,
         await readMovedPosition(tx, current, changes),
      );

      if (plan.retypesFixedType) {
         throw new SynergyError(SYNERGY_ERROR_CODE.TYPE_FIXED);
      }
      if (plan.changesNothing) {
         return current;
      }

      const allowedChange =
         plan.onlyRemoves || plan.onlyMoves
            ? undefined
            : await requireAllowedChange(
                 tx,
                 current,
                 plan,
                 linkableTypes,
                 enabledFeatures,
              );
      const snapshot = await readMovedSnapshot(tx, current, allowedChange);

      const updated = requireRow(
         await tx
            .update(relationships)
            .set(createUpdateColumns(plan, snapshot, actor))
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );

      await recordEvents(
         tx,
         createRelationshipUpdateEvents(plan, {
            subjectId: relationshipId,
            actor,
            ends: toRelationshipEnds(updated),
         }),
      );

      if (plan.becomesTombstone) {
         await completeRelationshipRemoval(tx, { removed: updated, actor });
      }

      return updated;
   },
);
```

```ts
/**
 * Deletes a relationship: it becomes a tombstone, with `attached` and `mentioned` as they were,
 * so lesson 11 can restore it as it was. A list takes its live members with it, under
 * the same deletion batch (deleteListMembers). Removing needs no entitlement, so neither
 * end is checked. The last live `superseded-by` from an entity marks that entity active
 * again. A relationship that is already a tombstone stays as it is and records
 * nothing (D272).
 *
 * Throws SynergyError `not_found` for a relationship that is missing or someone else's.
 */
export const deleteRelationship = withUserLock(
   async function deleteRelationship(
      tx: RlsTx,
      payload: DeleteRelationshipPayload,
   ): Promise<RelationshipRow> {
      const { relationshipId, actor } = payload;

      const current = await getRelationship(tx, relationshipId);
      if (!current) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      const alreadyDeleted = current.deletedAt !== null;
      if (alreadyDeleted) {
         return current;
      }

      const deleted = requireRow(
         await tx
            .update(relationships)
            .set({
               ...createTombstone(),
               updatedAt: sql`now()`,
               ...toActorColumns(actor),
               reason: null,
            })
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );

      await recordEvent(tx, {
         subjectId: relationshipId,
         kind: 'relationship.deleted',
         actor,
         payload: toRelationshipEnds(deleted),
      });

      await completeRelationshipRemoval(tx, { removed: deleted, actor });

      return deleted;
   },
);
```

### Verify segment 3

```bash
pnpm test:integration --output-logs=errors-only
pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only
```

Expected: integration core **43** (41 + 2: the catalog test runs two checks per table), synergy 195, sandbox-notes 11, sandbox-tasks 11. Unit synergy **132** (128 + 4). Dev migrated through Synergy `0020`.

Run the closing check. Commit and push: `feat(synergy): entity_mentions table and one tombstone rule`.

---

## Segment 4 — the comparison, and the note routes report their marks

**Goal:** a note save sends its current marks. Synergy refuses the marks it must refuse, keeps `entity_mentions` equal to the set, keeps `mentioned` right on the note's own links, and tombstones the ones nothing holds. Pratik wrote the comparison.

### Step 4.1 — the concept, shown

> **What and why:** the whole save is a set difference. Sketch it before the SQL.

For one entity E there are three sets: `reported` (the ids of the body's marks), `stored` (E's `entity_mentions`) and `own` (E's live solo and list rows). Then:

1. Insert `reported − stored`; delete `stored − reported`.
2. For each row in `own`, `mentioned` becomes "its id is in `reported`".
3. A row that ends with neither holder becomes a tombstone.

**How:** send the same `reported` twice and both differences are empty, so the second save writes nothing. A save that was lost is repaired by the next one, because the next one carries the full set again. This is why the call sends the set and not the changes.

### Step 4.2 — the decisions, as pure functions

> **What and why:** decide in a pure function, act in a thin shell ([[D276]]). The refusal and the flag plan need no database.

File: `SYN/src/repository/entity-mention-plan.ts` (new)

```ts
import { SYNERGY_ERROR_CODE, type SynergyErrorCode } from '../contracts/errors';
import { isRelationshipUnheld } from './relationship-update-plan';
import type { RelationshipRow } from './relationships';

/** What decideEntityMentionRefusal reads of a relationship a mark names */
export type EntityMentionedRelationship = Pick<
   RelationshipRow,
   'id' | 'fromId' | 'toId' | 'role'
>;

/**
 * Decides whether a save may report these marks, with no database access:
 *
 * 1. `mention_not_allowed`: a mark names a relationship the caller can't see,
 *    or one with neither end at this entity.
 * 2. `member_not_mentionable`: a source mark names a member; a source mentions
 *    the list instead (D290). A target mark on a member is fine.
 * 3. `undefined`: the save may go ahead.
 *
 * @param found - The relationships the marks name, as the caller can see them,
 * live or tombstone.
 */
export function decideEntityMentionRefusal(
   entityId: string,
   reportedRelationshipIds: ReadonlyArray<string>,
   found: ReadonlyArray<EntityMentionedRelationship>,
): SynergyErrorCode | undefined {
   const hasEntityIdOnEitherEnd = (relationship: EntityMentionedRelationship) =>
      relationship.fromId === entityId || relationship.toId === entityId;
   const allowedRelationshipIds = new Set(
      found
         .filter(hasEntityIdOnEitherEnd)
         .map((relationship) => relationship.id),
   );
   if (!reportedRelationshipIds.every((id) => allowedRelationshipIds.has(id))) {
      return SYNERGY_ERROR_CODE.MENTION_NOT_ALLOWED;
   }

   const isSourceMarkOnMember = (relationship: EntityMentionedRelationship) =>
      relationship.role === 'member' && relationship.fromId === entityId;

   return found.some(isSourceMarkOnMember)
      ? SYNERGY_ERROR_CODE.MEMBER_NOT_MENTIONABLE
      : undefined;
}

/** What decideEntityMentionFlags reads of a live relationship from the saved entity */
export type EntityOwnRelationship = Pick<
   RelationshipRow,
   'id' | 'attached' | 'mentioned'
>;

/** What one save does to the `mentioned` flag of its entity's own relationships */
export interface EntityMentionFlagPlan {
   /** Their `mentioned` flips, and something still holds them */
   flipIds: string[];
   /** Their `mentioned` becomes false, and nothing holds them: tombstones */
   tombstoneIds: string[];
}

/**
 * Decides, with no database access, what a save does to the live relationships
 * its entity is the source of (D291): `mentioned` becomes "the content has a mark
 * for it". A relationship whose flag does not change is left out, so a repeated
 * save plans nothing. One whose flag changes and that ends unheld becomes a
 * tombstone (isRelationshipUnheld, the rule a PATCH uses too).
 */
export function decideEntityMentionFlags(
   sourceRelationships: ReadonlyArray<EntityOwnRelationship>,
   reportedRelationshipIds: ReadonlyArray<string>,
): EntityMentionFlagPlan {
   const reportedRelationshipIdSet = new Set(reportedRelationshipIds);
   const changedRelationships = sourceRelationships
      .map((sourceRelationship) => ({
         id: sourceRelationship.id,
         mentionedChanges:
            reportedRelationshipIdSet.has(sourceRelationship.id) !==
            sourceRelationship.mentioned,
         next: {
            attached: sourceRelationship.attached,
            mentioned: reportedRelationshipIdSet.has(sourceRelationship.id),
         },
      }))
      .filter((change) => change.mentionedChanges);

   return {
      flipIds: changedRelationships
         .filter((r) => !isRelationshipUnheld(r.next))
         .map((r) => r.id),
      tombstoneIds: changedRelationships
         .filter((r) => isRelationshipUnheld(r.next))
         .map((r) => r.id),
   };
}
```

File: `SYN/src/repository/entity-mention-plan.test.ts` (new)

```ts
import { describe, expect, it } from 'vitest';

import {
   decideEntityMentionFlags,
   decideEntityMentionRefusal,
} from './entity-mention-plan';

const note = 'note';
const other = 'other';

describe('decideEntityMentionRefusal', () => {
   const solo = {
      id: 'solo',
      fromId: note,
      toId: other,
      role: 'solo' as const,
   };
   const incoming = {
      id: 'in',
      fromId: other,
      toId: note,
      role: 'solo' as const,
   };
   const list = { id: 'list', fromId: note, toId: null, role: 'list' as const };
   const ownMember = {
      id: 'own-member',
      fromId: note,
      toId: other,
      role: 'member' as const,
   };
   const targetMember = {
      id: 'target-member',
      fromId: other,
      toId: note,
      role: 'member' as const,
   };
   const elsewhere = {
      id: 'elsewhere',
      fromId: other,
      toId: 'third',
      role: 'solo' as const,
   };

   it('allows no marks, and marks on links with an end at the entity', () => {
      expect(decideEntityMentionRefusal(note, [], [])).toBeUndefined();
      expect(
         decideEntityMentionRefusal(
            note,
            ['solo', 'in', 'list', 'target-member'],
            [solo, incoming, list, targetMember],
         ),
      ).toBeUndefined();
   });

   it('refuses an id it cannot find and a link with no end at the entity', () => {
      expect(decideEntityMentionRefusal(note, ['missing'], [])).toBe(
         'mention_not_allowed',
      );
      expect(decideEntityMentionRefusal(note, ['elsewhere'], [elsewhere])).toBe(
         'mention_not_allowed',
      );
   });

   it("refuses a source mark on its own list's member (D290)", () => {
      expect(
         decideEntityMentionRefusal(note, ['own-member'], [ownMember]),
      ).toBe('member_not_mentionable');
   });
});

describe('decideEntityMentionFlags', () => {
   it('flips a held link and tombstones one nothing holds any more', () => {
      const own = [
         { id: 'new-mark', attached: true, mentioned: false },
         { id: 'mark-gone-attached', attached: true, mentioned: true },
         { id: 'mark-gone-unheld', attached: false, mentioned: true },
      ];

      expect(decideEntityMentionFlags(own, ['new-mark'])).toEqual({
         flipIds: ['new-mark', 'mark-gone-attached'],
         tombstoneIds: ['mark-gone-unheld'],
      });
   });

   it('plans nothing for links whose flag already matches the marks', () => {
      const own = [
         { id: 'still-marked', attached: false, mentioned: true },
         { id: 'never-marked', attached: true, mentioned: false },
      ];

      expect(decideEntityMentionFlags(own, ['still-marked'])).toEqual({
         flipIds: [],
         tombstoneIds: [],
      });
   });
});
```

**How:** `decide*` returns a verdict and `require*` throws, which is why the refusal function is `decideEntityMentionRefusal`. A link whose flag already matches the marks is left out of the plan, so a repeated save plans nothing.

### Step 4.3 — tombstone what nothing holds

> **What and why:** the comparison cannot clear `mentioned` first and tombstone later, because `relationships_live_check` is checked for each row inside the statement. One `UPDATE` writes the flag and the tombstone together.

File: `SYN/src/repository/relationships.ts`

```ts
/** What removeUnheldRelationships needs */
export interface RemoveUnheldRelationshipsPayload {
   /** The live relationships a save left with neither `attached` nor `mentioned` */
   relationshipIds: ReadonlyArray<string>;
   /** Who saved */
   actor: Actor;
}
```

```ts
/**
 * Tombstones the relationships a save of their source left unheld: the content
 * no longer mentions them and nothing attaches them. One statement writes the
 * flag and the tombstone together, because `relationships_live_check` refuses a
 * live row with neither holder. They share one deletion batch (decision 8),
 * a list's members join it, and each removal finishes like a DELETE's.
 */
export const removeUnheldRelationships = withUserLock(
   async function removeUnheldRelationships(
      tx: RlsTx,
      payload: RemoveUnheldRelationshipsPayload,
   ): Promise<void> {
      const { relationshipIds, actor } = payload;

      const removed = await tx
         .update(relationships)
         .set({
            mentioned: false,
            ...createTombstone(),
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(inArray(relationships.id, relationshipIds))
         .returning();

      await recordEvents(
         tx,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            actor,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(tx, {
            removed: relationship,
            actor,
         });
      }
   },
);
```

**How:** the links share one deletion batch id (decision 8), so undoing the save in lesson 11 brings back exactly what it removed. Each removal then runs `completeRelationshipRemoval`.

### Step 4.4 — `saveEntityRefs`

File: `SYN/src/repository/entity-refs.ts` (new)

```ts
import { and, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';

import { createOrReplay } from '@sidekick/core/api';
import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { matchesSoloCreateFromContent } from '../api/relationship-replay';
import type { EntityRefs } from '../contracts/entity-refs';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { CreateRelationshipFromContent } from '../contracts/relationship';
import { entityMentions } from '../db/schema/entity-mentions';
import { relationships } from '../db/schema/relationships';
import type { LinkableTypes } from '../registration/linkable-type';
import { toActorColumns, type Actor } from './actor';
import {
   decideEntityMentionFlags,
   decideEntityMentionRefusal,
} from './entity-mention-plan';
import { SynergyError } from './errors';
import {
   createRelationship,
   getRelationship,
   removeUnheldRelationships,
} from './relationships';

/** What saveEntityRefs needs to bring an entity's refs up to date */
export interface SaveEntityRefsPayload {
   /** The entity whose content was just created or saved */
   entityId: string;
   /** Everything the content refers to now, from extractRefs */
   refs: EntityRefs;
   /** The links this save creates; each one's id is also in `refs` */
   newRelationships: ReadonlyArray<CreateRelationshipFromContent>;
   /** Who saved */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Creates the links a save declares, each from the saved entity and held only by
 * its mark. A link an earlier save already created is a replay and writes
 * nothing (matchesSoloCreateFromContent).
 *
 * Throws SynergyError `relationship_not_mentioned` for a link with no mark,
 * `id_in_use` for an id that names anything else, and what createRelationship
 * throws.
 */
async function createRelationshipsFromContent(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const {
      entityId,
      refs,
      newRelationships,
      actor,
      linkableTypes,
      enabledFeatures,
   } = payload;

   const mentionedIds = new Set(refs.relationshipIds);
   if (!newRelationships.every(({ id }) => mentionedIds.has(id))) {
      throw new SynergyError(SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_MENTIONED);
   }

   // One at a time: an id sent twice must find the row its first copy created
   for (const newRelationship of newRelationships) {
      const request = { ...newRelationship, fromId: entityId };
      const result = await createOrReplay({
         find: () => getRelationship(tx, request.id),
         matches: (existing) => matchesSoloCreateFromContent(existing, request),
         create: () =>
            createRelationship(tx, {
               ...request,
               holder: 'mentioned',
               actor,
               linkableTypes,
               enabledFeatures,
            }),
      });

      if (!result.ok) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }
   }
}

/**
 * Brings Synergy in line with what an entity's content mentions, from the full
 * set of its marks (not the changes), so a repeated save changes nothing and a
 * lost one is repaired by the next. The provider calls it after registerEntity
 * or saveEntityContent, in the same transaction:
 *
 * 1. Creates the links the save declares (createRelationshipsFromContent), so
 *    that their marks name rows that exist.
 * 2. Refuses marks it must refuse (decideEntityMentionRefusal). The error
 *    response rolls back the links of step 1 (D268).
 * 3. Makes `entity_mentions` equal the marks: inserts the new, deletes the gone.
 * 4. Sets `mentioned` on the entity's own live relationships (D291); one that
 *    ends with no holder becomes a tombstone (removeUnheldRelationships).
 *
 * A mark on a tombstone is kept in `entity_mentions` and changes nothing on it.
 *
 * Throws SynergyError `mention_not_allowed`, `member_not_mentionable`, or what
 * createRelationshipsFromContent throws.
 */
export const saveEntityRefs = withUserLock(async function saveEntityRefs(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { entityId, refs, actor } = payload;
   const reportedRelationshipIds = refs.relationshipIds;

   await createRelationshipsFromContent(tx, payload);

   const mentionedRelationships = await tx
      .select({
         id: relationships.id,
         fromId: relationships.fromId,
         toId: relationships.toId,
         role: relationships.role,
      })
      .from(relationships)
      .where(inArray(relationships.id, reportedRelationshipIds));

   const refusalErrorCode = decideEntityMentionRefusal(
      entityId,
      reportedRelationshipIds,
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
            .where(inArray(relationships.id, reportedRelationshipIds)),
      )
      .onConflictDoNothing();

   // stored − reported
   await tx
      .delete(entityMentions)
      .where(
         and(
            eq(entityMentions.entityId, entityId),
            notInArray(entityMentions.relationshipId, reportedRelationshipIds),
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
            sql`${relationships.mentioned} <> ${inArray(relationships.id, reportedRelationshipIds)}`,
         ),
      );

   const plan = decideEntityMentionFlags(
      sourceRelationships,
      reportedRelationshipIds,
   );

   await tx
      .update(relationships)
      .set({
         mentioned: inArray(relationships.id, reportedRelationshipIds),
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(inArray(relationships.id, plan.flipIds));

   await removeUnheldRelationships(tx, {
      relationshipIds: plan.tombstoneIds,
      actor,
   });
});
```

**This file is shown in its final form.** In segment 4 leave out three things that segment 5 adds: the payload fields `newRelationships`, `linkableTypes` and `enabledFeatures`; the function `createRelationshipsFromContent`; and its call, the first line of `saveEntityRefs`.

**How:** the order is: read the rows the marks name, refuse, insert, delete, read the rows whose flag disagrees, decide, flip, tombstone. With no marks, nothing special is needed: Drizzle writes `IN` an empty list as `false` and `NOT IN` as `true`.

File: `SYN/src/server.ts`. Add:

```ts
export {
   saveEntityRefs,
   type SaveEntityRefsPayload,
} from './repository/entity-refs';
```

### Step 4.5 — the note routes report their marks

File: `packages/features/_sandbox/notes/src/contracts.ts`

```ts
import { z } from 'zod';

import {
   createRelationshipFromContentSchema,
   entityRefsSchema,
   extractRefs,
} from '@sidekick/synergy/contracts';

// What the notes sandbox's API accepts and returns. Shared by its routes and,
// later, its UI; no database code.

/**
 * A note's body: a Tiptap document as JSON. Only the outer shape is checked,
 * a `doc` node holding a list of nodes; the editor owns everything inside.
 */
export const noteBodySchema = z
   .looseObject({
      type: z.literal('doc'),
      content: z.array(z.looseObject({ type: z.string() })).optional(),
   })
   // Every relationship mark names a relationship by its uuid, so a bad mark
   // answers 400 before Synergy reads anything
   .refine((body) => entityRefsSchema.safeParse(extractRefs(body)).success);

/** A note's body: a Tiptap document as JSON */
export interface NoteBody extends z.infer<typeof noteBodySchema> {}

/** What `POST /api/sandbox/notes` accepts */
export const createNoteRequestSchema = z.object({
   // Client-generated, so the editor knows the id before the first save
   id: z.uuid(),
   title: z.string().trim().min(1).max(200),
   body: noteBodySchema,
   // The links this save creates from the body's marks (D292). The marks
   // themselves are read from the body on the server, never sent apart.
   newRelationships: z.array(createRelationshipFromContentSchema).default([]),
});

/** What `POST /api/sandbox/notes` accepts */
export interface CreateNoteRequest extends z.infer<
   typeof createNoteRequestSchema
> {}

/** A note as the API returns it */
export const noteSchema = z.object({
   // The note's id, which is also its entity's id
   id: z.uuid(),
   title: z.string(),
   body: noteBodySchema,
   // The entity's content_seq: the baseline the next save sends
   contentSeq: z.int(),
   createdAt: z.iso.datetime(),
   updatedAt: z.iso.datetime(),
});

/** A note as the API returns it */
export interface Note extends z.infer<typeof noteSchema> {}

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
   newRelationships: z.array(createRelationshipFromContentSchema).default([]),
});

/** What `PUT /api/sandbox/notes/:id` accepts */
export interface SaveNoteRequest extends z.infer<
   typeof saveNoteRequestSchema
> {}
```

**How:** the `.refine` makes a mark with a bad id answer 400 `validation_failed` with `issues`, before Synergy reads anything.

File: `packages/features/_sandbox/notes/src/server.ts`. In `createNote` and `saveNote`, call `saveEntityRefs(tx, { entityId: id, refs: extractRefs(body), actor })` after the entity and note writes, and send a `SynergyError` through `createSynergyErrorResponse`, as today. Segment 5 turns the two handlers into factories; their final form is in step 5.4.

### Step 4.6 — the integration tests

> Written by the coach. The file grows in segments 5 and 6; the whole file is in step 6.1.

The cases of this segment: a source mark on an attached link sets `mentioned`; dropping it clears `mentioned` and the link stays; a mentioned-only link is tombstoned when its mark goes; a mark on someone else's link, an unknown id or a link with no end at the note answers `mention_not_allowed`; a source mark on a member answers `member_not_mentionable`; a target mark on a member is accepted and leaves the flags alone; a target mark still shows the tombstone after the source drops its last mark; a list that loses its last hold tombstones its members under one batch id; a repeated save writes no relationship and no event; a mark on a tombstone changes nothing; one batch for everything one save lets go; a last `superseded-by` that goes with its mark makes the source active again.

### Verify segment 4

```bash
pnpm test:integration --output-logs=errors-only
pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only
```

Expected: integration core 43, synergy 195, **sandbox-notes 23** (11 + 12), sandbox-tasks 11. Unit synergy **137** (132 + 5).

Prove the tests: ten planted mistakes each fail at least one test. One that passes on purpose is dropping the SQL filter on the rows whose flag disagrees, because `decideEntityMentionFlags` leaves unchanged rows out too; the filter only saves reads.

Run the closing check. Commit and push: `feat(synergy): a note save reports its marks, and Synergy keeps mentions equal to them`.

---

## Segment 5 — links from content

**Goal:** a save that carries a new mark also declares the link, and Synergy creates it, mentioned and not attached, before the comparison runs. A repeated declaration is a replay.

### Step 5.1 — the replay rule

> **What and why:** a repeated save must not fail on a link its first copy created ([[D272]]). A link made from content is attached or not, because the user may have attached it since.

File: `SYN/src/api/relationship-replay.ts`

```ts
/**
 * Whether the row stored under a new link's id is what a repeated save of the
 * same content would create (D272): a live solo with the same ends, type and
 * label. `attached` is not compared: the save creates the link with only its
 * mark holding it, and the user may have attached it since. Anything else is
 * `id_in_use`.
 */
export function matchesSoloCreateFromContent(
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
```

```ts
/**
 * Whether the row stored under the request's id is what a repeated solo
 * create would make (D272): the same live solo as from content, and attached.
 * Anything else is `id_in_use`.
 */
export function matchesSoloCreate(
   existing: StoredRelationship,
   request: SoloCreate,
): boolean {
   return existing.attached && matchesSoloCreateFromContent(existing, request);
}
```

File: `SYN/src/api/relationship-replay.test.ts`. Import `matchesSoloCreateFromContent` and add:

```ts
describe('matchesSoloCreateFromContent', () => {
   const request = { fromId: 'a', toId: 'b', type: 'cites', label: 'why' };
   const mentionedOnly = { ...solo, attached: false };

   it.each([
      ['a link only its mark holds', mentionedOnly],
      ['a link attached since', solo],
   ])('matches %s', (_name, existing) => {
      expect(matchesSoloCreateFromContent(existing, request)).toBe(true);
   });

   it('matches a request with no label to a row with none', () => {
      expect(
         matchesSoloCreateFromContent(
            { ...mentionedOnly, label: null },
            { ...request, label: undefined },
         ),
      ).toBe(true);
   });

   it.each([
      ['another source', { ...mentionedOnly, fromId: 'c' }],
      ['another target', { ...mentionedOnly, toId: 'c' }],
      ['another type', { ...mentionedOnly, type: 'derived-from' }],
      ['another label', { ...mentionedOnly, label: null }],
      ['a tombstone', { ...mentionedOnly, deletedAt: new Date() }],
      ['a member of a list', { ...mentionedOnly, role: 'member' as const }],
   ])('does not match %s', (_name, existing) => {
      expect(matchesSoloCreateFromContent(existing, request)).toBe(false);
   });
});
```

### Step 5.2 — `createRelationship` takes a holder

> **What and why:** a create from content reuses the create path: the checks, the snapshot, the cycle check and the event stay in one place. The holder says which flag the new row gets, and has no default.

File: `SYN/src/repository/relationships.ts`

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
 * lock it checks, in this order: both ends are live and the caller may link them,
 * the type exists and is active, and a reference does not close a loop. It
 * then snapshots the target's version and revision and records the event.
 *
 * The first `superseded-by` from an entity that is not superseded yet waits for
 * `confirm`, then marks that entity superseded in the same transaction.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`,
 * `confirmation_required` (with `referencedBy`) or `id_in_use` (the id is
 * taken, by any relationship of any user): the handler decides beforehand
 * whether a repeated create is a replay.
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
         confirm,
         holder,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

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

File: `SYN/src/api/create-relationship.ts`. The handler for `POST /relationships` passes `holder: 'attached'`:

```ts
async function createSoloOrReplay(
   { tx, actor, linkableTypes, readEnabledFeatures }: CreateContext,
   request: Extract<CreateRelationshipRequest, { role: 'solo' }>,
): Promise<CreateResult> {
   const { id, fromId, toId, label, confirm } = request;
   const type = request.type ?? DEFAULT_RELATIONSHIP_TYPE;

   const result = await createOrReplay({
      find: () => getRelationship(tx, id),
      matches: (existing) =>
         matchesSoloCreate(existing, { fromId, toId, type, label }),
      create: async () =>
         createRelationship(tx, {
            id,
            fromId,
            toId,
            type,
            label,
            confirm,
            holder: 'attached',
            actor,
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         }),
   });

   return result.ok ? { ok: true, body: toRelationship(result.row) } : result;
}
```

File: `SYN/tests/integration/relationship-lists.test.ts`. The four direct calls of `createRelationship` in this file add `holder: 'attached',` after `type` (or after `toId`).

### Step 5.3 — create the declared links first

File: `SYN/src/repository/entity-refs.ts`. Add the three payload fields and the function; both appear in the file in step 4.4:

```ts
/** What saveEntityRefs needs to bring an entity's refs up to date */
export interface SaveEntityRefsPayload {
   /** The entity whose content was just created or saved */
   entityId: string;
   /** Everything the content refers to now, from extractRefs */
   refs: EntityRefs;
   /** The links this save creates; each one's id is also in `refs` */
   newRelationships: ReadonlyArray<CreateRelationshipFromContent>;
   /** Who saved */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}
```

```ts
/**
 * Creates the links a save declares, each from the saved entity and held only by
 * its mark. A link an earlier save already created is a replay and writes
 * nothing (matchesSoloCreateFromContent).
 *
 * Throws SynergyError `relationship_not_mentioned` for a link with no mark,
 * `id_in_use` for an id that names anything else, and what createRelationship
 * throws.
 */
async function createRelationshipsFromContent(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const {
      entityId,
      refs,
      newRelationships,
      actor,
      linkableTypes,
      enabledFeatures,
   } = payload;

   const mentionedIds = new Set(refs.relationshipIds);
   if (!newRelationships.every(({ id }) => mentionedIds.has(id))) {
      throw new SynergyError(SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_MENTIONED);
   }

   // One at a time: an id sent twice must find the row its first copy created
   for (const newRelationship of newRelationships) {
      const request = { ...newRelationship, fromId: entityId };
      const result = await createOrReplay({
         find: () => getRelationship(tx, request.id),
         matches: (existing) => matchesSoloCreateFromContent(existing, request),
         create: () =>
            createRelationship(tx, {
               ...request,
               holder: 'mentioned',
               actor,
               linkableTypes,
               enabledFeatures,
            }),
      });

      if (!result.ok) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }
   }
}
```

In `saveEntityRefs`, add as the first line after the destructuring:

```ts
   await createRelationshipsFromContent(tx, payload);
```

**How:** the declared links are created before the marks are checked, or their marks would answer `mention_not_allowed`. A link is made one at a time: an id sent twice in one save must find the row its first copy made. Anything else under the id, a tombstone included, answers 409 `id_in_use`.

### Step 5.4 — the note handlers become factories

> **What and why:** the handlers need the registry's map of linkable types, as Synergy's own handlers do. The notes package may not import the registry, so the route passes it in.

File: `packages/features/_sandbox/notes/src/server.ts`

```ts
/**
 * Bumps the note's entity in Synergy and updates the note. Throws SynergyError
 * `not_found` when the caller has no such live note, and `stale_content` when
 * someone saved since the request's baseline.
 */
async function updateNote(
   tx: RlsTx,
   caller: ApiCaller,
   id: string,
   request: SaveNoteRequest,
): Promise<Note> {
   const { title, body, baselineContentSeq, bump, changeNote } = request;

   const savedEntity = await saveEntityContent(tx, {
      id,
      baselineContentSeq,
      bump,
      changeNote,
      displayName: title,
      title,
      actor: identifyActor(caller),
   });

   const [updatedNote] = await tx
      .update(sandboxNotes)
      .set({
         title,
         body,
         updatedAt: sql`now()`,
      })
      .where(eq(sandboxNotes.id, id))
      .returning();

   // The entity is live but the note isn't: the error response rolls back the
   // entity's bump (D268)
   if (!updatedNote) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return toNote(updatedNote, savedEntity.contentSeq);
}
```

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
      const { id, title, body, newRelationships } = parsed.data;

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
            newRelationships,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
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

      const { body, newRelationships } = parsed.data;

      try {
         const note = await updateNote(tx, caller, id, parsed.data);

         await saveEntityRefs(tx, {
            entityId: id,
            refs: extractRefs(body),
            newRelationships,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         });

         return Response.json(note, { status: HTTP_STATUS.OK });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```

File: `apps/app/src/app/api/sandbox/notes/route.ts`

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-notes';
import { createCreateNoteHandler } from '@sidekick/sandbox-notes/server';

/** Creates a note and its Synergy entity (see createCreateNoteHandler) */
export const POST = withApiGuard(createCreateNoteHandler(LINKABLE_TYPES), {
   feature: FEATURE_KEY,
   lockUser: true,
});
```

File: `apps/app/src/app/api/sandbox/notes/[id]/route.ts`

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { FEATURE_KEY } from '@sidekick/sandbox-notes';
import { createSaveNoteHandler } from '@sidekick/sandbox-notes/server';

/** Saves a note, refusing a stale save with 409 (see createSaveNoteHandler) */
export const PUT = withApiGuard(createSaveNoteHandler(LINKABLE_TYPES), {
   feature: FEATURE_KEY,
   lockUser: true,
});
```

File: `packages/features/_sandbox/notes/tests/integration/notes.test.ts`. The tests build the handlers from the factories, with no linkable type:

```ts
const NO_LINKABLE_TYPES: LinkableTypes = new Map();

// The same guard options as apps/app's route files. No test here creates a link,
// so no type is linkable.
const POST = withApiGuard(createCreateNoteHandler(NO_LINKABLE_TYPES), {
   feature: FEATURE_KEY,
   lockUser: true,
});
const PUT = withApiGuard(createSaveNoteHandler(NO_LINKABLE_TYPES), {
   feature: FEATURE_KEY,
   lockUser: true,
});
```

**How:** a repeated note `POST` also runs `saveEntityRefs`, for a new note and for a replay. A mark holds only a link's id, so two equal bodies can name different links; the replay rule for new links refuses the difference with 409 `id_in_use`. The cost: a late retry answers 409 if the link changed or was deleted since, as it does when the body changed.

### Step 5.5 — the integration tests

> Written by the coach. The whole file is in step 6.1.

The cases of this segment: a save with a mark and a new link creates it `mentioned: true, attached: false`, with `relationship.created`; a later save without the mark tombstones it, with `relationship.deleted`; the same save again with the new baseline is a replay; an id in use by another row answers `id_in_use`; a new link with `fromId` or the type `superseded-by` answers 400; a new link without its mark answers `relationship_not_mentioned`; a new reference that closes a loop answers `cycle`; a new link to a note the caller cannot see answers `not_found`; one declaration sent twice in one save; a link attached since; a refused save that keeps nothing; a `POST` with a new link, repeated and with another target.

### Verify segment 5

```bash
pnpm test:integration --output-logs=errors-only
pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only
```

Expected: core 43, synergy 195, **sandbox-notes 34** (23 + 11), sandbox-tasks 11. Unit synergy **146** (137 + 9).

Prove the tests: seven planted mistakes each fail at least one test. Run the closing check. Commit and push: `feat(synergy): a note save creates the links its new marks declare`.

---

## Segment 6 — the scenario tests and the exit check

**Goal:** every case of the brief's step 7 has a test, then the code PR. The coach wrote the two new tests at Pratik's request. No production code changed, only two comments.

### Step 6.1 — the scenario file

File: `packages/features/_sandbox/notes/tests/integration/note-mentions.test.ts` (new in segment 4, final form here)

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { TIPTAP_MARK_TYPE_FOR_RELATIONSHIP } from '@sidekick/synergy/contracts';
import {
   buildLinkableTypeKey,
   createCreateRelationshipHandler,
   createUpdateRelationshipHandler,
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

// A note's save reports its marks, and Synergy keeps `entity_mentions` and
// `mentioned` equal to them (lesson 9). Every call goes through the real guard,
// handlers and database; only the Supabase session is faked (see signInAs).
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
const PATCH_RELATIONSHIP = withApiGuard(
   createUpdateRelationshipHandler(LINKABLE),
   { lockUser: true },
);

/** A note body with one marked word for each relationship id */
function markedBody(...relationshipIds: string[]) {
   return {
      type: 'doc',
      content: [
         {
            type: 'paragraph',
            content: [
               { type: 'text', text: 'Plain text. ' },
               ...relationshipIds.map((relationshipId) => ({
                  type: 'text',
                  text: 'linked',
                  marks: [
                     {
                        type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
                        attrs: { relationshipId },
                     },
                  ],
               })),
            ],
         },
      ],
   };
}

/** A note the test saves again and again: its id and its last contentSeq */
interface SavedNote {
   id: string;
   contentSeq: number;
}

async function createNoteWith(body: object = markedBody()): Promise<SavedNote> {
   const id = randomUUID();
   const response = await POST_NOTE(
      new Request('http://localhost/api/sandbox/notes', {
         method: 'POST',
         body: JSON.stringify({ id, title: 'A note', body }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);

   return {
      id,
      contentSeq: noteSchema.parse(await response.json()).contentSeq,
   };
}

function putNote(
   note: SavedNote,
   body: object,
   baselineContentSeq: number,
   newRelationships: object[] = [],
) {
   return PUT_NOTE(
      new Request(`http://localhost/api/sandbox/notes/${note.id}`, {
         method: 'PUT',
         body: JSON.stringify({
            title: 'A note',
            body,
            baselineContentSeq,
            newRelationships,
         }),
      }),
      { params: Promise.resolve({ id: note.id }) },
   );
}

/** Saves a note on its last baseline; on 200 the note moves to the new one */
async function save(
   note: SavedNote,
   body: object,
   newRelationships: object[] = [],
): Promise<Response> {
   const response = await putNote(
      note,
      body,
      note.contentSeq,
      newRelationships,
   );
   if (response.status === 200) {
      note.contentSeq = noteSchema.parse(
         await response.clone().json(),
      ).contentSeq;
   }

   return response;
}

async function link(
   fromId: string,
   toId: string,
   options: { type?: string; confirm?: boolean } = {},
): Promise<string> {
   const id = randomUUID();
   const response = await POST_RELATIONSHIP(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, fromId, toId, ...options }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);

   return id;
}

async function linkList(fromId: string, toId: string) {
   const listId = randomUUID();
   const memberId = randomUUID();
   const response = await POST_RELATIONSHIP(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({
            role: 'list',
            id: listId,
            fromId,
            type: 'related-to',
            members: [{ id: memberId, toId }],
         }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);

   return { listId, memberId };
}

async function setAttached(
   relationshipId: string,
   attached: boolean,
): Promise<void> {
   const response = await PATCH_RELATIONSHIP(
      new Request(
         `http://localhost/api/synergy/relationships/${relationshipId}`,
         { method: 'PATCH', body: JSON.stringify({ attached }) },
      ),
      { params: Promise.resolve({ id: relationshipId }) },
   );
   expect(response.status).toBe(200);
}

const detach = (relationshipId: string) => setAttached(relationshipId, false);
const attach = (relationshipId: string) => setAttached(relationshipId, true);

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function storedRelationship(id: string) {
   const [row] = await testAdminDb`
      SELECT
         attached,
         mentioned,
         deleted_at IS NOT NULL AS deleted,
         deletion_batch_id,
         updated_at
      FROM relationships
      WHERE id = ${id}
   `;

   return row;
}

async function entityStatus(entityId: string): Promise<string | undefined> {
   const [row] = await testAdminDb`
      SELECT status FROM entity_index WHERE id = ${entityId}
   `;

   return row?.status;
}

async function mentionedIds(entityId: string): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT relationship_id FROM entity_mentions
      WHERE entity_id = ${entityId}
      ORDER BY relationship_id
   `;

   return rows.map((row) => row.relationship_id);
}

async function relationshipEventKinds(
   relationshipId: string,
): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT kind FROM outbox WHERE subject_id = ${relationshipId} ORDER BY id
   `;

   return rows.map((row) => row.kind);
}

/** The events recorded about any of these subjects, in the order they were written */
async function eventsAbout(...subjectIds: string[]) {
   const rows = await testAdminDb`
      SELECT kind, subject_id FROM outbox
      WHERE subject_id = ANY(${subjectIds}::uuid[])
      ORDER BY id
   `;

   return rows.map((row) => ({ kind: row.kind, subjectId: row.subject_id }));
}

/** Every relationship between two entities, whichever is the source */
async function relationshipIdsBetween(
   entityId: string,
   otherEntityId: string,
): Promise<string[]> {
   const rows = await testAdminDb`
      SELECT id FROM relationships
      WHERE (from_id = ${entityId} AND to_id = ${otherEntityId})
         OR (from_id = ${otherEntityId} AND to_id = ${entityId})
   `;

   return rows.map((row) => row.id);
}

async function errorCode(response: Response): Promise<string> {
   const body: { code: string } = await response.json();
   return body.code;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'mentions-owner@example.com'),
         (${stranger}, 'mentions-stranger@example.com')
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

describe('a note save reports its marks', () => {
   it('marks an attached link mentioned, and unmarks it when the mark goes', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const linkId = await link(source.id, target.id);

      expect((await save(source, markedBody(linkId))).status).toBe(200);
      expect(await storedRelationship(linkId)).toMatchObject({
         attached: true,
         mentioned: true,
         deleted: false,
      });
      expect(await mentionedIds(source.id)).toEqual([linkId]);

      expect((await save(source, markedBody())).status).toBe(200);
      expect(await storedRelationship(linkId)).toMatchObject({
         attached: true,
         mentioned: false,
         deleted: false,
      });
      expect(await mentionedIds(source.id)).toEqual([]);
      // A change of `mentioned` on a live link records nothing (decision 7)
      expect(await relationshipEventKinds(linkId)).toEqual([
         'relationship.created',
      ]);
   });

   it('tombstones a link only the mark held, when the mark goes', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const linkId = await link(source.id, target.id);
      await save(source, markedBody(linkId));
      await detach(linkId);

      expect((await save(source, markedBody())).status).toBe(200);

      expect(await storedRelationship(linkId)).toMatchObject({
         attached: false,
         mentioned: false,
         deleted: true,
      });
      expect(await relationshipEventKinds(linkId)).toEqual([
         'relationship.created',
         'relationship.detached',
         'relationship.deleted',
      ]);
   });

   it('refuses a mark on a link it cannot see, an unknown id, or a link with no end at the note', async () => {
      signInAs(stranger);
      const strangersNote = await createNoteWith();
      const strangersLink = await link(
         strangersNote.id,
         (await createNoteWith()).id,
      );

      signInAs(owner);
      const note = await createNoteWith();
      const elsewhere = await link(
         (await createNoteWith()).id,
         (await createNoteWith()).id,
      );

      for (const relationshipId of [strangersLink, randomUUID(), elsewhere]) {
         const response = await save(note, markedBody(relationshipId));
         expect(response.status).toBe(422);
         expect(await errorCode(response)).toBe('mention_not_allowed');
      }
      expect(await mentionedIds(note.id)).toEqual([]);
   });

   it('refuses a note created with a mark it may not have, and creates nothing', async () => {
      signInAs(owner);
      const id = randomUUID();

      const response = await POST_NOTE(
         new Request('http://localhost/api/sandbox/notes', {
            method: 'POST',
            body: JSON.stringify({
               id,
               title: 'A note',
               body: markedBody(randomUUID()),
            }),
         }),
         NO_ROUTE_CONTEXT,
      );

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('mention_not_allowed');
      const notes =
         await testAdminDb`SELECT id FROM entity_index WHERE id = ${id}`;
      expect(notes).toHaveLength(0);
   });

   it('answers 400 for a mark whose id is not a uuid', async () => {
      signInAs(owner);
      const note = await createNoteWith();

      const response = await save(note, markedBody('not-a-uuid'));

      expect(response.status).toBe(400);
      expect(await errorCode(response)).toBe('validation_failed');
   });

   it("refuses a source mark on its own list's member (D290)", async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const { memberId } = await linkList(
         source.id,
         (await createNoteWith()).id,
      );

      const response = await save(source, markedBody(memberId));

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('member_not_mentionable');
   });

   it("accepts a target mark on a member and leaves the member's flags alone", async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const { memberId } = await linkList(source.id, target.id);
      const before = await storedRelationship(memberId);

      expect((await save(target, markedBody(memberId))).status).toBe(200);

      expect(await mentionedIds(target.id)).toEqual([memberId]);
      // Only the source's marks write `mentioned` (D291)
      expect(await storedRelationship(memberId)).toEqual(before);
      expect(before).toMatchObject({ mentioned: false, deleted: false });
   });

   it("keeps the target's mark on a link its source no longer holds", async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const linkId = await link(source.id, target.id);
      await save(source, markedBody(linkId));
      await detach(linkId);
      await save(target, markedBody(linkId));

      await save(source, markedBody());

      expect(await storedRelationship(linkId)).toMatchObject({ deleted: true });
      // The target still shows the mark, as "No longer linked" (decision 6)
      expect(await mentionedIds(target.id)).toEqual([linkId]);
      expect((await save(target, markedBody(linkId))).status).toBe(200);
      expect(await mentionedIds(target.id)).toEqual([linkId]);
   });

   it('tombstones everything one save lets go in one batch, a list with its members', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const linkId = await link(source.id, target.id);
      const { listId, memberId } = await linkList(source.id, target.id);
      await save(source, markedBody(linkId, listId));
      await detach(linkId);
      await detach(listId);

      await save(source, markedBody());

      const removed = await Promise.all(
         [linkId, listId, memberId].map(storedRelationship),
      );
      expect(removed.map((row) => row?.deleted)).toEqual([true, true, true]);
      // One batch per save, so a restore brings back exactly what it removed (decision 8)
      const batchIds = new Set(removed.map((row) => row?.deletion_batch_id));
      expect([...batchIds]).toEqual([expect.any(String)]);
      expect(await relationshipEventKinds(memberId)).toEqual([
         'relationship.created',
         'relationship.deleted',
      ]);
   });

   it('marks the source active again when its last `superseded-by` goes with its mark', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const linkId = await link(source.id, (await createNoteWith()).id, {
         type: 'superseded-by',
         confirm: true,
      });
      await save(source, markedBody(linkId));
      await detach(linkId);
      expect(await entityStatus(source.id)).toBe('superseded');

      expect((await save(source, markedBody())).status).toBe(200);

      expect(await storedRelationship(linkId)).toMatchObject({ deleted: true });
      expect(await entityStatus(source.id)).toBe('active');
   });

   it('writes no relationship and no event when the same save comes twice', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const linkId = await link(source.id, (await createNoteWith()).id);
      await save(source, markedBody(linkId));
      const before = await storedRelationship(linkId);
      const eventsBefore = await relationshipEventKinds(linkId);

      expect((await save(source, markedBody(linkId))).status).toBe(200);

      expect(await storedRelationship(linkId)).toEqual(before);
      expect(await relationshipEventKinds(linkId)).toEqual(eventsBefore);
      expect(await mentionedIds(source.id)).toEqual([linkId]);
   });

   it('keeps a mark on a tombstone without bringing the link back', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const linkId = await link(source.id, (await createNoteWith()).id);
      await save(source, markedBody(linkId));
      await detach(linkId);
      await save(source, markedBody());
      const tombstone = await storedRelationship(linkId);

      // The author undoes the delete in the editor: the mark comes back
      expect((await save(source, markedBody(linkId))).status).toBe(200);

      expect(await storedRelationship(linkId)).toEqual(tombstone);
      expect(await mentionedIds(source.id)).toEqual([linkId]);
   });
});

describe('a note save creates the links it declares', () => {
   it('creates a link held only by its mark, and tombstones it when the mark goes', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const id = randomUUID();

      const created = await save(source, markedBody(id), [
         { id, toId: target.id, type: 'cites', label: 'why' },
      ]);

      expect(created.status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({
         attached: false,
         mentioned: true,
         deleted: false,
      });
      expect(await mentionedIds(source.id)).toEqual([id]);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);

      expect((await save(source, markedBody())).status).toBe(200);
      expect(await storedRelationship(id)).toMatchObject({ deleted: true });
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
         'relationship.deleted',
      ]);
   });

   it('keeps one reference when both ends mention it, and closes no cycle', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const id = randomUUID();
      await save(source, markedBody(id), [
         { id, toId: target.id, type: 'cites' },
      ]);
      const before = await storedRelationship(id);

      expect((await save(target, markedBody(id))).status).toBe(200);

      expect(await relationshipIdsBetween(source.id, target.id)).toEqual([id]);
      expect(await mentionedIds(source.id)).toEqual([id]);
      expect(await mentionedIds(target.id)).toEqual([id]);

      // The target's mark is for display: dropping it does not touch the link
      expect((await save(target, markedBody())).status).toBe(200);
      expect(await mentionedIds(target.id)).toEqual([]);
      expect(await storedRelationship(id)).toEqual(before);
      expect(before).toMatchObject({ mentioned: true, deleted: false });
   });

   it('records the save, the new link, then the removed link, when one save swaps them', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const oldId = randomUUID();
      const newId = randomUUID();
      await save(source, markedBody(oldId), [{ id: oldId, toId: target.id }]);
      const eventsBefore = await eventsAbout(source.id, oldId, newId);

      const response = await save(source, markedBody(newId), [
         { id: newId, toId: target.id },
      ]);

      expect(response.status).toBe(200);
      const events = await eventsAbout(source.id, oldId, newId);
      expect(events.slice(eventsBefore.length)).toEqual([
         { kind: 'entity.content_saved', subjectId: source.id },
         { kind: 'relationship.created', subjectId: newId },
         { kind: 'relationship.deleted', subjectId: oldId },
      ]);
   });

   it('writes no relationship and no event when the same link is declared again', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const id = randomUUID();
      const newLink = { id, toId: (await createNoteWith()).id };
      await save(source, markedBody(id), [newLink]);
      const before = await storedRelationship(id);

      expect((await save(source, markedBody(id), [newLink])).status).toBe(200);

      expect(await storedRelationship(id)).toEqual(before);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('creates one link when the same declaration is sent twice in one save', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const id = randomUUID();
      const newLink = { id, toId: (await createNoteWith()).id };

      const response = await save(source, markedBody(id), [newLink, newLink]);

      expect(response.status).toBe(200);
      expect(await relationshipEventKinds(id)).toEqual([
         'relationship.created',
      ]);
   });

   it('accepts a repeated declaration of a link attached since', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const id = randomUUID();
      const newLink = { id, toId: (await createNoteWith()).id };
      await save(source, markedBody(id), [newLink]);
      await attach(id);

      expect((await save(source, markedBody(id), [newLink])).status).toBe(200);

      expect(await storedRelationship(id)).toMatchObject({
         attached: true,
         mentioned: true,
      });
   });

   it('refuses an id that names another link, a tombstone or a link of another user', async () => {
      signInAs(stranger);
      const strangersLink = await link(
         (await createNoteWith()).id,
         (await createNoteWith()).id,
      );

      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      const otherTarget = await link(source.id, (await createNoteWith()).id);
      const tombstone = randomUUID();
      await save(source, markedBody(tombstone), [
         { id: tombstone, toId: target.id },
      ]);
      await save(source, markedBody());

      for (const id of [otherTarget, tombstone, strangersLink]) {
         const response = await save(source, markedBody(id), [
            { id, toId: target.id },
         ]);
         expect(response.status).toBe(409);
         expect(await errorCode(response)).toBe('id_in_use');
      }
   });

   it('answers 400 for a new link with a `fromId` or the type `superseded-by`', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const toId = (await createNoteWith()).id;

      for (const extra of [{ fromId: source.id }, { type: 'superseded-by' }]) {
         const id = randomUUID();
         const response = await save(source, markedBody(id), [
            { id, toId, ...extra },
         ]);
         expect(response.status).toBe(400);
         expect(await errorCode(response)).toBe('validation_failed');
      }
   });

   it('refuses a new link that has no mark in the body', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const id = randomUUID();

      const response = await save(source, markedBody(), [
         { id, toId: (await createNoteWith()).id },
      ]);

      expect(response.status).toBe(422);
      expect(await errorCode(response)).toBe('relationship_not_mentioned');
      expect(await storedRelationship(id)).toBeUndefined();
   });

   it('refuses a new reference that closes a loop', async () => {
      signInAs(owner);
      const source = await createNoteWith();
      const target = await createNoteWith();
      await link(target.id, source.id, { type: 'cites' });
      const id = randomUUID();

      const response = await save(source, markedBody(id), [
         { id, toId: target.id, type: 'cites' },
      ]);

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe('cycle');
   });

   it('refuses a target the caller cannot see, and keeps nothing of the save', async () => {
      signInAs(stranger);
      const strangersNote = await createNoteWith();

      signInAs(owner);
      const source = await createNoteWith();
      const allowed = randomUUID();
      const refused = randomUUID();

      const response = await save(source, markedBody(allowed, refused), [
         { id: allowed, toId: (await createNoteWith()).id },
         { id: refused, toId: strangersNote.id },
      ]);

      expect(response.status).toBe(404);
      expect(await errorCode(response)).toBe('not_found');
      expect(await storedRelationship(allowed)).toBeUndefined();
      // The baseline did not move, so the same editor can save again
      expect((await save(source, markedBody())).status).toBe(200);
   });
});

describe('a note is created with the links it declares', () => {
   function postNote(id: string, linkId: string, toId: string) {
      return POST_NOTE(
         new Request('http://localhost/api/sandbox/notes', {
            method: 'POST',
            body: JSON.stringify({
               id,
               title: 'A note',
               body: markedBody(linkId),
               newRelationships: [{ id: linkId, toId }],
            }),
         }),
         NO_ROUTE_CONTEXT,
      );
   }

   it('creates the note and its link, and a repeat writes nothing', async () => {
      signInAs(owner);
      const target = await createNoteWith();
      const id = randomUUID();
      const linkId = randomUUID();

      const first = await postNote(id, linkId, target.id);
      expect(first.status).toBe(201);
      const stored = await storedRelationship(linkId);
      expect(stored).toMatchObject({ attached: false, mentioned: true });

      const repeat = await postNote(id, linkId, target.id);
      expect(repeat.status).toBe(201);
      expect(await repeat.json()).toEqual(await first.json());
      expect(await storedRelationship(linkId)).toEqual(stored);
      expect(await relationshipEventKinds(linkId)).toEqual([
         'relationship.created',
      ]);
   });

   it('refuses a repeat whose link has another target, though the body is equal', async () => {
      signInAs(owner);
      const id = randomUUID();
      const linkId = randomUUID();
      await postNote(id, linkId, (await createNoteWith()).id);

      const response = await postNote(id, linkId, (await createNoteWith()).id);

      expect(response.status).toBe(409);
      expect(await errorCode(response)).toBe('id_in_use');
   });
});
```

**How:** every scenario goes through the real guard and handlers. The two cases added in this segment are "keeps one reference when both ends mention it, and closes no cycle" and "records the save, the new link, then the removed link, when one save swaps them". Three planted mistakes (a target's save writes `mentioned`; the refs are saved before the entity; a removal records no event) each fail at least one of them. The cases that live in other files are the mixed loop (`cycle-graphs.test.ts`), the two-way supersede (`supersede.test.ts`) and a loop of other references (`create-relationship.test.ts`).

### Step 6.2 — comments the lesson made false

File: `SYN/src/db/schema/relationships.ts`. Two comments named "kinds of mention":

```ts
      // Held by a mark in the source's content. Only a save of that content
      // writes it (D291).
```

and, on `relationships_live_check`:

```ts
      // A live relationship needs a holder: the source attaches it, or the
      // source's content mentions it.
```

### Verify segment 6

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core **43**, synergy **195**, sandbox-notes **36** (34 + 2), sandbox-tasks 11; unit synergy **146**.

Run the closing check. Commit the tests (`test(synergy): one link mentioned from both ends, and the event order of a save`), push the branch and open the code PR `feat(synergy): a note save keeps its links equal to its marks`. Its `checks` job green in CI is the exit check.

---

## After the lesson

1. The squash-merged PR is [sidekick#97](https://github.com/mehtapratik/sidekick/pull/97). It adds no row to the plan's exit-criteria table: it builds what the save and link rules of lessons 10 and 11 stand on.
2. The dev database is migrated through Synergy `0020`. Tests: integration core 43, synergy 195, sandbox-notes 36, sandbox-tasks 11; unit synergy 146.
3. What stays open:
   - **Lesson 10** (save call, anchors) adds block and anchor ids to `extractRefs` and to the same `saveEntityRefs`.
   - **A `saveTask` split** into `updateTask` and its handler, as `updateNote`, in its own small refactor PR ([sidekick#98](https://github.com/mehtapratik/sidekick/pull/98)).
   - **B32** (explain a blocked delete) in [[backlogged-unplanned]].
   - **Direct mentions** (a Sneak Peek Link in content) will be Tiptap nodes, not marks; the editor lesson defines the node and `extractRefs` then reads its `relationshipId` too.
   - **`parseRouteId`:** the `z.uuid()` path-id check still sits in every handler that reads an id from the path.
   - **`LINKABLE_TYPES` is copied into many integration test files** (`note-mentions.test.ts` and `cycle-graphs.test.ts` add two). Move it to a shared test helper.
