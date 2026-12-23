/**
 * The server half of a linkable type's registration (D200). The package that
 * provides the type writes one; the features registry collects them into a
 * map and hands it to Synergy as data, so Synergy never imports a provider.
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
