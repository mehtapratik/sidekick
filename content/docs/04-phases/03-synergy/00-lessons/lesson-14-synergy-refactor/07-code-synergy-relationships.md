---
publish: true
id: build.phase-3.lesson-14.code-synergy-relationships
title: "Synergy Lesson 14 Code, Part 4: Relationships"
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - api
   - database
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief]]"
---

# Synergy Lesson 14 Code, Part 4 — Relationships


This page has the final code of the noun `relationship`: the shapes of a relationship ([[D331]]), the eight operations, and what two or more of them share. The create and the save of refs are too long for one file, so each is a folder with the name of the operation.

Work on the branch from [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|part 1]], from the repo root (`~/Projects/sidekick`). The code is the merged code, copied by a script from `9b69404`. **New file** and **Replace the whole file** show all of the file. **Change these lines** is a `diff` block with the whole change: remove the `-` lines and add the `+` lines. The numbers name the pull requests that made the change, so you can find the prompt for it in [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|the walkthrough]].

## Contracts, tables and shared code

The browser imports a contract, so each contract that it needs is in `commons/contracts/` and imports only contracts.

### `packages/platform/synergy/src/relationship/commons/contracts/entity-refs.ts`

Moved from `packages/platform/synergy/src/contracts/entity-refs.ts`. Change these lines. From #117, #121.

```diff
@@ -57,9 +57,14 @@ const tiptapAnchorableNodeSchema = z.union([
       .transform(({ marks }) => ({ text: '\n', marks })),
 ]);
 
+// A mark whose id is missing reads as an empty id, never as no mark: the
+// caller's id check then refuses the save with 400. Read as no mark, it would
+// let a broken editor remove every link of a note in one save.
 const tiptapMarkSchema = z.object({
    type: z.string(),
-   attrs: z.object({ relationshipId: z.string() }),
+   attrs: z
+      .object({ relationshipId: z.string() })
+      .catch({ relationshipId: '' }),
 });
 
 // The relationship ids that the marks of one type name
```

### `packages/platform/synergy/src/relationship/commons/contracts/entity-refs.test.ts`

Moved from `packages/platform/synergy/src/contracts/entity-refs.test.ts`. Change these lines. From #117, #121.

```diff
@@ -9,6 +9,7 @@ import {
 } from './entity-refs';
 
 const first = '0198a1f0-0000-7000-8000-000000000001';
+
 const second = '0198a1f0-0000-7000-8000-000000000002';
 
 // A text node carrying a relationship mark, as the editor writes it
@@ -118,15 +119,18 @@ describe('extractRefs', () => {
       expect(extractRefs(body).mentions).toEqual([{ relationshipId: first }]);
    });
 
-   it('ignores a relationship mark without attrs', () => {
+   it.each([
+      ['no attrs', {}],
+      ['attrs without an id', { attrs: { id: first } }],
+   ])('reads a relationship mark with %s as an empty id', (_, rest) => {
       const body = doc(
          paragraph({
             type: 'text',
             text: 'broken',
-            marks: [{ type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP }],
+            marks: [{ type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP, ...rest }],
          }),
       );
-      expect(extractRefs(body).mentions).toEqual([]);
+      expect(extractRefs(body).mentions).toEqual([{ relationshipId: '' }]);
    });
 
    it('gives no ids for input that is not an object', () => {
```

### `packages/platform/synergy/src/relationship/commons/contracts/relationship-marks.ts`

Moved from `packages/platform/synergy/src/contracts/relationship-marks.ts`. Change these lines. From #116, #117.

```diff
@@ -1,4 +1,4 @@
-import z from 'zod';
+import { z } from 'zod';
 
 /**
  * What happened to a reference's target, strongest first; only the strongest
@@ -15,7 +15,7 @@ export const RELATIONSHIP_MARKS = [
    'edited',
 ] as const;
 
-/** A reference's state. One of `RELATIONSHIP_MARKS` values. */
+/** A reference's mark. One of `RELATIONSHIP_MARKS` values. */
 export type RelationshipMark = (typeof RELATIONSHIP_MARKS)[number];
 
 /** The one colour a reader sees: `urgent` needs a look, `standard` is a quiet dot */
```

### `packages/platform/synergy/src/relationship/commons/contracts/relationship-type.ts`

Moved from `packages/platform/synergy/src/contracts/relationship-type.ts`. The content does not change. From #117.

### `packages/platform/synergy/src/relationship/commons/contracts/relationship.ts`

Moved from `packages/platform/synergy/src/contracts/relationship.ts`. Replace the whole file. From #115, #116, #117.

```ts
import { z } from 'zod';

import { ENTITY_STATUSES } from '../../../entity/commons/contracts/entity';
import { ENTITY_AVAILABILITIES } from '../../../entity/commons/contracts/entity-availability';
import {
   RELATIONSHIP_ATTENTION_LEVELS,
   RELATIONSHIP_MARKS,
} from './relationship-marks';
import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from './relationship-type';

/** What role the relationship entry represents: solo relationship, list,
 * or a member of a list */
export const RELATIONSHIP_ROLES = ['solo', 'list', 'member'] as const;

/** Role of the relationship entry: solo, list or member */
export type RelationshipRole = (typeof RELATIONSHIP_ROLES)[number];

/** Which end of an entity's relationships a list reads: it points `out` or is pointed at `in` */
export const RELATIONSHIP_DIRECTIONS = ['out', 'in'] as const;

/** A list's direction. One of `RELATIONSHIP_DIRECTIONS` values. */
export type RelationshipDirection = (typeof RELATIONSHIP_DIRECTIONS)[number];

/** The longest label a relationship may carry: free text, but not a document */
export const RELATIONSHIP_LABEL_MAX_LENGTH = 500;

export const relationshipLabelSchema = z
   .string()
   .min(1)
   .max(RELATIONSHIP_LABEL_MAX_LENGTH);

// A supersede is a workflow of its own (D293): always a solo, and never
// declared by a save
export const typeExceptSupersededBySchema = z
   .string()
   .min(1)
   .refine((type) => type !== SUPERSEDED_BY_RELATIONSHIP_TYPE);

/** The body of `POST /api/synergy/relationships` for a solo relationship */
export const createSoloRelationshipRequestSchema = z.object({
   // A body without `role` is a solo relationship, as before lists existed
   role: z.literal('solo').default('solo'),
   // Client-generated, so a retry names the same relationship
   id: z.uuid(),
   fromId: z.uuid(),
   toId: z.uuid(),
   // A relationship type's source key. Left out, the relationship is 'untyped'.
   type: z.string().min(1).optional(),
   label: relationshipLabelSchema.optional(),
   // Only for `superseded-by`: the client has shown the warning to the user
   confirm: z.boolean().optional(),
});

/**
 * A new link a save declares from its content (D292): always solo, and its
 * source is always the saved entity, so it has no `fromId`. Strict, so a body
 * that sends `fromId` is refused (400), never quietly ignored.
 */
export const createMentionedRelationshipSchema = z.strictObject({
   // Client-generated, and also the `relationshipId` of the body's mark
   id: z.uuid(),
   toId: z.uuid(),
   // A supersede is a workflow, never a mark in content (D293)
   type: typeExceptSupersededBySchema.default('untyped'),
   label: relationshipLabelSchema.optional(),
});

/** A new link a save declares from its content */
export interface CreateMentionedRelationship extends z.infer<
   typeof createMentionedRelationshipSchema
> {}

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

/** A new link to anchored text, declared by the save of its target */
export type CreateAnchoredRelationship = z.infer<
   typeof createAnchoredRelationshipSchema
>;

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

/** The body of `PATCH /api/synergy/relationships/:id` */
export interface UpdateRelationshipRequest extends z.infer<
   typeof updateRelationshipRequestSchema
> {}

// What every relationship has, whatever its role
const relationshipBaseSchema = z.object({
   id: z.uuid(),
   fromId: z.uuid(),
   // A relationship type's source key: 'untyped', 'violates'
   type: z.string(),
   label: z.string().optional(),
   attached: z.boolean(),
   mentioned: z.boolean(),
   createdAt: z.iso.datetime(),
   updatedAt: z.iso.datetime(),
});

// What a solo and a member add: the target they point at
const targetedRelationshipSchema = relationshipBaseSchema.extend({
   toId: z.uuid(),
   // The target's version and revision when the relationship was made or last
   // confirmed
   toVersion: z.int(),
   toRevision: z.int(),
   // The words of the target it points at. Left out: it points at the whole
   // target, or the caller may not read the target (D324).
   anchoredText: z.string().optional(),
});

const soloRelationshipSchema = targetedRelationshipSchema.extend({
   role: z.literal('solo'),
});

const memberRelationshipSchema = targetedRelationshipSchema.extend({
   role: z.literal('member'),
   // The list it belongs to, and its place in that list
   parentId: z.uuid(),
   position: z.string(),
});

const listRelationshipSchema = relationshipBaseSchema.extend({
   role: z.literal('list'),
   // Its live members, in position order
   members: z.array(memberRelationshipSchema),
});

/** One link from a source to a target, as Synergy's API returns it */
export interface SoloRelationship extends z.infer<
   typeof soloRelationshipSchema
> {}

/** One link of a list, as Synergy's API returns it */
export interface MemberRelationship extends z.infer<
   typeof memberRelationshipSchema
> {}

/** A list with its members, as Synergy's API returns it. It has no target of its own. */
export interface ListRelationship extends z.infer<
   typeof listRelationshipSchema
> {}

/**
 * A relationship as Synergy's API returns it, the same for a create, a read and
 * an update: its fields, never its owner or provenance. `role` says which
 * fields it has (D331). Timestamps are ISO 8601 strings.
 */
export const relationshipSchema = z.discriminatedUnion('role', [
   soloRelationshipSchema,
   listRelationshipSchema,
   memberRelationshipSchema,
]);

/** A relationship as Synergy's API returns it */
export type Relationship = z.infer<typeof relationshipSchema>;

/**
 * The related entity of a listed relationship: the one that is not the entity
 * being listed. It is what the index knows of it (name, type and status, never
 * content) and what this caller may see of it. A `locked` or `unknown` entity
 * shows no more than this.
 */
export const relatedEntitySchema = z.object({
   id: z.uuid(),
   provider: z.string(),
   type: z.string(),
   displayName: z.string(),
   status: z.enum(ENTITY_STATUSES),
   availability: z.enum(ENTITY_AVAILABILITIES),
});

/** The related entity of a listed relationship */
export interface RelatedEntity extends z.infer<typeof relatedEntitySchema> {}

// What a relationship adds when it is listed for one entity
const entityRelationshipFields = {
   mark: z.enum(RELATIONSHIP_MARKS).optional(),
   attention: z.enum(RELATIONSHIP_ATTENTION_LEVELS).optional(),
   // The entity at the other end: the target for `direction=out`, the source for
   // `direction=in`
   relatedEntity: relatedEntitySchema,
};

/**
 * A relationship in a page of an entity's relationships: the relationship, its
 * related entity, and, for a reference, whether its target moved since the
 * snapshot. It is a solo or a member, never a list, so it always has a target.
 * The related entity is the target for `direction=out` and the source for
 * `direction=in`; the marks always describe the target. `mark` and `attention`
 * are left out when there is nothing to show.
 */
export const entityRelationshipSchema = z.discriminatedUnion('role', [
   soloRelationshipSchema.extend(entityRelationshipFields),
   memberRelationshipSchema.extend(entityRelationshipFields),
]);

/** One relationship in a page of an entity's relationships */
export type EntityRelationship = z.infer<typeof entityRelationshipSchema>;

/**
 * One page of `GET /api/synergy/entities/:id/relationships`, newest first.
 * `nextCursor` is null on the last page.
 */
export const relationshipsPageSchema = z.object({
   relationships: z.array(entityRelationshipSchema),
   nextCursor: z.string().nullable(),
});

/** One page of an entity's relationships */
export interface RelationshipsPage extends z.infer<
   typeof relationshipsPageSchema
> {}
```

### `packages/platform/synergy/src/relationship/commons/contracts/relationship.test.ts`

Moved from `packages/platform/synergy/src/contracts/relationship.test.ts`. Replace the whole file. From #115, #117.

```ts
import { describe, expect, it } from 'vitest';

import {
   createAnchoredRelationshipSchema,
   createMentionedRelationshipSchema,
   relationshipSchema,
   updateRelationshipRequestSchema,
} from './relationship';

const id = '0198a1f0-0000-7000-8000-000000000001';

const fromId = '0198a1f0-0000-7000-8000-000000000002';

const toId = '0198a1f0-0000-7000-8000-000000000003';

const parentId = '0198a1f0-0000-7000-8000-000000000004';

const memberId = '0198a1f0-0000-7000-8000-000000000005';

describe('createMentionedRelationshipSchema', () => {
   const parseNew = (body: unknown) =>
      createMentionedRelationshipSchema.safeParse(body);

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

describe('updateRelationshipRequestSchema', () => {
   const parseUpdate = (body: unknown) =>
      updateRelationshipRequestSchema.safeParse(body);

   it('reads `after` as a member id or null', () => {
      expect(parseUpdate({ after: memberId }).data).toEqual({
         after: memberId,
      });
      expect(parseUpdate({ after: null }).data).toEqual({ after: null });
      expect(parseUpdate({ after: 'x' }).success).toBe(false);
   });

   it('still refuses an empty body', () => {
      expect(parseUpdate({}).success).toBe(false);
   });
});

describe('a relationship that the API returns', () => {
   const now = '2026-12-15T00:00:00.000Z';
   const base = {
      fromId,
      type: 'cites',
      attached: true,
      mentioned: false,
      createdAt: now,
      updatedAt: now,
   };
   const list = { ...base, id, role: 'list' };
   const solo = {
      ...base,
      id: memberId,
      role: 'solo',
      toId,
      toVersion: 1,
      toRevision: 0,
   };
   const member = { ...solo, role: 'member', parentId: id, position: 'a0' };

   it.each([
      ['a solo without its target version', { ...solo, toVersion: undefined }],
      ['a member without its list', { ...member, parentId: undefined }],
      ['a member without its place', { ...member, position: undefined }],
   ])('refuses %s', (_name, body) => {
      expect(relationshipSchema.safeParse(body).success).toBe(false);
   });

   it('reads a list with its members, and refuses one without them', () => {
      const body = { ...list, members: [member] };
      expect(relationshipSchema.parse(body)).toEqual(body);
      expect(relationshipSchema.safeParse(list).success).toBe(false);
   });
});
```

### `packages/platform/synergy/src/relationship/db-schema/idempotency-keys.ts`

Moved from `packages/platform/synergy/src/db/schema/idempotency-keys.ts`. Change these lines. From #117, #121.

```diff
@@ -8,10 +8,9 @@ import {
 } from 'drizzle-orm/pg-core';
 
 import { toUtcTimestamp } from '@sidekick/core/db/columns';
+import { createOwnRowsPolicy } from '@sidekick/core/db/policies';
 import { profiles } from '@sidekick/core/db/schema';
 
-import { createOwnRowsPolicy } from './policies';
-
 /**
  * One row per create that came with an Idempotency-Key: what the client sent
  * (as a hash) and what we answered, so a retry gets the same answer instead of
```

### `packages/platform/synergy/src/relationship/db-schema/relationship-types.ts`

Moved from `packages/platform/synergy/src/db/schema/relationship-types.ts`. Change these lines. From #117.

```diff
@@ -3,11 +3,11 @@ import { boolean, check, pgPolicy, pgTable, text } from 'drizzle-orm/pg-core';
 
 import { timestamps } from '@sidekick/core/db/columns';
 
+import { createInListCheck, toSqlList } from '../../commons/db-schema/columns';
 import {
    RELATIONSHIP_KINDS,
    RELATIONSHIP_TYPE_STATUSES,
-} from '../../contracts/relationship-type';
-import { createInListCheck, toSqlList } from './columns';
+} from '../commons/contracts/relationship-type';
 
 /**
  * The vocabulary every relationship's type points at. Keys only (D201): the words
```

### `packages/platform/synergy/src/relationship/db-schema/relationships.ts`

Moved from `packages/platform/synergy/src/db/schema/relationships.ts`. Change these lines. From #117, #121.

```diff
@@ -13,17 +13,17 @@ import {
 } from 'drizzle-orm/pg-core';
 
 import { timestamps, tombstone } from '@sidekick/core/db/columns';
+import { createOwnRowsPolicy } from '@sidekick/core/db/policies';
 import { profiles } from '@sidekick/core/db/schema';
 
-import { RELATIONSHIP_ROLES } from '../../contracts/relationship';
 import {
    bytewiseText,
    createInListCheck,
    createProvenanceChecks,
    provenance,
-} from './columns';
-import { entityIndex } from './entity-index';
-import { createOwnRowsPolicy } from './policies';
+} from '../../commons/db-schema/columns';
+import { entityIndex } from '../../entity/db-schema/entity-index';
+import { RELATIONSHIP_ROLES } from '../commons/contracts/relationship';
 import { relationshipTypes } from './relationship-types';
 
 /**
@@ -33,8 +33,8 @@ import { relationshipTypes } from './relationship-types';
  *
  * Delete model: soft delete, tombstones visible (D66). The mentions panel must
  * explain why a relationship is gone, and a restore brings back one delete's batch.
- * RLS compares only user_id; the repository filters deleted_at in each query
- * that wants live relationships.
+ * RLS compares only user_id; each query that wants live relationships filters
+ * deleted_at itself.
  */
 export const relationships = pgTable(
    'relationships',
```

### `packages/platform/synergy/src/relationship/commons/add-list-member.ts`

New file. From #117, #118, #120.

```ts
import { withUserLock } from '@sidekick/core/db';

import { currentUserId, toActorColumns } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { requireLiveEntity } from '../../commons/entities';
import { SynergyError } from '../../commons/errors';
import { recordEvent } from '../../commons/outbox';
import {
   requireRelationshipRole,
   toRelationshipEnds,
   type MemberRelationshipRow,
} from '../../commons/relationship-row';
import { relationships } from '../db-schema/relationships';
import {
   requireActiveRelationshipType,
   requireLinkableTarget,
} from './relationship-checks';
import {
   createRelationshipPositionBetween,
   findRelationshipNeighbourPositions,
} from './relationship-positions';
import { listMembers, requireLiveRelationship } from './relationships';

/** What addListMember needs to add one member to a list */
interface AddListMemberPayload {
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
}

/**
 * Adds one member to a live list, as a complete edge with the list's `fromId`
 * and `type`. Under the user lock it checks, in this order: the list is live,
 * and a list; the source may be linked; the type is still active; the target
 * (requireLinkableTarget); and `after` is one of the list's live members.
 * It then writes one row, with a key between its two neighbours, and records
 * `relationship.created`. No other member changes.
 * Throws SynergyError `not_found` (also for a deleted list or someone else's),
 * `not_a_list`, `self_relationship`, `locked`, `deprecated_vocabulary`,
 * `cycle`, `not_a_member` or `id_in_use`: the endpoint decides beforehand
 * whether a repeated create is a replay.
 */
export const addListMember = withUserLock(async function addListMember(
   context: SynergyContext,
   payload: AddListMemberPayload,
): Promise<MemberRelationshipRow> {
   const { tx, actor } = context;
   const { id, parentId, toId, anchoredText, after } = payload;

   const list = await requireLiveRelationship(tx, parentId);
   if (list.role !== 'list') {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_LIST);
   }

   const { fromId, type } = list;
   await requireLiveEntity(context, fromId);
   const relationshipType = await requireActiveRelationshipType(tx, type);
   const target = await requireLinkableTarget(
      context,
      { fromId, toId },
      relationshipType,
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

   await recordEvent(context, {
      subjectId: id,
      kind: 'relationship.created',
      payload: { ...toRelationshipEnds(row), type },
   });

   return requireRelationshipRole(row, 'member');
});
```

### `packages/platform/synergy/src/relationship/commons/create-solo-relationship.ts`

New file. From #117, #118, #120.

```ts
import { withUserLock } from '@sidekick/core/db';

import { currentUserId, toActorColumns } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { SynergyError } from '../../commons/errors';
import { recordEvent } from '../../commons/outbox';
import {
   requireRelationshipRole,
   toRelationshipEnds,
   type SoloRelationshipRow,
} from '../../commons/relationship-row';
import { countReferencers } from '../../commons/relationships';
import { relationships } from '../db-schema/relationships';
import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from './contracts/relationship-type';
import { wouldCloseCycle } from './cycle-check';
import { markEntitySuperseded } from './entities';
import {
   requireActiveRelationshipType,
   requireDifferentEnds,
   requireLiveEnds,
} from './relationship-checks';

/** What createRelationship needs to create a relationship */
interface CreateRelationshipPayload {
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
}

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
 * user): the endpoint decides beforehand whether a repeated create is a replay.
 */
export const createRelationship = withUserLock(
   async function createRelationship(
      context: SynergyContext,
      payload: CreateRelationshipPayload,
   ): Promise<SoloRelationshipRow> {
      const { tx, actor } = context;
      const { id, fromId, toId, type, label, anchoredText, confirm, holder } =
         payload;

      requireDifferentEnds({ fromId, toId });

      const { source, target } = await requireLiveEnds(context, fromId, toId);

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
      const solo = requireRelationshipRole(createdRow, 'solo');

      await recordEvent(context, {
         subjectId: id,
         kind: 'relationship.created',
         payload: {
            ...toRelationshipEnds(solo),
            type: solo.type,
         },
      });

      if (startsSupersede) {
         await markEntitySuperseded(context, fromId);
      }

      return solo;
   },
);
```

### `packages/platform/synergy/src/relationship/commons/cycle-check.ts`

Moved from `packages/platform/synergy/src/repository/cycle-check.ts`. Change these lines. From #117.

```diff
@@ -2,7 +2,7 @@ import { sql } from 'drizzle-orm';
 
 import type { RlsTx } from '@sidekick/core/db';
 
-import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from '../contracts/relationship-type';
+import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from './contracts/relationship-type';
 
 /** The two ends of a reference about to be created or retyped */
 export interface ReferenceEnds {
```

### `packages/platform/synergy/src/relationship/commons/entities.ts`

New file. From #117, #120.

```ts
import { inArray } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import {
   getEntity,
   writeEntityStatus,
   type EntityIndexRow,
} from '../../commons/entities';
import { SynergyError } from '../../commons/errors';
import type { EntityStatus } from '../../entity/commons/contracts/entity';
import { entityIndex } from '../../entity/db-schema/entity-index';

/**
 * Moves an entity to a status that its `superseded-by` links decide. A
 * tombstone is moved too, so a later restore (backlog B36) brings back a status that
 * matches its links. Throws SynergyError `not_found` for an id the user has no
 * entity with.
 */
async function markEntityStatus(
   context: SynergyContext,
   id: string,
   status: EntityStatus,
): Promise<EntityIndexRow> {
   const current = await getEntity(context.tx, id, { includeDeleted: true });
   if (!current) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return writeEntityStatus(context, { current, status });
}

/**
 * Marks an entity superseded. Only the first live `superseded-by` link from
 * it calls this, in the link's own transaction.
 */
export function markEntitySuperseded(
   context: SynergyContext,
   id: string,
): Promise<EntityIndexRow> {
   return markEntityStatus(context, id, 'superseded');
}

/**
 * Marks an entity active again. Only the removal of its last live
 * `superseded-by` link calls this, in the removal's own transaction.
 */
export function markEntityActive(
   context: SynergyContext,
   id: string,
): Promise<EntityIndexRow> {
   return markEntityStatus(context, id, 'active');
}

/** Reads the index rows of these entities, tombstones included, in no fixed order */
export async function listEntitiesByIds(
   tx: RlsTx,
   ids: ReadonlyArray<string>,
): Promise<EntityIndexRow[]> {
   return tx
      .select()
      .from(entityIndex)
      .where(inArray(entityIndex.id, [...ids]));
}
```

### `packages/platform/synergy/src/relationship/commons/relationship-checks.ts`

New file. From #117, #120.

```ts
import type { RlsTx } from '@sidekick/core/db';

import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { requireLiveEntity, type EntityIndexRow } from '../../commons/entities';
import { SynergyError } from '../../commons/errors';
import { wouldCloseCycle, type ReferenceEnds } from './cycle-check';
import {
   getRelationshipType,
   type RelationshipTypeRow,
} from './relationship-types';

/**
 * Reads both ends of a relationship, which must be live and linkable by the
 * caller. Throws SynergyError `not_found` or `locked` (requireLiveEntity).
 */
export async function requireLiveEnds(
   context: SynergyContext,
   fromId: string,
   toId: string,
): Promise<{ source: EntityIndexRow; target: EntityIndexRow }> {
   const source = await requireLiveEntity(context, fromId);
   const target = await requireLiveEntity(context, toId);

   return {
      source,
      target,
   };
}

/**
 * Reads a relationship type a relationship may use. Throws SynergyError `not_found` for a
 * key that is not in the vocabulary and `deprecated_vocabulary` for one that
 * is deprecated.
 */
export async function requireActiveRelationshipType(
   tx: RlsTx,
   sourceKey: string,
): Promise<RelationshipTypeRow> {
   const relationshipType = await getRelationshipType(tx, sourceKey);

   if (!relationshipType) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   if (relationshipType.status === 'deprecated') {
      throw new SynergyError(SYNERGY_ERROR_CODE.DEPRECATED_VOCABULARY);
   }

   return relationshipType;
}

/** Throws SynergyError `self_relationship` for a link from an entity to itself (D303) */
export function requireDifferentEnds({ fromId, toId }: ReferenceEnds): void {
   if (fromId === toId) {
      throw new SynergyError(SYNERGY_ERROR_CODE.SELF_RELATIONSHIP);
   }
}

/**
 * Checks the target of a member about to be created: it is not the list's own
 * source, the entity is live and the caller may link it, and a member of a
 * reference list closes no loop. Returns the target's index row, which the
 * member snapshots.
 * Throws SynergyError `self_relationship`, `not_found`, `locked` or `cycle`.
 */
export async function requireLinkableTarget(
   context: SynergyContext,
   ends: ReferenceEnds,
   relationshipType: RelationshipTypeRow,
): Promise<EntityIndexRow> {
   requireDifferentEnds(ends);

   const target = await requireLiveEntity(context, ends.toId);

   // Associations may cycle; only a reference can close a loop.
   if (
      relationshipType.kind === 'reference' &&
      (await wouldCloseCycle(context.tx, ends, relationshipType.sourceKey))
   ) {
      throw new SynergyError(SYNERGY_ERROR_CODE.CYCLE);
   }

   return target;
}
```

### `packages/platform/synergy/src/relationship/commons/relationship-positions.ts`

New file. From #117.

```ts
import { generateKeyBetween } from 'fractional-indexing';

/**
 * A position key that sorts between `before` and `after`. Leave `before` out
 * for the start of a list and `after` for the end. Keys sort in byte order,
 * as the `COLLATE "C"` column does.
 */
export function createRelationshipPositionBetween(
   before?: string | undefined,
   after?: string | undefined,
): string {
   // The library returns a key for swapped neighbours without an error, which
   // would put a member in the wrong place
   if (before !== undefined && after !== undefined && before >= after) {
      throw new Error(`Position ${before} does not sort before ${after}`);
   }

   return generateKeyBetween(before, after);
}

/** A live member of a list: its id and its place in the list */
export interface RelationshipMemberPosition {
   id: string;
   position: string;
}

/** The two keys a new key goes between; an end of the list has no neighbour */
interface RelationshipNeighbourPositions {
   before: string | undefined;
   after: string | undefined;
}

/**
 * Finds the keys of the two members a new member goes between when it is
 * inserted after the member `insertAfterId`: `..., [that member], NEW, [next member], ...`.
 * Answers `undefined` when `insertAfterId` is an id that is not in `members`.
 *
 * @param members - The list's live members, in position order.
 * @param insertAfterId - A member's id: insert right after it. `null`: insert
 * first. `undefined`: insert last.
 */
export function findRelationshipNeighbourPositions(
   members: ReadonlyArray<RelationshipMemberPosition>,
   insertAfterId: string | null | undefined,
): RelationshipNeighbourPositions | undefined {
   // `undefined` = insert new relationship member row as last item
   if (insertAfterId === undefined) {
      return { before: members.at(-1)?.position, after: undefined };
   }

   // `null` = insert new relationship member row as first item
   if (insertAfterId === null) {
      return { before: undefined, after: members.at(0)?.position };
   }

   const index = members.findIndex((member) => member.id === insertAfterId);
   if (index === -1) {
      return undefined;
   }

   return {
      before: members.at(index)?.position,
      after: members.at(index + 1)?.position,
   };
}
```

### `packages/platform/synergy/src/relationship/commons/relationship-positions.test.ts`

Moved from `packages/platform/synergy/src/repository/relationship-positions.test.ts`. Replace the whole file. From #117.

```ts
import { describe, expect, it } from 'vitest';

import { createRelationshipPositions } from '../create-relationship/create-relationship-list';
import {
   createRelationshipPositionBetween,
   findRelationshipNeighbourPositions,
} from './relationship-positions';

const MEMBERS = [
   { id: 'a', position: 'a0' },
   { id: 'b', position: 'a1' },
   { id: 'c', position: 'a2' },
];

describe('findRelationshipNeighbourPositions', () => {
   it('puts a member last when `after` is left out', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, undefined)).toEqual({
         before: 'a2',
         after: undefined,
      });
   });

   it('puts a member first when `after` is null', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, null)).toEqual({
         before: undefined,
         after: 'a0',
      });
   });

   it('puts a member between a member and the next one', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, 'a')).toEqual({
         before: 'a0',
         after: 'a1',
      });
   });

   it('has no next neighbour after the last member', () => {
      expect(findRelationshipNeighbourPositions(MEMBERS, 'c')).toEqual({
         before: 'a2',
         after: undefined,
      });
   });

   it('has no neighbours in an empty list', () => {
      const none = { before: undefined, after: undefined };

      expect(findRelationshipNeighbourPositions([], undefined)).toEqual(none);
      expect(findRelationshipNeighbourPositions([], null)).toEqual(none);
   });

   it('answers undefined when `after` is not a member', () => {
      expect(
         findRelationshipNeighbourPositions(MEMBERS, 'unknown'),
      ).toBeUndefined();
   });
});

const byteOrder = (a: string, b: string) =>
   Buffer.compare(Buffer.from(a), Buffer.from(b));

describe('createRelationshipPositionBetween', () => {
   it('makes the first key of an empty list', () => {
      expect(createRelationshipPositionBetween(undefined, undefined)).toBe(
         'a0',
      );
   });

   it('makes a key before the first', () => {
      const key = createRelationshipPositionBetween(undefined, 'a0');
      expect(key < 'a0').toBe(true);
   });

   it('makes a key after the last', () => {
      const key = createRelationshipPositionBetween('a0', undefined);
      expect(key > 'a0').toBe(true);
   });

   it('makes a key between two neighbours', () => {
      const key = createRelationshipPositionBetween('a0', 'a1');
      expect('a0' < key && key < 'a1').toBe(true);
   });

   it('keeps 50 inserts at the same place in order, each key new', () => {
      const keys = ['a0', 'a1'];
      for (let i = 0; i < 50; i += 1) {
         // Always right after the first member, before the one added last
         keys.splice(1, 0, createRelationshipPositionBetween(keys[0], keys[1]));
      }
      expect([...keys].sort()).toEqual(keys);
      expect(new Set(keys).size).toBe(keys.length);
   });

   it('sorts every key the same with `<` as in byte order', () => {
      const keys = [
         createRelationshipPositionBetween(undefined, 'a0'),
         ...createRelationshipPositions(100),
         createRelationshipPositionBetween('a0', 'a1'),
      ];
      for (const a of keys) {
         for (const b of keys) {
            expect(a < b).toBe(byteOrder(a, b) < 0);
         }
      }
   });

   it('throws when before is not smaller than after', () => {
      expect(() => createRelationshipPositionBetween('a0', 'a0')).toThrow();
      expect(() => createRelationshipPositionBetween('a1', 'a0')).toThrow();
   });
});
```

### `packages/platform/synergy/src/relationship/commons/relationship-removal.ts`

New file. From #117, #120.

```ts
import { and, eq, isNull, sql } from 'drizzle-orm';

import { withUserLock } from '@sidekick/core/db';

import { toActorColumns } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { recordEvents } from '../../commons/outbox';
import {
   toRelationshipEnds,
   type ListRelationshipRow,
   type RelationshipRow,
} from '../../commons/relationship-row';
import { relationships } from '../db-schema/relationships';
import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from './contracts/relationship-type';
import { markEntityActive } from './entities';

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

/**
 * Tombstones the live members of a deleted list, under the list's own deletion
 * batch (a restore brings back one whole batch), and records one
 * `relationship.deleted` for each. A list with no live members writes nothing.
 * It takes the user lock like every write; the caller holds it already, so
 * taking it again waits for nothing.
 */
const deleteListMembers = withUserLock(async function deleteListMembers(
   context: SynergyContext,
   list: ListRelationshipRow,
): Promise<void> {
   const { tx, actor } = context;
   const deletedMembers = await tx
      .update(relationships)
      .set({
         deletedAt: list.deletedAt,
         deletionBatchId: list.deletionBatchId,
         updatedAt: sql`now()`,
         ...toActorColumns(actor),
         reason: null,
      })
      .where(
         and(
            eq(relationships.parentId, list.id),
            isNull(relationships.deletedAt),
         ),
      )
      .returning();

   await recordEvents(
      context,
      deletedMembers.map((member) => ({
         subjectId: member.id,
         kind: 'relationship.deleted',
         payload: toRelationshipEnds(member),
      })),
   );
});

/**
 * Runs after a relationship becomes a tombstone. When it was its source's last
 * live `superseded-by`, marks the source active again (decision 8); anything
 * else changes nothing.
 */
async function markSourceActiveIfLastSupersedeRemoved(
   context: SynergyContext,
   removed: RelationshipRow,
): Promise<void> {
   if (removed.type !== SUPERSEDED_BY_RELATIONSHIP_TYPE) {
      return;
   }

   const [liveSupersede] = await context.tx
      .select({ id: relationships.id })
      .from(relationships)
      .where(
         and(
            eq(relationships.fromId, removed.fromId),
            eq(relationships.type, SUPERSEDED_BY_RELATIONSHIP_TYPE),
            isNull(relationships.deletedAt),
         ),
      )
      .limit(1);

   if (!liveSupersede) {
      await markEntityActive(context, removed.fromId);
   }
}

/**
 * Finishes every removal the same way, whichever write made the tombstone
 * (a DELETE, a PATCH that detaches, a save that drops the last mark):
 *
 * 1. A list takes its live members with it, in its deletion batch.
 * 2. The source's last live `superseded-by` gone marks the source active again.
 *
 * It takes the user lock like every write; the caller holds it already.
 */
export const completeRelationshipRemoval = withUserLock(
   async function completeRelationshipRemoval(
      context: SynergyContext,
      removed: RelationshipRow,
   ): Promise<void> {
      if (removed.role === 'list') {
         await deleteListMembers(context, removed);
      }

      await markSourceActiveIfLastSupersedeRemoved(context, removed);
   },
);
```

### `packages/platform/synergy/src/relationship/commons/relationship-removal.test.ts`

New file. From #117.

```ts
import { describe, expect, it } from 'vitest';

import { isRelationshipUnheld } from './relationship-removal';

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

### `packages/platform/synergy/src/relationship/commons/relationship-replay.ts`

New file. From #117.

```ts
import type { RelationshipRow } from '../../commons/relationship-row';

/** The fields of a stored row that decide whether a repeated create replays */
export type StoredRelationship = Pick<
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
export function matchesSolo(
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
export function matchesMember(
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

export function pointsAtWholeTarget(existing: StoredRelationship): boolean {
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
```

### `packages/platform/synergy/src/relationship/commons/relationship-replay.test.ts`

New file. From #117.

```ts
import { describe, expect, it } from 'vitest';

import { matchesMentionedCreate } from './relationship-replay';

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
```

### `packages/platform/synergy/src/relationship/commons/relationship-response.ts`

New file. From #115, #116, #117, #118, #120.

```ts
import type { SynergyContext } from '../../commons/context';
import { decideEntityAvailability } from '../../commons/entities';
import type {
   MemberRelationshipRow,
   RelationshipRow,
   SoloRelationshipRow,
   TargetedRelationshipRow,
} from '../../commons/relationship-row';
import type { EntityAvailability } from '../../entity/commons/contracts/entity-availability';
import type {
   ListRelationship,
   MemberRelationship,
   Relationship,
   SoloRelationship,
} from './contracts/relationship';
import { listEntitiesByIds } from './entities';
import type {
   ListRelationshipDetailRows,
   RelationshipDetailRows,
} from './relationships';

/** Decides the availability of a row's target for one caller */
type TargetAvailabilityDecider = (
   row: TargetedRelationshipRow,
) => EntityAvailability;

/** The fields that every role has */
function toBaseFields(row: RelationshipRow) {
   return {
      id: row.id,
      fromId: row.fromId,
      type: row.type,
      label: row.label ?? undefined,
      attached: row.attached,
      mentioned: row.mentioned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
   };
}

/**
 * The fields of a relationship that has a target. `anchoredText` is content of
 * the target, so a `locked` or `unknown` target leaves it out: those show name,
 * type and status only (D113, D324).
 */
function toTargetFields(
   row: TargetedRelationshipRow,
   targetAvailability: EntityAvailability,
) {
   const showsTargetContent =
      targetAvailability === 'live' || targetAvailability === 'deleted';

   return {
      toId: row.toId,
      toVersion: row.toVersion,
      toRevision: row.toRevision,
      anchoredText: showsTargetContent
         ? (row.anchoredText ?? undefined)
         : undefined,
   };
}

function toSoloRelationship(
   row: SoloRelationshipRow,
   targetAvailability: EntityAvailability,
): SoloRelationship {
   return {
      role: row.role,
      ...toBaseFields(row),
      ...toTargetFields(row, targetAvailability),
   };
}

function toMemberRelationship(
   row: MemberRelationshipRow,
   targetAvailability: EntityAvailability,
): MemberRelationship {
   return {
      role: row.role,
      ...toBaseFields(row),
      ...toTargetFields(row, targetAvailability),
      parentId: row.parentId,
      position: row.position,
   };
}

function toListRelationship(
   row: ListRelationshipDetailRows,
   decideTargetAvailability: TargetAvailabilityDecider,
): ListRelationship {
   return {
      role: row.role,
      ...toBaseFields(row),
      members: row.members.map((member) =>
         toMemberRelationship(member, decideTargetAvailability(member)),
      ),
   };
}

export function toTargetedRelationship(
   row: TargetedRelationshipRow,
   targetAvailability: EntityAvailability,
): SoloRelationship | MemberRelationship {
   return row.role === 'member'
      ? toMemberRelationship(row, targetAvailability)
      : toSoloRelationship(row, targetAvailability);
}

/**
 * Reads the targets of these rows in one query, and answers a function that
 * decides the availability of a row's target to this caller.
 */
async function createTargetAvailabilityDecider(
   context: SynergyContext,
   rows: ReadonlyArray<TargetedRelationshipRow>,
): Promise<TargetAvailabilityDecider> {
   const targets = await listEntitiesByIds(
      context.tx,
      rows.map(({ toId }) => toId),
   );
   const targetsById = new Map(targets.map((target) => [target.id, target]));

   return ({ toId }) =>
      decideEntityAvailability(targetsById.get(toId), context);
}

/**
 * Maps a relationship to the Relationship this caller may see. One query reads
 * its target, or the targets of all members of a list.
 */
export async function readRelationshipBody(
   context: SynergyContext,
   detail: RelationshipDetailRows,
): Promise<Relationship> {
   const decideTargetAvailability = await createTargetAvailabilityDecider(
      context,
      detail.role === 'list' ? detail.members : [detail],
   );

   return detail.role === 'list'
      ? toListRelationship(detail, decideTargetAvailability)
      : toTargetedRelationship(detail, decideTargetAvailability(detail));
}
```

### `packages/platform/synergy/src/relationship/commons/relationship-types.ts`

Moved from `packages/platform/synergy/src/repository/relationship-types.ts`. Replace the whole file. From #117.

```ts
import { eq, type InferSelectModel } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import { relationshipTypes } from '../db-schema/relationship-types';

/** A row of relationship_types, exactly as Drizzle returns it */
export interface RelationshipTypeRow extends InferSelectModel<
   typeof relationshipTypes
> {}

/**
 * One relationship type by its source key, or undefined when there is none.
 * Segment 4's relationship create uses it to refuse an unknown or deprecated type.
 */
export async function getRelationshipType(
   tx: RlsTx,
   sourceKey: string,
): Promise<RelationshipTypeRow | undefined> {
   const [row] = await tx
      .select()
      .from(relationshipTypes)
      .where(eq(relationshipTypes.sourceKey, sourceKey))
      .limit(1);

   return row;
}
```

### `packages/platform/synergy/src/relationship/commons/relationships.ts`

New file. From #117.

```ts
import { and, eq, isNull } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { SynergyError } from '../../commons/errors';
import {
   requireRelationshipRole,
   toRelationshipRow,
   type ListRelationshipRow,
   type MemberRelationshipRow,
   type RelationshipRow,
   type TargetedRelationshipRow,
} from '../../commons/relationship-row';
import { relationships } from '../db-schema/relationships';

/**
 * Reads one relationship by id, live or tombstone, or `undefined` if the user has
 * none with that id. Row-level security hides other users' relationships, so a
 * foreign id and a missing id look the same.
 */
export async function getRelationship(
   tx: RlsTx,
   id: string,
): Promise<RelationshipRow | undefined> {
   const [row] = await tx
      .select()
      .from(relationships)
      .where(eq(relationships.id, id));

   return row && toRelationshipRow(row);
}

/**
 * Reads the live members of a list in position order. `position` is
 * `COLLATE "C"`, so `ORDER BY` sorts the keys in byte order, the order
 * `createRelationshipPositionBetween` makes them in. A list with no live
 * members answers an empty array, and so does an id that is not a list.
 */
export async function listMembers(
   tx: RlsTx,
   listId: string,
): Promise<MemberRelationshipRow[]> {
   const rows = await tx
      .select()
      .from(relationships)
      .where(
         and(
            eq(relationships.parentId, listId),
            isNull(relationships.deletedAt),
         ),
      )
      .orderBy(relationships.position);

   return rows.map((row) => requireRelationshipRole(row, 'member'));
}

/** A list and its live members in position order */
export interface ListRelationshipDetailRows extends ListRelationshipRow {
   members: MemberRelationshipRow[];
}

/** A relationship as the API answers it: a list comes with its live members */
export type RelationshipDetailRows =
   TargetedRelationshipRow | ListRelationshipDetailRows;

/** Reads what a list adds to its row: its live members in position order */
export async function readRelationshipDetail(
   tx: RlsTx,
   relationship: RelationshipRow,
): Promise<RelationshipDetailRows> {
   return relationship.role === 'list'
      ? { ...relationship, members: await listMembers(tx, relationship.id) }
      : relationship;
}

/**
 * Reads one relationship by id, live or tombstone, and for a list its live
 * members in position order. Answers `undefined` like getRelationship.
 */
export async function getRelationshipDetail(
   tx: RlsTx,
   id: string,
): Promise<RelationshipDetailRows | undefined> {
   const relationship = await getRelationship(tx, id);

   return relationship && readRelationshipDetail(tx, relationship);
}

/**
 * Reads one live relationship. Throws SynergyError `not_found` for a relationship that is
 * missing, someone else's or a tombstone: a deleted relationship can't change.
 */
export async function requireLiveRelationship(
   tx: RlsTx,
   relationshipId: string,
): Promise<RelationshipRow> {
   const relationship = await getRelationship(tx, relationshipId);

   if (!relationship || relationship.deletedAt) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
   }

   return relationship;
}
```

## `create-relationship/`

`POST /api/synergy/relationships` for a solo, a member and a list, with its `Idempotency-Key`.

### `packages/platform/synergy/src/relationship/create-relationship/create-relationship-list.ts`

New file. From #117, #118, #120.

```ts
import { generateNKeysBetween } from 'fractional-indexing';

import { withUserLock } from '@sidekick/core/db';

import { currentUserId, toActorColumns } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { requireLiveEntity } from '../../commons/entities';
import { SynergyError } from '../../commons/errors';
import { recordEvents, type OutboxEvent } from '../../commons/outbox';
import {
   requireRelationshipRole,
   toRelationshipEnds,
} from '../../commons/relationship-row';
import {
   requireActiveRelationshipType,
   requireLinkableTarget,
} from '../commons/relationship-checks';
import {
   listMembers,
   type ListRelationshipDetailRows,
} from '../commons/relationships';
import { relationships } from '../db-schema/relationships';

/** One member of a new list: the member's id and the entity it points to */
interface NewRelationshipMember {
   /** The member's id, generated by the client */
   id: string;
   /** The entity the member points to */
   toId: string;
}

/** What createRelationshipList needs to create a list with its members */
interface CreateRelationshipListPayload {
   /** The list's id, generated by the client */
   id: string;
   /** The entity every member starts at */
   fromId: string;
   /** A relationship type's source key; every member gets it too */
   type: string;
   /** Optional text that says what the list answers from the source's view */
   label?: string;
   /** The members, in the order the list keeps them */
   members: ReadonlyArray<NewRelationshipMember>;
}

/**
 * Creates a list and its members in one transaction. Under the user lock it
 * checks, in this order: the source is live and the caller may link it, the
 * type exists and is active, and then each member's target in request order
 * (requireLinkableTarget). The first failure throws and D268 rolls back
 * every row. It then inserts:
 *
 * 1. The list row: `attached`, no target.
 * 2. The members, each a complete edge with the list's `fromId` and `type`,
 *    its own target and snapshot, and a key from createRelationshipPositions.
 *
 * and records one `relationship.created` per row, the list first.
 * Throws SynergyError `self_relationship`, `not_found`, `locked`,
 * `deprecated_vocabulary`, `cycle` or `id_in_use` (any id of the request is
 * taken): the endpoint decides beforehand whether a repeated create is a replay.
 */
export const createRelationshipList = withUserLock(
   async function createRelationshipList(
      context: SynergyContext,
      payload: CreateRelationshipListPayload,
   ): Promise<ListRelationshipDetailRows> {
      const { tx, actor } = context;
      const { id, fromId, type, label, members } = payload;

      await requireLiveEntity(context, fromId);
      const relationshipType = await requireActiveRelationshipType(tx, type);

      // Each member with the target counters it snapshots
      const checkedMembers: Pick<
         typeof relationships.$inferInsert,
         'id' | 'toId' | 'toVersion' | 'toRevision'
      >[] = [];
      for (const { id: memberId, toId } of members) {
         const target = await requireLinkableTarget(
            context,
            { fromId, toId },
            relationshipType,
         );
         checkedMembers.push({
            id: memberId,
            toId,
            // What "the target changed since" compares against
            toVersion: target.version,
            toRevision: target.revision,
         });
      }

      const [listRow] = await tx
         .insert(relationships)
         .values({
            id,
            role: 'list',
            fromId,
            type,
            label,
            userId: currentUserId,
            attached: true,
            ...toActorColumns(actor),
         })
         .onConflictDoNothing({ target: relationships.id })
         .returning();

      // TIL - `onConflictDoNothing` part in above query will fail silently on conflict of primary key/unique key.
      // all other errors are thrown. this makes the assumption safe that !listRow is only possible
      // if there was key conflict
      if (!listRow) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }
      const list = requireRelationshipRole(listRow, 'list');

      const positions = createRelationshipPositions(members.length);
      const insertedMembers = await tx
         .insert(relationships)
         .values(
            checkedMembers.map((member, index) => ({
               ...member,
               role: 'member' as const,
               fromId,
               parentId: id,
               // A missing key would fail relationships_member_check
               position: positions[index],
               type,
               userId: currentUserId,
               attached: true,
               ...toActorColumns(actor),
            })),
         )
         .onConflictDoNothing({ target: relationships.id })
         .returning({ id: relationships.id });

      if (insertedMembers.length !== members.length) {
         throw new SynergyError(SYNERGY_ERROR_CODE.ID_IN_USE);
      }

      // NOTE: we could have the same data from `insertedMembers` but in principle,
      // INSERT query will follow VALUES but SQL does not promise it. Additional,
      // overhead of SELECT query will ensure that values were stored and we read
      // stored values as opposed to supplied values.
      const storedMembers = await listMembers(tx, id);
      const events: OutboxEvent[] = [list, ...storedMembers].map((row) => ({
         subjectId: row.id,
         kind: 'relationship.created',
         payload: { ...toRelationshipEnds(row), type: row.type },
      }));
      await recordEvents(context, events);

      return { ...list, members: storedMembers };
   },
);

/** `count` increasing position keys for the members of a new list */
export function createRelationshipPositions(count: number): string[] {
   return generateNKeysBetween(undefined, undefined, count);
}
```

### `packages/platform/synergy/src/relationship/create-relationship/create-relationship-list.test.ts`

New file. From #117.

```ts
import { describe, expect, it } from 'vitest';

import { createRelationshipPositions } from './create-relationship-list';

describe('createRelationshipPositions', () => {
   it('makes increasing keys', () => {
      const keys = createRelationshipPositions(3);
      expect(keys).toEqual(['a0', 'a1', 'a2']);
   });

   it('makes no key for a count of zero', () => {
      expect(createRelationshipPositions(0)).toEqual([]);
   });
});
```

### `packages/platform/synergy/src/relationship/create-relationship/create-relationship.ts`

New file. From #115, #117, #118, #120.

```ts
import { z } from 'zod';

import { createOrReplay } from '@sidekick/core/api';
import { HTTP_STATUS } from '@sidekick/core/http';

import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { defineEntityEndpoint } from '../../commons/entity-endpoint';
import { SynergyError } from '../../commons/errors';
import type { MemberRelationshipRow } from '../../commons/relationship-row';
import { addListMember } from '../commons/add-list-member';
import {
   createSoloRelationshipRequestSchema,
   relationshipLabelSchema,
   typeExceptSupersededBySchema,
} from '../commons/contracts/relationship';
import { createRelationship } from '../commons/create-solo-relationship';
import {
   matchesMember,
   matchesMentionedCreate,
   pointsAtWholeTarget,
   type MemberCreate,
   type SoloCreate,
   type StoredRelationship,
} from '../commons/relationship-replay';
import { readRelationshipBody } from '../commons/relationship-response';
import {
   getRelationshipDetail,
   type ListRelationshipDetailRows,
   type RelationshipDetailRows,
} from '../commons/relationships';
import { createRelationshipList } from './create-relationship-list';
import {
   findStoredResponse,
   hashRequest,
   readIdempotencyKey,
   saveStoredResponse,
} from './idempotency';

/**
 * The body of `POST /api/synergy/relationships` for a list: the list and its
 * first members in order. Every member gets the list's `fromId` and `type`.
 */
const createListRelationshipRequestSchema = z.object({
   role: z.literal('list'),
   id: z.uuid(),
   fromId: z.uuid(),
   // A supersede is solo only: each replacement is its own link
   type: typeExceptSupersededBySchema,
   label: relationshipLabelSchema.optional(),
   members: z.array(z.object({ id: z.uuid(), toId: z.uuid() })).min(1),
});

/**
 * The body of `POST /api/synergy/relationships` for one more member of a list.
 * Its `fromId` and `type` come from the list, never from the client.
 */
const createMemberRelationshipRequestSchema = z.object({
   role: z.literal('member'),
   id: z.uuid(),
   parentId: z.uuid(),
   toId: z.uuid(),
   // Left out: last in the list. `null`: first. A member's id: right after it.
   after: z.uuid().nullable().optional(),
});

/** The body of `POST /api/synergy/relationships` */
export const createRelationshipRequestSchema = z.discriminatedUnion('role', [
   createSoloRelationshipRequestSchema,
   createListRelationshipRequestSchema,
   createMemberRelationshipRequestSchema,
]);

/** The body of `POST /api/synergy/relationships` */
type CreateRelationshipRequest = z.infer<
   typeof createRelationshipRequestSchema
>;

/** The type a relationship has when the client names none: the system's 'untyped' */
const DEFAULT_RELATIONSHIP_TYPE = 'untyped';

/**
 * `POST /api/synergy/relationships`: creates a relationship held outside the text and answers
 * 201 with it. `role` picks what is created: a solo relationship (the default), a
 * list with its first members (answered with its members), or one more member of
 * a list.
 *
 * With an `Idempotency-Key` header, a retry of the same request replays the
 * stored 201, and the same key with another body answers 422. Only a 201 is
 * stored: an error rolls the transaction back (D268), key included.
 *
 * Repeat-safe by id too (D272): a repeated id whose relationship is still what
 * this request would create answers 201 with it and writes nothing; any other
 * repeated id answers 409 `id_in_use`. For a list, "still what the request would
 * create" includes its members, in the request's order.
 */
export const createRelationshipEndpoint = defineEntityEndpoint({
   body: createRelationshipRequestSchema,
   status: HTTP_STATUS.CREATED,
   // `unknown`: a replay answers the stored JSON exactly as it was sent
   async handle({ context, body: request, headers }): Promise<unknown> {
      const idempotencyKey = readIdempotencyKey(headers);
      const requestHash = hashRequest(request);

      if (idempotencyKey) {
         const storedResponse = await findStoredResponse(
            context.tx,
            idempotencyKey,
         );

         if (storedResponse) {
            // The same key with another body is a client bug, never a replay
            if (storedResponse.requestHash !== requestHash) {
               throw new SynergyError(
                  SYNERGY_ERROR_CODE.IDEMPOTENCY_KEY_REUSED,
               );
            }

            return storedResponse.body;
         }
      }

      const row = await createOrReplayByRole(context, request);
      const body = await readRelationshipBody(context, row);

      if (idempotencyKey) {
         await saveStoredResponse(context, idempotencyKey, {
            requestHash,
            status: HTTP_STATUS.CREATED,
            body,
         });
      }

      return body;
   },
});

/** Creates what the request's `role` names, or replays it when it was already created */
function createOrReplayByRole(
   context: SynergyContext,
   request: CreateRelationshipRequest,
): Promise<RelationshipDetailRows> {
   switch (request.role) {
      case 'solo':
         return createSoloOrReplay(context, request);
      case 'list':
         return createListOrReplay(context, request);
      case 'member':
         return createMemberOrReplay(context, request);
   }
}

function createSoloOrReplay(
   context: SynergyContext,
   request: Extract<CreateRelationshipRequest, { role: 'solo' }>,
): Promise<RelationshipDetailRows> {
   const { id, fromId, toId, label, confirm } = request;
   const type = request.type ?? DEFAULT_RELATIONSHIP_TYPE;

   return createOrReplay<RelationshipDetailRows>({
      find: () => getRelationshipDetail(context.tx, id),
      matches: (existing) =>
         matchesSoloCreate(existing, { fromId, toId, type, label }),
      create: () =>
         createRelationship(context, {
            id,
            fromId,
            toId,
            type,
            label,
            confirm,
            holder: 'attached',
         }),
   });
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

function createListOrReplay(
   context: SynergyContext,
   request: Extract<CreateRelationshipRequest, { role: 'list' }>,
): Promise<RelationshipDetailRows> {
   return createOrReplay<RelationshipDetailRows>({
      find: () => getRelationshipDetail(context.tx, request.id),
      matches: (existing) =>
         existing.role === 'list' && matchesListCreate(existing, request),
      create: () =>
         createRelationshipList(context, {
            id: request.id,
            fromId: request.fromId,
            type: request.type,
            label: request.label,
            members: request.members,
         }),
   });
}

/** The fields of a stored list, and of its live members in position order, that decide the same */
export interface StoredList extends Pick<
   ListRelationshipDetailRows,
   'deletedAt' | 'attached' | 'fromId' | 'type' | 'label'
> {
   members: Pick<MemberRelationshipRow, 'id' | 'toId'>[];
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
   const { members } = existing;

   return (
      existing.deletedAt === null &&
      existing.attached &&
      existing.fromId === request.fromId &&
      existing.type === request.type &&
      existing.label === (request.label ?? null) &&
      members.length === request.members.length &&
      members.every(
         (member, index) =>
            member.id === request.members[index]?.id &&
            member.toId === request.members[index]?.toId,
      )
   );
}

function createMemberOrReplay(
   context: SynergyContext,
   request: Extract<CreateRelationshipRequest, { role: 'member' }>,
): Promise<RelationshipDetailRows> {
   return createOrReplay<RelationshipDetailRows>({
      find: () => getRelationshipDetail(context.tx, request.id),
      matches: (existing) => matchesMemberCreate(existing, request),
      create: () =>
         addListMember(context, {
            id: request.id,
            parentId: request.parentId,
            toId: request.toId,
            after: request.after,
         }),
   });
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

### `packages/platform/synergy/src/relationship/create-relationship/create-relationship.test.ts`

Moved from `packages/platform/synergy/src/api/relationship-replay.test.ts`. Replace the whole file. From #115, #117.

```ts
import { describe, expect, it } from 'vitest';

import {
   createRelationshipRequestSchema,
   matchesListCreate,
   matchesMemberCreate,
   matchesSoloCreate,
   type StoredList,
} from './create-relationship';

const id = '0198a1f0-0000-7000-8000-000000000001';

const fromId = '0198a1f0-0000-7000-8000-000000000002';

const toId = '0198a1f0-0000-7000-8000-000000000003';

const parentId = '0198a1f0-0000-7000-8000-000000000004';

const memberId = '0198a1f0-0000-7000-8000-000000000005';

const parse = (body: unknown) =>
   createRelationshipRequestSchema.safeParse(body);

describe('createRelationshipRequestSchema', () => {
   it('reads a body without a role as a solo relationship', () => {
      expect(parse({ id, fromId, toId }).data).toEqual({
         role: 'solo',
         id,
         fromId,
         toId,
      });
   });

   it('reads a list with its members in order', () => {
      const body = {
         role: 'list',
         id,
         fromId,
         type: 'cites',
         members: [
            { id: parentId, toId },
            { id: memberId, toId },
         ],
      };
      expect(parse(body).data).toEqual(body);
   });

   it('refuses a list with no members, or with no type', () => {
      const list = { role: 'list', id, fromId, type: 'cites' };
      expect(parse({ ...list, members: [] }).success).toBe(false);
      expect(
         parse({ ...list, members: [{ id: memberId, toId }], type: undefined })
            .success,
      ).toBe(false);
   });

   it('reads a member, with `after` left out, null or a member id', () => {
      const member = { role: 'member', id, parentId, toId };
      expect(parse(member).data).toEqual(member);
      expect(parse({ ...member, after: null }).data).toEqual({
         ...member,
         after: null,
      });
      expect(parse({ ...member, after: memberId }).data).toEqual({
         ...member,
         after: memberId,
      });
      expect(parse({ ...member, after: 'x' }).success).toBe(false);
   });

   it('drops the `fromId` and `type` a member sends: the list decides them', () => {
      const result = parse({
         role: 'member',
         id,
         parentId,
         toId,
         fromId,
         type: 'cites',
      });
      expect(result.data).toEqual({ role: 'member', id, parentId, toId });
   });

   it('refuses an unknown role', () => {
      expect(parse({ role: 'group', id, fromId, toId }).success).toBe(false);
   });
});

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
      deletedAt: null,
      attached: true,
      fromId: 'a',
      type: 'cites',
      label: 'why',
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
      ['another type', { ...stored, type: 'next' }],
      ['a tombstone', { ...stored, deletedAt: new Date() }],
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
```

### `packages/platform/synergy/src/relationship/create-relationship/idempotency.ts`

New file. From #117, #118, #120.

```ts
import { createHash } from 'node:crypto';

import { eq } from 'drizzle-orm';

import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { currentUserId } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { SynergyError } from '../../commons/errors';
import { idempotencyKeys } from '../db-schema/idempotency-keys';

/** The header a client sends to make a create safe to retry */
const IDEMPOTENCY_KEY_HEADER = 'Idempotency-Key';

/** Longest key we store: a UUID is 36 characters, so this is generous */
const IDEMPOTENCY_KEY_MAX_LENGTH = 255;

/**
 * Reads the optional Idempotency-Key header: the client's key, or `undefined`
 * when the request has none and is not stored. Throws SynergyError
 * `invalid_idempotency_key` (400) for an empty or oversized key.
 */
export function readIdempotencyKey(headers: Headers): string | undefined {
   const key = headers.get(IDEMPOTENCY_KEY_HEADER);
   if (key === null) {
      return undefined;
   }

   if (key.length === 0 || key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      throw new SynergyError(SYNERGY_ERROR_CODE.INVALID_IDEMPOTENCY_KEY);
   }

   return key;
}

/**
 * The hash a stored key is compared with: SHA-256 of the parsed request, so
 * whitespace and key order in the client's JSON don't change it.
 */
export function hashRequest(data: unknown): string {
   return createHash('sha256').update(JSON.stringify(data)).digest('base64url');
}

interface StoredResponse {
   /** Hash of the request body that came with the key */
   requestHash: string;
   status: number;
   body: unknown;
}

/**
 * The response stored for this user's key, or undefined when the key is new.
 * RLS already limits the read to the caller's rows; the user_id in the
 * primary key is why two users can use the same key.
 */
export async function findStoredResponse(
   tx: RlsTx,
   key: string,
): Promise<StoredResponse | undefined> {
   const [result] = await tx
      .select({
         requestHash: idempotencyKeys.requestHash,
         status: idempotencyKeys.responseStatus,
         body: idempotencyKeys.responseBody,
      })
      .from(idempotencyKeys)
      .where(eq(idempotencyKeys.key, key))
      .limit(1);

   return result;
}

/**
 * Stores the response for this user's key, in the same transaction as the
 * create it answers: the relationship and its key commit or roll back together.
 */
export const saveStoredResponse = withUserLock(
   async function saveStoredResponse(
      { tx }: SynergyContext,
      key: string,
      response: StoredResponse,
   ): Promise<void> {
      await tx.insert(idempotencyKeys).values({
         userId: currentUserId,
         key,
         requestHash: response.requestHash,
         responseStatus: response.status,
         responseBody: response.body,
      });
   },
);
```

## `save-entity-refs/`

What a saved text refers to. `createEntity` and `saveEntity` call it, and no feature can ([[D337]]).

### `packages/platform/synergy/src/relationship/save-entity-refs/entity-anchor-plan.ts`

Moved from `packages/platform/synergy/src/repository/entity-anchor-plan.ts`. Change these lines. From #115, #117.

```diff
@@ -1,14 +1,14 @@
-import type { EntityAnchor } from '../contracts/entity-refs';
 import {
    SYNERGY_ERROR_CODE,
    type AnchorReferencedBody,
    type SynergyErrorCode,
-} from '../contracts/errors';
-import type { RelationshipKind } from '../contracts/relationship-type';
-import type { RelationshipRow } from './relationships';
+} from '../../commons/contracts/errors';
+import type { RelationshipRow } from '../../commons/relationship-row';
+import type { EntityAnchor } from '../commons/contracts/entity-refs';
+import type { RelationshipKind } from '../commons/contracts/relationship-type';
 
 /** What decideEntityAnchorRefusal reads of a relationship an anchor names */
-export type EntityAnchoredRelationship = Pick<
+type EntityAnchoredRelationship = Pick<
    RelationshipRow,
    'id' | 'toId' | 'anchoredText'
 >;
@@ -49,7 +49,7 @@ export interface LiveAnchoredRelationship {
 }
 
 /** What one save does to the live relationships that point at its entity's words */
-export interface EntityAnchorPlan {
+interface EntityAnchorPlan {
    /** References whose anchor is gone, in a save that may not remove it: the save is refused */
    refusedAnchors: AnchorReferencedBody['anchors'];
    /** References whose anchor this new version removes */
```

### `packages/platform/synergy/src/relationship/save-entity-refs/entity-anchor-plan.test.ts`

Moved from `packages/platform/synergy/src/repository/entity-anchor-plan.test.ts`. Change these lines. From #117.

```diff
@@ -7,6 +7,7 @@ import {
 } from './entity-anchor-plan';
 
 const note = 'note';
+
 const other = 'other';
 
 describe('decideEntityAnchorRefusal', () => {
```

### `packages/platform/synergy/src/relationship/save-entity-refs/entity-mention-plan.ts`

Moved from `packages/platform/synergy/src/repository/entity-mention-plan.ts`. Change these lines. From #115, #117.

```diff
@@ -1,9 +1,12 @@
-import { SYNERGY_ERROR_CODE, type SynergyErrorCode } from '../contracts/errors';
-import { isRelationshipUnheld } from './relationship-update-plan';
-import type { RelationshipRow } from './relationships';
+import {
+   SYNERGY_ERROR_CODE,
+   type SynergyErrorCode,
+} from '../../commons/contracts/errors';
+import type { RelationshipRow } from '../../commons/relationship-row';
+import { isRelationshipUnheld } from '../commons/relationship-removal';
 
 /** What decideEntityMentionRefusal reads of a relationship a mark names */
-export type EntityMentionedRelationship = Pick<
+type EntityMentionedRelationship = Pick<
    RelationshipRow,
    'id' | 'fromId' | 'toId' | 'role'
 >;
@@ -45,13 +48,13 @@ export function decideEntityMentionRefusal(
 }
 
 /** What decideEntityMentionChanges reads of a live relationship from the saved entity */
-export type EntityOwnRelationship = Pick<
+type EntityOwnRelationship = Pick<
    RelationshipRow,
    'id' | 'attached' | 'mentioned'
 >;
 
 /** What one save does to the `mentioned` flag of its entity's own relationships */
-export interface EntityMentionPlan {
+interface EntityMentionPlan {
    /** Their `mentioned` flips, and something still holds them */
    flipIds: string[];
    /** Their `mentioned` becomes false, and nothing holds them: tombstones */
```

### `packages/platform/synergy/src/relationship/save-entity-refs/entity-mention-plan.test.ts`

Moved from `packages/platform/synergy/src/repository/entity-mention-plan.test.ts`. Change these lines. From #117.

```diff
@@ -6,6 +6,7 @@ import {
 } from './entity-mention-plan';
 
 const note = 'note';
+
 const other = 'other';
 
 describe('decideEntityMentionRefusal', () => {
```

### `packages/platform/synergy/src/relationship/save-entity-refs/remove-relationships.ts`

New file. From #117, #120.

```ts
import { and, inArray, isNull, sql } from 'drizzle-orm';

import { withUserLock } from '@sidekick/core/db';

import { toActorColumns, type Actor } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { recordEvents } from '../../commons/outbox';
import {
   toRelationshipEnds,
   toRelationshipRow,
} from '../../commons/relationship-row';
import { createTombstone } from '../../commons/relationships';
import { entityIndex } from '../../entity/db-schema/entity-index';
import { completeRelationshipRemoval } from '../commons/relationship-removal';
import { relationships } from '../db-schema/relationships';

/** The system removes these: the target's author changed words, and deleted no link */
const ANCHOR_REMOVED_ACTOR: Actor = { kind: 'system' };

/** What removeUnheldRelationships needs */
interface RemoveUnheldRelationshipsPayload {
   /** The live relationships a save left with neither `attached` nor `mentioned` */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
}

/**
 * Tombstones the relationships a save of their source left unheld: the content
 * no longer mentions them and nothing attaches them. One statement writes the
 * flag and the tombstone together, because `relationships_live_check` refuses a
 * live row with neither holder. They share the save's deletion batch (decision
 * 8), a list's members join it, and each removal finishes like a DELETE's.
 */
export const removeUnheldRelationships = withUserLock(
   async function removeUnheldRelationships(
      context: SynergyContext,
      payload: RemoveUnheldRelationshipsPayload,
   ): Promise<void> {
      const { tx, actor } = context;
      const { relationshipIds, deletionBatchId } = payload;

      const removedRows = await tx
         .update(relationships)
         .set({
            mentioned: false,
            ...createTombstone(deletionBatchId),
            updatedAt: sql`now()`,
            ...toActorColumns(actor),
            reason: null,
         })
         .where(inArray(relationships.id, relationshipIds))
         .returning();
      const removed = removedRows.map(toRelationshipRow);

      await recordEvents(
         context,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(context, relationship);
      }
   },
);

/** What removeAnchoredAssociations needs */
interface RemoveAnchoredAssociationsPayload {
   /** The live associations whose anchor the target's save dropped */
   relationshipIds: ReadonlyArray<string>;
   /** The save's one deletion batch */
   deletionBatchId: string;
}

/**
 * Tombstones the associations whose anchored words a save of their target
 * dropped (D302). `attached` and `mentioned` stay as they were, because the
 * source did not change. Each source's `updated_at` moves, and nothing else of
 * the source, so that its readers see that a link is gone. The system is the
 * writer, not the caller.
 */
export const removeAnchoredAssociations = withUserLock(
   async function removeAnchoredAssociations(
      context: SynergyContext,
      payload: RemoveAnchoredAssociationsPayload,
   ): Promise<void> {
      const { tx } = context;
      const systemContext = { ...context, actor: ANCHOR_REMOVED_ACTOR };
      const { relationshipIds, deletionBatchId } = payload;

      const removedRows = await tx
         .update(relationships)
         .set({
            ...createTombstone(deletionBatchId),
            updatedAt: sql`now()`,
            ...toActorColumns(ANCHOR_REMOVED_ACTOR),
            reason: 'anchor_removed',
         })
         .where(inArray(relationships.id, relationshipIds))
         .returning();
      const removed = removedRows.map(toRelationshipRow);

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
         systemContext,
         removed.map((relationship) => ({
            subjectId: relationship.id,
            kind: 'relationship.deleted',
            payload: toRelationshipEnds(relationship),
         })),
      );

      for (const relationship of removed) {
         await completeRelationshipRemoval(systemContext, relationship);
      }
   },
);
```

### `packages/platform/synergy/src/relationship/save-entity-refs/save-conflict-plan.ts`

Moved from `packages/platform/synergy/src/repository/save-conflict-plan.ts`. Replace the whole file. From #116, #117.

```ts
import type { SaveConflict } from '../../commons/contracts/errors';
import type { EntityAvailability } from '../../entity/commons/contracts/entity-availability';

/** A link a save declares, seen from the saved entity */
interface DeclaredRelationship {
   /** The link's id */
   relationshipId: string;
   /** Which end the other entity is: the save itself is the other one */
   otherEnd: 'source' | 'target';
   /** What the caller may see of the other entity */
   otherEndAvailability: EntityAvailability;
}

/**
 * Decides which declared links a save can't create because of the entity at
 * their other end (D320), with no database access. A link to an entity the
 * caller can't see (`unknown`) is no conflict: creating it answers 404, so a
 * response never says whether another user's id exists.
 */
export function decideSaveConflicts(
   declaredRelationships: ReadonlyArray<DeclaredRelationship>,
): SaveConflict[] {
   return declaredRelationships.flatMap((declared) => {
      const reason = decideConflictReason(declared);

      return reason
         ? [{ relationshipId: declared.relationshipId, reason }]
         : [];
   });
}

function decideConflictReason({
   otherEnd,
   otherEndAvailability,
}: DeclaredRelationship): SaveConflict['reason'] | undefined {
   if (otherEndAvailability === 'locked') {
      return 'locked';
   }

   if (otherEndAvailability === 'deleted') {
      return otherEnd === 'target' ? 'target_deleted' : 'source_deleted';
   }

   return undefined;
}
```

### `packages/platform/synergy/src/relationship/save-entity-refs/save-conflict-plan.test.ts`

Moved from `packages/platform/synergy/src/repository/save-conflict-plan.test.ts`. Replace the whole file. From #116, #117.

```ts
import { describe, expect, it } from 'vitest';

import { decideSaveConflicts } from './save-conflict-plan';

describe('decideSaveConflicts', () => {
   it.each([
      ['target', 'locked', 'locked'],
      ['source', 'locked', 'locked'],
      ['target', 'deleted', 'target_deleted'],
      ['source', 'deleted', 'source_deleted'],
   ] as const)(
      'names a %s that is %s as %s',
      (otherEnd, otherEndAvailability, reason) => {
         expect(
            decideSaveConflicts([
               { relationshipId: 'link', otherEnd, otherEndAvailability },
            ]),
         ).toEqual([{ relationshipId: 'link', reason }]);
      },
   );

   it.each(['live', 'unknown'] as const)(
      'leaves out a link whose other end is %s',
      (otherEndAvailability) => {
         expect(
            decideSaveConflicts([
               {
                  relationshipId: 'link',
                  otherEnd: 'target',
                  otherEndAvailability,
               },
            ]),
         ).toEqual([]);
      },
   );

   it('names every bad link, in the order the save declares them', () => {
      expect(
         decideSaveConflicts([
            {
               relationshipId: 'a',
               otherEnd: 'target',
               otherEndAvailability: 'deleted',
            },
            {
               relationshipId: 'b',
               otherEnd: 'target',
               otherEndAvailability: 'live',
            },
            {
               relationshipId: 'c',
               otherEnd: 'source',
               otherEndAvailability: 'locked',
            },
         ]),
      ).toEqual([
         { relationshipId: 'a', reason: 'target_deleted' },
         { relationshipId: 'c', reason: 'locked' },
      ]);
   });
});
```

### `packages/platform/synergy/src/relationship/save-entity-refs/save-entity-refs.ts`

Moved from `packages/platform/synergy/src/repository/entity-refs.ts`. Replace the whole file. From #116, #117, #118, #120, #122.

```ts
import { randomUUID } from 'node:crypto';

import { and, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';

import { createOrReplay } from '@sidekick/core/api';
import { withUserLock, type RlsTx } from '@sidekick/core/db';

import { toActorColumns } from '../../commons/actor';
import type { SynergyContext } from '../../commons/context';
import { SYNERGY_ERROR_CODE } from '../../commons/contracts/errors';
import { decideEntityAvailability } from '../../commons/entities';
import { SynergyError } from '../../commons/errors';
import { recordEvents, type OutboxEvent } from '../../commons/outbox';
import { entityIndex } from '../../entity/db-schema/entity-index';
import { addListMember } from '../commons/add-list-member';
import type { EntityRefs } from '../commons/contracts/entity-refs';
import type {
   CreateAnchoredRelationship,
   CreateMentionedRelationship,
} from '../commons/contracts/relationship';
import { createRelationship } from '../commons/create-solo-relationship';
import { listEntitiesByIds } from '../commons/entities';
import {
   matchesMember,
   matchesMentionedCreate,
   matchesSolo,
   pointsAtWholeTarget,
   type StoredRelationship,
} from '../commons/relationship-replay';
import { getRelationship } from '../commons/relationships';
import { relationshipTypes } from '../db-schema/relationship-types';
import { relationships } from '../db-schema/relationships';
import {
   decideEntityAnchorChanges,
   decideEntityAnchorRefusal,
} from './entity-anchor-plan';
import {
   decideEntityMentionChanges,
   decideEntityMentionRefusal,
} from './entity-mention-plan';
import {
   removeAnchoredAssociations,
   removeUnheldRelationships,
} from './remove-relationships';
import { decideSaveConflicts } from './save-conflict-plan';

/**
 * What an entity's content refers to, as a create or a save hands it to
 * Synergy: the marks that extractRefs reads (`mentions` and `anchors`), and
 * the relationships that this create or save makes.
 *
 * It holds only what the text refers to. A relationship that the user makes in
 * the links panel is not in it: the panel sends its own `POST /relationships`,
 * and a save never touches it, except to set `mentioned` when the text marks
 * it too.
 */
export interface EntityRefsToSave extends EntityRefs {
   /** The relationships this save creates from the entity; each one's id is also in `mentions` */
   newMentionedRelationships: ReadonlyArray<CreateMentionedRelationship>;
   /** The relationships this save creates to the entity's words; each one's id is also in `anchors` */
   newAnchoredRelationships: ReadonlyArray<CreateAnchoredRelationship>;
}

/** What saveEntityRefs needs to bring an entity's refs up to date */
interface SaveEntityRefsPayload {
   /** The entity whose content was just created or saved */
   entityId: string;
   /** What the content refers to now, and the relationships this save creates */
   refs: EntityRefsToSave;
   /** Whether the save is a new version: only that may remove an anchor a reference relies on */
   isNewVersion: boolean;
}

/**
 * Brings Synergy in line with what an entity's content refers to, from the full
 * set of its marks (not the changes), so a repeated save changes nothing and a
 * lost one is repaired by the next. A feature never calls it itself:
 * createEntity and saveEntity call it after they register or save the entity,
 * with the same context (D337).
 *
 * The context gives the transaction, the actor, and what the caller may link
 * (D335). In order:
 *
 * 1. Refuses the save when it declares links to a locked or deleted entity
 *    (requireCreatableRelationships).
 * 2. Brings the live links to the entity's words in line with its anchors, or
 *    refuses the save (updateAnchoredRelationships).
 * 3. Creates the links the save declares, from the entity
 *    (createMentionedRelationships) and to its words
 *    (createAnchoredRelationships), so that their marks name rows that exist.
 * 4. Refuses marks it must refuse (requireAllowedAnchors,
 *    decideEntityMentionRefusal). The throw rolls back the links of step 3
 *    (D268).
 * 5. Sets `mentioned` on the entity's own live relationships (D291); one that
 *    ends with no holder becomes a tombstone (removeUnheldRelationships).
 *
 * A mark on a tombstone stays in the content and changes nothing on the tombstone.
 *
 * Throws SynergyError `save_conflict`, `anchor_referenced`,
 * `anchor_not_allowed`, `mention_not_allowed`, `member_not_mentionable`, or what
 * the two create functions throw.
 * @param context The endpoint's SynergyContext
 * @param payload The entity, its refs, and the links the save creates
 */
export const saveEntityRefs = withUserLock(async function saveEntityRefs(
   context: SynergyContext,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { tx, actor } = context;
   const { entityId, refs } = payload;
   const mentionedRelationshipIds = refs.mentions.map(
      ({ relationshipId }) => relationshipId,
   );
   // Everything this save removes shares one batch, whichever step removes it
   const deletionBatchId = randomUUID();

   await requireCreatableRelationships(context, payload);
   await updateAnchoredRelationships(context, { ...payload, deletionBatchId });
   await createMentionedRelationships(context, payload);
   await createAnchoredRelationships(context, payload);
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

   await removeUnheldRelationships(context, {
      relationshipIds: plan.tombstoneIds,
      deletionBatchId,
   });
});

/**
 * Refuses a save that declares links to a locked or deleted entity, and names
 * them all at once (decideSaveConflicts). A link that exists already is left
 * out: it is a replay, which writes nothing, or an id in use.
 *
 * Throws SynergyError `save_conflict`, with one item for each such link.
 */
async function requireCreatableRelationships(
   context: SynergyContext,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { tx } = context;

   const declaredEnds = await listDeclaredEnds(tx, payload);
   if (declaredEnds.length === 0) {
      return;
   }

   const existing = await tx
      .select({ id: relationships.id })
      .from(relationships)
      .where(
         inArray(
            relationships.id,
            declaredEnds.map(({ relationshipId }) => relationshipId),
         ),
      );
   const existingIds = new Set(existing.map(({ id }) => id));
   const newEnds = declaredEnds.filter(
      ({ relationshipId }) => !existingIds.has(relationshipId),
   );

   const entities = await listEntitiesByIds(
      tx,
      newEnds.flatMap(({ otherEntityId }) => otherEntityId ?? []),
   );
   const entitiesById = new Map(entities.map((entity) => [entity.id, entity]));

   const conflicts = decideSaveConflicts(
      newEnds.map(({ relationshipId, otherEnd, otherEntityId }) => ({
         relationshipId,
         otherEnd,
         otherEndAvailability: decideEntityAvailability(
            otherEntityId ? entitiesById.get(otherEntityId) : undefined,
            context,
         ),
      })),
   );

   if (conflicts.length > 0) {
      throw new SynergyError(SYNERGY_ERROR_CODE.SAVE_CONFLICT, { conflicts });
   }
}

/** A declared link and the entity at its other end */
interface DeclaredEnd {
   relationshipId: string;
   otherEnd: 'source' | 'target';
   /** Undefined for a member whose list the caller can't see */
   otherEntityId: string | undefined;
}

/**
 * Lists the links a save declares, each with the entity at its other end. A
 * member names only its list, so its source is read from the list's row.
 */
async function listDeclaredEnds(
   tx: RlsTx,
   payload: SaveEntityRefsPayload,
): Promise<DeclaredEnd[]> {
   const { newMentionedRelationships, newAnchoredRelationships } = payload.refs;

   const parentIds = newAnchoredRelationships.flatMap((request) =>
      request.role === 'member' ? [request.parentId] : [],
   );
   const lists = await tx
      .select({ id: relationships.id, fromId: relationships.fromId })
      .from(relationships)
      .where(inArray(relationships.id, parentIds));
   const listSourceIds = new Map(lists.map(({ id, fromId }) => [id, fromId]));

   return [
      ...newMentionedRelationships.map(({ id, toId }): DeclaredEnd => ({
         relationshipId: id,
         otherEnd: 'target',
         otherEntityId: toId,
      })),
      ...newAnchoredRelationships.map((request): DeclaredEnd => ({
         relationshipId: request.id,
         otherEnd: 'source',
         otherEntityId:
            request.role === 'solo'
               ? request.fromId
               : listSourceIds.get(request.parentId),
      })),
   ];
}

/** What updateAnchoredRelationships needs: the save, and the batch saveEntityRefs made for it */
interface UpdateAnchoredRelationshipsPayload extends SaveEntityRefsPayload {
   /** The save's one deletion batch */
   deletionBatchId: string;
}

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
      context: SynergyContext,
      payload: UpdateAnchoredRelationshipsPayload,
   ): Promise<void> {
      const { tx, actor } = context;
      const { entityId, refs, isNewVersion, deletionBatchId } = payload;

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

      await recordEvents(context, [
         ...removed.map(({ id, fromId }): OutboxEvent => ({
            kind: 'relationship.anchor_removed',
            subjectId: id,
            payload: { fromId, toId: entityId },
         })),
         ...restored.map(({ id, fromId }): OutboxEvent => ({
            kind: 'relationship.anchor_restored',
            subjectId: id,
            payload: { fromId, toId: entityId },
         })),
      ]);

      await removeAnchoredAssociations(context, {
         relationshipIds: plan.tombstoneIds,
         deletionBatchId,
      });
   },
);

/**
 * Creates the links a save declares, each from the saved entity and held only by
 * its mark. A link an earlier save already created is a replay and writes
 * nothing (matchesMentionedCreate).
 *
 * Throws SynergyError `relationship_not_mentioned` for a link with no mark,
 * `id_in_use` for an id that names anything else, and what createRelationship
 * throws.
 */
async function createMentionedRelationships(
   context: SynergyContext,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { entityId, refs } = payload;
   const { newMentionedRelationships } = refs;

   const mentionedIds = new Set(
      refs.mentions.map(({ relationshipId }) => relationshipId),
   );
   if (!newMentionedRelationships.every(({ id }) => mentionedIds.has(id))) {
      throw new SynergyError(SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_MENTIONED);
   }

   // One at a time: an id sent twice must find the row its first copy created
   for (const newMentionedRelationship of newMentionedRelationships) {
      const request = { ...newMentionedRelationship, fromId: entityId };
      await createOrReplay({
         find: () => getRelationship(context.tx, request.id),
         matches: (existing) => matchesMentionedCreate(existing, request),
         create: () =>
            createRelationship(context, { ...request, holder: 'mentioned' }),
      });
   }
}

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
   context: SynergyContext,
   payload: SaveEntityRefsPayload,
): Promise<void> {
   const { entityId, refs } = payload;
   const { newAnchoredRelationships } = refs;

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

      const target = { toId: entityId, anchoredText };
      await createOrReplay({
         find: () => getRelationship(context.tx, request.id),
         matches: (existing) =>
            matchesAnchoredCreate(existing, entityId, request),
         create: () =>
            request.role === 'solo'
               ? createRelationship(context, {
                    ...request,
                    ...target,
                    holder: 'attached',
                 })
               : addListMember(context, { ...request, ...target }),
      });
   }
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

### `packages/platform/synergy/src/relationship/save-entity-refs/save-entity-refs.test.ts`

New file. From #117.

```ts
import { describe, expect, it } from 'vitest';

import { matchesAnchoredCreate } from './save-entity-refs';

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

## The other operations

One file for each: read, list, update, delete, move the snapshot, and list the types.

### `packages/platform/synergy/src/relationship/delete-relationship.ts`

New file. From #117, #118, #120.

```ts
import { randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, withUserLock } from '@sidekick/core/db';

import { toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
import {
   toRelationshipEnds,
   toRelationshipRow,
   type RelationshipRow,
} from '../commons/relationship-row';
import { createTombstone } from '../commons/relationships';
import { completeRelationshipRemoval } from './commons/relationship-removal';
import { getRelationship } from './commons/relationships';
import { relationships } from './db-schema/relationships';

/**
 * `DELETE /api/synergy/relationships/:id`: makes the relationship a tombstone and answers 200
 * with no body. Deleting a relationship that is already deleted answers 200 again and
 * changes nothing (D272). Removing needs no entitlement. Another user's id and
 * an id that never existed answer 404.
 */
export const deleteRelationshipEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   async handle({ context, params: { id } }): Promise<void> {
      await deleteRelationship(context, id);
   },
});

/**
 * Deletes a relationship: it becomes a tombstone, with `attached` and `mentioned` as they were,
 * so a later restore (backlog B36) can bring it back as it was. A list takes its live members with it, under
 * the same deletion batch (deleteListMembers). Removing needs no entitlement, so neither
 * end is checked. The last live `superseded-by` from an entity marks that entity active
 * again. A relationship that is already a tombstone stays as it is and records
 * nothing (D272).
 *
 * Throws SynergyError `not_found` for a relationship that is missing or someone else's.
 */
export const deleteRelationship = withUserLock(
   async function deleteRelationship(
      context: SynergyContext,
      relationshipId: string,
   ): Promise<RelationshipRow> {
      const { tx, actor } = context;

      const current = await getRelationship(tx, relationshipId);
      if (!current) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      const alreadyDeleted = current.deletedAt !== null;
      if (alreadyDeleted) {
         return current;
      }

      const deletedRow = requireRow(
         await tx
            .update(relationships)
            .set({
               ...createTombstone(randomUUID()),
               updatedAt: sql`now()`,
               ...toActorColumns(actor),
               reason: null,
            })
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );
      const deleted = toRelationshipRow(deletedRow);

      await recordEvent(context, {
         subjectId: relationshipId,
         kind: 'relationship.deleted',
         payload: toRelationshipEnds(deleted),
      });

      await completeRelationshipRemoval(context, deleted);

      return deleted;
   },
);
```

### `packages/platform/synergy/src/relationship/list-relationship-types.ts`

New file. From #117, #118.

```ts
import { asc } from 'drizzle-orm';

import type { RlsTx } from '@sidekick/core/db';

import { defineEntityEndpoint } from '../commons/entity-endpoint';
import type { RelationshipType } from './commons/contracts/relationship-type';
import type { RelationshipTypeRow } from './commons/relationship-types';
import { relationshipTypes } from './db-schema/relationship-types';

/**
 * `GET /api/synergy/relationship-types`: the whole vocabulary, system rows
 * included. The table is small and the same for every user, so there is
 * no paging.
 */
export const listRelationshipTypesEndpoint = defineEntityEndpoint({
   async handle({ context }): Promise<RelationshipType[]> {
      const rows = await listRelationshipTypes(context.tx);

      return rows.map(toRelationshipType);
   },
});

/** Every relationship type, in a fixed order so the API answer is stable. */
async function listRelationshipTypes(
   tx: RlsTx,
): Promise<RelationshipTypeRow[]> {
   return tx
      .select()
      .from(relationshipTypes)
      .orderBy(asc(relationshipTypes.sourceKey));
}

/** Maps a relationship_types row to the RelationshipType the API returns */
function toRelationshipType(row: RelationshipTypeRow): RelationshipType {
   return row;
}
```

### `packages/platform/synergy/src/relationship/list-relationships.ts`

New file. From #117, #118, #120.

```ts
import { and, desc, eq, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';

import { idParamsSchema } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';

import type { EntityAccess } from '../commons/context';
import {
   decideEntityAvailability,
   requireLiveEntity,
   type EntityIndexRow,
} from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import {
   createPage,
   decodeCursor,
   encodeCursor,
   toFetchLimit,
} from '../commons/paging';
import {
   requireRelationshipRole,
   type TargetedRelationshipRow,
} from '../commons/relationship-row';
import { decideRelationshipStaleness } from '../commons/relationship-staleness';
import { entityIndex } from '../entity/db-schema/entity-index';
import {
   RELATIONSHIP_DIRECTIONS,
   type EntityRelationship,
   type RelationshipDirection,
   type RelationshipsPage,
} from './commons/contracts/relationship';
import type { RelationshipKind } from './commons/contracts/relationship-type';
import { toTargetedRelationship } from './commons/relationship-response';
import { relationshipTypes } from './db-schema/relationship-types';
import { relationships } from './db-schema/relationships';

/**
 * `created_at` cut to milliseconds. Postgres keeps microseconds and a JS
 * `Date` only milliseconds, so a cursor holding a `Date` would otherwise sort
 * a row before itself and show it on two pages.
 */
const createdAtMillisecs = sql`date_trunc('milliseconds', ${relationships.createdAt})`;

/** How many relationships one page holds */
const PAGE_SIZE = 20;

/** The query of `GET /api/synergy/entities/:id/relationships` */
const listQuerySchema = z.object({
   direction: z.enum(RELATIONSHIP_DIRECTIONS).default('out'),
   type: z.string().min(1).optional(),
   cursor: z.string().optional(),
});

// What a relationships cursor holds: where the previous page ended
const relationshipCursorSchema = z.object({
   createdAt: z.iso.datetime().transform((value) => new Date(value)),
   id: z.uuid(),
});

/**
 * `GET /api/synergy/entities/:id/relationships[?direction=out|in&type=…&cursor=…]`:
 * one page of the entity's live relationships, newest first. `out` lists what
 * the entity points to (the default), `in` lists what points at it. Each item
 * carries its related entity: name, type, status and availability to this
 * caller, never its content. Another user's id, a deleted entity and
 * an id that never existed all answer 404 (D209); an entity of a module the
 * caller lacks answers 403 `locked` (D324); a cursor this API didn't make
 * answers 400.
 */
export const listRelationshipsEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   query: listQuerySchema,
   async handle({
      context,
      params: { id },
      query: { direction, type, cursor },
   }): Promise<RelationshipsPage> {
      const after = decodeCursor(cursor, relationshipCursorSchema);

      const entity = await requireLiveEntity(context, id);

      const rows = await getEntityRelationships(context.tx, {
         entityId: id,
         direction,
         type,
         after,
         limit: toFetchLimit(PAGE_SIZE),
      });
      const page = createPage(rows, PAGE_SIZE, ({ relationship }) =>
         encodeCursor({
            createdAt: relationship.createdAt.toISOString(),
            id: relationship.id,
         }),
      );

      return {
         relationships: page.items.map((row) => {
            // The marks describe the target: the listed entity for backlinks
            const target = direction === 'out' ? row.relatedEntity : entity;
            return toEntityRelationship(row, target, context);
         }),
         nextCursor: page.nextCursor,
      };
   },
});

/** Where a page starts: just after the relationship the previous page ended on */
interface RelationshipCursor {
   createdAt: Date;
   id: string;
}

/** Which page of an entity's relationships to read */
interface GetEntityRelationshipsOptions {
   /** The entity whose relationships to list */
   entityId: string;
   /** `out`: the entity is the source. `in`: the entity is the target. */
   direction: RelationshipDirection;
   /** Only relationships of this relationship type; leave it out for all */
   type?: string;
   /** Only relationships after this one; leave it out for the first page */
   after?: RelationshipCursor;
   /** At most this many rows */
   limit: number;
}

/** A listed relationship with the entity it relates to */
interface EntityRelationshipRow {
   relationship: TargetedRelationshipRow;
   /** The end that is not the listed entity; its row may be a tombstone */
   relatedEntity: EntityIndexRow;
   /** The kind of the relationship's type: only a reference can be stale */
   kind: RelationshipKind;
}

/**
 * One page of an entity's live relationships, newest first, each with the
 * index row of the related entity and the kind of its type. A deleted related entity
 * still comes back: its row is a tombstone, and the endpoint shows the relationship
 * as `deleted`. RLS limits both tables to the user's own rows.
 */
async function getEntityRelationships(
   tx: RlsTx,
   options: GetEntityRelationshipsOptions,
): Promise<EntityRelationshipRow[]> {
   const { entityId, direction, type, after, limit } = options;

   const [ownColumn, relatedColumn] =
      direction === 'out'
         ? [relationships.fromId, relationships.toId]
         : [relationships.toId, relationships.fromId];

   const rows = await tx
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

   // The join on to_id left lists out
   return rows.map((row) => ({
      ...row,
      relationship: requireRelationshipRole(row.relationship, 'solo', 'member'),
   }));
}

/**
 * Maps a listed relationship to the item the API returns: the relationship, its
 * staleness, and its related entity: name, type, status and availability to
 * this caller, never its content.
 * @param target The relationship's target: the related entity for
 * `direction=out`, the listed entity for `direction=in`
 */
function toEntityRelationship(
   { relationship, relatedEntity, kind }: EntityRelationshipRow,
   target: EntityIndexRow,
   access: EntityAccess,
): EntityRelationship {
   // Decided for the target, which for `direction=in` is not the related entity
   const targetAvailability = decideEntityAvailability(target, access);
   const staleness = decideRelationshipStaleness({
      kind,
      targetAvailability,
      snapshot: {
         version: relationship.toVersion,
         revision: relationship.toRevision,
      },
      isAnchorRemoved: relationship.anchorRemovedInVersion !== null,
      target,
   });
   return {
      ...toTargetedRelationship(relationship, targetAvailability),
      ...staleness,
      relatedEntity: {
         id: relatedEntity.id,
         provider: relatedEntity.provider,
         type: relatedEntity.type,
         displayName: relatedEntity.displayName,
         status: relatedEntity.status,
         availability: decideEntityAvailability(relatedEntity, access),
      },
   };
}
```

### `packages/platform/synergy/src/relationship/move-relationship-snapshot.ts`

New file. From #117, #118, #120.

```ts
import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, withUserLock } from '@sidekick/core/db';

import { toActorColumns } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import { recordEvent } from '../commons/outbox';
import {
   requireRelationshipRole,
   toRelationshipEnds,
   type TargetedRelationshipRow,
} from '../commons/relationship-row';
import type { Relationship } from './commons/contracts/relationship';
import { requireLiveEnds } from './commons/relationship-checks';
import { readRelationshipBody } from './commons/relationship-response';
import { getRelationshipType } from './commons/relationship-types';
import { requireLiveRelationship } from './commons/relationships';
import { relationships } from './db-schema/relationships';

const moveRelationshipSnapshotRequestSchema = z.object({
   toVersion: z.int().min(1),
   toRevision: z.int().min(0),
});

/** The body of `PATCH /api/synergy/relationships/:id/snapshot` */
interface MoveRelationshipSnapshotRequest extends z.infer<
   typeof moveRelationshipSnapshotRequestSchema
> {}

/**
 * `PATCH /api/synergy/relationships/:id/snapshot` with the target's `toVersion` and
 * `toRevision` the author has seen: moves the reference's snapshot there and answers
 * 200 with the relationship. A repeat that matches the snapshot answers the same
 * relationship and writes nothing (D272). An association answers 422
 * `not_a_reference`, and a target that has moved past the counters answers 409
 * `snapshot_outdated`.
 */
export const moveRelationshipSnapshotEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: moveRelationshipSnapshotRequestSchema,
   async handle({
      context,
      params: { id },
      body: requested,
   }): Promise<Relationship> {
      const row = await moveRelationshipSnapshot(context, {
         relationshipId: id,
         requested,
      });

      return readRelationshipBody(context, row);
   },
});

/** What moveRelationshipSnapshot needs to move a reference's snapshot */
interface MoveRelationshipSnapshotPayload {
   /** The id of the reference */
   relationshipId: string;
   /** The target's version and revision the author has seen and confirms */
   requested: MoveRelationshipSnapshotRequest;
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
const moveRelationshipSnapshot = withUserLock(
   async function moveRelationshipSnapshot(
      context: SynergyContext,
      payload: MoveRelationshipSnapshotPayload,
   ): Promise<TargetedRelationshipRow> {
      const { tx, actor } = context;
      const { relationshipId, requested } = payload;

      const current = await requireLiveRelationship(tx, relationshipId);
      const type = await getRelationshipType(tx, current.type);
      // A list has no target to compare against, so no snapshot
      if (type?.kind !== 'reference' || current.role === 'list') {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_REFERENCE);
      }

      const { target } = await requireLiveEnds(
         context,
         current.fromId,
         current.toId,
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

      await recordEvent(context, {
         subjectId: relationshipId,
         kind: 'relationship.snapshot_moved',
         payload: {
            ...toRelationshipEnds(moved),
            from: { version: current.toVersion, revision: current.toRevision },
            to: {
               version: requested.toVersion,
               revision: requested.toRevision,
            },
         },
      });

      return requireRelationshipRole(moved, 'solo', 'member');
   },
);

/** A reference's snapshot: the target's counters it was last confirmed against */
interface SnapshotCounters {
   toVersion: number;
   toRevision: number;
}

/** What decideSnapshotMove reads */
interface SnapshotMoveInput {
   /** The counters the author confirmed, from the request */
   requested: SnapshotCounters;
   /** The relationship's snapshot now */
   current: SnapshotCounters;
   /** The target's counters now */
   target: { version: number; revision: number };
}

/** What `PATCH .../snapshot` does with one request */
type SnapshotMove = 'move' | 'unchanged' | 'outdated';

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

### `packages/platform/synergy/src/relationship/move-relationship-snapshot.test.ts`

Moved from `packages/platform/synergy/src/repository/relationship-snapshot-plan.test.ts`. Change these lines. From #117.

```diff
@@ -1,6 +1,6 @@
 import { describe, expect, it } from 'vitest';
 
-import { decideSnapshotMove } from './relationship-snapshot-plan';
+import { decideSnapshotMove } from './move-relationship-snapshot';
 
 // The relationship was confirmed at version 1, revision 0
 const current = { toVersion: 1, toRevision: 0 };
```

### `packages/platform/synergy/src/relationship/read-relationship.ts`

New file. From #115, #117, #118, #120.

```ts
import { idParamsSchema } from '@sidekick/core/api';
import type { RlsTx } from '@sidekick/core/db';

import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import type { Relationship } from './commons/contracts/relationship';
import { readRelationshipBody } from './commons/relationship-response';
import {
   getRelationshipDetail,
   type RelationshipDetailRows,
} from './commons/relationships';

/**
 * `GET /api/synergy/relationships/:id`: one live relationship. A list comes
 * with its live members in position order; a solo and a member have no
 * `members`. A relationship into a module the caller lacks still answers, but
 * without `anchoredText` (D324). A malformed id, a missing or deleted
 * relationship and another user's id all answer 404 (D282).
 */
export const readRelationshipEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   async handle({ context, params: { id } }): Promise<Relationship> {
      const relationship = await getLiveRelationshipDetail(context.tx, id);
      if (!relationship) {
         throw new SynergyError(SYNERGY_ERROR_CODE.NOT_FOUND);
      }

      return readRelationshipBody(context, relationship);
   },
});

/**
 * Reads one live relationship, and for a list its live members in position
 * order. Answers `undefined` for a relationship that is missing, someone
 * else's or a tombstone, so the three look the same.
 */
export async function getLiveRelationshipDetail(
   tx: RlsTx,
   id: string,
): Promise<RelationshipDetailRows | undefined> {
   const relationship = await getRelationshipDetail(tx, id);

   return relationship?.deletedAt ? undefined : relationship;
}
```

### `packages/platform/synergy/src/relationship/update-relationship.ts`

New file. From #117, #118, #120.

```ts
import { randomUUID } from 'node:crypto';

import { eq, sql } from 'drizzle-orm';

import { idParamsSchema } from '@sidekick/core/api';
import { requireRow, withUserLock, type RlsTx } from '@sidekick/core/db';

import { toActorColumns, type Actor } from '../commons/actor';
import type { SynergyContext } from '../commons/context';
import { SYNERGY_ERROR_CODE } from '../commons/contracts/errors';
import { requireLiveEntity, type EntityIndexRow } from '../commons/entities';
import { defineEntityEndpoint } from '../commons/entity-endpoint';
import { SynergyError } from '../commons/errors';
import {
   recordEvents,
   RELATIONSHIP_UPDATED_FIELDS,
   type OutboxEvent,
   type RelationshipEnds,
   type RelationshipUpdatedField,
} from '../commons/outbox';
import {
   toRelationshipEnds,
   toRelationshipRow,
   type RelationshipRow,
} from '../commons/relationship-row';
import { createTombstone } from '../commons/relationships';
import {
   updateRelationshipRequestSchema,
   type Relationship,
   type UpdateRelationshipRequest,
} from './commons/contracts/relationship';
import { SUPERSEDED_BY_RELATIONSHIP_TYPE } from './commons/contracts/relationship-type';
import { wouldCloseCycle } from './commons/cycle-check';
import {
   requireActiveRelationshipType,
   requireLiveEnds,
} from './commons/relationship-checks';
import {
   createRelationshipPositionBetween,
   findRelationshipNeighbourPositions,
   type RelationshipMemberPosition,
} from './commons/relationship-positions';
import {
   completeRelationshipRemoval,
   isRelationshipUnheld,
} from './commons/relationship-removal';
import { readRelationshipBody } from './commons/relationship-response';
import {
   getRelationshipType,
   type RelationshipTypeRow,
} from './commons/relationship-types';
import {
   listMembers,
   readRelationshipDetail,
   requireLiveRelationship,
   type RelationshipDetailRows,
} from './commons/relationships';
import { relationships } from './db-schema/relationships';

/**
 * `PATCH /api/synergy/relationships/:id` with the end state of `label`, `type` or
 * `attached` (D272): answers 200 with the relationship after the change, a list
 * with its live members. A repeat that changes nothing answers the same
 * relationship and writes nothing. Another user's id, a deleted relationship and
 * an id that never existed all answer 404.
 */
export const updateRelationshipEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: updateRelationshipRequestSchema,
   async handle({
      context,
      params: { id },
      body: changes,
   }): Promise<Relationship> {
      const row = await updateRelationship(context, {
         relationshipId: id,
         changes,
      });

      return readRelationshipBody(context, row);
   },
});

/** What updateRelationship needs to change a relationship */
interface UpdateRelationshipPayload {
   /** The id of the relationship */
   relationshipId: string;
   /** The end state of the fields to change; a field left out stays as it is */
   changes: UpdateRelationshipRequest;
}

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
 * Answers the relationship after the change, and a list with its live members.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary`, `cycle`,
 * `not_a_member` or `type_fixed`.
 */
export const updateRelationship = withUserLock(
   async function updateRelationship(
      context: SynergyContext,
      payload: UpdateRelationshipPayload,
   ): Promise<RelationshipDetailRows> {
      const { tx, actor } = context;
      const { relationshipId, changes } = payload;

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
         return readRelationshipDetail(tx, current);
      }

      const allowedChange =
         plan.onlyRemoves || plan.onlyMoves
            ? undefined
            : await requireAllowedChange(context, current, plan);
      const snapshot = await readMovedSnapshot(tx, current, allowedChange);

      const updatedRow = requireRow(
         await tx
            .update(relationships)
            .set(createUpdateColumns(plan, snapshot, actor))
            .where(eq(relationships.id, relationshipId))
            .returning(),
      );
      const updated = toRelationshipRow(updatedRow);

      await recordEvents(
         context,
         createRelationshipUpdateEvents(plan, {
            subjectId: relationshipId,
            ends: toRelationshipEnds(updated),
         }),
      );

      if (plan.becomesTombstone) {
         await completeRelationshipRemoval(context, updated);
      }

      return readRelationshipDetail(tx, updated);
   },
);

/** What a PATCH will do to one relationship, decided from the row and the request alone */
interface RelationshipUpdatePlan {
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

/**
 * Reads the key a member has after the move in `changes`, or `undefined` when
 * the request moves nothing. Throws SynergyError `not_a_member` when the row is
 * not a member of a list, or when `after` is not one of that list's live members.
 */
async function readMovedPosition(
   tx: RlsTx,
   current: RelationshipRow,
   changes: UpdateRelationshipRequest,
): Promise<string | undefined> {
   if (changes.after === undefined) {
      return undefined;
   }

   const moved =
      current.role === 'member'
         ? createMovedRelationshipPosition(
              await listMembers(tx, current.parentId),
              current.id,
              changes.after,
           )
         : undefined;
   if (moved === undefined) {
      throw new SynergyError(SYNERGY_ERROR_CODE.NOT_A_MEMBER);
   }

   return moved;
}

/**
 * Finds the key a member has after a move. The member goes right after `insertAfterId`
 * (`null`: first). A member that already sits there keeps its key, so a repeated
 * move writes nothing (D272). Answers `undefined` when `memberId` or
 * `insertAfterId` is not in `members`.
 *
 * @param members - The list's live members, in position order, the moved one included.
 */
export function createMovedRelationshipPosition(
   members: ReadonlyArray<RelationshipMemberPosition>,
   memberId: string,
   insertAfterId: string | null,
): string | undefined {
   const moved = members.find((member) => member.id === memberId);
   if (!moved) {
      return undefined;
   }

   const currentPosition = moved.position;
   // "After itself" is the place it already has
   if (insertAfterId === memberId) {
      return currentPosition;
   }

   const others = members.filter((member) => member.id !== memberId);
   const neighbours = findRelationshipNeighbourPositions(others, insertAfterId);
   if (!neighbours) {
      return undefined;
   }

   const { before, after } = neighbours;

   const [
      isFirstInPosition,
      isLastInPosition,
      isAlreadyPositionedBefore,
      isAlreadyPositionedAfter,
   ] = [
      !before,
      !after,
      !!before && before < currentPosition,
      !!after && after > currentPosition,
   ];
   const isAlreadyInRightPosition =
      (isFirstInPosition || isAlreadyPositionedBefore) &&
      (isLastInPosition || isAlreadyPositionedAfter);

   return isAlreadyInRightPosition
      ? currentPosition
      : createRelationshipPositionBetween(before, after);
}

/** What requireAllowedChange confirmed about a change */
interface AllowedChange {
   /** The relationship's target, live and unlocked; a list has none */
   target: EntityIndexRow | undefined;
   /** The new relationship type, when the type changes */
   newType: RelationshipTypeRow | undefined;
}

/**
 * Checks a change that adds or changes something:
 * 1) the new type is active,
 * 2) both ends are live and unlocked, and
 * 3) a new reference closes no loop.
 *
 * Throws SynergyError `not_found`, `locked`, `deprecated_vocabulary` or `cycle`.
 */
async function requireAllowedChange(
   context: SynergyContext,
   current: RelationshipRow,
   plan: RelationshipUpdatePlan,
): Promise<AllowedChange> {
   const { tx } = context;
   // A list has no target: only its source can be checked
   if (current.role === 'list') {
      await requireLiveEntity(context, current.fromId);
      return { target: undefined, newType: undefined };
   }

   const { fromId, toId } = current;
   const typeChanges = plan.changedFields.includes('type');
   const newType = typeChanges
      ? await requireActiveRelationshipType(tx, plan.next.type)
      : undefined;
   const { target } = await requireLiveEnds(context, fromId, toId);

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

/** The target's counters a reference compares against (lesson 7) */
type SnapshotColumns = Pick<RelationshipRow, 'toVersion' | 'toRevision'>;

/**
 * Reads the snapshot a change moves the relationship to: the target's current
 * version and revision when the relationship turns from an association into a
 * reference, and `undefined` when the snapshot stays. An association never
 * promised the target stays the same; a reference does, so it starts from
 * the target as it is now.
 */
async function readMovedSnapshot(
   tx: RlsTx,
   current: RelationshipRow,
   allowedChange: AllowedChange | undefined,
): Promise<SnapshotColumns | undefined> {
   if (allowedChange?.newType?.kind !== 'reference' || !allowedChange.target) {
      return undefined;
   }

   const oldType = await getRelationshipType(tx, current.type);
   const wasAssociation = oldType?.kind === 'association';

   return wasAssociation
      ? {
           toVersion: allowedChange.target.version,
           toRevision: allowedChange.target.revision,
        }
      : undefined;
}

/** The columns one update writes, from its plan */
function createUpdateColumns(
   plan: RelationshipUpdatePlan,
   snapshot: SnapshotColumns | undefined,
   actor: Actor,
) {
   return {
      ...plan.next,
      ...snapshot,
      ...(plan.becomesTombstone ? createTombstone(randomUUID()) : {}),
      updatedAt: sql`now()`,
      ...toActorColumns(actor),
      reason: null,
   };
}

/** Who and what the events of one update are about */
interface RelationshipEventSubject {
   /** The relationship's id */
   subjectId: string;
   /** The two entities the relationship joins */
   ends: RelationshipEnds;
}

/**
 * The events one update records, in order: `updated` when the label or type
 * changes, `attached` or `detached` when the flag changes, and `deleted` when
 * the relationship becomes a tombstone.
 */
export function createRelationshipUpdateEvents(
   plan: RelationshipUpdatePlan,
   { subjectId, ends }: RelationshipEventSubject,
): OutboxEvent[] {
   // Each candidate event with the rule that decides whether it happens
   const candidates: ReadonlyArray<[boolean, OutboxEvent]> = [
      [
         plan.changedFields.length > 0,
         {
            subjectId,
            kind: 'relationship.updated',
            payload: { ...ends, fields: plan.changedFields },
         },
      ],
      [
         plan.attachedChanges,
         {
            subjectId,
            kind: plan.next.attached
               ? 'relationship.attached'
               : 'relationship.detached',
            payload: ends,
         },
      ],
      [
         plan.becomesTombstone,
         { subjectId, kind: 'relationship.deleted', payload: ends },
      ],
   ];

   return candidates.filter(([happens]) => happens).map(([, event]) => event);
}
```

### `packages/platform/synergy/src/relationship/update-relationship.test.ts`

Moved from `packages/platform/synergy/src/repository/relationship-update-plan.test.ts`. Change these lines. From #115, #117.

```diff
@@ -1,11 +1,59 @@
 import { describe, expect, it } from 'vitest';
 
+import type { RelationshipRow } from '../commons/relationship-row';
 import {
+   createMovedRelationshipPosition,
    createRelationshipUpdateEvents,
    createRelationshipUpdatePlan,
-   isRelationshipUnheld,
-} from './relationship-update-plan';
-import type { RelationshipRow } from './relationships';
+} from './update-relationship';
+
+const MEMBERS = [
+   { id: 'a', position: 'a0' },
+   { id: 'b', position: 'a1' },
+   { id: 'c', position: 'a2' },
+];
+
+describe('createMovedRelationshipPosition', () => {
+   it('moves a member to the first place', () => {
+      const position = createMovedRelationshipPosition(MEMBERS, 'c', null);
+
+      expect(position).toBeDefined();
+      expect(position! < 'a0').toBe(true);
+   });
+
+   it('moves a member to the last place', () => {
+      const position = createMovedRelationshipPosition(MEMBERS, 'a', 'c');
+
+      expect(position! > 'a2').toBe(true);
+   });
+
+   it('moves a member between two others', () => {
+      const position = createMovedRelationshipPosition(MEMBERS, 'c', 'a');
+
+      expect(position! > 'a0' && position! < 'a1').toBe(true);
+   });
+
+   it('keeps the key of a member that is first and moves to first', () => {
+      expect(createMovedRelationshipPosition(MEMBERS, 'a', null)).toBe('a0');
+   });
+
+   it('keeps the key of a member that already follows `after`', () => {
+      expect(createMovedRelationshipPosition(MEMBERS, 'b', 'a')).toBe('a1');
+   });
+
+   it('keeps the key of a member moved after itself', () => {
+      expect(createMovedRelationshipPosition(MEMBERS, 'b', 'b')).toBe('a1');
+   });
+
+   it('answers undefined for a member or an `after` that is not in the list', () => {
+      expect(
+         createMovedRelationshipPosition(MEMBERS, 'x', null),
+      ).toBeUndefined();
+      expect(
+         createMovedRelationshipPosition(MEMBERS, 'a', 'x'),
+      ).toBeUndefined();
+   });
+});
 
 // Only the fields the plan reads matter; the rest fill the row's type
 const current = {
@@ -29,20 +77,6 @@ const subject = {
    ends: { fromId: 'a', toId: 'b' },
 };
 
-describe('isRelationshipUnheld', () => {
-   it.each([
-      { attached: true, mentioned: true, unheld: false },
-      { attached: true, mentioned: false, unheld: false },
-      { attached: false, mentioned: true, unheld: false },
-      { attached: false, mentioned: false, unheld: true },
-   ])(
-      'is $unheld when attached is $attached and mentioned is $mentioned',
-      ({ attached, mentioned, unheld }) => {
-         expect(isRelationshipUnheld({ attached, mentioned })).toBe(unheld);
-      },
-   );
-});
-
 describe('createRelationshipUpdatePlan', () => {
    it('changes nothing when the request matches the row', () => {
       const plan = createRelationshipUpdatePlan(current, {
```

## Verify

```bash
pnpm turbo test --filter=@sidekick/synergy --force --output-logs=full
```

Expected: **225** unit tests pass. `typecheck` of Synergy also reads its integration tests, so it passes after [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/09-code-integration-tests|part 6]].

```bash
pnpm db:generate
```

Expected: `No schema changes, nothing to migrate` for Synergy. The tables moved to other files and did not change. Continue with [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/08-code-features-routes-and-lint|part 5]].
