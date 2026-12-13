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
