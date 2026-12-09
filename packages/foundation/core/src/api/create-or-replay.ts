/** The outcome of createOrReplay: the row to answer with, or a conflict */
export type CreateOrReplayResult<Row> = { ok: true; row: Row } | { ok: false };

/** What createOrReplay needs to decide, and to create when it must */
export interface CreateOrReplayOptions<Row> {
   /** Reads the caller's row for the client's id, or `undefined` if there is none */
   find: () => Promise<Row | undefined>;
   /** Whether the row found is what this request would create */
   matches: (existing: Row) => boolean;
   /** The normal create path. Runs only when `find` found nothing. */
   create: () => Promise<Row>;
}

/**
 * Makes a create with a client-generated id safe to repeat (D272):
 * 1. nothing has the id: create it;
 * 2. a row has it and is what this request would create: return that row,
 *    writing nothing (a retry of a lost response);
 * 3. a row has it and is something else: a conflict, which the caller turns
 *    into its own error response.
 *
 * It knows nothing about tables or HTTP: the caller supplies the three steps.
 * The caller must hold the user's lock (`lockUser`), so that two requests of
 * one user can't both find nothing and both create.
 */
export async function createOrReplay<Row>(
   options: CreateOrReplayOptions<Row>,
): Promise<CreateOrReplayResult<Row>> {
   const existing = await options.find();

   if (existing === undefined) {
      return { ok: true, row: await options.create() };
   }

   return options.matches(existing)
      ? { ok: true, row: existing }
      : { ok: false };
}
