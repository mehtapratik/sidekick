import type { Tag } from '../../tag/commons/contracts/tag';
import type { TagRow } from '../repository/tags';

/** Maps a tags row to the Tag the API returns */
export function toTag(row: TagRow): Tag {
   return { id: row.id, name: row.name };
}
