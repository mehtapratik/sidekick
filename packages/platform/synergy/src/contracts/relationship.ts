import z from 'zod';

import { ENTITY_STATUSES } from './entity';
import {
   RELATIONSHIP_ATTENTION_LEVELS,
   RELATIONSHIP_MARKS,
} from './relationship-marks';
import { RELATIONSHIP_STATES } from './relationship-state';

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

/** The body of `POST /api/synergy/relationships` */
export const createRelationshipRequestSchema = z.object({
   // Client-generated, so a retry names the same relationship
   id: z.uuid(),
   fromId: z.uuid(),
   toId: z.uuid(),
   // A relationship type's source key. Left out, the relationship is 'untyped'.
   type: z.string().min(1).optional(),
   label: z.string().min(1).max(RELATIONSHIP_LABEL_MAX_LENGTH).optional(),
});

/** The body of `POST /api/synergy/relationships` */
export interface CreateRelationshipRequest extends z.infer<
   typeof createRelationshipRequestSchema
> {}

/**
 * The body of `PATCH /api/synergy/relationships/:id`: the end state of the fields the
 * client wants to change (D272), never a step. A field left out stays as it
 * is. `label: null` clears the label. `fromId` and `toId` can't change.
 */
export const updateRelationshipRequestSchema = z
   .object({
      label: z.string().min(1).max(RELATIONSHIP_LABEL_MAX_LENGTH).nullable(),
      // A relationship type's source key
      type: z.string().min(1),
      attached: z.boolean(),
   })
   .partial()
   // No message: the issue's key is `common.validation.custom` (D252)
   .refine((body) => Object.keys(body).length > 0);

/** The body of `PATCH /api/synergy/relationships/:id` */
export interface UpdateRelationshipRequest extends z.infer<
   typeof updateRelationshipRequestSchema
> {}

export const moveRelationshipSnapshotRequestSchema = z.object({
   toVersion: z.int().min(1),
   toRevision: z.int().min(0),
});

/** The body of `PATCH /api/synergy/relationships/:id/snapshot` */
export interface MoveRelationshipSnapshotRequest extends z.infer<
   typeof moveRelationshipSnapshotRequestSchema
> {}

/**
 * A relationship as Synergy's API returns it: its fields, never its owner or
 * provenance. Timestamps are ISO 8601 strings.
 */
export const relationshipSchema = z.object({
   id: z.uuid(),
   role: z.enum(RELATIONSHIP_ROLES),
   fromId: z.uuid(),
   // Left out for a list: it has no target
   toId: z.uuid().optional(),
   // The list a member belongs to, and its place in that list
   parentId: z.uuid().optional(),
   position: z.string().optional(),
   // A relationship type's source key: 'untyped', 'violates'
   type: z.string(),
   label: z.string().optional(),
   // The target's version and revision when the relationship was made or last
   // confirmed. Left out for a list.
   toVersion: z.int().optional(),
   toRevision: z.int().optional(),
   attached: z.boolean(),
   mentioned: z.boolean(),
   createdAt: z.iso.datetime(),
   updatedAt: z.iso.datetime(),
});

/** A relationship as Synergy's API returns it */
export interface Relationship extends z.infer<typeof relationshipSchema> {}

/**
 * The related entity of a listed relationship: the one that is not the entity
 * being listed. It is what the index knows of it: name, type and status,
 * never content. This is all a `locked` or `unknown` relationship shows.
 */
export const relatedEntitySchema = z.object({
   id: z.uuid(),
   provider: z.string(),
   type: z.string(),
   displayName: z.string(),
   status: z.enum(ENTITY_STATUSES),
});

/** The related entity of a listed relationship */
export interface RelatedEntity extends z.infer<typeof relatedEntitySchema> {}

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

/** One relationship in a list */
export interface RelationshipListItem extends z.infer<
   typeof relationshipListItemSchema
> {}

/**
 * One page of `GET /api/synergy/entities/:id/relationships`, newest first.
 * `nextCursor` is null on the last page.
 */
export const relationshipsPageSchema = z.object({
   relationships: z.array(relationshipListItemSchema),
   nextCursor: z.string().nullable(),
});

/** One page of an entity's relationships */
export interface RelationshipsPage extends z.infer<
   typeof relationshipsPageSchema
> {}
