---
publish: true
id: build.phase-3.lesson-14.where-the-code-moved
title: "Synergy Lesson 14 Code, Part 1: Where the Code Moved"
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - architecture
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief]]"
---

# Synergy Lesson 14 Code, Part 1 — Where the Code Moved

The walkthroughs of lessons 3 to 12 name files that do not exist any more. This page says where each piece of their code is now, and it has the commands that move the files. Use it in two ways:

- **You read an old lesson** and want to find a function: use the tree and the table.
- **You write the final code yourself:** run the commands at the end of this page, then continue with [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/05-code-core|part 2]].

## The layout now

The rule is [[D332]]: code lives in the smallest folder that holds all its users. A folder is a noun, and a file is an operation. Unit tests stand beside the file that they test (`<file>.test.ts`) and are not in this tree.

```text
packages/platform/synergy/src/
   contracts.ts
   create-entity.ts
   react.ts
   save-entity.ts
   server.ts
   commons/
      actor.ts
      context.ts
      entities.ts
      entity-endpoint.ts
      errors.ts
      linkable-type.ts
      outbox.ts
      paging.ts
      relationship-row.ts
      relationship-staleness.ts
      relationships.ts
      tags.ts
      contracts/
         errors.ts
      db-schema/
         columns.ts
         outbox.ts
   db/
      schema.ts
   entity/
      change-entity-status.ts
      delete-entity.ts
      read-entity.ts
      register-entity.ts
      save-entity-content.ts
      commons/
         entity-response.ts
         roll-up.ts
         contracts/
            entity-availability.ts
            entity.ts
      db-schema/
         entity-index.ts
   relationship/
      delete-relationship.ts
      list-relationship-types.ts
      list-relationships.ts
      move-relationship-snapshot.ts
      read-relationship.ts
      update-relationship.ts
      commons/
         add-list-member.ts
         create-solo-relationship.ts
         cycle-check.ts
         entities.ts
         relationship-checks.ts
         relationship-positions.ts
         relationship-removal.ts
         relationship-replay.ts
         relationship-response.ts
         relationship-types.ts
         relationships.ts
         contracts/
            entity-refs.ts
            relationship-marks.ts
            relationship-type.ts
            relationship.ts
      create-relationship/
         create-relationship-list.ts
         create-relationship.ts
         idempotency.ts
      db-schema/
         idempotency-keys.ts
         relationship-types.ts
         relationships.ts
      save-entity-refs/
         entity-anchor-plan.ts
         entity-mention-plan.ts
         remove-relationships.ts
         save-conflict-plan.ts
         save-entity-refs.ts
   tag/
      apply-tag.ts
      list-tags.ts
      remove-tag.ts
      rename-tag.ts
      commons/
         tags.ts
         contracts/
            tag.ts
      db-schema/
         tag-applications.ts
         tags.ts
   version-history/
      list-versions.ts
      commons/
         contracts/
            version.ts
      db-schema/
         version-log.ts
```

## Where each function is now

The paths are below `packages/platform/synergy/src/`. A file with one line moved as a whole. In a file that was split, each new file is followed by the names that are in it. "Gone" means that nothing replaces the name one to one: the schema of an endpoint, the thrown error or the plain argument does its work now ([[D333]], [[D334]], [[D335]]).

| Old file | Where its code is now |
| --- | --- |
| `api/actor.ts` | `commons/actor.ts` |
| `api/apply-tag.ts` | `tag/apply-tag.ts`: `createApplyTagHandler` (now `applyTagEndpoint`) |
| `api/change-entity-status.ts` | `entity/change-entity-status.ts`: `createChangeEntityStatusHandler` (now `changeEntityStatusEndpoint`) |
| `api/create-relationship.ts` | `relationship/create-relationship/create-relationship.ts`: `DEFAULT_RELATIONSHIP_TYPE`, `createCreateRelationshipHandler` (now `createRelationshipEndpoint`), `createOrReplayByRole`, `createSoloOrReplay`, `createListOrReplay`, `createMemberOrReplay`<br>gone: `CreateContext`, `CreateResult` |
| `api/delete-relationship.ts` | `relationship/delete-relationship.ts`: `deleteRelationshipHandler` (now `deleteRelationshipEndpoint`) |
| `api/entity.ts` | `packages/foundation/core/src/api/validation.ts`: `EntityRouteParams` (now `idParamsSchema`)<br>`entity/commons/entity-response.ts`: `toEntity`<br>`packages/foundation/core/src/api/endpoint.ts`: `createEntityETag` (now `createETag`)<br>gone: `createEntityHeaders` |
| `api/error-response.ts` | `commons/errors.ts`: `createSynergyErrorResponse` (now `SynergyError`) |
| `api/idempotency.ts` | `relationship/create-relationship/idempotency.ts`: `IDEMPOTENCY_KEY_HEADER`, `IDEMPOTENCY_KEY_MAX_LENGTH`, `readIdempotencyKey`, `hashRequest`<br>gone: `IdempotencyKeyResultOK`, `IdempotencyKeyResultNotOK`, `IdempotencyKeyResult` |
| `api/list-relationship-types.ts` | `relationship/list-relationship-types.ts`: `toRelationshipType`, `listRelationshipTypesHandler` (now `listRelationshipTypesEndpoint`) |
| `api/list-relationships.ts` | `relationship/list-relationships.ts`: `PAGE_SIZE`, `listQuerySchema`, `relationshipCursorSchema`, `createListRelationshipsHandler` (now `listRelationshipsEndpoint`) |
| `api/list-tags.ts` | `tag/list-tags.ts`: `PAGE_SIZE`, `tagCursorSchema`, `listTagsHandler` (now `listTagsEndpoint`) |
| `api/list-versions.ts` | `version-history/list-versions.ts`: `PAGE_SIZE`, `versionCursorSchema`, `toVersion`, `createListEntityVersionsHandler` (now `listEntityVersionsEndpoint`) |
| `api/move-relationship-snapshot.ts` | `relationship/move-relationship-snapshot.ts`: `createMoveRelationshipSnapshotHandler` (now `moveRelationshipSnapshotEndpoint`) |
| `api/paging.ts` | `commons/paging.ts` |
| `api/read-entity.ts` | `packages/foundation/core/src/api/endpoint.ts`: `matchesIfNoneMatch`<br>`entity/commons/entity-response.ts`: `readEntityWithDetails`<br>`entity/read-entity.ts`: `createReadEntityHandler` (now `readEntityEndpoint`) |
| `api/read-relationship.ts` | `relationship/read-relationship.ts`: `createReadRelationshipHandler` (now `readRelationshipEndpoint`) |
| `api/relationship-replay.ts` | `relationship/commons/relationship-replay.ts`: `StoredRelationship`, `SoloCreate`, `MemberCreate`, `matchesSolo`, `matchesMember`, `pointsAtWholeTarget`, `matchesMentionedCreate`<br>`relationship/create-relationship/create-relationship.ts`: `StoredList`, `matchesSoloCreate`, `matchesListCreate`, `matchesMemberCreate`<br>`relationship/save-entity-refs/save-entity-refs.ts`: `matchesAnchoredCreate` |
| `api/relationship-staleness.ts` | `commons/relationship-staleness.ts`: `Counter`, `RelationshipStalenessInput`, `RelationshipStaleness`, `RELATIONSHIP_STATES_TO_MARK` (now `ENTITY_AVAILABILITIES_TO_MARK`), `ENTITY_STATUSES_TO_MARK_URGENT`, `decideRelationshipStaleness`, `decideMark`, `decideAttention`<br>`entity/commons/roll-up.ts`: `RelationshipRollUpItem`, `ATTENTION_STRONGEST_FIRST`, `decideRollUp` |
| `api/relationship-state.ts` | `commons/entities.ts`: `LinkableEntity`, `decideRelationshipState` (now `decideEntityAvailability`) |
| `api/relationship.ts` | `relationship/commons/relationship-response.ts`: `toRelationship` (now `toTargetedRelationship`), `createRelationshipMapper` (now `createTargetAvailabilityDecider`), `readRelationshipBody`<br>`relationship/list-relationships.ts`: `toEntityRelationship`<br>`packages/foundation/core/src/api/validation.ts`: `RelationshipRouteParams` (now `idParamsSchema`)<br>`entity/commons/roll-up.ts`: `toRollUpItem` |
| `api/remove-tag.ts` | `tag/remove-tag.ts`: `EntityTagRouteParams` (now `entityTagParamsSchema`), `createRemoveTagHandler` (now `removeTagEndpoint`) |
| `api/rename-tag.ts` | `packages/foundation/core/src/api/validation.ts`: `TagRouteParams` (now `idParamsSchema`)<br>`tag/rename-tag.ts`: `renameTagHandler` (now `renameTagEndpoint`) |
| `api/tag.ts` | `commons/tags.ts` |
| `api/update-relationship.ts` | `relationship/update-relationship.ts`: `createUpdateRelationshipHandler` (now `updateRelationshipEndpoint`) |
| `contracts/entity-refs.ts` | `relationship/commons/contracts/entity-refs.ts` |
| `contracts/entity.ts` | `entity/commons/contracts/entity.ts` |
| `contracts/errors.ts` | `commons/contracts/errors.ts` |
| `contracts/relationship-marks.ts` | `relationship/commons/contracts/relationship-marks.ts` |
| `contracts/relationship-state.ts` | `entity/commons/contracts/entity-availability.ts`: `RELATIONSHIP_STATES` (now `ENTITY_AVAILABILITIES`), `RelationshipState` (now `EntityAvailability`) |
| `contracts/relationship-type.ts` | `relationship/commons/contracts/relationship-type.ts` |
| `contracts/relationship.ts` | `relationship/commons/contracts/relationship.ts`: `RELATIONSHIP_ROLES`, `RelationshipRole`, `RELATIONSHIP_DIRECTIONS`, `RelationshipDirection`, `RELATIONSHIP_LABEL_MAX_LENGTH`, `relationshipLabelSchema`, `typeExceptSupersededBySchema`, `createSoloRelationshipRequestSchema`, `createMentionedRelationshipSchema`, `CreateMentionedRelationship`, `createAnchoredRelationshipSchema`, `CreateAnchoredRelationship`, `updateRelationshipRequestSchema`, `UpdateRelationshipRequest`, `relationshipSchema`, `Relationship`, `relationshipWithMembersSchema` (now `relationshipSchema`), `RelationshipWithMembers` (now `Relationship`), `relatedEntitySchema`, `RelatedEntity`, `entityRelationshipSchema`, `EntityRelationship`, `relationshipsPageSchema`, `RelationshipsPage`<br>`relationship/create-relationship/create-relationship.ts`: `createListRelationshipRequestSchema`, `createMemberRelationshipRequestSchema`, `createRelationshipRequestSchema`, `CreateRelationshipRequest`<br>`relationship/move-relationship-snapshot.ts`: `moveRelationshipSnapshotRequestSchema`, `MoveRelationshipSnapshotRequest` |
| `contracts/tag.ts` | `tag/commons/contracts/tag.ts` |
| `contracts/version.ts` | `version-history/commons/contracts/version.ts` |
| `db/schema/columns.ts` | `commons/db-schema/columns.ts` |
| `db/schema/entity-index.ts` | `entity/db-schema/entity-index.ts` |
| `db/schema/idempotency-keys.ts` | `relationship/db-schema/idempotency-keys.ts` |
| `db/schema/outbox.ts` | `commons/db-schema/outbox.ts` |
| `db/schema/policies.ts` | `packages/foundation/core/src/db/policies.ts` |
| `db/schema/relationship-types.ts` | `relationship/db-schema/relationship-types.ts` |
| `db/schema/relationships.ts` | `relationship/db-schema/relationships.ts` |
| `db/schema/tag-applications.ts` | `tag/db-schema/tag-applications.ts` |
| `db/schema/tags.ts` | `tag/db-schema/tags.ts` |
| `db/schema/version-log.ts` | `version-history/db-schema/version-log.ts` |
| `db/utils.ts` | `entity/save-entity-content.ts` |
| `registration/linkable-type.ts` | `commons/linkable-type.ts` |
| `repository/actor.ts` | `commons/actor.ts` |
| `repository/cycle-check.ts` | `relationship/commons/cycle-check.ts` |
| `repository/entities.ts` | `commons/entities.ts`: `EntityIndexRow`, `EntityStatusWrite`, `writeEntityStatus`, `GetEntityOptions`, `getEntity`, `requireLiveEntity`<br>`entity/register-entity.ts`: `RegisterEntityPayload`, `registerEntity`<br>`entity/save-entity-content.ts`: `SaveEntityContentPayload`, `saveEntityContent`<br>`entity/change-entity-status.ts`: `SetEntityStatusPayload`, `setEntityStatus`<br>gone: `MarkEntityStatusPayload`, `MarkEntityUpdatedPayload`<br>`relationship/commons/entities.ts`: `markEntityStatus`, `markEntitySuperseded`, `markEntityActive`, `listEntitiesByIds`<br>`tag/commons/tags.ts`: `markEntityUpdated` |
| `repository/entity-anchor-plan.ts` | `relationship/save-entity-refs/entity-anchor-plan.ts` |
| `repository/entity-deletion.ts` | `entity/delete-entity.ts` |
| `repository/entity-mention-plan.ts` | `relationship/save-entity-refs/entity-mention-plan.ts` |
| `repository/entity-refs.ts` | `relationship/save-entity-refs/save-entity-refs.ts` |
| `repository/errors.ts` | `commons/errors.ts` |
| `repository/idempotency.ts` | `relationship/create-relationship/idempotency.ts` |
| `repository/outbox.ts` | `commons/outbox.ts` |
| `repository/relationship-list-neighbours.ts` | `relationship/commons/relationship-positions.ts`: `RelationshipMemberPosition`, `RelationshipNeighbourPositions`, `findRelationshipNeighbourPositions`<br>`relationship/update-relationship.ts`: `createMovedRelationshipPosition` |
| `repository/relationship-positions.ts` | `relationship/commons/relationship-positions.ts`: `createRelationshipPositionBetween`<br>`relationship/create-relationship/create-relationship-list.ts`: `createRelationshipPositions` |
| `repository/relationship-snapshot-plan.ts` | `relationship/move-relationship-snapshot.ts` |
| `repository/relationship-types.ts` | `relationship/commons/relationship-types.ts`: `RelationshipTypeRow`, `getRelationshipType`<br>`relationship/list-relationship-types.ts`: `listRelationshipTypes` |
| `repository/relationship-update-plan.ts` | `relationship/update-relationship.ts`: `RelationshipUpdatePlan`, `createRelationshipUpdatePlan`, `RelationshipEventSubject`, `createRelationshipUpdateEvents`<br>`relationship/commons/relationship-removal.ts`: `isRelationshipUnheld` |
| `repository/relationships.ts` | `commons/relationship-row.ts`: `RelationshipRow`, `TargetedRelationshipRow`, `MemberRelationshipRow`, `hasTarget` (now `hasColumnsOfRole`), `requireTarget` (now `requireRelationshipRole`), `requireMember` (now `requireRelationshipRole`), `toRelationshipEnds`<br>`relationship/commons/relationships.ts`: `getRelationship`, `listMembers`, `RelationshipDetailRows`, `RelationshipListRows` (now `ListRelationshipDetailRows`), `requireLiveRelationship`<br>`relationship/read-relationship.ts`: `getLiveRelationshipDetail`<br>`relationship/commons/relationship-checks.ts`: `requireLiveEnds`, `requireActiveRelationshipType`, `requireDifferentEnds`, `requireLinkableTarget`<br>`commons/relationships.ts`: `countReferencers`, `createTombstone`<br>`relationship/commons/create-solo-relationship.ts`: `CreateRelationshipPayload`, `createRelationship`<br>`relationship/create-relationship/create-relationship-list.ts`: `NewRelationshipMember`, `CreateRelationshipListPayload`, `createRelationshipList`<br>`relationship/commons/add-list-member.ts`: `AddListMemberPayload`, `addListMember`<br>`relationship/update-relationship.ts`: `SnapshotColumns`, `AllowedChange`, `requireAllowedChange`, `readMovedPosition`, `readMovedSnapshot`, `createUpdateColumns`, `UpdateRelationshipPayload`, `updateRelationship`<br>gone: `DeleteListMembersPayload`, `CompleteRelationshipRemovalPayload`, `RemoveOutgoingRelationshipsPayload`, `DeleteRelationshipPayload`<br>`relationship/commons/relationship-removal.ts`: `deleteListMembers`, `markSourceActiveIfLastSupersedeRemoved`, `completeRelationshipRemoval`<br>`relationship/save-entity-refs/remove-relationships.ts`: `RemoveUnheldRelationshipsPayload`, `removeUnheldRelationships`, `RemoveAnchoredAssociationsPayload`, `ANCHOR_REMOVED_ACTOR`, `removeAnchoredAssociations`<br>`entity/delete-entity.ts`: `removeOutgoingRelationships`<br>`relationship/move-relationship-snapshot.ts`: `MoveRelationshipSnapshotPayload`, `moveRelationshipSnapshot`<br>`relationship/delete-relationship.ts`: `deleteRelationship`<br>`relationship/list-relationships.ts`: `createdAtMillisecs`, `RelationshipCursor`, `GetEntityRelationshipsOptions`, `EntityRelationshipRow`, `getEntityRelationships`<br>`entity/commons/roll-up.ts`: `OutgoingReferenceRow`, `listOutgoingReferences` |
| `repository/save-conflict-plan.ts` | `relationship/save-entity-refs/save-conflict-plan.ts` |
| `repository/tags.ts` | `commons/tags.ts`: `TagRow`<br>`tag/commons/tags.ts`: `findLiveTagByName`, `selectLiveTagUses`<br>`tag/apply-tag.ts`: `createTag`, `ApplyTagPayload`, `applyTag`<br>`tag/remove-tag.ts`: `RemoveTagPayload`, `removeTag`<br>`entity/commons/entity-response.ts`: `listEntityTags`<br>`tag/list-tags.ts`: `ListTagsInUseOptions`, `listTagsInUse`<br>`tag/rename-tag.ts`: `isTagInUse`, `RenameTagPayload`, `renameTag` |
| `repository/versions.ts` | `version-history/list-versions.ts` |

`createETag` is in `packages/foundation/core/src/api/endpoint.ts`, `idParamsSchema` in `validation.ts` beside it, and `ApiError` in `api-error.ts`. The policy helper is in `packages/foundation/core/src/db/policies.ts`.

## Move and delete the files

Start from the state of [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/00-brief|lesson 13]] with the dependencies updated ([[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough#Before you start|before you start]]). That section also makes the branch. Run each command from the repo root (`~/Projects/sidekick`).

Make the new folders:

```bash
mkdir -p \
   packages/platform/synergy/src/commons/contracts \
   packages/platform/synergy/src/commons/db-schema \
   packages/platform/synergy/src/entity/commons/contracts \
   packages/platform/synergy/src/entity/db-schema \
   packages/platform/synergy/src/relationship/commons/contracts \
   packages/platform/synergy/src/relationship/create-relationship \
   packages/platform/synergy/src/relationship/db-schema \
   packages/platform/synergy/src/relationship/save-entity-refs \
   packages/platform/synergy/src/tag/commons/contracts \
   packages/platform/synergy/src/tag/db-schema \
   packages/platform/synergy/src/version-history/commons/contracts \
   packages/platform/synergy/src/version-history/db-schema
```

Move the files that keep most of their code, so that git keeps their history:

```bash
git mv packages/platform/synergy/src/db/schema/policies.ts \
   packages/foundation/core/src/db/policies.ts
git mv packages/platform/synergy/src/repository/actor.ts \
   packages/platform/synergy/src/commons/actor.ts
git mv packages/platform/synergy/src/contracts/errors.ts \
   packages/platform/synergy/src/commons/contracts/errors.ts
git mv packages/platform/synergy/src/db/schema/columns.ts \
   packages/platform/synergy/src/commons/db-schema/columns.ts
git mv packages/platform/synergy/src/db/schema/outbox.ts \
   packages/platform/synergy/src/commons/db-schema/outbox.ts
git mv packages/platform/synergy/src/api/relationship-state.test.ts \
   packages/platform/synergy/src/commons/entities.test.ts
git mv packages/platform/synergy/src/registration/linkable-type.ts \
   packages/platform/synergy/src/commons/linkable-type.ts
git mv packages/platform/synergy/src/repository/outbox.ts \
   packages/platform/synergy/src/commons/outbox.ts
git mv packages/platform/synergy/src/api/paging.test.ts \
   packages/platform/synergy/src/commons/paging.test.ts
git mv packages/platform/synergy/src/api/paging.ts \
   packages/platform/synergy/src/commons/paging.ts
git mv packages/platform/synergy/src/api/relationship-staleness.test.ts \
   packages/platform/synergy/src/commons/relationship-staleness.test.ts
git mv packages/platform/synergy/src/api/relationship-staleness.ts \
   packages/platform/synergy/src/commons/relationship-staleness.ts
git mv packages/platform/synergy/src/contracts/index.ts \
   packages/platform/synergy/src/contracts.ts
git mv packages/platform/synergy/src/contracts/entity.ts \
   packages/platform/synergy/src/entity/commons/contracts/entity.ts
git mv packages/platform/synergy/src/db/schema/entity-index.ts \
   packages/platform/synergy/src/entity/db-schema/entity-index.ts
git mv packages/platform/synergy/src/contracts/entity-refs.test.ts \
   packages/platform/synergy/src/relationship/commons/contracts/entity-refs.test.ts
git mv packages/platform/synergy/src/contracts/entity-refs.ts \
   packages/platform/synergy/src/relationship/commons/contracts/entity-refs.ts
git mv packages/platform/synergy/src/contracts/relationship-marks.ts \
   packages/platform/synergy/src/relationship/commons/contracts/relationship-marks.ts
git mv packages/platform/synergy/src/contracts/relationship-type.ts \
   packages/platform/synergy/src/relationship/commons/contracts/relationship-type.ts
git mv packages/platform/synergy/src/contracts/relationship.test.ts \
   packages/platform/synergy/src/relationship/commons/contracts/relationship.test.ts
git mv packages/platform/synergy/src/contracts/relationship.ts \
   packages/platform/synergy/src/relationship/commons/contracts/relationship.ts
git mv packages/platform/synergy/src/repository/cycle-check.ts \
   packages/platform/synergy/src/relationship/commons/cycle-check.ts
git mv packages/platform/synergy/src/repository/relationship-positions.test.ts \
   packages/platform/synergy/src/relationship/commons/relationship-positions.test.ts
git mv packages/platform/synergy/src/repository/relationship-types.ts \
   packages/platform/synergy/src/relationship/commons/relationship-types.ts
git mv packages/platform/synergy/src/api/relationship-replay.test.ts \
   packages/platform/synergy/src/relationship/create-relationship/create-relationship.test.ts
git mv packages/platform/synergy/src/db/schema/idempotency-keys.ts \
   packages/platform/synergy/src/relationship/db-schema/idempotency-keys.ts
git mv packages/platform/synergy/src/db/schema/relationship-types.ts \
   packages/platform/synergy/src/relationship/db-schema/relationship-types.ts
git mv packages/platform/synergy/src/db/schema/relationships.ts \
   packages/platform/synergy/src/relationship/db-schema/relationships.ts
git mv packages/platform/synergy/src/repository/relationship-snapshot-plan.test.ts \
   packages/platform/synergy/src/relationship/move-relationship-snapshot.test.ts
git mv packages/platform/synergy/src/repository/entity-anchor-plan.test.ts \
   packages/platform/synergy/src/relationship/save-entity-refs/entity-anchor-plan.test.ts
git mv packages/platform/synergy/src/repository/entity-anchor-plan.ts \
   packages/platform/synergy/src/relationship/save-entity-refs/entity-anchor-plan.ts
git mv packages/platform/synergy/src/repository/entity-mention-plan.test.ts \
   packages/platform/synergy/src/relationship/save-entity-refs/entity-mention-plan.test.ts
git mv packages/platform/synergy/src/repository/entity-mention-plan.ts \
   packages/platform/synergy/src/relationship/save-entity-refs/entity-mention-plan.ts
git mv packages/platform/synergy/src/repository/save-conflict-plan.test.ts \
   packages/platform/synergy/src/relationship/save-entity-refs/save-conflict-plan.test.ts
git mv packages/platform/synergy/src/repository/save-conflict-plan.ts \
   packages/platform/synergy/src/relationship/save-entity-refs/save-conflict-plan.ts
git mv packages/platform/synergy/src/repository/entity-refs.ts \
   packages/platform/synergy/src/relationship/save-entity-refs/save-entity-refs.ts
git mv packages/platform/synergy/src/repository/relationship-update-plan.test.ts \
   packages/platform/synergy/src/relationship/update-relationship.test.ts
git mv packages/platform/synergy/src/contracts/tag.test.ts \
   packages/platform/synergy/src/tag/commons/contracts/tag.test.ts
git mv packages/platform/synergy/src/contracts/tag.ts \
   packages/platform/synergy/src/tag/commons/contracts/tag.ts
git mv packages/platform/synergy/src/db/schema/tag-applications.ts \
   packages/platform/synergy/src/tag/db-schema/tag-applications.ts
git mv packages/platform/synergy/src/db/schema/tags.ts \
   packages/platform/synergy/src/tag/db-schema/tags.ts
git mv packages/platform/synergy/src/contracts/version.ts \
   packages/platform/synergy/src/version-history/commons/contracts/version.ts
git mv packages/platform/synergy/src/db/schema/version-log.ts \
   packages/platform/synergy/src/version-history/db-schema/version-log.ts
```

Delete the files whose code is now in several files:

```bash
git rm -q \
   packages/foundation/core/src/api/error-response.test.ts \
   packages/foundation/core/src/api/error-response.ts \
   packages/platform/synergy/src/api/actor.ts \
   packages/platform/synergy/src/api/apply-tag.ts \
   packages/platform/synergy/src/api/change-entity-status.ts \
   packages/platform/synergy/src/api/create-relationship.ts \
   packages/platform/synergy/src/api/delete-relationship.ts \
   packages/platform/synergy/src/api/entity.test.ts \
   packages/platform/synergy/src/api/entity.ts \
   packages/platform/synergy/src/api/error-response.test.ts \
   packages/platform/synergy/src/api/error-response.ts \
   packages/platform/synergy/src/api/idempotency.ts \
   packages/platform/synergy/src/api/list-relationship-types.ts \
   packages/platform/synergy/src/api/list-relationships.ts \
   packages/platform/synergy/src/api/list-tags.ts \
   packages/platform/synergy/src/api/list-versions.ts \
   packages/platform/synergy/src/api/move-relationship-snapshot.ts \
   packages/platform/synergy/src/api/read-entity.test.ts \
   packages/platform/synergy/src/api/read-entity.ts \
   packages/platform/synergy/src/api/read-relationship.ts \
   packages/platform/synergy/src/api/relationship-replay.ts \
   packages/platform/synergy/src/api/relationship-state.ts \
   packages/platform/synergy/src/api/relationship.ts \
   packages/platform/synergy/src/api/remove-tag.ts \
   packages/platform/synergy/src/api/rename-tag.ts \
   packages/platform/synergy/src/api/tag.ts \
   packages/platform/synergy/src/api/update-relationship.ts \
   packages/platform/synergy/src/contracts/relationship-state.ts \
   packages/platform/synergy/src/db/schema/index.ts \
   packages/platform/synergy/src/db/utils.ts \
   packages/platform/synergy/src/repository/entities.ts \
   packages/platform/synergy/src/repository/entity-deletion.ts \
   packages/platform/synergy/src/repository/errors.ts \
   packages/platform/synergy/src/repository/idempotency.ts \
   packages/platform/synergy/src/repository/relationship-list-neighbours.test.ts \
   packages/platform/synergy/src/repository/relationship-list-neighbours.ts \
   packages/platform/synergy/src/repository/relationship-positions.ts \
   packages/platform/synergy/src/repository/relationship-snapshot-plan.ts \
   packages/platform/synergy/src/repository/relationship-update-plan.ts \
   packages/platform/synergy/src/repository/relationships.ts \
   packages/platform/synergy/src/repository/tags.ts \
   packages/platform/synergy/src/repository/versions.ts
```

Verify:

```bash
git status --short | cut -c1 | sort | uniq -c
```

Expected: **42** lines with `D` and **43** lines with `R`. Nothing compiles before you finish the next parts. Continue with [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/05-code-core|part 2]].
