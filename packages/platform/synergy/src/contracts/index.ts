/**
 * Synergy's contracts: what the server and the browser share. No database
 * code, so either side may import it (D199).
 *
 * The list and member contracts are left out on purpose: the MVP makes solo
 * relationships only (D326). The API still accepts lists, and Synergy imports
 * those contracts from './relationship'. Export them here with the first
 * screen that makes a list.
 */
export {
   SYNERGY_ERROR_CODE,
   SYNERGY_ERROR_STATUS,
   type SynergyErrorCode,
   supersedeConfirmationBodySchema,
   type SupersedeConfirmationBody,
   anchorReferencedBodySchema,
   type AnchorReferencedBody,
   deleteBlockedBodySchema,
   type DeleteBlockedBody,
   saveConflictBodySchema,
   type SaveConflict,
   type SaveConflictBody,
} from './errors';
export {
   ENTITY_STATUSES,
   type EntityStatus,
   entitySchema,
   type Entity,
   EXPLICIT_ENTITY_STATUSES,
   type ExplicitEntityStatus,
   setEntityStatusRequestSchema,
   type SetEntityStatusRequest,
   entityReadSchema,
   type EntityRead,
} from './entity';
export {
   ENTITY_AVAILABILITIES,
   type EntityAvailability,
} from './entity-availability';
export {
   versionSchema,
   type Version,
   versionsPageSchema,
   type VersionsPage,
} from './version';
export {
   RELATIONSHIP_KINDS,
   type RelationshipKind,
   RELATIONSHIP_TYPE_STATUSES,
   type RelationshipTypeStatus,
   relationshipTypeSchema,
   type RelationshipType,
} from './relationship-type';
export {
   RELATIONSHIP_LABEL_MAX_LENGTH,
   createSoloRelationshipRequestSchema,
   relationshipSchema,
   type Relationship,
   updateRelationshipRequestSchema,
   type UpdateRelationshipRequest,
   relatedEntitySchema,
   type RelatedEntity,
   entityRelationshipSchema,
   type EntityRelationship,
   relationshipsPageSchema,
   type RelationshipsPage,
   RELATIONSHIP_DIRECTIONS,
   type RelationshipDirection,
   createMentionedRelationshipSchema,
   type CreateMentionedRelationship,
   createAnchoredRelationshipSchema,
   type CreateAnchoredRelationship,
} from './relationship';
export {
   RELATIONSHIP_MARKS,
   type RelationshipMark,
   RELATIONSHIP_ATTENTION_LEVELS,
   type RelationshipAttentionLevel,
   relationshipRollUpSchema,
   type RelationshipRollUp,
} from './relationship-marks';
export {
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
   TIPTAP_MARK_TYPE_FOR_ANCHOR,
   ANCHORED_TEXT_MAX_LENGTH,
   entityRefsSchema,
   type EntityRefs,
   type EntityAnchor,
   extractRefs,
} from './entity-refs';
export {
   TAG_NAME_MAX_LENGTH,
   tagNameSchema,
   tagNameRequestSchema,
   type TagNameRequest,
   tagSchema,
   type Tag,
   tagsPageSchema,
   type TagsPage,
} from './tag';
