/**
 * The server half of a linkable type's registration (D200). The package that
 * provides the type writes one; the features registry collects them into a
 * list and hands it to Synergy as data, so Synergy never imports a provider.
 * `resolve` arrives in part 3b. An anchor needs nothing from the provider here:
 * the provider's own save carries it (D301).
 */
export interface LinkableTypeServer {
   /** The registering package's key, as in `entity_index.provider`: 'sandbox-notes' */
   readonly provider: string;
   /** The entity type, as in `entity_index.type`: 'note' */
   readonly type: string;
   /** The feature key whose entitlement gates relationships to this type */
   readonly entitlement: string;
}

/** Every registered linkable type, keyed by `buildLinkableTypeKey` */
export type LinkableTypes = ReadonlyMap<string, LinkableTypeServer>;

/**
 * The key a registration is stored under: a type is scoped to its provider
 * (D200), so two providers may both register 'note'.
 */
export function buildLinkableTypeKey(provider: string, type: string): string {
   return `${provider}/${type}`;
}

/**
 * Turns registrations into the lookup Synergy reads. Throws on two
 * registrations for the same provider and type: the second would silently
 * replace the first.
 * @param registrations Every package's linkable types
 */
export function buildLinkableTypes(
   registrations: ReadonlyArray<LinkableTypeServer>,
): LinkableTypes {
   const map = new Map<string, LinkableTypeServer>();

   for (const reg of registrations) {
      const key = buildLinkableTypeKey(reg.provider, reg.type);
      if (map.has(key)) {
         throw new Error(`Duplicate linkable type: ${key}`);
      }
      map.set(key, reg);
   }

   return map;
}
