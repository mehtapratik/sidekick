import { API_ERROR_CODE, HTTP_STATUS } from '../http/status';
import { ApiError } from './api-error';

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
 * 3. a row has it and is something else: throw an ApiError that answers 409
 *    `id_in_use`.
 *
 * It knows nothing about tables: the caller supplies the three steps. The
 * request must hold the user's lock, as every POST does, so that two requests
 * of one user can't both find nothing and both create.
 */
export async function createOrReplay<Row>(
   options: CreateOrReplayOptions<Row>,
): Promise<Row> {
   const existing = await options.find();

   if (existing === undefined) {
      return options.create();
   }

   if (!options.matches(existing)) {
      throw new ApiError(API_ERROR_CODE.ID_IN_USE, HTTP_STATUS.CONFLICT);
   }

   return existing;
}
