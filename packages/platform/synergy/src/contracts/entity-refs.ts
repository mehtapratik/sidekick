import { z } from 'zod';

/**
 * The Tiptap mark that links a stretch of text to a relationship. Not `link`:
 * Tiptap's own `link` mark is for URLs (D277: one noun in code).
 */
export const TIPTAP_MARK_TYPE_FOR_RELATIONSHIP = 'relationship';

/**
 * The Tiptap mark on a passage that a relationship points at (D300). Not the
 * `relationship` mark: a target may carry that one for display only, and
 * display must not protect a passage.
 */
export const TIPTAP_MARK_TYPE_FOR_ANCHOR = 'anchor';

/** The longest quote of a passage that a relationship keeps, in characters */
export const PASSAGE_QUOTE_MAX_LENGTH = 500;

/**
 * What an entity's content refers to, as a save reports it to Synergy: every
 * relationship it mentions, and every passage a relationship points at.
 */
export const entityRefsSchema = z.object({
   mentions: z.array(z.object({ relationshipId: z.uuid() })),
   anchors: z.array(z.object({ relationshipId: z.uuid(), quote: z.string() })),
});

/** What an entity's content refers to */
export interface EntityRefs extends z.infer<typeof entityRefsSchema> {}

/** A passage of an entity's content that a relationship points at */
export type EntityAnchor = EntityRefs['anchors'][number];

// Any JSON value read as a Tiptap node. A missing or malformed `marks` or
// `content` reads as empty, so a strange document gives fewer ids, never an
// error.
const tiptapNodeSchema = z.object({
   marks: z.array(z.unknown()).catch([]),
   content: z.array(z.unknown()).catch([]),
});

// A piece of a passage's quote. A line break inside a paragraph is a node of
// its own, so it reads as the text it stands for.
const tiptapQuotableNodeSchema = z.union([
   z.object({
      type: z.literal('text'),
      text: z.string(),
      marks: z.array(z.unknown()).catch([]),
   }),
   z
      .object({
         type: z.literal('hardBreak'),
         marks: z.array(z.unknown()).catch([]),
      })
      .transform(({ marks }) => ({ text: '\n', marks })),
]);

const tiptapMarkSchema = z.object({
   type: z.string(),
   attrs: z.object({ relationshipId: z.string() }),
});

// The relationship ids that the marks of one type name
function readRelationshipIds(
   marks: ReadonlyArray<unknown>,
   markType: string,
): string[] {
   return marks.flatMap((mark) => {
      const parsed = tiptapMarkSchema.safeParse(mark);
      return parsed.success && parsed.data.type === markType
         ? [parsed.data.attrs.relationshipId]
         : [];
   });
}

// The relationship ids a node and its descendants mention, in document order,
// with repeats
function collectMentionedIds(value: unknown): string[] {
   const node = tiptapNodeSchema.safeParse(value);
   if (!node.success) return [];

   return [
      ...readRelationshipIds(
         node.data.marks,
         TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
      ),
      ...node.data.content.flatMap(collectMentionedIds),
   ];
}

// Joins the quotes of each relationship into one, in the order given
function mergeAnchors(
   anchors: ReadonlyArray<EntityAnchor>,
   separator: string,
): EntityAnchor[] {
   const quotes = new Map<string, string>();
   for (const { relationshipId, quote } of anchors) {
      const previous = quotes.get(relationshipId);
      quotes.set(
         relationshipId,
         previous === undefined ? quote : previous + separator + quote,
      );
   }
   return [...quotes].map(([relationshipId, quote]) => ({
      relationshipId,
      quote,
   }));
}

// The anchors directly inside one node: bold text splits a passage into
// several text nodes, and here they become one quote again
function readOwnAnchors(content: ReadonlyArray<unknown>): EntityAnchor[] {
   const pieces = content.flatMap((child) => {
      const node = tiptapQuotableNodeSchema.safeParse(child);
      if (!node.success) return [];

      return readRelationshipIds(
         node.data.marks,
         TIPTAP_MARK_TYPE_FOR_ANCHOR,
      ).map((relationshipId) => ({ relationshipId, quote: node.data.text }));
   });
   return mergeAnchors(pieces, '');
}

// The anchors in a node and its descendants, in document order: one for each
// block that a passage covers
function collectAnchors(value: unknown): EntityAnchor[] {
   const node = tiptapNodeSchema.safeParse(value);
   if (!node.success) return [];

   return [
      ...readOwnAnchors(node.data.content),
      ...node.data.content.flatMap(collectAnchors),
   ];
}

// Cuts by code point, so that an emoji at the limit is never split in half
function cutQuote(quote: string): string {
   return Array.from(quote).slice(0, PASSAGE_QUOTE_MAX_LENGTH).join('');
}

/**
 * Reads the refs out of an entity's content: one mention for each relationship
 * that its text mentions, and one anchor for each relationship that points at
 * a passage, with the text it covers (a line break between blocks). Both are
 * in the order they first appear. Walks any JSON and never throws; it does not
 * check the ids, so the caller parses the result with `entityRefsSchema`.
 */
export function extractRefs(content: unknown): EntityRefs {
   return {
      mentions: [...new Set(collectMentionedIds(content))].map(
         (relationshipId) => ({ relationshipId }),
      ),
      anchors: mergeAnchors(collectAnchors(content), '\n').map((anchor) => ({
         ...anchor,
         quote: cutQuote(anchor.quote),
      })),
   };
}
