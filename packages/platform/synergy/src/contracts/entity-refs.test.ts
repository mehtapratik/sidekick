import { describe, expect, it } from 'vitest';

import { extractRefs, TIPTAP_MARK_TYPE_FOR_RELATIONSHIP } from './entity-refs';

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

const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });

const doc = (...content: unknown[]) => ({ type: 'doc', content });

describe('extractRefs', () => {
   it('finds nothing in an empty document', () => {
      expect(extractRefs({ type: 'doc' })).toEqual({ relationshipIds: [] });
      expect(extractRefs(doc())).toEqual({ relationshipIds: [] });
   });

   it('reads the id of one marked word', () => {
      const body = doc(
         paragraph(
            { type: 'text', text: 'See ' },
            linkedText('pricing', first),
         ),
      );
      expect(extractRefs(body)).toEqual({ relationshipIds: [first] });
   });

   it('gives an id once, in the order it first appears', () => {
      const body = doc(
         paragraph(linkedText('pricing', second)),
         paragraph(linkedText('roadmap', first)),
         paragraph(linkedText('pricing again', second)),
      );
      expect(extractRefs(body)).toEqual({ relationshipIds: [second, first] });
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
      expect(extractRefs(body)).toEqual({ relationshipIds: [first, second] });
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
      expect(extractRefs(body)).toEqual({ relationshipIds: [first] });
   });

   it('ignores a relationship mark without attrs', () => {
      const body = doc(
         paragraph({
            type: 'text',
            text: 'broken',
            marks: [{ type: TIPTAP_MARK_TYPE_FOR_RELATIONSHIP }],
         }),
      );
      expect(extractRefs(body)).toEqual({ relationshipIds: [] });
   });

   it('gives no ids for input that is not an object', () => {
      for (const input of [null, undefined, 'doc', 42, [doc()]]) {
         expect(extractRefs(input)).toEqual({ relationshipIds: [] });
      }
   });

   it('returns the id as written: checking it is the caller’s job', () => {
      const body = doc(paragraph(linkedText('odd', 'not-a-uuid')));
      expect(extractRefs(body)).toEqual({ relationshipIds: ['not-a-uuid'] });
   });
});
