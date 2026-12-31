import { withUserLock } from '@sidekick/core/db';

import type { EntityStatus } from '../entity/commons/contracts/entity';
import { currentUserId, toActorColumns } from './actor';
import type { SynergyContext } from './context';
import { outbox, type OUTBOX_EVENT_KINDS } from './db-schema/outbox';

/** One of the kinds in OUTBOX_EVENT_KINDS */
type OutboxEventKind = (typeof OUTBOX_EVENT_KINDS)[number];

/** The fields of a relationship whose change records `relationship.updated` */
export const RELATIONSHIP_UPDATED_FIELDS = [
   'label',
   'type',
   'position',
] as const;

/** One of the fields in RELATIONSHIP_UPDATED_FIELDS */
export type RelationshipUpdatedField =
   (typeof RELATIONSHIP_UPDATED_FIELDS)[number];

/** The two entities a relationship joins, so a reader needn't look the relationship up */
export interface RelationshipEnds {
   fromId: string;
   toId?: string;
}

/** A reference's snapshot of its target's counters */
interface Snapshot {
   version: number;
   revision: number;
}

/**
 * What each kind of event carries in its payload: only the facts a reader
 * needs to act on it. A kind missing here fails the typecheck.
 */
interface OutboxPayloads {
   'entity.created': { provider: string; type: string };
   'entity.deleted': { provider: string; type: string };
   'entity.content_saved': { contentSeq: number };
   'entity.version_bumped': { version: number };
   'entity.status_changed': { from: EntityStatus; to: EntityStatus };
   'relationship.created': RelationshipEnds & { type: string };
   // Which of the relationship's fields changed. The values stay in the row: a label
   // is user content.
   'relationship.updated': RelationshipEnds & {
      fields: RelationshipUpdatedField[];
   };
   'relationship.attached': RelationshipEnds;
   'relationship.detached': RelationshipEnds;
   'relationship.deleted': RelationshipEnds;
   // The counters before and after, so a reader sees how far the snapshot moved.
   // Counters are not user content.
   'relationship.snapshot_moved': RelationshipEnds & {
      from: Snapshot;
      to: Snapshot;
   };
   // A new version of the target removed the anchor the relationship relies
   // on, or a later save brought it back
   'relationship.anchor_removed': RelationshipEnds;
   'relationship.anchor_restored': RelationshipEnds;
   'entity.tagged': { tagId: string };
   'entity.untagged': { tagId: string };
   // Empty: the subject is the tag, and its name is user content
   'tag.renamed': Record<string, never>;
}

interface OutboxEventBase {
   /** The entity, relationship or tag the event is about */
   subjectId: string;
}

/** An event of one kind, with that kind's payload */
interface OutboxEventOf<Kind extends OutboxEventKind> extends OutboxEventBase {
   kind: Kind;
   payload: OutboxPayloads[Kind];
}

/** One event: its kind decides the shape of its payload */
export type OutboxEvent = {
   [Kind in OutboxEventKind]: OutboxEventOf<Kind>;
}[OutboxEventKind];

/**
 * Writes one event to the outbox in the caller's transaction, so the event
 * commits or rolls back with the change it describes. The context's actor made
 * the change. No RETURNING: app_runtime may insert into the outbox but not read it.
 */
export const recordEvent = withUserLock(async function recordEventWrite(
   { tx, actor }: SynergyContext,
   event: OutboxEvent,
): Promise<void> {
   await tx.insert(outbox).values({
      userId: currentUserId,
      kind: event.kind,
      subjectId: event.subjectId,
      payload: event.payload,
      ...toActorColumns(actor),
   });
});

/**
 * Writes several events in order, in the caller's transaction. One at a
 * time, not in parallel: readers see them in the order they happened.
 */
export async function recordEvents(
   context: SynergyContext,
   events: ReadonlyArray<OutboxEvent>,
): Promise<void> {
   for (const event of events) {
      await recordEvent(context, event);
   }
}
