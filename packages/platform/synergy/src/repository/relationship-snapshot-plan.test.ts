import { describe, expect, it } from 'vitest';

import { decideSnapshotMove } from './relationship-snapshot-plan';

// The relationship was confirmed at version 1, revision 0
const current = { toVersion: 1, toRevision: 0 };

describe('decideSnapshotMove', () => {
   it('moves when the author saw the target as it is now', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 2, toRevision: 3 },
            current,
            target: { version: 2, revision: 3 },
         }),
      ).toBe('move');
   });

   it('moves to a newer revision of the same version', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 1, toRevision: 4 },
            current,
            target: { version: 1, revision: 4 },
         }),
      ).toBe('move');
   });

   it('is unchanged when the snapshot already holds the counters', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 1, toRevision: 0 },
            current,
            target: { version: 1, revision: 0 },
         }),
      ).toBe('unchanged');
   });

   it('is outdated when the target got a new version after the author looked', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 2, toRevision: 3 },
            current,
            target: { version: 3, revision: 0 },
         }),
      ).toBe('outdated');
   });

   it('is outdated when only the revision moved on', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 2, toRevision: 3 },
            current,
            target: { version: 2, revision: 4 },
         }),
      ).toBe('outdated');
   });

   it('is outdated even when the request matches the old snapshot', () => {
      expect(
         decideSnapshotMove({
            requested: { toVersion: 1, toRevision: 0 },
            current,
            target: { version: 2, revision: 0 },
         }),
      ).toBe('outdated');
   });
});
