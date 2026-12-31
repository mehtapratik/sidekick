import { describe, expect, it } from 'vitest';

import {
   ANCHORED_TEXT_MAX_LENGTH,
   entityRefsSchema,
   extractRefs,
   TIPTAP_MARK_TYPE_FOR_ANCHOR,
   TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
} from './entity-refs';

const first = '0198a1f0-0000-7000-8000-000000000001';

const second = '0198a1f0-0000-7000-8000-000000000002';

// A text node carrying a relationship mark, as the editor writes it
const linkedText = (text: string, relationshipId: string) => ({
   type: 'text',
   text,
   marks: [
      { type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP, attrs: { relationshipId } },
   ],
});

const anchorMark = (relationshipId: string) => ({
   type: TIPTAP_MARK_TYPE_FOR_ANCHOR,
   attrs: { relationshipId },
});

// A text node under an anchor, with any other marks beside the anchor
const anchoredNode = (
   text: string,
   relationshipId: string,
   ...otherMarks: unknown[]
) => ({
   type: 'text',
   text,
   marks: [anchorMark(relationshipId), ...otherMarks],
});

const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });

const doc = (...content: unknown[]) => ({ type: 'doc', content });

describe('extractRefs', () => {
   it('finds nothing in an empty document', () => {
      expect(extractRefs({ type: 'doc' }).mentions).toEqual([]);
      expect(extractRefs(doc()).mentions).toEqual([]);
   });

   it('reads the id of one marked word', () => {
      const body = doc(
         paragraph(
            { type: 'text', text: 'See ' },
            linkedText('pricing', first),
         ),
      );
      expect(extractRefs(body).mentions).toEqual([{ relationshipId: first }]);
   });

   it('gives an id once, in the order it first appears', () => {
      const body = doc(
         paragraph(linkedText('pricing', second)),
         paragraph(linkedText('roadmap', first)),
         paragraph(linkedText('pricing again', second)),
      );
      expect(extractRefs(body).mentions).toEqual([
         { relationshipId: second },
         { relationshipId: first },
      ]);
   });

   it('finds marks nested in a list item and in a table cell', () => {
      const body = doc(
         {
            type: 'bulletList',
            content: [
               {
                  type: 'listItem',
                  content: [paragraph(linkedText('a', first))],
               },
            ],
         },
         {
            type: 'table',
            content: [
               {
                  type: 'tableRow',
                  content: [
                     {
                        type: 'tableCell',
                        content: [paragraph(linkedText('b', second))],
                     },
                  ],
               },
            ],
         },
      );
      expect(extractRefs(body).mentions).toEqual([
         { relationshipId: first },
         { relationshipId: second },
      ]);
   });

   it('reads the relationship mark beside other marks, and ignores the others', () => {
      const body = doc(
         paragraph({
            type: 'text',
            text: 'bold and linked',
            marks: [
               { type: 'bold' },
               { type: 'link', attrs: { href: 'https://example.com' } },
               {
                  type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
                  attrs: { relationshipId: first },
               },
            ],
         }),
      );
      expect(extractRefs(body).mentions).toEqual([{ relationshipId: first }]);
   });

   it.each([
      ['no attrs', {}],
      ['attrs without an id', { attrs: { id: first } }],
   ])('reads a relationship mark with %s as an empty id', (_, rest) => {
      const body = doc(
         paragraph({
            type: 'text',
            text: 'broken',
            marks: [{ type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP, ...rest }],
         }),
      );
      expect(extractRefs(body).mentions).toEqual([{ relationshipId: '' }]);
   });

   it('gives no ids for input that is not an object', () => {
      for (const input of [null, undefined, 'doc', 42, [doc()]]) {
         expect(extractRefs(input).mentions).toEqual([]);
      }
   });

   it('returns the id as written: checking it is the caller’s job', () => {
      const body = doc(paragraph(linkedText('odd', 'not-a-uuid')));
      expect(extractRefs(body).mentions).toEqual([
         { relationshipId: 'not-a-uuid' },
      ]);
   });
});

describe('extractRefs, anchors', () => {
   it('reads one anchor with the words it covers, and no mention', () => {
      const body = doc(
         paragraph(
            { type: 'text', text: 'It ' },
            anchoredNode('ships in May', first),
            { type: 'text', text: '.' },
         ),
      );
      expect(extractRefs(body)).toEqual({
         mentions: [],
         anchors: [{ relationshipId: first, anchoredText: 'ships in May' }],
      });
   });

   it('joins the plain and the bold text of one anchor', () => {
      const body = doc(
         paragraph(
            anchoredNode('ships in ', first),
            anchoredNode('May', first, { type: 'bold' }),
         ),
      );
      expect(extractRefs(body).anchors).toEqual([
         { relationshipId: first, anchoredText: 'ships in May' },
      ]);
   });

   it('puts a line break between blocks and for a hard break', () => {
      const body = doc(
         paragraph(
            anchoredNode('one', first),
            { type: 'hardBreak', marks: [anchorMark(first)] },
            anchoredNode('two', first),
         ),
         paragraph(anchoredNode('three', first)),
      );
      expect(extractRefs(body).anchors).toEqual([
         { relationshipId: first, anchoredText: 'one\ntwo\nthree' },
      ]);
   });

   it('gives each link its own anchor when two cover the same words', () => {
      const body = doc(
         paragraph(anchoredNode('May', first, anchorMark(second))),
      );
      expect(extractRefs(body).anchors).toEqual([
         { relationshipId: first, anchoredText: 'May' },
         { relationshipId: second, anchoredText: 'May' },
      ]);
   });

   it('keeps an anchor and a mention on the same words apart', () => {
      const body = doc(
         paragraph(
            anchoredNode('May', first, {
               type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP,
               attrs: { relationshipId: second },
            }),
         ),
      );
      expect(extractRefs(body)).toEqual({
         mentions: [{ relationshipId: second }],
         anchors: [{ relationshipId: first, anchoredText: 'May' }],
      });
   });

   it('cuts a long anchoredText, and never through an emoji', () => {
      const body = doc(
         paragraph(
            anchoredNode('🙂'.repeat(ANCHORED_TEXT_MAX_LENGTH + 1), first),
         ),
      );
      expect(extractRefs(body).anchors).toEqual([
         {
            relationshipId: first,
            anchoredText: '🙂'.repeat(ANCHORED_TEXT_MAX_LENGTH),
         },
      ]);
   });

   it('ignores an anchor on a node with no text', () => {
      const body = doc(
         paragraph({ type: 'image', marks: [anchorMark(first)] }),
      );
      expect(extractRefs(body).anchors).toEqual([]);
   });

   it('reports a bad anchor id, which the schema then refuses', () => {
      const refs = extractRefs(doc(paragraph(anchoredNode('odd', 'nope'))));
      expect(refs.anchors).toEqual([
         { relationshipId: 'nope', anchoredText: 'odd' },
      ]);
      expect(entityRefsSchema.safeParse(refs).success).toBe(false);
   });
});
