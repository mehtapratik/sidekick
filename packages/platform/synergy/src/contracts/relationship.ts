import z from 'zod';

import { ENTITY_STATUSES } from './entity';
import {
   RELATIONSHIP_ATTENTION_LEVELS,
   RELATIONSHIP_MARKS,
} from './relationship-marks';
import { RELATIONSHIP_STATES } from './relationship-state';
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

const relationshipLabelSchema = z
   .string()
   .min(1)
   .max(RELATIONSHIP_LABEL_MAX_LENGTH);

// A supersede is a workflow of its own (D293): always a solo, and never
// declared by a save
const typeExceptSupersededBySchema = z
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
 * The body of `POST /api/synergy/relationships` for a list: the list and its
 * first members in order. Every member gets the list's `fromId` and `type`.
 */
export const createListRelationshipRequestSchema = z.object({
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
export const createMemberRelationshipRequestSchema = z.object({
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
export type CreateRelationshipRequest = z.infer<
   typeof createRelationshipRequestSchema
>;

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

export const moveRelationshipSnapshotRequestSchema = z.object({
   toVersion: z.int().min(1),
   toRevision: z.int().min(0),
});

/** The body of `PATCH /api/synergy/relationships/:id/snapshot` */
export interface MoveRelationshipSnapshotRequest extends z.infer<
   typeof moveRelationshipSnapshotRequestSchema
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
});

/** One link from a source to a target, as Synergy's API returns it */
export interface SoloRelationship extends z.infer<
   typeof soloRelationshipSchema
> {}

/** One link of a list, as Synergy's API returns it */
export interface MemberRelationship extends z.infer<
   typeof memberRelationshipSchema
> {}

/** A list without its members, as Synergy's API returns it. It has no target of its own. */
export interface ListRelationship extends z.infer<
   typeof listRelationshipSchema
> {}

/**
 * A relationship as Synergy's API returns it: its fields, never its owner or
 * provenance. `role` says which fields it has (D331). Timestamps are ISO 8601
 * strings.
 */
export const relationshipSchema = z.discriminatedUnion('role', [
   soloRelationshipSchema,
   listRelationshipSchema,
   memberRelationshipSchema,
]);

/** A relationship as Synergy's API returns it */
export type Relationship = z.infer<typeof relationshipSchema>;

/**
 * The body of `GET /api/synergy/relationships/:id`: the relationship and, for
 * a list, its live members in position order.
 */
export const relationshipWithMembersSchema = z.discriminatedUnion('role', [
   soloRelationshipSchema,
   listRelationshipSchema.extend({
      members: z.array(memberRelationshipSchema),
   }),
   memberRelationshipSchema,
]);

/** A relationship, and for a list its members in order */
export type RelationshipWithMembers = z.infer<
   typeof relationshipWithMembersSchema
>;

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

// What a listed relationship adds to the relationship itself
const listedRelationshipFields = {
   state: z.enum(RELATIONSHIP_STATES),
   mark: z.enum(RELATIONSHIP_MARKS).optional(),
   attention: z.enum(RELATIONSHIP_ATTENTION_LEVELS).optional(),
   relatedEntity: relatedEntitySchema,
};

/**
 * A relationship in a page of an entity's relationships: the relationship, the
 * state of its related entity for this caller, who that entity is, and, for a
 * reference, whether its target moved since the snapshot. It is a solo or a
 * member, never a list, so it always has a target. The related entity is the
 * target for `direction=out` and the source for `direction=in`; the marks
 * always describe the target. `mark` and `attention` are left out when there is
 * nothing to show.
 */
export const entityRelationshipSchema = z.discriminatedUnion('role', [
   soloRelationshipSchema.extend(listedRelationshipFields),
   memberRelationshipSchema.extend(listedRelationshipFields),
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
