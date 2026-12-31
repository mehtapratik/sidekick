import type { InferSelectModel } from 'drizzle-orm';

import type { tags } from '../../tag/db-schema/tags';

/** A row of tags, exactly as Drizzle returns it */
export interface TagRow extends InferSelectModel<typeof tags> {}
