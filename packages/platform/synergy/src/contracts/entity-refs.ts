import { z } from 'zod';

/**
 * The Tiptap mark that links a stretch of text to a relationship. Not `link`:
 * Tiptap's own `link` mark is for URLs (D277: one noun in code).
 */
export const TIPTAP_MARK_TYPE_FOR_RELATIONSHIP = 'relationship';

/**
 * What an entity's content refers to, as a save reports it to Synergy: every
 * relationship its marks name. Lesson 10 adds block and anchor ids.
 */
export const entityRefsSchema = z.object({
   relationshipIds: z.array(z.uuid()),
});

/** What an entity's content refers to */
export interface EntityRefs extends z.infer<typeof entityRefsSchema> {}

// Any JSON value read as a Tiptap node. A missing or malformed `marks` or
// `content` reads as empty, so a strange document gives fewer ids, never an
// error.
const tiptapNodeSchema = z.object({
   marks: z.array(z.unknown()).catch([]),
   content: z.array(z.unknown()).catch([]),
});

const tiptapMarkSchemaForRelationship = z.object({
   type: z.literal(TIPTAP_MARK_TYPE_FOR_RELATIONSHIP),
   attrs: z.object({ relationshipId: z.string() }),
});

// The relationship ids a node and its descendants name, in document order,
// with repeats
function collectRelationshipIds(value: unknown): string[] {
   const node = tiptapNodeSchema.safeParse(value);
   if (!node.success) return [];

   const ownIds = node.data.marks.flatMap((mark) => {
      const relationshipMark = tiptapMarkSchemaForRelationship.safeParse(mark);
      return relationshipMark.success
         ? [relationshipMark.data.attrs.relationshipId]
         : [];
   });
   return [...ownIds, ...node.data.content.flatMap(collectRelationshipIds)];
}

/**
 * Reads the refs out of an entity's content: each relationship id once, in
 * the order it first appears. Walks any JSON and never throws; it does not
 * check the ids, so the caller parses the result with `entityRefsSchema`.
 */
export function extractRefs(content: unknown): EntityRefs {
   return { relationshipIds: [...new Set(collectRelationshipIds(content))] };
}
