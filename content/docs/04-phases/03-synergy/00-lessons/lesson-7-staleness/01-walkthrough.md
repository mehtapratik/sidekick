---
publish: true
id: build.phase-3.lesson-7
title: "Synergy Lesson 7 Walkthrough: Staleness Dots and the Roll-Up"
created: 2026-12-13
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
   - "[[04-phases/03-synergy/00-lessons/lesson-7-staleness/00-brief]]"
---

# Synergy Lesson 7 Walkthrough — Staleness Dots and the Roll-Up

This guide reproduces [[04-phases/03-synergy/00-lessons/lesson-7-staleness/00-brief|lesson 7]] of [[04-phases/03-synergy/00-plan|Phase 3]] step by step. A reference is a relationship that says "I rely on the target". In lesson 6 a reference stored a snapshot of its target's counters. In this lesson Synergy compares that snapshot with the target on every read. You build: a pure function that decides a reference's mark and attention level; the marks in the relationships list; a route that confirms "this link still holds" and moves the snapshot; the roll-up of an entity's outgoing references on its read response; and a file of scenario tests that proves the rules from a reader's view.

It implements the overview's Read path and API ([[03-system-design/functional-design/04-synergy/00-overview|Synergy]]), [[03-system-design/functional-design/04-synergy/mentions-and-link-lifetime|Mentions and link lifetime]] (only references carry the rules about change; the roll-up) and [[02-prd/03-features/01-synergy/04.prd.features.synergy.keeping-links-true|Keeping links true]].

It shipped as [sidekick#84](https://github.com/mehtapratik/sidekick/pull/84), one squash-merged PR from the branch `feat/synergy/staleness`, built in five segments. What was learned along the way is in [[04-phases/03-synergy/00-lessons/lesson-7-staleness/02-notes|the notes]].

Run every command from the Sidekick repo root unless a step says otherwise.

> **Post note (2026-12-30):** Synergy now has one folder for each noun and one file for each operation ([[D332]]). This page keeps the code and the paths of the lesson, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|one page]] says where each file is now. Follow the lessons in order, and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|lesson 14]] brings your code to the code of today.

## How to read this page

- **Each file appears once, in its final form, at the step that first needs it.** A file that several segments extend (such as `repository/relationships.ts`) is shown one function at a time. Type each part where the step shows it.
- **Imports.** Add the imports your editor offers, and remove the ones the linter calls unused. Prettier sorts them. Where a step changes the imports of a file, it shows the final import block.
- **Paths.** `SYN` below means `packages/platform/synergy`. Every path in a step is written in full.
- **Counts.** The test counts come from the segment handovers in the brief. They are the counts after each segment, not before.
- **Names.** The code uses the final names: `urgent` and `standard` (not "red"), `decideRelationshipStaleness` and `snapshot`. The brief used older words. The next section lists every departure.
- **Who typed what.** Pratik typed the lesson's code. The coach wrote the scenario test file of segment 5 and the backlog item, at Pratik's request.

## Where the build differs from the brief

- **`urgent`, not `red`.** The API says how much attention a reader needs. The user interface picks the colour ([[D283]]).
- **`undefined`, not `null`.** `mark` and `attention` are optional fields. The JSON leaves them out when there is nothing to show.
- **`decideRelationshipStaleness`, not `decideRelationshipMarks`.** The result is one object (a mark and an attention level), not a list of marks.
- **The snapshot route is `PATCH`, not `POST`, and it has a body.** The route is `PATCH /api/synergy/relationships/:id/snapshot` with `{ "toVersion": 2, "toRevision": 0 }`: the counters the author saw. The server moves the snapshot only while the target still has exactly those counters. Otherwise it answers 409 `snapshot_outdated`. This closes the race "the author confirms a version they never saw". The rule: `PATCH` when the client sends the end state; `POST` for an action whose values the server decides.
- **Two new error codes:** `not_a_reference` (422) and `snapshot_outdated` (409).
- **The roll-up ids hold the strongest level only.** The roll-up of one urgent and one standard reference lists only the urgent id.
- **The status `PATCH` answers the same body as the `GET`**, roll-up included. An ETag names one representation of a resource, so both routes must agree (D271).
- **`listOutgoingReferences` sorts** by `created_at, id`, because the ids are hashed into the ETag.
- **Eight scenario tests, not nine.** The ETag test of the brief's step 6 was written in segment 4.
- **A malformed path id answers 404**, as in every other handler ([[D282]]). Pratik asked for 400 in segment 3 and kept 404.

## Before you start

The branch comes from `main` after lesson 6 (relationships) merged. The dev database is migrated through Synergy `0017`.

```bash
git switch main && git pull
git switch -c feat/synergy/staleness
pnpm install
pnpm test:integration --output-logs=errors-only
```

Expected: green. Write down the integration test counts per package. At this point: **core 41, synergy 90, sandbox-notes 11, sandbox-tasks 11**. The Synergy unit tests (`pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`) count **35**.

Four rules from the brief decide what the code does:

1. A reference is **changed** when the target's version is ahead of the snapshot. It is **edited** when only the revision is ahead. The two counters are independent: a version save keeps `revision`.
2. **Attention** is `urgent` for changed, deprecated, superseded or deleted. It is `standard` for edited. Otherwise it is absent.
3. An association, a `locked` target and an `unknown` target get no mark and no attention. An urgent dot on a locked target would tell the reader that the target changed or was deleted.
4. The roll-up reads every live outgoing reference in one query. The same pure function decides each one, so the rule has one home. Moving the rule into SQL is backlog item B26.

---

# Segment 1 — The marks function

**Goal:** a pure function that decides a relationship's mark and attention, and the roll-up reducer. No database.

## Step 1.1 — The vocabulary

> **What and why:** the words the API uses for staleness, as constants and zod schemas. The mark says what moved. The attention level says how loudly to show it. The roll-up schema is used later by the entity read.

File: `SYN/src/contracts/relationship-marks.ts` (new)

```ts
import z from 'zod';

/**
 * What moved in a reference's target since the snapshot: `changed` (the
 * author flagged a new version) or `edited` (any other save). Never both:
 * `changed` wins.
 */
export const RELATIONSHIP_MARKS = ['changed', 'edited'] as const;

/** A reference's state. One of `RELATIONSHIP_MARKS` values. */
export type RelationshipMark = (typeof RELATIONSHIP_MARKS)[number];

/** The one colour a reader sees: `urgent` needs a look, `standard` is a quiet dot */
export const RELATIONSHIP_ATTENTION_LEVELS = ['urgent', 'standard'] as const;

/** How much a relationship needs the reader. One of
 * `RELATIONSHIP_ATTENTION_LEVELS` values. */
export type RelationshipAttentionLevel =
   (typeof RELATIONSHIP_ATTENTION_LEVELS)[number];

/**
 * The roll-up of an entity's outgoing references: the strongest attention
 * among them, and the ids that are the reason. `attention` is left out
 * when no attention is necessary.
 */
export const relationshipRollUpSchema = z.object({
   attention: z.enum(RELATIONSHIP_ATTENTION_LEVELS).optional(),
   relationshipIds: z.array(z.uuid()),
});

/** The roll-up of an entity's outgoing references */
export interface RelationshipRollUp extends z.infer<
   typeof relationshipRollUpSchema
> {}
```


File: `SYN/src/contracts/index.ts`. Add this export at the end of the file:

```ts
} from './relationship';
export {
   RELATIONSHIP_MARKS,
   type RelationshipMark,
   RELATIONSHIP_ATTENTION_LEVELS,
   type RelationshipAttentionLevel,
   relationshipRollUpSchema,
   type RelationshipRollUp,
} from './relationship-marks';
```


**How:** `RELATIONSHIP_MARKS` and `RELATIONSHIP_ATTENTION_LEVELS` are tuples with `as const`, so the types come from the values. `relationshipRollUpSchema` is the shape of the roll-up. Both of its fields are plain: `attention` is optional, `relationshipIds` is always an array.

## Step 1.2 — The pure function

> **What and why:** `decideRelationshipStaleness` takes the relationship's kind, its state (already decided by `decideRelationshipState`), its snapshot and the target's counters and status. It returns `{ mark, attention }`. It takes the state as input so the "locked before deleted" order stays in one place. `decideRollUp` reduces many such results to one answer.

File: `SYN/src/api/relationship-staleness.ts` (new)

```ts
import type { EntityStatus } from '../contracts/entity';
import type {
   RelationshipAttentionLevel,
   RelationshipMark,
   RelationshipRollUp,
} from '../contracts/relationship-marks';
import type { RelationshipState } from '../contracts/relationship-state';
import type { RelationshipKind } from '../contracts/relationship-type';

/** An entity's two content counters */
export interface Counter {
   version: number;
   revision: number;
}

/** What `decideRelationshipStaleness` reads */
export interface RelationshipStalenessInput {
   kind: RelationshipKind;
   // Already decided by `decideRelationshipState`
   state: RelationshipState;
   // The reference's `to_version` and `to_revision`
   snapshot: Counter;
   // The target's index row
   target: Counter & { status: EntityStatus };
}

/** A relationship's marks: what moved, and how loudly to show it */
export interface RelationshipStaleness {
   mark?: RelationshipMark;
   attention?: RelationshipAttentionLevel;
}

/** The relationship states in which a reader may learn what happened to the target */
const RELATIONSHIP_STATES_TO_MARK: ReadonlyArray<RelationshipState> = [
   'live',
   'deleted',
];

/** Target statuses that call for attention whatever the counters say */
const ENTITY_STATUSES_TO_MARK_URGENT: ReadonlyArray<EntityStatus> = [
   'deprecated',
   'superseded',
];

/**
 * Decides a relationship's mark and attention by comparing its snapshot with
 * the target's current counters. Pure: no database. The two counters are
 * independent (a version save keeps `revision`), so the version is checked
 * first and `changed` wins over `edited`.
 *
 * An association, and a `locked` or `unknown` target, get no marks: an urgent dot
 * on a locked target would tell the caller it changed or was deleted.
 */
export function decideRelationshipStaleness(
   input: RelationshipStalenessInput,
): RelationshipStaleness {
   const { kind, state: relationshipState, snapshot, target } = input;

   if (
      kind !== 'reference' ||
      !RELATIONSHIP_STATES_TO_MARK.includes(relationshipState)
   ) {
      return {};
   }

   const mark = decideMark(snapshot, target);
   const attention = decideAttention(mark, target.status, relationshipState);

   return {
      mark,
      attention,
   };
}

function decideMark(
   relationshipSnapshot: Counter,
   targetSnapshot: Counter,
): RelationshipMark | undefined {
   if (targetSnapshot.version > relationshipSnapshot.version) {
      return 'changed';
   }

   return targetSnapshot.revision > relationshipSnapshot.revision
      ? 'edited'
      : undefined;
}

function decideAttention(
   mark: RelationshipMark | undefined,
   targetStatus: EntityStatus,
   relationshipState: RelationshipState,
): RelationshipAttentionLevel | undefined {
   if (
      mark === 'changed' ||
      relationshipState === 'deleted' ||
      ENTITY_STATUSES_TO_MARK_URGENT.includes(targetStatus)
   ) {
      return 'urgent';
   }

   return mark === 'edited' ? 'standard' : undefined;
}

/** One outgoing reference as the roll-up reads it */
export interface RelationshipRollUpItem extends RelationshipStaleness {
   id: string;
}

/** Attention levels, strongest first: the roll-up takes the first one any reference has */
const ATTENTION_STRONGEST_FIRST: ReadonlyArray<RelationshipAttentionLevel> = [
   'urgent',
   'standard',
];

/**
 * Rolls the staleness of an entity's outgoing references up into one answer:
 * the strongest attention among them, and the references at that level. Pure.
 * @param items The entity's live outgoing references, each already decided
 */
export function decideRollUp(
   items: ReadonlyArray<RelationshipRollUpItem>,
): RelationshipRollUp {
   const attention = ATTENTION_STRONGEST_FIRST.find((level) =>
      items.some((item) => item.attention === level),
   );

   if (!attention) {
      return { relationshipIds: [] };
   }

   const relationshipIds = items
      .filter((item) => item.attention === attention)
      .map((item) => item.id);

   return { attention, relationshipIds };
}
```


**How:** the function leaves early for an association and for a `locked` or `unknown` state. Then it decides the mark from the two counters (version first, so `changed` wins), then the attention from the mark, the state and the target's status. `decideRollUp` finds the strongest level that any item has, and keeps only the items at that level.

## Step 1.3 — The unit tests

File: `SYN/src/api/relationship-staleness.test.ts` (new)

```ts
import { describe, expect, it } from 'vitest';

import {
   decideRelationshipStaleness,
   decideRollUp,
   type RelationshipStalenessInput,
} from './relationship-staleness';

// A reference whose snapshot matches its live, active target
const fresh: RelationshipStalenessInput = {
   kind: 'reference',
   state: 'live',
   snapshot: { version: 2, revision: 3 },
   target: { version: 2, revision: 3, status: 'active' },
};

type Overrides = Omit<Partial<RelationshipStalenessInput>, 'target'> & {
   target?: Partial<RelationshipStalenessInput['target']>;
};

const decide = (overrides: Overrides = {}) =>
   decideRelationshipStaleness({
      ...fresh,
      ...overrides,
      target: { ...fresh.target, ...overrides.target },
   });

describe('decideRelationshipStaleness', () => {
   it('has no mark and no attention when the snapshot matches the target', () => {
      expect(decide()).toEqual({});
   });

   it('is edited and standard when only the revision is ahead', () => {
      expect(decide({ target: { revision: 4 } })).toEqual({
         mark: 'edited',
         attention: 'standard',
      });
   });

   it('is changed and urgent when the version is ahead', () => {
      expect(decide({ target: { version: 3 } })).toEqual({
         mark: 'changed',
         attention: 'urgent',
      });
   });

   it('is changed when the version is ahead and the revision stayed', () => {
      // A version save keeps `revision`: the counters are independent
      expect(decide({ target: { version: 3, revision: 3 } }).mark).toBe(
         'changed',
      );
   });

   it('is changed, not edited, when both are ahead', () => {
      expect(decide({ target: { version: 3, revision: 4 } }).mark).toBe(
         'changed',
      );
   });

   it.each(['deprecated', 'superseded'] as const)(
      'is urgent for a %s target with nothing moved',
      (status) => {
         expect(decide({ target: { status } })).toEqual({
            attention: 'urgent',
         });
      },
   );

   it('is urgent for a deleted target, keeping the mark of the counters', () => {
      expect(decide({ state: 'deleted' })).toEqual({ attention: 'urgent' });
   });

   it('keeps the mark and goes urgent for an edited, deprecated target', () => {
      expect(decide({ target: { revision: 4, status: 'deprecated' } })).toEqual(
         { mark: 'edited', attention: 'urgent' },
      );
   });

   it('gives an association no mark and no attention, whatever moved', () => {
      expect(
         decide({
            kind: 'association',
            target: { version: 9, revision: 9, status: 'deprecated' },
         }),
      ).toEqual({});
   });

   it.each(['locked', 'unknown'] as const)(
      'gives a %s target no mark and no attention, whatever moved',
      (state) => {
         expect(
            decide({
               state,
               target: { version: 9, revision: 9, status: 'deprecated' },
            }),
         ).toEqual({});
      },
   );
});

describe('decideRollUp', () => {
   const idA = '0198a5a0-0000-7000-8000-00000000000a';
   const idB = '0198a5a0-0000-7000-8000-00000000000b';
   const idC = '0198a5a0-0000-7000-8000-00000000000c';
   const idD = '0198a5a0-0000-7000-8000-00000000000d';

   it('needs no attention when there are no references', () => {
      expect(decideRollUp([])).toEqual({ relationshipIds: [] });
   });

   it('needs no attention when no reference has any', () => {
      expect(decideRollUp([{ id: idA }, { id: idB }])).toEqual({
         relationshipIds: [],
      });
   });

   it('is standard when the strongest attention is standard', () => {
      expect(
         decideRollUp([{ id: idA }, { id: idB, attention: 'standard' }]),
      ).toEqual({ attention: 'standard', relationshipIds: [idB] });
   });

   it('is urgent when any reference is urgent, and lists only the urgent ones in order', () => {
      expect(
         decideRollUp([
            { id: idA, attention: 'standard' },
            { id: idB },
            { id: idC, attention: 'urgent' },
            { id: idD, attention: 'urgent' },
         ]),
      ).toEqual({
         attention: 'urgent',
         relationshipIds: [idC, idD],
      });
   });
});
```


## Verify segment 1

```bash
pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only
```

Expected: green. The Synergy unit tests go from 35 to **51** (16 new: 12 for the staleness function, 4 for the roll-up).

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm prettier:check
```

Expected: 35 of 35 tasks successful, and Prettier clean. Use these two commands as the closing check of every segment. `next build` catches route typing that `typecheck` misses.

Commit: `feat(synergy): decide a relationship's staleness` (the lesson branch had commit `a6f327c`).

---

# Segment 2 — Marks in the relationships list

**Goal:** every item of `GET /api/synergy/entities/:id/relationships` carries `mark` and `attention`.

Two decisions come first:

1. **How the list learns `kind`.** An inner join to `relationship_types` on `relationships.type = relationship_types.source_key`. `type` is a foreign key, so no row drops out.
2. **Which entity is the target for `direction=in`.** The marks always describe the target. For `direction=out` the target is the related entity. For `direction=in` the target is the listed entity, which the handler already loaded.

## Step 2.1 — The query learns the kind

File: `SYN/src/repository/relationships.ts`. Add the two imports to the import block (final block shown in step 3.4). Replace `RelationshipListRow` and `listRelationships` with:

```ts
/** A listed relationship with the entity it relates to */
export interface RelationshipListRow {
   relationship: RelationshipRow;
   /** The end that is not the listed entity; its row may be a tombstone */
   relatedEntity: EntityIndexRow;
   /** The kind of the relationship's type: only a reference can be stale */
   kind: RelationshipKind;
}

/**
 * One page of an entity's live relationships, newest first, each with the
 * index row of the related entity and the kind of its type. A deleted related entity
 * still comes back: its row is a tombstone, and the handler shows the relationship
 * as `deleted`. RLS limits both tables to the user's own rows.
 */
export async function listRelationships(
   tx: RlsTx,
   options: ListRelationshipsOptions,
): Promise<RelationshipListRow[]> {
   const { entityId, direction, type, after, limit } = options;

   const [ownColumn, relatedColumn] =
      direction === 'out'
         ? [relationships.fromId, relationships.toId]
         : [relationships.toId, relationships.fromId];

   return tx
      .select({
         relationship: relationships,
         relatedEntity: entityIndex,
         kind: relationshipTypes.kind,
      })
      .from(relationships)
      .innerJoin(entityIndex, eq(entityIndex.id, relatedColumn))
      .innerJoin(
         relationshipTypes,
         eq(relationshipTypes.sourceKey, relationships.type),
      )
      .where(
         and(
            eq(ownColumn, entityId),
            isNull(relationships.deletedAt),
            type === undefined ? undefined : eq(relationships.type, type),
            after === undefined
               ? undefined
               : sql`(${createdAtMillisecs}, ${relationships.id}) < (${after.createdAt.toISOString()}::timestamptz, ${after.id}::uuid)`,
         ),
      )
      .orderBy(desc(createdAtMillisecs), desc(relationships.id))
      .limit(limit);
}
```


**How:** `kind` joins the select list, and the second `innerJoin` adds `relationship_types`. The `relatedEntity` and `relationship` parts are the same as in lesson 6.

## Step 2.2 — The contract, the mapper and the handler

> **What and why:** these three change together. The mapper gets a new parameter, so the handler breaks until both change.

File: `SYN/src/contracts/relationship.ts`. Add the import, then replace `relationshipListItemSchema`:

```ts
import {
   RELATIONSHIP_ATTENTION_LEVELS,
   RELATIONSHIP_MARKS,
} from './relationship-marks';
```


```ts
/**
 * A relationship in a list: the relationship, the state of its related entity
 * for this caller, who that entity is, and, for a reference, whether its
 * target moved since the snapshot. The related entity is the target for
 * `direction=out` and the source for `direction=in`; the marks always describe
 * the target. `mark` and `attention` are left out when there is nothing to show.
 */
export const relationshipListItemSchema = relationshipSchema.extend({
   state: z.enum(RELATIONSHIP_STATES),
   mark: z.enum(RELATIONSHIP_MARKS).optional(),
   attention: z.enum(RELATIONSHIP_ATTENTION_LEVELS).optional(),
   relatedEntity: relatedEntitySchema,
});
```


File: `SYN/src/api/relationship.ts`. Final import block, then `toRelationshipListItem`:

```ts
import type {
   Relationship,
   RelationshipListItem,
} from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import type { EntityIndexRow } from '../repository/entities';
import type {
   OutgoingReferenceRow,
   RelationshipListRow,
   RelationshipRow,
} from '../repository/relationships';
import {
   decideRelationshipStaleness,
   type RelationshipRollUpItem,
} from './relationship-staleness';
import { decideRelationshipState } from './relationship-state';
```


```ts
/**
 * Maps a listed relationship to the item the API returns: the relationship,
 * the state of its related entity for this caller, that entity's name, type
 * and status (never its content), and the relationship's staleness.
 * @param target The relationship's target: the related entity for
 * `direction=out`, the listed entity for `direction=in`
 */
export function toRelationshipListItem(
   { relationship, relatedEntity, kind }: RelationshipListRow,
   target: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipListItem {
   const staleness = decideRelationshipStaleness({
      kind,
      // Decided for the target, which for `direction=in` is not the related entity
      state: decideRelationshipState(target, linkableTypes, enabledFeatures),
      snapshot: {
         version: relationship.toVersion,
         revision: relationship.toRevision,
      },
      target,
   });
   return {
      ...toRelationship(relationship),
      state: decideRelationshipState(
         relatedEntity,
         linkableTypes,
         enabledFeatures,
      ),
      ...staleness,
      relatedEntity: {
         id: relatedEntity.id,
         provider: relatedEntity.provider,
         type: relatedEntity.type,
         displayName: relatedEntity.displayName,
         status: relatedEntity.status,
      },
   };
}
```


File: `SYN/src/api/list-relationships.ts`. Replace the body construction at the end of the handler:

```ts
      const enabledFeatures = await readEnabledFeatures();
      const body: RelationshipsPage = {
         relationships: page.items.map((row) => {
            // The marks describe the target: the listed entity for backlinks
            const target = direction === 'out' ? row.relatedEntity : entity;
            return toRelationshipListItem(
               row,
               target,
               linkableTypes,
               enabledFeatures,
            );
         }),
         nextCursor: page.nextCursor,
      };
      return Response.json(body);
```


**How:** for `direction=in`, the item's `state` describes the related entity (the source), but the staleness needs the state of the target (the listed entity). So `toRelationshipListItem` decides the target's state again with `decideRelationshipState`. For `direction=out` the two are the same pure call, run twice. It is cheap and keeps one path for both directions.

## Step 2.3 — The tests

File: `SYN/tests/integration/list-relationships.test.ts`. Change the `saveEntityContent` import:

```ts
import {
   registerEntity,
   saveEntityContent,
} from '../../src/repository/entities';
```

Add the `saveEntity` helper after `relateEntities`:

```ts
async function saveEntity(
   user: string,
   id: string,
   bump: 'revision' | 'version',
   baselineContentSeq: number,
) {
   await withRLS(user, (tx) => {
      return saveEntityContent(tx, {
         id,
         baselineContentSeq,
         bump,
         displayName: 'Saved',
         actor: { kind: 'human', id: user },
      });
   });
}
```


Add this `describe` at the end of the file:

```ts
describe('GET /api/synergy/entities/:id/relationships: staleness', () => {
   it('marks a reference edited, standard, once its target gets a revision', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'Cites', NOTES, 'note');
      const task = await registerNewEntity(owner, 'Cited', TASKS, 'task');
      await relateEntities(note, task, { type: 'cites' });

      const before = await getRelationshipsListPage(note);
      await saveEntity(owner, task, 'revision', 0);
      const after = await getRelationshipsListPage(note);

      expect(before.relationships[0]).not.toHaveProperty('mark');
      expect(before.relationships[0]).not.toHaveProperty('attention');
      expect(after.relationships[0]).toMatchObject({
         mark: 'edited',
         attention: 'standard',
      });
   });

   it('marks a reference changed, urgent, once its target gets a version', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'Cites', NOTES, 'note');
      const task = await registerNewEntity(owner, 'Cited', TASKS, 'task');
      await relateEntities(note, task, { type: 'cites' });
      await saveEntity(owner, task, 'version', 0);

      const { relationships } = await getRelationshipsListPage(note);

      expect(relationships[0]).toMatchObject({
         mark: 'changed',
         attention: 'urgent',
      });
   });

   it('never marks an association, whatever its target did', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'Relates', NOTES, 'note');
      const task = await registerNewEntity(owner, 'Moves on', TASKS, 'task');
      await relateEntities(note, task, { type: 'related-to' });
      await saveEntity(owner, task, 'version', 0);

      const { relationships } = await getRelationshipsListPage(note);

      expect(relationships[0]).not.toHaveProperty('mark');
      expect(relationships[0]).not.toHaveProperty('attention');
   });

   it('shows the same marks on a backlink, decided against the listed entity', async () => {
      signInAs(owner);
      const note = await registerNewEntity(owner, 'Cites', NOTES, 'note');
      const task = await registerNewEntity(owner, 'Cited', TASKS, 'task');
      await relateEntities(note, task, { type: 'cites' });
      await saveEntity(owner, task, 'version', 0);

      const out = await getRelationshipsListPage(note);
      const incoming = await getRelationshipsListPage(task, '?direction=in');

      expect(incoming.relationships[0]).toMatchObject({
         relatedEntity: { id: note },
         mark: 'changed',
         attention: 'urgent',
      });
      expect(incoming.relationships[0]?.mark).toBe(out.relationships[0]?.mark);
   });
});
```


## Verify segment 2

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 41, **synergy 94** (90 + 4), sandbox-notes 11, sandbox-tasks 11. Then run the closing check from segment 1.

Prove the backlink test: in `listRelationships` handler, pass `row.relatedEntity` as the target for both directions. Only the backlink test fails. Undo the change.

Commit: `feat(synergy): marks in the relationships list` (`94414ff`).

---

# Segment 3 — The snapshot route

**Goal:** `PATCH /api/synergy/relationships/:id/snapshot` moves a reference's snapshot to the counters the author confirmed, and records `relationship.snapshot_moved`.

Three decisions come first:

1. **The payload of the event.** The relationship's ends and the snapshot before and after. The relationship row keeps only the new snapshot, so the event is the only history of the old one. Counters are not user content.
2. **The response.** 200 with the relationship (`toRelationship`), the same shape as the other relationship routes, for a move and for a repeat.
3. **The pure decision.** `decideSnapshotMove` returns `move`, `unchanged` or `outdated`, in `repository/relationship-snapshot-plan.ts`, beside `relationship-update-plan.ts` ([[D276]]).

## Step 3.1 — The event kind and its migration

File: `SYN/src/db/schema/outbox.ts`. Add the kind to the end of `OUTBOX_EVENT_KINDS`:

```ts
   'relationship.deleted',
   'relationship.snapshot_moved',
] as const;
```


File: `SYN/src/repository/outbox.ts`. Add the `Snapshot` interface after `RelationshipEnds`, and the payload to `OutboxPayloads`:

```ts
/** A reference's snapshot of its target's counters */
interface Snapshot {
   version: number;
   revision: number;
}
```


```ts
   'relationship.deleted': RelationshipEnds;
   // The counters before and after, so a reader sees how far the snapshot moved.
   // Counters are not user content.
   'relationship.snapshot_moved': RelationshipEnds & {
      from: Snapshot;
      to: Snapshot;
   };
```


Generate the migration. Run it from the repo root:

```bash
pnpm db:generate --filter=@sidekick/synergy
```

The command writes `SYN/src/db/migrations/0018_<random name>.sql`, a snapshot `meta/0018_snapshot.json` and a journal entry. They move together. The random name in the merged repo is `vengeful_moonstone`; yours differs. The SQL drops and re-adds the CHECK of the `kind` column:

```sql
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_kind_check" CHECK ("outbox"."kind" IN ('entity.created', 'entity.content_saved', 'entity.version_bumped', 'entity.status_changed', 'relationship.created', 'relationship.updated', 'relationship.attached', 'relationship.detached', 'relationship.deleted', 'relationship.snapshot_moved'));
```


Apply it to the dev database:

```bash
pnpm db:migrate
```

Expected: the migration runs with no error. Never regenerate or edit an applied migration ([[D280]]).

## Step 3.2 — Error codes and the request schema

File: `SYN/src/contracts/errors.ts`. Add the two codes to `SYNERGY_ERROR_CODE` and their statuses to `SYNERGY_ERROR_STATUS`:

```ts
   INVALID_IDEMPOTENCY_KEY: 'invalid_idempotency_key',
   NOT_A_REFERENCE: 'not_a_reference',
   SNAPSHOT_OUTDATED: 'snapshot_outdated',
});
```


```ts
   [SYNERGY_ERROR_CODE.INVALID_IDEMPOTENCY_KEY]: HTTP_STATUS.BAD_REQUEST,
   [SYNERGY_ERROR_CODE.NOT_A_REFERENCE]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.SNAPSHOT_OUTDATED]: HTTP_STATUS.CONFLICT,
};
```


File: `SYN/src/contracts/relationship.ts`. Add the request schema after `UpdateRelationshipRequest`:

```ts
export const moveRelationshipSnapshotRequestSchema = z.object({
   toVersion: z.int().min(1),
   toRevision: z.int().min(0),
});

/** The body of `PATCH /api/synergy/relationships/:id/snapshot` */
export interface MoveRelationshipSnapshotRequest extends z.infer<
   typeof moveRelationshipSnapshotRequestSchema
> {}
```


## Step 3.3 — The pure decision and its test

File: `SYN/src/repository/relationship-snapshot-plan.ts` (new)

```ts
/** A reference's snapshot: the target's counters it was last confirmed against */
export interface SnapshotCounters {
   toVersion: number;
   toRevision: number;
}

/** What `PATCH .../snapshot` does with one request */
export type SnapshotMove = 'move' | 'unchanged' | 'outdated';

/** What decideSnapshotMove reads */
export interface SnapshotMoveInput {
   /** The counters the author confirmed, from the request */
   requested: SnapshotCounters;
   /** The relationship's snapshot now */
   current: SnapshotCounters;
   /** The target's counters now */
   target: { version: number; revision: number };
}

/**
 * Decides what a snapshot request does, with no database access:
 * 1. `outdated`: the target is no longer at the counters the author saw.
 * 2. `unchanged`: the snapshot already holds them, so a repeat writes nothing (D272).
 * 3. `move`: the snapshot moves to them.
 */
export function decideSnapshotMove({
   requested,
   current,
   target,
}: SnapshotMoveInput): SnapshotMove {
   const targetMoved =
      requested.toVersion !== target.version ||
      requested.toRevision !== target.revision;
   if (targetMoved) {
      return 'outdated';
   }

   const alreadyThere =
      requested.toVersion === current.toVersion &&
      requested.toRevision === current.toRevision;

   return alreadyThere ? 'unchanged' : 'move';
}
```


File: `SYN/src/repository/relationship-snapshot-plan.test.ts` (new)

```ts
import { describe, expect, it } from 'vitest';

import { decideSnapshotMove } from './relationship-snapshot-plan';

// The relationship was confirmed at version 1, revision 0
const current = { toVersion: 1, toRevision: 0 };

describe('decideSnapshotMove', () => {
   it('moves when the author saw the target as it is now', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 2, toRevision: 3 },
            current,
            target: { version: 2, revision: 3 },
         }),
      ).toBe('move');
   });

   it('moves to a newer revision of the same version', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 1, toRevision: 4 },
            current,
            target: { version: 1, revision: 4 },
         }),
      ).toBe('move');
   });

   it('is unchanged when the snapshot already holds the counters', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 1, toRevision: 0 },
            current,
            target: { version: 1, revision: 0 },
         }),
      ).toBe('unchanged');
   });

   it('is outdated when the target got a new version after the author looked', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 2, toRevision: 3 },
            current,
            target: { version: 3, revision: 0 },
         }),
      ).toBe('outdated');
   });

   it('is outdated when only the revision moved on', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 2, toRevision: 3 },
            current,
            target: { version: 2, revision: 4 },
         }),
      ).toBe('outdated');
   });

   it('is outdated even when the request matches the old snapshot', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 1, toRevision: 0 },
            current,
            target: { version: 2, revision: 0 },
         }),
      ).toBe('outdated');
   });
});
```


**How:** `outdated` is checked first: if the target is no longer at the counters the author saw, nothing else matters. Then `unchanged` (the snapshot already holds them) makes a repeat write nothing ([[D272]]). Everything else is a `move`. A repeat after the target moved on answers `outdated`, so the author must look again.

Run `pnpm turbo test --filter=@sidekick/synergy --output-logs=errors-only`. Expected: the unit tests go from 51 to **57** (6 new).

## Step 3.4 — The repository function

File: `SYN/src/repository/relationships.ts`. Final import block:

```ts
import { randomUUID } from 'node:crypto';

import { and, desc, eq, isNull, sql, type InferSelectModel } from 'drizzle-orm';

import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { decideRelationshipState } from '../api/relationship-state';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type {
   MoveRelationshipSnapshotRequest,
   RelationshipDirection,
   UpdateRelationshipRequest,
} from '../contracts/relationship';
import type { RelationshipKind } from '../contracts/relationship-type';
import { entityIndex } from '../db/schema/entity-index';
import { relationshipTypes } from '../db/schema/relationship-types';
import { relationships } from '../db/schema/relationships';
import type { LinkableTypes } from '../registration/linkable-type';
import { currentUserId, toActorColumns, type Actor } from './actor';
import { wouldCloseCycle } from './cycle-check';
import { getEntity, type EntityIndexRow } from './entities';
import { SynergyError } from './errors';
import { recordEvent, recordEvents } from './outbox';
import { decideSnapshotMove } from './relationship-snapshot-plan';
import {
   getRelationshipType,
   type RelationshipTypeRow,
} from './relationship-types';
import {
   createRelationshipUpdateEvents,
   createRelationshipUpdatePlan,
   type RelationshipUpdatePlan,
} from './relationship-update-plan';
```


Add the function between `updateRelationship` and `deleteRelationship`:

```ts
/** What moveRelationshipSnapshot needs to move a reference's snapshot */
export interface MoveRelationshipSnapshotPayload {
   /** The id of the reference */
   relationshipId: string;
   /** The target's version and revision the author has seen and confirms */
   requested: MoveRelationshipSnapshotRequest;
   /** Who is confirming */
   actor: Actor;
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Moves a reference's snapshot to the target's counters the author confirmed
 * ("the link still holds"). Only the snapshot columns change: no counter moves on
 * either end. decideSnapshotMove decides; this function reads, checks, writes and
 * records:
 *
 * 1. An association has no snapshot to move.
 * 2. Both ends must be live and unlocked, because the write changes a relationship (D281).
 * 3. A request that matches the snapshot writes nothing and records nothing (D272).
 *
 * Throws SynergyError `not_found`, `locked`, `not_a_reference` or `snapshot_outdated`.
 */
export const moveRelationshipSnapshot = withUserLock(
   async function moveRelationshipSnapshot(
      tx: RlsTx,
      payload: MoveRelationshipSnapshotPayload,
   ): Promise<RelationshipRow> {
      const {
         relationshipId,
         requested,
         actor,
         linkableTypes,
         enabledFeatures,
      } = payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const type = await getRelationshipType(tx, current.type);
      if (type?.kind !== 'reference') {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_REFERENCE);
      }

      const { target } = await requireLiveEnds(
         tx,
         current.fromId,
         current.toId,
         linkableTypes,
         enabledFeatures,
      );

      const move = decideSnapshotMove({ requested, current, target });
      if (move === 'outdated') {
         throw new SynergyError(SYNERGY_ERROR_CODE.SNAPSHOT_OUTDATED);
      }
      if (move === 'unchanged') {
         return current;
      }

      const moved = requireRow(
         await tx
            .update(relationships)
            .set({
               toVersion: requested.toVersion,
               toRevision: requested.toRevision,
               updatedAt: sql`now()`,
               ...toActorColumns(actor),
               reason: null,
            })
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );

      await recordEvent(tx, {
         subjectId: relationshipId,
         kind: 'relationship.snapshot_moved',
         actor,
         payload: {
            fromId: moved.fromId,
            toId: moved.toId,
            from: { version: current.toVersion, revision: current.toRevision },
            to: { version: moved.toVersion, revision: moved.toRevision },
         },
      });

      return moved;
   },
);
```


**How:** the function runs in `withUserLock`, so two tabs run one after the other. It checks in this order: the relationship is live (`requireLiveRelationship`); the type is a reference, else `not_a_reference`; both ends are live and unlocked (`requireLiveEnds`, [[D281]]), because the write changes a relationship. Then `decideSnapshotMove` decides. A `move` writes only `to_version`, `to_revision`, `updated_at` and the actor columns, and records one event. Nothing on `entity_index` changes: no counter moves on either end.

## Step 3.5 — The handler, the export and the route

File: `SYN/src/api/move-relationship-snapshot.ts` (new)

```ts
import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import { moveRelationshipSnapshotRequestSchema } from '../contracts/relationship';
import type { LinkableTypes } from '../registration/linkable-type';
import { moveRelationshipSnapshot } from '../repository/relationships';
import { identifyActor } from './actor';
import { createSynergyErrorResponse } from './error-response';
import { toRelationship, type RelationshipRouteParams } from './relationship';

/**
 * `PATCH /api/synergy/relationships/:id/snapshot` with the target's `toVersion` and
 * `toRevision` the author has seen: moves the reference's snapshot there and answers
 * 200 with the relationship. A repeat that matches the snapshot answers the same
 * relationship and writes nothing (D272). An association answers 422
 * `not_a_reference`, and a target that has moved past the counters answers 409
 * `snapshot_outdated`. The route gives it the registry's map of linkable types.
 */
export function createMoveRelationshipSnapshotHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<RelationshipRouteParams> {
   return async function handleMoveRelationshipSnapshot({
      tx,
      req,
      params,
      caller,
      readEnabledFeatures,
   }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(
         req,
         moveRelationshipSnapshotRequestSchema,
      );
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const row = await moveRelationshipSnapshot(tx, {
            relationshipId: id,
            requested: parsed.data,
            actor: identifyActor(caller),
            linkableTypes,
            enabledFeatures: await readEnabledFeatures(),
         });

         return Response.json(toRelationship(row));
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```


File: `SYN/src/server.ts`. Add this line after the other relationship handlers:

```ts
export { createMoveRelationshipSnapshotHandler } from './api/move-relationship-snapshot';
```

File: `apps/app/src/app/api/synergy/relationships/[id]/snapshot/route.ts` (new)

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createMoveRelationshipSnapshotHandler } from '@sidekick/synergy/server';

/** Moves a reference's snapshot to the counters the author saw (see createMoveRelationshipSnapshotHandler) */
export const PATCH = withApiGuard(
   createMoveRelationshipSnapshotHandler(LINKABLE_TYPES),
   {
      lockUser: true,
   },
);
```


**How:** the handler checks the id with `z.uuid()` first. A malformed id answers 404, the same as a missing or foreign id ([[D282]]). Then `parseRequestBody` checks the body. The factory takes the registry's map of linkable types, as the other relationship handlers do.

## Step 3.6 — The integration test

File: `SYN/tests/integration/move-relationship-snapshot.test.ts` (new)

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { requireRow, withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { createMoveRelationshipSnapshotHandler } from '../../src/api/move-relationship-snapshot';
import { relationshipSchema } from '../../src/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import { registerEntity } from '../../src/repository/entities';
import { signInAs } from '../helpers';

// Proves PATCH /api/synergy/relationships/:id/snapshot end to end: the real guard,
// handler and database, with only the Supabase session faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';

// What the features registry builds for the app; Synergy's tests can't
// import the registry (the registry sits above Synergy).
const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, type: 'task', entitlement: TASKS },
   ],
]);

const owner = randomUUID();
const revoked = randomUUID();

// The same guard options as apps/app's route files
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const PATCH = withApiGuard(
   createMoveRelationshipSnapshotHandler(LINKABLE_TYPES),
   { lockUser: true },
);

/** Creates a relationship through the real route and answers its id */
async function createRelationshipThroughApi(body: {
   fromId: string;
   toId: string;
   type?: string;
}): Promise<string> {
   const id = randomUUID();
   const response = await POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, ...body }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);
   return id;
}

function moveSnapshot(id: string, body: unknown) {
   return PATCH(
      new Request(`http://localhost/api/synergy/relationships/${id}/snapshot`, {
         method: 'PATCH',
         body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id }) },
   );
}

async function newEntity(
   user: string,
   provider = NOTES,
   type = 'note',
): Promise<string> {
   const id = randomUUID();
   await withRLS(user, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type,
         displayName: 'An entity',
         actor: { kind: 'human', id: user },
      }),
   );
   return id;
}

// Reads as postgres, which bypasses RLS, so a check doesn't depend on the code under test
async function relationshipRow(id: string) {
   return requireRow(
      await testAdminDb`SELECT * FROM relationships WHERE id = ${id}`,
   );
}

async function entityRow(id: string) {
   return requireRow(
      await testAdminDb`SELECT version, revision, content_seq FROM entity_index WHERE id = ${id}`,
   );
}

async function relationshipEvents(id: string) {
   return testAdminDb`
      SELECT kind, payload FROM outbox WHERE subject_id = ${id} ORDER BY xact_id, id
   `;
}

/** A reference from a new note to a new task, as its author confirmed it */
async function createReference(user: string) {
   const note = await newEntity(user);
   const task = await newEntity(user, TASKS, 'task');
   const id = await createRelationshipThroughApi({
      fromId: note,
      toId: task,
      type: 'exception-to',
   });
   return { id, note, task };
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'snapshot-owner@example.com'),
         (${revoked}, 'snapshot-revoked@example.com')
   `;
   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES
         (${owner}, ${NOTES}),
         (${owner}, ${TASKS}),
         (${revoked}, ${NOTES}),
         (${revoked}, ${TASKS})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('PATCH /api/synergy/relationships/:id/snapshot', () => {
   it('moves the snapshot, records one event, and a repeat changes nothing', async () => {
      signInAs(owner);
      const { id, task } = await createReference(owner);
      await testAdminDb`UPDATE entity_index SET version = 3, revision = 2 WHERE id = ${task}`;
      const taskBefore = await entityRow(task);

      const first = await moveSnapshot(id, { toVersion: 3, toRevision: 2 });
      const afterFirst = await relationshipRow(id);
      const repeat = await moveSnapshot(id, { toVersion: 3, toRevision: 2 });

      expect(first.status).toBe(200);
      expect(relationshipSchema.parse(await first.json())).toMatchObject({
         id,
         toVersion: 3,
         toRevision: 2,
      });
      expect(repeat.status).toBe(200);
      expect(relationshipSchema.parse(await repeat.json())).toMatchObject({
         toVersion: 3,
         toRevision: 2,
      });
      expect((await relationshipRow(id)).updated_at).toEqual(
         afterFirst.updated_at,
      );
      expect(await relationshipEvents(id)).toMatchObject([
         { kind: 'relationship.created' },
         {
            kind: 'relationship.snapshot_moved',
            payload: {
               from: { version: 1, revision: 0 },
               to: { version: 3, revision: 2 },
            },
         },
      ]);
      // Metadata only: no counter moves on the target
      expect(await entityRow(task)).toEqual(taskBefore);
   });

   it('refuses an association with not_a_reference', async () => {
      signInAs(owner);
      const note = await newEntity(owner);
      const task = await newEntity(owner, TASKS, 'task');
      const id = await createRelationshipThroughApi({
         fromId: note,
         toId: task,
         type: 'related-to',
      });

      const response = await moveSnapshot(id, { toVersion: 1, toRevision: 0 });

      expect(response.status).toBe(422);
      expect(await response.json()).toEqual({ code: 'not_a_reference' });
      expect(await relationshipEvents(id)).toHaveLength(1);
   });

   it('refuses counters the target has moved past with snapshot_outdated', async () => {
      signInAs(owner);
      const { id, task } = await createReference(owner);
      // The author saw version 1, revision 1; the target then got a new version
      await testAdminDb`UPDATE entity_index SET version = 2, revision = 1 WHERE id = ${task}`;

      const response = await moveSnapshot(id, { toVersion: 1, toRevision: 1 });

      expect(response.status).toBe(409);
      expect(await response.json()).toEqual({ code: 'snapshot_outdated' });
      expect(await relationshipRow(id)).toMatchObject({
         to_version: 1,
         to_revision: 0,
      });
      expect(await relationshipEvents(id)).toHaveLength(1);
   });

   it('answers 404 for a deleted target and for an id that does not exist', async () => {
      signInAs(owner);
      const { id, task } = await createReference(owner);
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${task}`;

      const deletedTarget = await moveSnapshot(id, {
         toVersion: 1,
         toRevision: 0,
      });
      const missing = await moveSnapshot(randomUUID(), {
         toVersion: 1,
         toRevision: 0,
      });
      const malformed = await moveSnapshot('not-a-uuid', {
         toVersion: 1,
         toRevision: 0,
      });

      expect(deletedTarget.status).toBe(404);
      expect(missing.status).toBe(404);
      expect(malformed.status).toBe(404);
   });

   it('answers 403 when an end is locked', async () => {
      signInAs(revoked);
      const { id } = await createReference(revoked);
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const response = await moveSnapshot(id, { toVersion: 1, toRevision: 0 });

      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ code: 'locked' });
   });

   it('answers 400 for a body that is not two counters', async () => {
      signInAs(owner);
      const { id } = await createReference(owner);

      const empty = await moveSnapshot(id, {});
      const negative = await moveSnapshot(id, { toVersion: 0, toRevision: -1 });

      expect(empty.status).toBe(400);
      expect(negative.status).toBe(400);
   });
});
```


## Verify segment 3

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 41, **synergy 100** (94 + 6), sandbox-notes 11, sandbox-tasks 11. Then run the closing check from segment 1.

Prove the repeat test: remove the `unchanged` branch in `moveRelationshipSnapshot` (so a repeat writes again). The first test of the file fails. Undo the change.

Commit: `feat(synergy): move a reference's snapshot` (`2b8a2bd`).

---

# Segment 4 — The roll-up on the entity read

**Goal:** `GET /api/synergy/entities/:id` carries `rollUp: { attention?, relationshipIds }`, computed with one query, and the ETag covers it.

Three decisions come first:

1. **The query.** `listOutgoingReferences(tx, entityId)`: live relationships from the entity, inner join `relationship_types` with `kind = 'reference'`, inner join the target's index row (tombstones included). One statement.
2. **The read contract.** `entityReadSchema = entitySchema.extend({ rollUp })`. `toEntity` stays for the create responses.
3. **The handler needs the registry** to decide `locked` and `unknown`. So `readEntity` becomes `createReadEntityHandler(linkableTypes)`, like the list handler.

## Step 4.1 — The query

File: `SYN/src/repository/relationships.ts`. Add at the end of the file:

```ts
/** A live outgoing reference with its target's index row */
export interface OutgoingReferenceRow {
   relationship: RelationshipRow;
   /** The target's index row; it may be a tombstone */
   target: EntityIndexRow;
}

/**
 * Every live reference from an entity, each with its target's index row, in
 * one statement on `relationships_from_id_idx`. Associations are left out:
 * only a reference can be stale. A deleted target still comes back (its
 * tombstone), because a deleted target calls for attention. Oldest first.
 * RLS limits all three tables to the user's own rows.
 */
export async function listOutgoingReferences(
   tx: RlsTx,
   entityId: string,
): Promise<OutgoingReferenceRow[]> {
   return (
      tx
         .select({ relationship: relationships, target: entityIndex })
         .from(relationships)
         .innerJoin(entityIndex, eq(entityIndex.id, relationships.toId))
         .innerJoin(
            relationshipTypes,
            eq(relationshipTypes.sourceKey, relationships.type),
         )
         .where(
            and(
               eq(relationships.fromId, entityId),
               isNull(relationships.deletedAt),
               eq(relationshipTypes.kind, 'reference'),
            ),
         )
         // A stable order keeps the roll-up's ids, and so the ETag, the same
         // from one read to the next
         .orderBy(relationships.createdAt, relationships.id)
   );
}
```


**How:** one statement, on the index `relationships_from_id_idx`, with the target row and the kind filter joined in. `ORDER BY created_at, id` matters. The ids go into the ETag. Without a stable order, an `UPDATE` (which writes a new row version elsewhere on disk) could swap two ids and give a 200 where a 304 was right. `created_at` does not change on an edit, and `id` breaks ties.

Optional check of the plan. Run this in `psql` against the dev database, with a real entity id. The first line makes Postgres use the index even though the tables are almost empty:

```sql
SET enable_seqscan = off;
EXPLAIN
SELECT r.*, e.*
FROM relationships r
JOIN entity_index e ON e.id = r.to_id
JOIN relationship_types t ON t.source_key = r.type
WHERE r.from_id = '<an entity id>' AND r.deleted_at IS NULL AND t.kind = 'reference'
ORDER BY r.created_at, r.id;
```

The segment handover recorded this plan (from the test database): an index scan on `relationships_from_id_idx` with the filter `deleted_at IS NULL`, then lookups in `entity_index_pkey` and `relationship_types_pkey` (filter `kind = 'reference'`) in nested loops, then a sort. This SQL is the equivalent of the Drizzle query; it was not run again when this page was written.

## Step 4.2 — The read contract

File: `SYN/src/contracts/entity.ts`. Add the import after `import { z } from 'zod';`:

```ts
import { relationshipRollUpSchema } from './relationship-marks';
```

Add at the end of the file:

```ts
/**
 * An entity as `GET /api/synergy/entities/:id` returns it: its index fields
 * and the roll-up of its outgoing references. A status change answers the
 * same; a provider's create answers `Entity`.
 */
export const entityReadSchema = entitySchema.extend({
   rollUp: relationshipRollUpSchema,
});

/** An entity as `GET /api/synergy/entities/:id` returns it */
export interface EntityRead extends z.infer<typeof entityReadSchema> {}
```


File: `SYN/src/contracts/index.ts`. Add `entityReadSchema` and `type EntityRead` to the export list from `./entity`:

```ts
   entityReadSchema,
   type EntityRead,
```

## Step 4.3 — The mapper and the two handlers

File: `SYN/src/api/relationship.ts`. Add `toRollUpItem` at the end of the file (the final import block is in step 2.2):

```ts
/**
 * Maps an outgoing reference to what `decideRollUp` reads: its id and its
 * staleness, decided in the same order as a list item (state, then marks).
 */
export function toRollUpItem(
   { relationship, target }: OutgoingReferenceRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): RelationshipRollUpItem {
   return {
      id: relationship.id,
      ...decideRelationshipStaleness({
         // listOutgoingReferences returns references only
         kind: 'reference',
         state: decideRelationshipState(target, linkableTypes, enabledFeatures),
         snapshot: {
            version: relationship.toVersion,
            revision: relationship.toRevision,
         },
         target,
      }),
   };
}
```


File: `SYN/src/api/read-entity.ts` (whole file, final form)

```ts
import { z } from 'zod';

import { createErrorResponse, type ApiHandler } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { EntityRead } from '../contracts/entity';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { LinkableTypes } from '../registration/linkable-type';
import { getEntity, type EntityIndexRow } from '../repository/entities';
import { listOutgoingReferences } from '../repository/relationships';
import {
   createEntityETag,
   createEntityHeaders,
   toEntity,
   type EntityRouteParams,
} from './entity';
import { toRollUpItem } from './relationship';
import { decideRollUp } from './relationship-staleness';

/**
 * Whether an `If-None-Match` header names this ETag. The header may list
 * several ETags, mark them weak (`W/"4"`) or be `*`.
 */
export function matchesIfNoneMatch(
   ifNoneMatch: string | null,
   etag: string,
): boolean {
   if (!ifNoneMatch) {
      return false;
   }

   return ifNoneMatch
      .split(',')
      .map((tag) => tag.trim().replace(/^W\//, ''))
      .some((tag) => tag === '*' || tag === etag);
}

/**
 * Reads what the API answers for an entity: its index fields and the roll-up
 * of its outgoing references. The read and the status change both answer
 * this, so their ETags agree.
 */
export async function readEntityWithRollUp(
   tx: RlsTx,
   row: EntityIndexRow,
   linkableTypes: LinkableTypes,
   enabledFeatures: ReadonlyArray<string>,
): Promise<EntityRead> {
   const references = await listOutgoingReferences(tx, row.id);

   return {
      ...toEntity(row),
      rollUp: decideRollUp(
         references.map((reference) =>
            toRollUpItem(reference, linkableTypes, enabledFeatures),
         ),
      ),
   };
}

/**
 * `GET /api/synergy/entities/:id`: an entity's index fields and the roll-up
 * of its outgoing references, with its ETag (createEntityETag), or 304 with
 * no body when the caller's `If-None-Match` already names it (D210). The
 * ETag hashes the whole body, so a change that moves only the roll-up gives a
 * new one (D271). Another user's id, a deleted entity and an id that never
 * existed all answer 404 (D209).
 */
export function createReadEntityHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function readEntity({ tx, req, params, readEnabledFeatures }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const row = await getEntity(tx, id, { includeDeleted: false });
      if (!row) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const entity = await readEntityWithRollUp(
         tx,
         row,
         linkableTypes,
         await readEnabledFeatures(),
      );
      const etag = createEntityETag(entity);
      const headers = createEntityHeaders(etag);

      if (matchesIfNoneMatch(req.headers.get('if-none-match'), etag)) {
         return new Response(null, {
            status: HTTP_STATUS.NOT_MODIFIED,
            headers,
         });
      }

      return Response.json(entity, { headers });
   };
}
```


File: `SYN/src/api/change-entity-status.ts` (whole file, final form)

```ts
import { z } from 'zod';

import {
   createErrorResponse,
   parseRequestBody,
   type ApiHandler,
} from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import { setEntityStatusRequestSchema } from '../contracts/entity';
import { SYNERGY_ERROR_CODE } from '../contracts/errors';
import type { LinkableTypes } from '../registration/linkable-type';
import { setEntityStatus } from '../repository/entities';
import { identifyActor } from './actor';
import {
   createEntityETag,
   createEntityHeaders,
   type EntityRouteParams,
} from './entity';
import { createSynergyErrorResponse } from './error-response';
import { readEntityWithRollUp } from './read-entity';

/**
 * `PATCH /api/synergy/entities/:id/status` with `{ "status": "deprecated" }`
 * or `"active"`: answers the entity after the change, as
 * `GET /api/synergy/entities/:id` would (roll-up included), with the same new
 * ETag. Another user's id, a deleted entity and an id that never existed all
 * answer 404 (D209).
 */
export function createChangeEntityStatusHandler(
   linkableTypes: LinkableTypes,
): ApiHandler<EntityRouteParams> {
   return async function changeEntityStatus({
      tx,
      req,
      params,
      caller,
      readEnabledFeatures,
   }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, setEntityStatusRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const row = await setEntityStatus(tx, {
            id,
            status: parsed.data.status,
            actor: identifyActor(caller),
         });
         const entity = await readEntityWithRollUp(
            tx,
            row,
            linkableTypes,
            await readEnabledFeatures(),
         );

         return Response.json(entity, {
            headers: createEntityHeaders(createEntityETag(entity)),
         });
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
}
```


**How:** `readEntityWithRollUp` builds the one representation both routes answer: the index fields and the roll-up. The `GET` hashes it for the ETag, then checks `If-None-Match`. The status `PATCH` answers the same body, so the ETag it returns is the one the next `GET` gives. The cost is one indexed query per status change.

## Step 4.4 — The exports and the routes

File: `SYN/src/server.ts`. Replace the two exports:

```ts
export { createReadEntityHandler } from './api/read-entity';
export { createChangeEntityStatusHandler } from './api/change-entity-status';
```

File: `apps/app/src/app/api/synergy/entities/[id]/route.ts` (whole file)

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createReadEntityHandler } from '@sidekick/synergy/server';

/** Reads an entity's index fields and roll-up, with an ETag and 304
 * (see createReadEntityHandler) */
export const GET = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
```


File: `apps/app/src/app/api/synergy/entities/[id]/status/route.ts` (whole file)

```ts
import { withApiGuard } from '@sidekick/core/api';
import { LINKABLE_TYPES } from '@sidekick/features-registry/server';
import { createChangeEntityStatusHandler } from '@sidekick/synergy/server';

/** Deprecates an entity or makes it active again
 * (see createChangeEntityStatusHandler) */
export const PATCH = withApiGuard(
   createChangeEntityStatusHandler(LINKABLE_TYPES),
   { lockUser: true },
);
```


## Step 4.5 — The tests

File: `SYN/tests/integration/entity-status.test.ts`. The two handlers take an empty map (these notes have no references), and the parsed schema is the read schema. Change the imports and the two handler lines:

```ts
import { createChangeEntityStatusHandler } from '../../src/api/change-entity-status';
import { createReadEntityHandler } from '../../src/api/read-entity';
import { entityReadSchema } from '../../src/contracts/entity';
```

```ts
// No linkable types: these notes have no references, so the roll-up is empty
const PATCH = withApiGuard(createChangeEntityStatusHandler(new Map()), {
   lockUser: true,
});
const GET = withApiGuard(createReadEntityHandler(new Map()));
```


In the status test, replace both `entitySchema.parse(` calls with `entityReadSchema.parse(`.

File: `SYN/tests/integration/read-entities.test.ts` (whole file, final form)

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { createEntityETag } from '../../src/api/entity';
import { createReadEntityHandler } from '../../src/api/read-entity';
import { entityReadSchema } from '../../src/contracts/entity';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import {
   registerEntity,
   saveEntityContent,
   setEntityStatus,
} from '../../src/repository/entities';
import { signInAs } from '../helpers';

// Proves GET /api/synergy/entities/:id end to end: the real guard, handler
// and database, with only the Supabase session faked (see signInAs).
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';

// What the features registry builds for the app; Synergy's tests can't
// import the registry (the registry sits above Synergy).
const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, entitlement: NOTES, type: 'note' },
   ],
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, entitlement: TASKS, type: 'task' },
   ],
]);

const owner = randomUUID();
const revoked = randomUUID();
const stranger = randomUUID();

// The same guard options as apps/app's route files
const GET = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
const POST = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});

function read(id: string, ifNoneMatch?: string) {
   return GET(
      new Request(`http://localhost/api/synergy/entities/${id}`, {
         headers: ifNoneMatch ? { 'If-None-Match': ifNoneMatch } : {},
      }),
      { params: Promise.resolve({ id }) },
   );
}

// Registers a fresh entity, straight through the repository
async function newEntity(
   user: string = owner,
   provider: typeof NOTES | typeof TASKS = NOTES,
): Promise<string> {
   const id = randomUUID();
   await withRLS(user, (tx) =>
      registerEntity(tx, {
         id,
         provider,
         type: provider === NOTES ? 'note' : 'task',
         displayName: provider === NOTES ? 'A note' : 'A task',
         actor: { kind: 'human', id: user },
      }),
   );
   return id;
}

// A note citing a fresh task (a reference), made through POST as a client
// makes it, for the signed-in user
async function citeNewTask(user: string, noteId: string) {
   const taskId = await newEntity(user, TASKS);
   const relationshipId = randomUUID();
   const response = await POST(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({
            id: relationshipId,
            fromId: noteId,
            toId: taskId,
            type: 'cites',
         }),
      }),
      NO_ROUTE_CONTEXT,
   );
   expect(response.status).toBe(201);
   return { taskId, relationshipId };
}

// Saves a fresh entity's content once (its content_seq is still 0)
function saveOnce(
   id: string,
   bump: 'revision' | 'version',
   user: string = owner,
) {
   return withRLS(user, (tx) =>
      saveEntityContent(tx, {
         id,
         baselineContentSeq: 0,
         bump,
         displayName: 'Saved',
         actor: { kind: 'human', id: user },
      }),
   );
}

async function readRollUp(id: string) {
   const response = await read(id);
   expect(response.status).toBe(200);
   return entityReadSchema.parse(await response.json()).rollUp;
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES
         (${owner}, 'owner@example.com'),
         (${revoked}, 'revoked@example.com'),
         (${stranger}, 'stranger@example.com')
   `;

   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES
         (${owner}, ${NOTES}),
         (${owner}, ${TASKS}),
         (${revoked}, ${NOTES}),
         (${revoked}, ${TASKS})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('GET /api/synergy/entities/:id', () => {
   it('returns the entity with the hash of its JSON as the ETag', async () => {
      signInAs(owner);
      const id = await newEntity();

      const response = await read(id);
      // The response keeps its own contract
      const entity = entityReadSchema.parse(await response.json());

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).toBe(createEntityETag(entity));
      expect(response.headers.get('Cache-Control')).toBe('private, no-cache');
      expect(entity).toMatchObject({
         id,
         provider: 'sandbox-notes',
         type: 'note',
         contentSeq: 0,
         rollUp: { relationshipIds: [] },
      });
   });

   it('answers 304 with no body while the ETag still matches', async () => {
      signInAs(owner);
      const id = await newEntity();
      const etag = (await read(id)).headers.get('ETag') ?? '';

      const response = await read(id, etag);

      expect(response.status).toBe(304);
      expect(response.headers.get('ETag')).toBe(etag);
      expect(await response.text()).toBe('');
   });

   it('answers 200 with a new ETag once someone has saved', async () => {
      signInAs(owner);
      const id = await newEntity();
      const etag = (await read(id)).headers.get('ETag') ?? '';
      await withRLS(owner, (tx) =>
         saveEntityContent(tx, {
            id,
            baselineContentSeq: 0,
            bump: 'revision',
            displayName: 'Edited',
            actor: { kind: 'human', id: owner },
         }),
      );

      const response = await read(id, etag);

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).not.toBe(etag);
      expect(await response.json()).toMatchObject({ displayName: 'Edited' });
   });

   it('answers 404 for another user’s entity, the same as a missing one', async () => {
      signInAs(owner);
      const id = await newEntity();

      signInAs(stranger);
      const response = await read(id);

      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ code: 'not_found' });
   });

   it('answers 404 for a deleted entity', async () => {
      signInAs(owner);
      const id = await newEntity();
      // As postgres: deleting isn't a route yet (lesson 11)
      await testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`;

      const response = await read(id);

      expect(response.status).toBe(404);
   });

   it('answers 404, never 500, for an id that isn’t a uuid', async () => {
      signInAs(owner);

      const response = await read('not-a-uuid');

      expect(response.status).toBe(404);
   });
});

describe('GET /api/synergy/entities/:id: the roll-up', () => {
   it('needs no attention while every reference is fresh', async () => {
      signInAs(owner);
      const note = await newEntity();
      await citeNewTask(owner, note);

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({ relationshipIds: [] });
   });

   it('is standard once a cited task gets a revision', async () => {
      signInAs(owner);
      const note = await newEntity();
      const { taskId, relationshipId } = await citeNewTask(owner, note);
      await saveOnce(taskId, 'revision');

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({
         attention: 'standard',
         relationshipIds: [relationshipId],
      });
   });

   it.each([
      ['gets a version', (id: string) => saveOnce(id, 'version')],
      [
         'is deprecated',
         (id: string) =>
            withRLS(owner, (tx) =>
               setEntityStatus(tx, {
                  id,
                  status: 'deprecated',
                  actor: { kind: 'human', id: owner },
               }),
            ),
      ],
      [
         'is deleted',
         // As postgres: deleting isn't a route yet (lesson 11)
         (id: string) =>
            testAdminDb`UPDATE entity_index SET deleted_at = now() WHERE id = ${id}`,
      ],
   ])('is urgent once a cited task %s', async (_, moveTask) => {
      signInAs(owner);
      const note = await newEntity();
      const { taskId, relationshipId } = await citeNewTask(owner, note);
      await moveTask(taskId);

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [relationshipId],
      });
   });

   it('takes urgent over standard and lists only the urgent references', async () => {
      signInAs(owner);
      const note = await newEntity();
      const edited = await citeNewTask(owner, note);
      const changed = await citeNewTask(owner, note);
      await saveOnce(edited.taskId, 'revision');
      await saveOnce(changed.taskId, 'version');

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [changed.relationshipId],
      });
   });

   it('says nothing about a target the caller can no longer open', async () => {
      signInAs(revoked);
      const note = await newEntity(revoked);
      const { taskId } = await citeNewTask(revoked, note);
      await saveOnce(taskId, 'version', revoked);
      await testAdminDb`DELETE FROM user_feature_entitlements WHERE user_id = ${revoked} AND feature_key = ${TASKS}`;

      const rollUp = await readRollUp(note);

      expect(rollUp).toEqual({ relationshipIds: [] });
   });

   it('gives a new ETag, and a 200 to the old one, when only the roll-up moves', async () => {
      signInAs(owner);
      const note = await newEntity();
      const { taskId } = await citeNewTask(owner, note);
      const etag = (await read(note)).headers.get('ETag') ?? '';
      await saveOnce(taskId, 'version');

      const response = await read(note, etag);
      const entity = entityReadSchema.parse(await response.json());

      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).not.toBe(etag);
      // The note itself did not move: only its roll-up did
      expect(entity).toMatchObject({ version: 1, revision: 0, contentSeq: 0 });
      expect(entity.rollUp.attention).toBe('urgent');
   });
});
```


## Verify segment 4

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 41, **synergy 108** (100 + 8), sandbox-notes 11, sandbox-tasks 11. The Synergy unit tests stay at 57. Then run the closing check from segment 1.

Prove the deleted-target test: add `isNull(entityIndex.deletedAt)` to the `where` of `listOutgoingReferences`. Only the deleted test fails. Undo the change.

Commit: `feat(synergy): the roll-up on the entity read` (`13647e6`).

---

# Segment 5 — The scenario tests and the exit check

**Goal:** one test file that proves the lesson's rules from the note author's view, then the code PR.

The earlier test files keep the edge cases of each route. This file tells the scenarios end to end: a note cites a task, the task moves, the note sees it, the author confirms.

## Step 5.1 — The scenario file

File: `SYN/tests/integration/staleness.test.ts` (new)

```ts
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { withApiGuard } from '@sidekick/core/api';
import { withRLS } from '@sidekick/core/db';
import { createTestAdminDb, createTestAuthDb } from '@sidekick/test-utils/db';
import { NO_ROUTE_CONTEXT } from '@sidekick/test-utils/http';

import { createChangeEntityStatusHandler } from '../../src/api/change-entity-status';
import { createCreateRelationshipHandler } from '../../src/api/create-relationship';
import { createListRelationshipsHandler } from '../../src/api/list-relationships';
import { createMoveRelationshipSnapshotHandler } from '../../src/api/move-relationship-snapshot';
import { createReadEntityHandler } from '../../src/api/read-entity';
import { createUpdateRelationshipHandler } from '../../src/api/update-relationship';
import { entityReadSchema } from '../../src/contracts/entity';
import { relationshipsPageSchema } from '../../src/contracts/relationship';
import {
   buildLinkableTypeKey,
   type LinkableTypes,
} from '../../src/registration/linkable-type';
import {
   registerEntity,
   saveEntityContent,
} from '../../src/repository/entities';
import { signInAs } from '../helpers';

// The lesson's rules from a reader's view: a note cites a task, the task
// moves on, and the note's author sees the dots and clears them. Every call
// goes through the real guard, handlers and database; only the Supabase
// session is faked (see signInAs). The route files hold the edge cases.
vi.mock('@sidekick/core/supabase/server', () => ({
   createServerClient: vi.fn(),
}));

const testAuthDb = createTestAuthDb();
const testAdminDb = createTestAdminDb();

const NOTES = 'sandbox-notes';
const TASKS = 'sandbox-tasks';

// What the features registry builds for the app; Synergy's tests can't
// import the registry (the registry sits above Synergy).
const LINKABLE_TYPES: LinkableTypes = new Map([
   [
      buildLinkableTypeKey(NOTES, 'note'),
      { provider: NOTES, type: 'note', entitlement: NOTES },
   ],
   [
      buildLinkableTypeKey(TASKS, 'task'),
      { provider: TASKS, type: 'task', entitlement: TASKS },
   ],
]);

const owner = randomUUID();

// The same guard options as apps/app's route files
const CREATE = withApiGuard(createCreateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const UPDATE = withApiGuard(createUpdateRelationshipHandler(LINKABLE_TYPES), {
   lockUser: true,
});
const READ = withApiGuard(createReadEntityHandler(LINKABLE_TYPES));
const LIST = withApiGuard(createListRelationshipsHandler(LINKABLE_TYPES));
const CHANGE_STATUS = withApiGuard(
   createChangeEntityStatusHandler(LINKABLE_TYPES),
   { lockUser: true },
);
const MOVE_SNAPSHOT = withApiGuard(
   createMoveRelationshipSnapshotHandler(LINKABLE_TYPES),
   { lockUser: true },
);

async function registerNewEntity(provider: typeof NOTES | typeof TASKS) {
   const id = randomUUID();
   await withRLS(owner, (tx) => {
      return registerEntity(tx, {
         id,
         provider,
         type: provider === NOTES ? 'note' : 'task',
         displayName: 'an entity',
         actor: { kind: 'human', id: owner },
      });
   });
   return id;
}

async function relate(fromId: string, toId: string, type: string) {
   const id = randomUUID();
   const response = await CREATE(
      new Request('http://localhost/api/synergy/relationships', {
         method: 'POST',
         body: JSON.stringify({ id, fromId, toId, type }),
      }),
      NO_ROUTE_CONTEXT,
   );

   expect(response.status).toBe(201);
   return id;
}

// The first save of a fresh entity (its content_seq is still 0)
async function saveFirstTime(id: string, bump: 'version' | 'revision') {
   await withRLS(owner, (tx) =>
      saveEntityContent(tx, {
         id,
         baselineContentSeq: 0,
         bump,
         displayName: 'saved',
         actor: { kind: 'human', id: owner },
      }),
   );
}

async function setStatus(id: string, status: 'active' | 'deprecated') {
   const response = await CHANGE_STATUS(
      new Request(`http://localhost/api/synergy/entities/${id}/status`, {
         method: 'PATCH',
         body: JSON.stringify({ status }),
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

async function retype(id: string, type: string) {
   const response = await UPDATE(
      new Request(`http://localhost/api/synergy/relationships/${id}`, {
         method: 'PATCH',
         body: JSON.stringify({ type }),
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

// "Still holds": the author confirms the counters they looked at
async function confirmSnapshot(
   id: string,
   toVersion: number,
   toRevision: number,
) {
   const response = await MOVE_SNAPSHOT(
      new Request(`http://localhost/api/synergy/relationships/${id}/snapshot`, {
         method: 'PATCH',
         body: JSON.stringify({ toVersion, toRevision }),
      }),
      { params: Promise.resolve({ id }) },
   );
   expect(response.status).toBe(200);
}

/** What the author sees on the note: the title dot and each link's dot */
async function viewNote(noteId: string) {
   const readResponse = await READ(
      new Request(`http://localhost/api/synergy/entities/${noteId}`),
      {
         params: Promise.resolve({ id: noteId }),
      },
   );

   const listResponse = await LIST(
      new Request(
         `http://localhost/api/synergy/entities/${noteId}/relationships?direction=out`,
      ),
      {
         params: Promise.resolve({ id: noteId }),
      },
   );

   expect(readResponse.status).toBe(200);
   expect(listResponse.status).toBe(200);

   const { rollUp } = entityReadSchema.parse(await readResponse.json());
   const { relationships: links } = relationshipsPageSchema.parse(
      await listResponse.json(),
   );

   return {
      rollUp,
      links,
   };
}

/** A note and a task it relates to with this type, nothing saved yet */
async function relateNewNoteToNewTask(type: string) {
   const noteId = await registerNewEntity(NOTES);
   const taskId = await registerNewEntity(TASKS);
   const relationshipId = await relate(noteId, taskId, type);
   return { noteId, taskId, relationshipId };
}

beforeAll(async () => {
   await testAuthDb`
      INSERT INTO auth.users (id, email)
      VALUES (${owner}, 'staleness-owner@example.com')
   `;

   await testAdminDb`
      INSERT INTO user_feature_entitlements (user_id, feature_key)
      VALUES (${owner}, ${NOTES}), (${owner}, ${TASKS})
   `;
});

afterAll(async () => {
   await testAuthDb.end();
   await testAdminDb.end();
});

describe('staleness: a note cites a task that moves on', () => {
   it('shows an urgent dot after a version save with a change note', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');
      expect(await viewNote(noteId)).toMatchObject({
         rollUp: { relationshipIds: [] },
         links: [{ id: relationshipId }],
      });
      await saveFirstTime(taskId, 'version');
      const { rollUp, links } = await viewNote(noteId);
      expect(links).toMatchObject([
         { id: relationshipId, mark: 'changed', attention: 'urgent' },
      ]);
      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [relationshipId],
      });
   });
   it('shows a standard dot after a revision save', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');

      await saveFirstTime(taskId, 'revision');

      const { rollUp, links } = await viewNote(noteId);
      expect(links).toMatchObject([
         { id: relationshipId, mark: 'edited', attention: 'standard' },
      ]);
      expect(rollUp).toEqual({
         attention: 'standard',
         relationshipIds: [relationshipId],
      });
   });

   it('shows an urgent dot, with no mark, once the task is deprecated', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');

      await setStatus(taskId, 'deprecated');

      const { rollUp, links } = await viewNote(noteId);
      expect(links).toMatchObject([
         { id: relationshipId, attention: 'urgent' },
      ]);
      expect(links[0]?.mark).toBeUndefined();
      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [relationshipId],
      });
   });

   // Nothing sets `superseded` before lesson 8, so the test sets it as the
   // database owner would
   it('shows an urgent dot once the task is superseded', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');

      await testAdminDb`UPDATE entity_index SET status = 'superseded' WHERE id = ${taskId}`;

      const { rollUp, links } = await viewNote(noteId);
      expect(links).toMatchObject([
         { id: relationshipId, attention: 'urgent' },
      ]);
      expect(rollUp).toEqual({
         attention: 'urgent',
         relationshipIds: [relationshipId],
      });
   });
   it('clears the dots when the author confirms what they saw', async () => {
      signInAs(owner);
      const { noteId, taskId, relationshipId } =
         await relateNewNoteToNewTask('cites');
      await saveFirstTime(taskId, 'version');
      expect((await viewNote(noteId)).rollUp.attention).toBe('urgent');

      // The task is at version 2, revision 0 now
      await confirmSnapshot(relationshipId, 2, 0);

      const { rollUp, links } = await viewNote(noteId);
      expect(links[0]?.mark).toBeUndefined();
      expect(links[0]?.attention).toBeUndefined();
      expect(rollUp).toEqual({ relationshipIds: [] });
   });
   describe('staleness: associations and exceptions', () => {
      it('never marks an association, `violates` included', async () => {
         signInAs(owner);
         const { noteId, taskId } = await relateNewNoteToNewTask('related-to');
         await relate(noteId, taskId, 'violates');

         await saveFirstTime(taskId, 'version');
         await setStatus(taskId, 'deprecated');

         const { rollUp, links } = await viewNote(noteId);
         expect(links).toHaveLength(2);
         for (const link of links) {
            expect(link.mark).toBeUndefined();
            expect(link.attention).toBeUndefined();
         }
         expect(rollUp).toEqual({ relationshipIds: [] });
      });

      it('shows an urgent dot on an `exception-to` link when its rule gets a new version', async () => {
         signInAs(owner);
         const { noteId, taskId, relationshipId } =
            await relateNewNoteToNewTask('exception-to');

         await saveFirstTime(taskId, 'version');

         const { rollUp, links } = await viewNote(noteId);
         expect(links).toMatchObject([
            { id: relationshipId, mark: 'changed', attention: 'urgent' },
         ]);
         expect(rollUp).toEqual({
            attention: 'urgent',
            relationshipIds: [relationshipId],
         });
      });

      it('starts a retyped `violates` link fresh: no dot right after it becomes an `exception-to`', async () => {
         signInAs(owner);
         const { noteId, taskId, relationshipId } =
            await relateNewNoteToNewTask('violates');
         // The rule moves while the link is still an association
         await saveFirstTime(taskId, 'version');
         expect((await viewNote(noteId)).rollUp).toEqual({
            relationshipIds: [],
         });

         await retype(relationshipId, 'exception-to');

         const { rollUp, links } = await viewNote(noteId);
         expect(links[0]?.mark).toBeUndefined();
         expect(links[0]?.attention).toBeUndefined();
         expect(rollUp).toEqual({ relationshipIds: [] });
      });
   });
});
```


**How:** `viewNote` reads the roll-up from `GET /entities/:id` and each link from `GET .../relationships?direction=out`. A target set to `superseded` directly in SQL (as the database owner) proves the `superseded` rule, because nothing sets that status before lesson 8. The last scenario retypes a `violates` link to `exception-to` after the rule moved: the retype takes the target's current counters, so nothing shows.

## Step 5.2 — The backlog item

File: `content/docs/04-phases/backlogged-unplanned.md`. Add B26 at the end:

```md
### B26 — Move the attention rule into SQL
```

The item continues with its three paragraphs (What, Why deferred, When to implement); copy them from the file.

## Verify segment 5

```bash
pnpm test:integration --output-logs=errors-only
```

Expected: core 41, **synergy 116** (108 + 8), sandbox-notes 11, sandbox-tasks 11.

Prove the retype scenario: make `readMovedSnapshot` never return a snapshot. The retype scenario here fails, and so does the older retype test in `update-relationship.test.ts`. Undo the change.

Run the closing check from segment 1. Then push the branch and open the code PR `feat(synergy): staleness marks, the snapshot route and the roll-up`.

---

# After the lesson

1. The squash-merged PR is [sidekick#84](https://github.com/mehtapratik/sidekick/pull/84). Its `checks` job is the exit check.
2. What stays open:
   - **The roll-up shape for the 3b screens.** A client with only the entity read cannot highlight the standard references while an urgent one exists. If a screen needs it, the shape becomes ids per level. Revisit when a screen reads the roll-up.
   - **B26:** move the attention rule into SQL, only when profiling asks for it.
   - **`parseRouteId`:** the UUID check now sits in seven handlers.
   - **`LINKABLE_TYPES` is copied into six integration test files.** Move it to a shared test helper in its own small change.
   - **Rename `RelationshipState` to `RelationshipAvailability`** (Pratik to confirm the word): `state` sits next to the entity `status` and confuses.
