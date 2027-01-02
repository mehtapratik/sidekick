import { createFenceTracker, DATUM_MARKER } from './datums.mjs';

/** Lower-cased, trimmed, no leading `#`. Near-duplicates are an authoring fix, not merged. */
export const normaliseTag = (t: string) =>
   t.trim().replace(/^#+/, '').toLowerCase();

// These assignments describe meaning. Only tags found in the supplied notes appear in the index.
const categories = {
   'AI and retrieval':
      'ai ai-coding ai-harness agent-guidance citation embedding model-routing provider-agnostic rag source-attribution structured-streaming',
   'API and requests':
      'auth cache edge error-handling urls api api-guard authentication background-job etag graphql idempotency relay routing structured-streaming validation',
   'Architecture and packages':
      'features packaging registry architecture consistency dependencies domain feature feature-system foundation imports monorepo offline one-repo repository-pattern',
   'Database':
      'concurrency entities outbox restore save database drizzle embedding graph idempotency postgresql repository-pattern rls soft-delete supabase',
   'Security':
      'auth gdpr api-guard authentication entitlements privacy rls security supabase validation',
   'Interface and clients':
      'app editor interface rendering ui copy css design-system i18n mantine mobile native-app nextjs offline pwa react site ux',
   'Build and deployment':
      'ci env hosting tooling automation build cli cloudflare command config deployment environment git observability pnpm turborepo vercel',
   'Code and testing':
      'formatting lint violations code-quality-check eslint imports naming playwright prettier stylelint testing typescript validation vitest',
   'Documentation':
      'licence metadata anchors citation content discovery glossary guidance handover source-attribution spec specification taxonomy terminology walkthrough',
   'Product and modules':
      'playground sneak-peek-link alter-ego core-drive factory feature feature-system global-tagging-and-linking graph mvp parrot product sidekick synergy taxila value-proposition war-room wayfinder zinsser',
   'Plans and decisions':
      'exit-criteria backlog checkpoint decision engineering execution governance living-plan mvp plan planning prd pre-2 principle system-design task',
   'Search and relationships':
      'links search staleness supersede tags graph sneak-peek-link',
   'Goals and principles':
      'ambition bucket-list career creativity discipline entrepreneurship finance freedom happiness learning minimalism motivation practical pragmatic pragmatism productivity purpose reality situation survival',
};

/** Return every category a tag belongs to, including new tags that still need classification. */
function getCategories(tag: string) {
   if (/^phase-\d+(\.\d+)?$/.test(tag)) return ['Phases'];
   const matches = Object.entries(categories)
      .filter(([, tags]) => tags.split(' ').includes(tag))
      .map(([group]) => group);
   return matches.length ? matches : ['Uncategorized'];
}

interface TagUsage<T> {
   tag: string;
   documents: T[];
   categories: string[];
   frontmatter: number;
   datums: number;
   inline: number;
}

/** Count notes once across all sources, individual tagged datums and other inline mentions. */
export function indexDocumentTags<T extends { tags: string[]; body: string }>(
   notes: T[],
): TagUsage<T>[] {
   const byTag = new Map<string, TagUsage<T>>();
   for (const note of notes) {
      const seen = new Set<string>();
      function record(
         tag: string,
         source: 'frontmatter' | 'datums' | 'inline',
      ) {
         const usage: TagUsage<T> = byTag.get(tag) ?? {
            tag,
            documents: [],
            categories: getCategories(tag),
            frontmatter: 0,
            datums: 0,
            inline: 0,
         };
         if (!seen.has(tag)) usage.documents.push(note);
         seen.add(tag);
         usage[source]++;
         byTag.set(tag, usage);
      }
      for (const tag of new Set(note.tags)) record(tag, 'frontmatter');
      const inFence = createFenceTracker();
      for (const line of note.body.split(/\r?\n/)) {
         if (inFence(line) || !line.includes('#')) continue;
         const datum = line.match(DATUM_MARKER);
         const prose = (datum?.[3] ?? line).replace(
            /(`+).*?\1|\[\[.*?\]\]|\]\([^)]*\)|<[^>]*>/g,
            ' ',
         );
         const tags = [
            ...prose.matchAll(
               /(?:^|[\s([>“"'])#([\p{L}\p{N}_-]+(?:[/.][\p{L}\p{N}_-]+)*)/gu,
            ),
         ]
            .map((match) => normaliseTag(match[1]))
            .filter((tag) => /[\p{L}_-]/u.test(tag));
         if (datum) {
            for (const tag of new Set(tags)) record(tag, 'datums');
         } else {
            for (const tag of tags) record(tag, 'inline');
         }
      }
   }
   return [...byTag.values()].sort((a, b) => a.tag.localeCompare(b.tag, 'en'));
}
