import type { Rule, Scope } from 'eslint';
import type * as ESTree from 'estree';

/**
 * Requires every Next.js App Router route handler to be wrapped in withApiGuard.
 *
 * The proxy deliberately does not authenticate /api routes; withApiGuard is
 * the only place authentication, feature entitlement, API-key scopes and the
 * RLS context are applied. A handler exported any other way is publicly
 * reachable, so this rule fails closed: anything it cannot verify is reported.
 *
 * Allowed:
 *   export const GET = withApiGuard(endpoint, options);
 *   (withApiGuard must be an imported binding, not a local look-alike)
 *
 * A route that serves an endpoint of a feature package (it imports from
 * `@sidekick/<feature>/server`) must also name the feature in each guard call
 * (`{ feature: FEATURE_KEY }`). Without it, a user who does not have the
 * feature can still call the route, and no test fails. Endpoints of core,
 * synergy and the features registry are open to every signed-in user.
 *
 * Reported:
 *   export async function GET() {}           function declaration
 *   export const GET = endpoint;              not wrapped
 *   export let GET = withApiGuard(endpoint);  reassignable
 *   export { handler as GET };                cannot be verified
 *   export * from './handlers';               cannot be verified
 *
 * Non-method exports (e.g. `export const dynamic = 'force-dynamic'`) are ignored.
 * Wired up only for app/**\/route.* files via eslint.config.js.
 */
const HTTP_METHODS = new Set([
   'GET',
   'HEAD',
   'POST',
   'PUT',
   'PATCH',
   'DELETE',
   'OPTIONS',
]);
const GUARD_NAME = 'withApiGuard';

/** The packages whose endpoints every signed-in user may call */
const OPEN_PACKAGES = new Set(['core', 'synergy', 'features-registry']);

/** The feature package a route file takes its endpoints from, or undefined for none */
function findFeaturePackage(program: ESTree.Program): string | undefined {
   return program.body
      .flatMap((statement) =>
         statement.type === 'ImportDeclaration'
            ? [String(statement.source.value)]
            : [],
      )
      .map((source) => /^@sidekick\/([^/]+)\/server$/.exec(source)?.[1])
      .find((name) => name !== undefined && !OPEN_PACKAGES.has(name));
}

/** Whether a guard call names a feature in its options */
function namesFeature(call: ESTree.Expression | null | undefined): boolean {
   if (call?.type !== 'CallExpression') return false;
   const options = call.arguments[1];

   return (
      options?.type === 'ObjectExpression' &&
      options.properties.some(
         (property) =>
            property.type === 'Property' &&
            property.key.type === 'Identifier' &&
            property.key.name === 'feature',
      )
   );
}

function isImportedGuardCall(
   init: ESTree.Expression | null | undefined,
   scope: Scope.Scope,
): boolean {
   if (init?.type !== 'CallExpression') return false;
   if (init.callee.type !== 'Identifier' || init.callee.name !== GUARD_NAME)
      return false;

   let current: Scope.Scope | null = scope;
   while (current) {
      const variable = current.set.get(GUARD_NAME);
      if (variable)
         return variable.defs.some((def) => def.type === 'ImportBinding');
      current = current.upper;
   }
   return false;
}

/** Reports any App Router route handler not exported as `export const METHOD = withApiGuard(...)` (see the header above) */
export const requireApiGuard: Rule.RuleModule = {
   meta: {
      type: 'problem',
      docs: {
         description: `Require route handlers to be exported as \`export const METHOD = ${GUARD_NAME}(...)\`.`,
      },
      messages: {
         notGuarded: `Route handler {{method}} must be exported as \`export const {{method}} = ${GUARD_NAME}(endpoint, options)\`, with ${GUARD_NAME} imported. Unguarded API routes are publicly reachable.`,
         unverifiable:
            'Route files may only export handlers as `export const METHOD = withApiGuard(...)`. This export form cannot be verified as guarded.',
         featureMissing:
            '{{method}} serves an endpoint of @sidekick/{{feature}}, so its guard needs `{ feature: FEATURE_KEY }`. Without it, a user who does not have the feature can still call this route.',
      },
      schema: [],
   },
   create(context): Rule.RuleListener {
      return {
         ExportAllDeclaration(node: ESTree.ExportAllDeclaration) {
            context.report({ node, messageId: 'unverifiable' });
         },
         ExportNamedDeclaration(node: ESTree.ExportNamedDeclaration) {
            for (const specifier of node.specifiers) {
               const exported =
                  specifier.exported.type === 'Identifier'
                     ? specifier.exported.name
                     : String(specifier.exported.value);
               if (HTTP_METHODS.has(exported)) {
                  context.report({
                     node: specifier,
                     messageId: 'unverifiable',
                  });
               }
            }

            const declaration = node.declaration;
            if (!declaration) return;

            if (
               declaration.type === 'FunctionDeclaration' ||
               declaration.type === 'ClassDeclaration'
            ) {
               const method = declaration.id?.name;
               if (method && HTTP_METHODS.has(method)) {
                  context.report({
                     node: declaration,
                     messageId: 'notGuarded',
                     data: { method },
                  });
               }
               return;
            }

            if (declaration.type !== 'VariableDeclaration') return;

            const scope = context.sourceCode.getScope(node);
            const feature = findFeaturePackage(context.sourceCode.ast);
            for (const declarator of declaration.declarations) {
               if (declarator.id.type !== 'Identifier') continue;
               const method = declarator.id.name;
               if (!HTTP_METHODS.has(method)) continue;

               const guarded =
                  declaration.kind === 'const' &&
                  isImportedGuardCall(declarator.init, scope);
               if (!guarded) {
                  context.report({
                     node: declarator,
                     messageId: 'notGuarded',
                     data: { method },
                  });
               } else if (feature && !namesFeature(declarator.init)) {
                  context.report({
                     node: declarator,
                     messageId: 'featureMissing',
                     data: { method, feature },
                  });
               }
            }
         },
      };
   },
};
