/**
 * Synergy's contracts: what the server and the browser share. No database
 * code, so either side may import it (D199).
 */
export {
   SYNERGY_ERROR_CODE,
   SYNERGY_ERROR_STATUS,
   type SynergyErrorCode,
   supersedeConfirmationBodySchema,
   type SupersedeConfirmationBody,
   passageReferencedBodySchema,
   type PassageReferencedBody,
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
   RELATIONSHIP_STATES,
   type RelationshipState,
} from './relationship-state';
export {
   RELATIONSHIP_LABEL_MAX_LENGTH,
   createSoloRelationshipRequestSchema,
   createListRelationshipRequestSchema,
   createMemberRelationshipRequestSchema,
   createRelationshipRequestSchema,
   type CreateRelationshipRequest,
   relationshipSchema,
   type Relationship,
   relationshipWithMembersSchema,
   type RelationshipWithMembers,
   updateRelationshipRequestSchema,
   type UpdateRelationshipRequest,
   relatedEntitySchema,
   type RelatedEntity,
   relationshipListItemSchema,
   type RelationshipListItem,
   relationshipsPageSchema,
   type RelationshipsPage,
   RELATIONSHIP_DIRECTIONS,
   type RelationshipDirection,
   createRelationshipFromContentSchema,
   type CreateRelationshipFromContent,
   createPassageRelationshipSchema,
   type CreatePassageRelationship,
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
   PASSAGE_QUOTE_MAX_LENGTH,
   entityRefsSchema,
   type EntityRefs,
   type EntityAnchor,
   extractRefs,
} from './entity-refs';
