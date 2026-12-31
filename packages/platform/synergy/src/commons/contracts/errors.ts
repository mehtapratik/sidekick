import { z } from 'zod';

import { HTTP_STATUS, type HttpErrorStatus } from '@sidekick/core/http';

/**
 * Every error Synergy can answer with, by name. Keys only (D201): the client
 * looks up the words, and SYNERGY_ERROR_STATUS gives each one its HTTP status.
 */
export const SYNERGY_ERROR_CODE = Object.freeze({
   NOT_FOUND: 'not_found',
   ID_IN_USE: 'id_in_use',
   STALE_CONTENT: 'stale_content',
   INVALID_CURSOR: 'invalid_cursor',
   CYCLE: 'cycle',
   LOCKED: 'locked',
   DEPRECATED_VOCABULARY: 'deprecated_vocabulary',
   IDEMPOTENCY_KEY_REUSED: 'idempotency_key_reused',
   INVALID_IDEMPOTENCY_KEY: 'invalid_idempotency_key',
   NOT_A_REFERENCE: 'not_a_reference',
   SNAPSHOT_OUTDATED: 'snapshot_outdated',
   NOT_A_LIST: 'not_a_list',
   NOT_A_MEMBER: 'not_a_member',
   TYPE_FIXED: 'type_fixed',
   CONFIRMATION_REQUIRED: 'confirmation_required',
   ENTITY_SUPERSEDED: 'entity_superseded',
   MENTION_NOT_ALLOWED: 'mention_not_allowed',
   MEMBER_NOT_MENTIONABLE: 'member_not_mentionable',
   RELATIONSHIP_NOT_MENTIONED: 'relationship_not_mentioned',
   ANCHOR_NOT_ALLOWED: 'anchor_not_allowed',
   RELATIONSHIP_NOT_ANCHORED: 'relationship_not_anchored',
   ANCHOR_REFERENCED: 'anchor_referenced',
   SELF_RELATIONSHIP: 'self_relationship',
   DELETE_BLOCKED: 'delete_blocked',
   SAVE_CONFLICT: 'save_conflict',
   TAG_NAME_IN_USE: 'tag_name_in_use',
});

/** One of Synergy's error codes */
export type SynergyErrorCode =
   (typeof SYNERGY_ERROR_CODE)[keyof typeof SYNERGY_ERROR_CODE];

/**
 * The HTTP status each code answers with (Synergy overview, API). Typed as a
 * Record, so a new code without a status fails the typecheck.
 */
export const SYNERGY_ERROR_STATUS: Readonly<
   Record<SynergyErrorCode, HttpErrorStatus>
> = {
   [SYNERGY_ERROR_CODE.NOT_FOUND]: HTTP_STATUS.NOT_FOUND,
   [SYNERGY_ERROR_CODE.ID_IN_USE]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.STALE_CONTENT]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.INVALID_CURSOR]: HTTP_STATUS.BAD_REQUEST,
   [SYNERGY_ERROR_CODE.CYCLE]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.LOCKED]: HTTP_STATUS.FORBIDDEN,
   [SYNERGY_ERROR_CODE.DEPRECATED_VOCABULARY]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.IDEMPOTENCY_KEY_REUSED]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.INVALID_IDEMPOTENCY_KEY]: HTTP_STATUS.BAD_REQUEST,
   [SYNERGY_ERROR_CODE.NOT_A_REFERENCE]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.SNAPSHOT_OUTDATED]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.NOT_A_LIST]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.NOT_A_MEMBER]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.TYPE_FIXED]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.ENTITY_SUPERSEDED]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.MENTION_NOT_ALLOWED]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.MEMBER_NOT_MENTIONABLE]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_MENTIONED]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.ANCHOR_NOT_ALLOWED]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.RELATIONSHIP_NOT_ANCHORED]:
      HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.ANCHOR_REFERENCED]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.SELF_RELATIONSHIP]: HTTP_STATUS.UNPROCESSABLE_CONTENT,
   [SYNERGY_ERROR_CODE.DELETE_BLOCKED]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.SAVE_CONFLICT]: HTTP_STATUS.CONFLICT,
   [SYNERGY_ERROR_CODE.TAG_NAME_IN_USE]: HTTP_STATUS.CONFLICT,
};

/**
 * The body of 409 `confirmation_required`: the first `superseded-by` link
 * waits for the user's confirmation. `referencedBy` is how many entities hold
 * a live reference to the entity about to be superseded.
 */
export const supersedeConfirmationBodySchema = z.object({
   code: z.literal(SYNERGY_ERROR_CODE.CONFIRMATION_REQUIRED),
   referencedBy: z.int().nonnegative(),
});

/** The body of 409 `confirmation_required` */
export interface SupersedeConfirmationBody extends z.infer<
   typeof supersedeConfirmationBodySchema
> {}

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

/** The body of 409 `anchor_referenced` */
export interface AnchorReferencedBody extends z.infer<
   typeof anchorReferencedBodySchema
> {}

/**
 * The body of 409 `delete_blocked`: live references still point at the entity.
 * `referencedBy` is how many entities hold one; an entity with several counts
 * once (D308).
 */
export const deleteBlockedBodySchema = z.object({
   code: z.literal(SYNERGY_ERROR_CODE.DELETE_BLOCKED),
   referencedBy: z.int().positive(),
});

/** The body of 409 `delete_blocked` */
export interface DeleteBlockedBody extends z.infer<
   typeof deleteBlockedBodySchema
> {}

/**
 * The body of 409 `save_conflict`: the save declares links it can't create,
 * because the entity at the other end is locked or deleted (D320). One item for
 * each link, so an editor can turn those marks into plain text and save again.
 */
export const saveConflictBodySchema = z.object({
   code: z.literal(SYNERGY_ERROR_CODE.SAVE_CONFLICT),
   conflicts: z
      .array(
         z.object({
            relationshipId: z.uuid(),
            reason: z.enum(['locked', 'target_deleted', 'source_deleted']),
         }),
      )
      .min(1),
});

/** The body of 409 `save_conflict` */
export interface SaveConflictBody extends z.infer<
   typeof saveConflictBodySchema
> {}

/** One link a save can't create, and why */
export type SaveConflict = SaveConflictBody['conflicts'][number];
