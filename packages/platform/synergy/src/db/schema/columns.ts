import { sql, type SQL } from 'drizzle-orm';
import {
   check,
   customType,
   text,
   uuid,
   type AnyPgColumn,
   type CheckBuilder,
} from 'drizzle-orm/pg-core';

// Columns only Synergy's tables carry: who wrote a row, and why. The shared
// conventions (timestamps, tombstone) come from @sidekick/core/db/columns.

/**
 * Renders our own constants as a SQL list: 'a', 'b'. sql.raw pastes text
 * unescaped, so never pass it anything a user typed.
 */
export function toSqlList(values: readonly string[]): SQL {
   return sql.raw(values.map((value) => `'${value}'`).join(', '));
}

/**
 * Builds a CHECK condition: the column's value must be one of the listed
 * constants. Same warning as toSqlList: never pass it user input.
 */
export function createInListCheck(
   column: AnyPgColumn,
   values: readonly string[],
): SQL {
   return sql`${column} IN (${toSqlList(values)})`;
}

/** The kinds of actor that can write a row. Keys only (D201). */
export const ACTOR_KINDS = ['human', 'system', 'agent', 'api_key'] as const;

/** Who made the row's last write (actor_kind, actor_id), and why (reason) */
export const provenance = {
   actorKind: text('actor_kind', { enum: ACTOR_KINDS }).notNull(),
   actorId: uuid('actor_id'),
   reason: text('reason'),
};

/**
 * The database's half of the provenance contract. Call it in each table's
 * third pgTable argument: ...createProvenanceChecks('entity_index', self)
 */
export function createProvenanceChecks(
   table: string,
   self: { actorKind: AnyPgColumn; actorId: AnyPgColumn },
): [CheckBuilder, CheckBuilder] {
   return [
      check(
         `${table}_actor_kind_check`,
         createInListCheck(self.actorKind, ACTOR_KINDS),
      ),
      check(
         `${table}_actor_id_check`,
         sql`(${self.actorKind} = 'system') = (${self.actorId} IS NULL)`,
      ),
   ];
}

/**
 * Text that sorts by bytes, not by the database's dictionary order. Position
 * keys need it: 'Zz' must sort before 'a0', and the default collation puts it last.
 */
export const bytewiseText = customType<{ data: string }>({
   dataType: () => 'text COLLATE "C"',
});
