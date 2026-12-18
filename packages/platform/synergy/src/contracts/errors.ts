import { HTTP_STATUS, type HttpStatus } from '@sidekick/core/http';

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
});

/** One of Synergy's error codes */
export type SynergyErrorCode =
   (typeof SYNERGY_ERROR_CODE)[keyof typeof SYNERGY_ERROR_CODE];

/**
 * The HTTP status each code answers with (Synergy overview, API). Typed as a
 * Record, so a new code without a status fails the typecheck.
 */
export const SYNERGY_ERROR_STATUS: Readonly<
   Record<SynergyErrorCode, HttpStatus>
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
};
