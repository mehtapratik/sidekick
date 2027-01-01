---
publish: true
id: build.phase-3.lesson-14.agent-briefs
title: "Synergy Lesson 14: The Briefs and Messages for the Agents"
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - ai-harness
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief]]"
---

# Synergy Lesson 14 — The Briefs and Messages for the Agents

This page has each text that an agent got in [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough|lesson 14]]: three briefs, and the messages around them. The walkthrough says when to use each one.

Two roles did the work:

- **The review session** (Opus 5.6, effort max) discussed each row with Pratik, wrote the briefs, and checked and merged the pull requests.
- **The worker** (Opus 5.5, effort high) got a brief and wrote the code. It was a separate session, so that the discussion did not stop while the code was written.

## Before you use a brief

The texts are the originals. Four things are different for you:

1. `<briefs>` is the folder where you save these texts. `same-code.cjs` is on this page too. The bundles, the patches, the prototype and `plan.json` are not published, because the merged commits replace them.
2. Where a brief says "fetch the prototype", give your agent the merged commit: the walkthrough names it for each step. In place of `plan.md`, use the table in [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|Where the code moved]].
3. Where a brief names Pratik as the person who merges, that is you.
4. An agent does not write the same code two times. A brief gives you the same design and the same checks, and not the same characters. For the same code, compare with the commit, or write parts 1 to 6.

---

# A. One folder for each noun, one file for each operation

Used in [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough#Step 5 — Vertical slices (rows 12, 13 and 15)|step 5]]. Result: [sidekick#117](https://github.com/mehtapratik/sidekick/pull/117).

## A1. The message that starts the worker

```md
Please start a new thread on Opus 5.5 with effort High. Pratik asked for exactly that model and
effort (first attached message): a worker does the restructure of Synergy, and this thread stays
free to discuss the remaining rows with Pratik. A subagent inside this thread would block it, so it
must be a thread of its own.

Title: "Move Synergy to one file per operation".

Its task: carry out the brief at <briefs>/row-12-vertical-slices/brief.md. The brief is complete. It
has the rule in Pratik's words, the target file of every declaration, the lint and docs changes, the
checks and the PR text. The starting branch is in a bundle beside it, so the worker needs only a
clone of mehtapratik/sidekick (main at 9635f7e or later) and the project files. Repo: sidekick only.

Please tell the worker three things:
1. No function changes what it does. A script in the folder proves it.
2. It opens one draft PR and does not merge it.
3. When CI is green, it sends the PR link to the review session, before it asks Pratik for a review.
   I check the result first. It can ask me questions about the brief in the same way.

Pratik approved the whole work, including the PR (second attached message). The other two are the
rule and the sketch.

After Pratik merges it, Pratik makes a PR of their own on the same code, and I review that one here.
So please start no other work in packages/platform/synergy until both are merged.
```

## A2. The brief

````md
# Brief: one folder for each noun, one file for each operation (rows 12, 13 and 15)

You move all server code of `packages/platform/synergy/src/` into vertical slices, change the lint
rules and the docs to match, and open one draft PR. **No function changes what it does.** Pratik
decided this on 2026-12-30 and wants the whole work done for them. Pratik merges the PR, and then
makes a PR of their own on top of it.

The thread "Decide each Synergy review recommendation" wrote this brief, answers your questions and
reviews your PR before Pratik sees it.

## 1. The rule, in Pratik's words

> Every code that we write will begin with same folder, and same file that we are writing in, unless
> second or third file starts using it, at which point we promote it into a commons folder or move
> it out of a noun folder if it's more global and used across multiple nouns. […] There is no
> separation of concern horizontally. In other words, everything that is needed for creating
> relationship including contract, its repository, its API shape, its transforming to row to API
> shape methods, all those will go into same file.

> I either want to have a horizontal slices or vertical slices, but not both.

| Who uses the code                        | Where it lives           |
| ---------------------------------------- | ------------------------ |
| one operation                            | `<noun>/<operation>.ts`  |
| two or more operations of one noun       | `<noun>/commons/`        |
| two or more nouns                        | `src/commons/`           |
| two or more packages                     | `@sidekick/core`         |

An **operation** is an endpoint, or a function that a feature calls (`registerEntity`,
`saveEntityContent`, `saveEntityRefs`, `deleteEntity`). Synergy has 18.

## 2. The layout

```text
packages/platform/synergy/src/
   server.ts  contracts.ts  react.ts        what other packages import
   commons/                                 what two or more nouns use
      contracts/errors.ts
      db-schema/                            outbox.ts, columns.ts, policies.ts
      actor.ts  entities.ts  errors.ts  linkable-type.ts  outbox.ts  paging.ts
      relationship-row.ts  relationship-staleness.ts  relationships.ts  tags.ts
   db/
      migrations/
      schema.ts                             re-exports every table, for drizzle-kit only
   entity/
      register-entity.ts  save-entity-content.ts  read-entity.ts  change-entity-status.ts  delete-entity.ts
      commons/                              contracts/, entity-response.ts, roll-up.ts
      db-schema/entity-index.ts
   relationship/
      create-relationship/                  create-relationship.ts, create-relationship-list.ts, idempotency.ts
      save-entity-refs/                     save-entity-refs.ts, entity-mention-plan.ts, entity-anchor-plan.ts, save-conflict-plan.ts, remove-relationships.ts
      read-relationship.ts  update-relationship.ts  delete-relationship.ts
      move-relationship-snapshot.ts  list-relationships.ts  list-relationship-types.ts
      commons/                              contracts/, and what several relationship operations use
      db-schema/                            relationships.ts, relationship-types.ts, idempotency-keys.ts
   tag/
      apply-tag.ts  remove-tag.ts  rename-tag.ts  list-tags.ts
      commons/                              contracts/tag.ts, tags.ts
      db-schema/                            tags.ts, tag-applications.ts
   version-history/
      list-versions.ts
      commons/contracts/version.ts
      db-schema/version-log.ts
```

`plan.md` (and `plan.json`) in this folder names the target file of each of the 383 declarations.
Follow it. If a target turns out to be wrong, follow the table in section 1, and name the difference
and its reason in the PR body.

Rules that come with the layout:

1. **Only `server.ts` imports an operation.** No operation imports another one, and no `commons/`
   file imports an operation.
2. **A noun does not import the code of another noun.** That code is in `src/commons/`.
   `src/commons/` never imports the code of a noun.
3. **Tables and contracts are shapes, not behaviour.** They stay with their noun in `db-schema/` and
   `commons/contracts/`, and another noun (and `src/commons/`) may import them.
4. **The browser is a user.** A schema that `contracts.ts` exports lives in a `commons/contracts/`
   folder. I tested the other way: the login page imported a schema from an operation file, and
   `next build` failed with 16 errors, because the import pulls `server-only`, session and database
   code into the browser. A schema that only the server reads stays in the file of its operation
   (the list and member creates, and the snapshot move).
5. **An operation that is too long for one file (about 500 lines) becomes a folder with the same
   name.** Its main file keeps the name. Today: `create-relationship/` and `save-entity-refs/`.
6. **A file is named for its job.** No `types.ts`, `utils.ts`, `facade.ts` or `index.ts`.

## 3. How to write the files

- Order inside an operation file: its contract if it has one, then the handler or the exported
  function, then what it calls, in the order of the calls. A schema must stand above the schema that
  uses it.
- Keep each function, type, name and JSDoc comment as it is. Change a comment only when it names a
  path or a folder that is gone.
- Remove `export` from a name that only its own file uses. A name that a unit test imports keeps
  `export`.
- Four pairs become one file: `shared/api/actor.ts` with `shared/repository/actor.ts`;
  `error-response.ts` with `errors.ts`; `entity-availability.ts` with `entities.ts` (this removes an
  import cycle); `relationship-positions.ts` with `relationship-list-neighbours.ts`.
- `contracts.ts` has a comment about the list and member contracts. Say where they are now, and that
  they move to `commons/contracts/` with the first screen that makes a list.
- A unit test moves with the function that it tests, to `<file>.test.ts` beside it. So
  `relationship-replay.test.ts`, `relationship-positions.test.ts`, `relationship-staleness.test.ts`,
  `relationship-update-plan.test.ts` and `contracts/relationship.test.ts` split. Do not change, add
  or drop a test, except for the lint rules in section 4.
- Integration tests stay in `tests/integration/`. Only their imports change.

## 4. Lint

1. **New rule `sidekick/no-cross-slice-imports`** in `packages/eslint-plugin-sidekick/src/rules/`,
   with a unit test. Copy the shape of `no-barrel-imports.ts` and its test. It checks relative
   imports (and `export … from`) in `packages/{features,platform}/**/src/**/*.ts`, tests excluded.
   It works on the path below `src/`, needs no file access, and has one message for each case. Each
   message says what to do and names D332.
   - Something in a noun folder or in `src/commons/` imports a top-level file of `src/` (an entry
     point).
   - Anything except `server.ts` imports an operation from outside that operation.
   - A noun, or `src/commons/`, imports `commons/` of another noun, except `commons/contracts/`.
   - A file in a `contracts/` folder, or `contracts.ts`, imports something that is not in a
     `contracts/` folder.
   - A file in `db-schema/` imports something that is not in `db-schema/` or `contracts/`.
   A folder of `src/` is a noun unless its name is `commons` or `db`. A package with no noun folder
   (notes, tasks) must pass with no exception.
2. **Remove the `import-x/no-restricted-paths` block** that the starting branch added. The new rule
   replaces it. Keep `no-barrel-imports`.
3. **`sidekick/require-user-lock`** now runs on all of `packages/platform/synergy/src/**/*.ts`,
   tests excluded. It then sees `createHash(…).update(…)`, which is not a database write
   (`entity-response.ts` and `idempotency.ts`). Let the rule skip a call on `createHash(…)`, and
   nothing else, so that it still reports every write it does not know. Add a test for it. Correct
   the comment that says where the rule runs.

## 5. Docs

The starting branch already changed 20 docs pages for the older layout (noun folders with `api/`,
`repository/`, `db/` and `contracts/` inside). Nothing of that older layout may stay. Start with
`git diff origin/main -- content` and correct each page, then search `content/docs` for the old
paths. Rules for the docs: `updated` and `version` in the frontmatter move once per PR compared with
`main`, and `node scripts/check-content.mjs` must pass.

- `08-ai-coding-harness/architecture-invariants.md`: replace the section of D332 with the text
  below, and correct the examples in D275, D331 and "File names inside a package". The file name
  rules stay (plural for many rows, singular for one concept, the table's name for a table, the
  action for an operation).
- `06-decisions/log.md`: the row of D332.
- `04-phases/03-synergy/00-plan.md`: the table "Where the lesson files are now" maps the paths of
  the lessons (the layout of `main`) to the new ones. The lesson pages 3 to 12 keep their old paths
  and have one post note each, which links to that table. Correct those notes if they describe the
  older layout.
- `03-system-design/functional-design/04-synergy/00-overview.md` and `content-sequence.md`,
  `non-functional/security/row-level-security.md`, `08-ai-coding-harness/agent-guide.md`,
  `feature-package-work.md` and `backlogged-unplanned.md` (B25 and B41: B41 is done by the new rule;
  check whether B25 is settled too).
- `02-prd/03-features/01-synergy/` and the plans of later phases describe intent. Change them only
  where they name a path that is gone.

Text for D332. Keep the datum line as one line:

```md
## Where code lives in a package

**D332** `rule` #architecture #monorepo #lint: Code lives in the smallest folder that holds all its users. It starts in the file of the operation that needs it, and it moves only when a second user needs it: to `commons/` of its noun, then to `src/commons/`, then to `@sidekick/core` (Pratik, 2026-12-30). A package has one folder for each noun and one file for each operation, and no layer folders such as `api/` or `repository/`. Lint (`sidekick/no-cross-slice-imports`) checks it in every feature and platform package.
```

Below it: the tree of section 2 in a shorter form, the table of section 1, and these points, each
with a Synergy example:

- What an operation is, and the reading order of its file.
- Only `server.ts` imports an operation.
- A noun does not import the code of another noun, so the folder shows who uses the code: a change
  in `tag/commons/` can affect only tags.
- Tables and contracts are shapes and stay with their noun.
- The browser is a user, with the reason from rule 4.
- An operation of more than about 500 lines becomes a folder.
- A file is named for its job.
- Before you write a helper, search the package. If another operation has it, move it up. Do not
  copy it.
- Synergy is the model. The two sandbox packages have one noun each and keep one `server.ts`.

Write the docs in the style of the page: short sentences, plain words, no em-dashes. Use they/them
for Pratik.

## 6. Start

```bash
cd <your clone of mehtapratik/sidekick>
git fetch origin main
git fetch <briefs>/row-12-noun-folders.bundle refactor/synergy/noun-folders:refactor/synergy/noun-folders
git checkout -b refactor/synergy/vertical-slices origin/main
git merge --squash refactor/synergy/noun-folders     # main must be at 9635f7e or later
git commit                                           # "refactor(synergy): group the code by noun"
```

Then make one commit for each step, and keep the types and the unit tests green after each: `tag`,
`version-history` and `entity`, `relationship`, `src/commons/` with `db/schema.ts`, lint, docs. If
your session names another branch for you, use that one.

`drizzle.config.ts` must read `./src/db/schema.ts`. No table changes, so `db:generate` must report
no changes (a dummy `DATABASE_DIRECT_URL` is enough).

## 7. Checks

Run these after the last commit. Run checks that do not depend on each other at the same time.

| Check | Command | Expected |
| --- | --- | --- |
| No code changed | `node scripts/same-code.cjs <repo root> packages/platform/synergy refactor/synergy/noun-folders --plan plan.json` (the script is in this folder) | 383 declarations, 0 changed, 0 gone, 0 new, all in the planned file; 151 unit tests with the same code |
| Types | `npx tsc --noEmit` in synergy, notes, tasks, features-registry, eslint-plugin-sidekick, `apps/app` | no errors |
| Lint | `npx eslint .` in the same packages (build the plugin first: `pnpm -C packages/eslint-plugin-sidekick build`) | no errors |
| Format | `npx prettier --check` on the changed files | clean |
| Unit tests | `pnpm test --reporter=dot` in synergy, features-registry, eslint-plugin-sidekick | synergy: 228 pass |
| Integration tests | see below, for synergy, notes, tasks, core | synergy 261 pass and 1 skipped, notes 81, tasks 14 |
| Builds | `next build` in `apps/app` with dummy values from `.env.example`, and the build of `apps/www` | both pass |
| Docs | `node scripts/check-content.mjs` | no errors |

If the root `pnpm typecheck` fails with "Exec format error" for `@sidekick/ui`, that is the
container and not a type error.

The integration tests need PostgreSQL 17. If the container has no PostgreSQL 17 tools: unpack `npm
pack @embedded-postgres/linux-x64@17.12.0-beta.19` to `/tmp/pg17/pkg`, copy the two scripts from
this folder to `/tmp`, set `ROOT` to your clone, and run `ROOT=<clone> PORT=54331 /tmp/run-it.sh
/tmp/it-all.sh packages/platform/synergy`. Use a different `PORT` for each parallel run.

## 8. The PR

- Title: `refactor(synergy): give every operation its own file`. Base: `main`. Draft.
- Body: the rule in two sentences, the table of section 1, the tree, "read `src/tag/` first, because
  it shows the whole pattern with four small operations", each difference from `plan.md`, and the
  results of section 7. Say that the `same-code` check is the evidence that no function changed,
  because the diff of a split file does not show it.
- Do not merge, and do not ask Pratik to review yet. When CI is green, send the link to the thread
  named at the top. I read the result, and Pratik gets it after that.

## 9. Not in this PR

- No renamed function or type, no new abstraction, no change to an endpoint, a table or a migration.
- `packages/features/_sandbox/` and `@sidekick/core` stay as they are.
- ETag and `Idempotency-Key` stay as built.
- The other rows of the review (thrown failures, a context object, the quick wins) come later as
  their own PRs.
````

## A3. The proof script: `same-code.cjs`

A move of 383 declarations is too large to read line by line. This script reads each top-level declaration before and after, without comments and imports, and compares them. Save it outside the repo, and run it from the repo root:

```bash
node <briefs>/same-code.cjs . packages/platform/synergy 9635f7e 8a8e968
```

Expected: 378 declarations are the same, 3 have only a different comment, and 2 have a code change (`requireLiveEnds` and `createTombstone`). Those two got a return type, because other files import them now. Nothing is gone and nothing is new.

```js
// Proves that a move changed no code: compares every top-level declaration of a package's src/ before and after.
// Usage: node same-code.cjs <repo root> <package path> <git ref before> [<git ref after>] [--plan plan.json]
// With no second ref it reads the working tree. With --plan it also lists each declaration that is not in its planned file.
// Comments, whitespace, imports, exports-only files and the word `export` do not count.
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const args = process.argv.slice(2);
const planAt = args.indexOf('--plan');
const planned = planAt < 0 ? null : JSON.parse(fs.readFileSync(args.splice(planAt, 2)[1], 'utf8'));
const [root, pkg, before, after] = args;
const ts = require(path.join(root, 'node_modules/typescript'));
const git = (...a) => execFileSync('git', ['-C', root, ...a], { encoding: 'utf8', maxBuffer: 1 << 28 });
const printer = ts.createPrinter({ removeComments: true });
function filesAt(ref) {
  const want = (f) => f.startsWith(pkg + '/src/') && f.endsWith('.ts') && !f.includes('/migrations/');
  if (ref) return git('ls-tree', '-r', '--name-only', ref, '--', pkg + '/src').split('\n').filter(want).map((f) => [f, git('show', `${ref}:${f}`)]);
  return git('ls-files', '-co', '--exclude-standard', '--', pkg + '/src').split('\n').filter(want).filter((f) => fs.existsSync(path.join(root, f))).map((f) => [f, fs.readFileSync(path.join(root, f), 'utf8')]);
}
function read(ref) {
  const code = new Map(), tests = [];
  for (const [file, text] of filesAt(ref)) {
    const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
    const isTest = file.endsWith('.test.ts');
    for (const st of sf.statements) {
      if (ts.isImportDeclaration(st) || ts.isExportDeclaration(st)) continue;
      const body = printer.printNode(ts.EmitHint.Unspecified, st, sf).replace(/^export /, '').replace(/\s+/g, ' ').trim();
      if (isTest) {
        (function each(n) {
          if (ts.isCallExpression(n) && ['it', 'test'].includes(n.expression.getText(sf).split('.')[0].split('(')[0])) { tests.push(printer.printNode(ts.EmitHint.Unspecified, n, sf).replace(/\s+/g, ' ')); return; }
          ts.forEachChild(n, each);
        })(st);
        continue;
      }
      const name = st.name?.getText(sf) ?? st.declarationList?.declarations.map((d) => d.name.getText(sf)).join(',') ?? '(statement)';
      const doc = (ts.getJSDocCommentsAndTags(st) || []).map((d) => d.getText(sf).replace(/\s*\n\s*\*?\s*/g, ' ')).join(' ');
      const list = code.get(name) ?? code.set(name, []).get(name);
      list.push({ body, doc, file: file.slice(pkg.length + 5) });
    }
  }
  return { code, tests };
}
const a = read(before), b = read(after);
let same = 0, docOnly = [], changed = [], gone = [], added = [];
for (const [name, list] of a.code) {
  const next = [...(b.code.get(name) ?? [])];
  for (const d of list) {
    let i = next.findIndex((n) => n.body === d.body && n.doc === d.doc);
    if (i >= 0) { same++; next.splice(i, 1); continue; }
    i = next.findIndex((n) => n.body === d.body);
    if (i >= 0) { docOnly.push(`${name}  ${d.file} -> ${next[i].file}`); next.splice(i, 1); continue; }
    if (next.length) { changed.push(`${name}  ${d.file} -> ${next[0].file}`); next.splice(0, 1); } else gone.push(`${name}  ${d.file}`);
  }
  for (const n of next) added.push(`${name}  ${n.file}`);
}
for (const [name, list] of b.code) if (!a.code.has(name)) for (const n of list) added.push(`${name}  ${n.file}`);
const show = (t, l) => { console.log(`${t}: ${l.length}`); l.forEach((x) => console.log('   ' + x)); };
console.log(`declarations with the same code and the same comment: ${same}`);
show('only the comment changed', docOnly); show('CODE CHANGED', changed); show('GONE', gone); show('NEW', added);
if (planned) {
  const other = [];
  for (const [key, file] of Object.entries(planned)) {
    const name = key.split('#')[1];
    const now = (b.code.get(name) ?? b.code.get([...b.code.keys()].find((k) => k.split(',').includes(name))) ?? []).map((d) => d.file);
    if (!now.includes(file)) other.push(`${name}  planned ${file}, now ${now.join(' and ') || 'nowhere'}`);
  }
  show('not in the planned file', other);
}
const left = [...b.tests]; const lost = a.tests.filter((t) => { const i = left.indexOf(t); if (i >= 0) { left.splice(i, 1); return false; } return true; });
console.log(`unit tests before ${a.tests.length}, after ${b.tests.length}, with the same code ${a.tests.length - lost.length}`);
show('unit tests gone or changed', lost.map((t) => t.slice(0, 140))); show('unit tests new or changed', left.map((t) => t.slice(0, 140)));
```

## A4. The review of the result

```md
Checked eff3694. The code is right: same-code 383/0, public names equal, 261 + 81 + 14 integration
tests pass. Please correct these points, most of them gaps in my brief, and tell me when CI is
green.

Lint (no-cross-slice-imports):
1. eslint.config.js: `*.{ts,tsx}`. A .tsx file in a noun folder is not checked today.
2. Any entry point (top-level file of src/) may import an operation, not only server.ts: react.ts
   exports components in 3b. contracts.ts keeps its stricter rule. Change message, tests, comments
   and docs.
3. Refuse an import of `db/` (`../db/schema`) from a noun or src/commons/: it is for drizzle-kit
   only.

Code, no change in behaviour:
4. Constants and schemas stand at the top, after the imports, as on main; then the handler, then
   what it calls. Files: list-tags, list-versions, list-relationships (with listQuerySchema),
   create-relationship (DEFAULT_RELATIONSHIP_TYPE), idempotency. Say it in D332's bullet on order.
5. `import { z } from 'zod'` in relationship-marks.ts, contracts/relationship.ts and
   create-relationship.ts.
6. Comments still say "the repository": server.ts, policies.ts, entity-index.ts, relationships.ts
   (table) and 4 integration tests. No such layer exists now.

D332, the log and the PR body:
7. The tree shows contracts/ beside commons/. It is commons/contracts/.
8. "two or more packages: @sidekick/core" is wrong for code that knows entities. Write:
   `@sidekick/synergy` if it knows entities, else `@sidekick/core`.
9. Remove the count "18: 14 endpoints"; the next endpoint makes it false.

Then same-code must still show 383 and 0 code changed. Pratik asked me to merge after this check, so
ask for no review and do not merge.
```

---

# B. One way to write an endpoint, and one context

Used in steps [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough#Step 6 — One endpoint definition (rows 14 and 16)|6]] and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough#Step 7 — One context (row 14)|7]]. Results: [sidekick#118](https://github.com/mehtapratik/sidekick/pull/118) and [sidekick#120](https://github.com/mehtapratik/sidekick/pull/120).

## B1. The message that starts the worker

```md
Please start a new thread on Opus 5.5 with effort High. Pratik asked for exactly that model and
effort (first attached message). Goal: one wrapper for every API endpoint (rows 14 and 16 of the
Synergy review). Suggested title: "Write every endpoint in one way".

Its task: read the brief at <briefs>/row-14-16-one-wrapper/brief.md and do all of it. The brief
holds the agreed design, the two PRs, the prototype, the tests, the docs and the checks. It works in
mehtapratik/sidekick from main at 8a8e968 or later.

Three points for the thread:
1. It makes two PRs, one after the other: first the endpoints, then the context below them. It
   pushes the second one after the first is merged.
2. It does not merge and does not ask Pratik for a review. When CI is green, it sends each PR link
   to the review session. I review it, and then Pratik gets it. Its questions about the brief come
   here too.
3. No subagents.

For you: PR 117 (one file per operation) is merged, as Pratik asked (8a8e968), so that restructure
thread has no work left. Please start no other work in packages/platform/synergy or
packages/foundation/core/src/api until these two PRs and Pratik's own PR are merged.
```

## B2. The brief

````md
# Brief: one way to write an endpoint, and one context (rows 14 and 16; they settle 3, 4, 7 and the lock of 5)

You change how every endpoint of the app is written, in two PRs. **The API does not change:** the
same URLs, statuses, codes, bodies, headers and log events, and the same order of checks. Pratik
agreed to the design on 2026-12-30 and wants the whole work done for them.

The thread "Decide each Synergy review recommendation" wrote this brief, answers your questions and
reviews each PR before Pratik sees it.

## 1. Why

Pratik, on the first proposal (helper functions that each handler calls):

> Your approach relies on the fact that developer remembers to use helper methods you created. […]
> Moreover, the order in which these methods will be used will also lead to inconsistent
> implementation. […] We standardize everything inside these methods.

So an endpoint is **data plus one function**. One wrapper reads the data and does all other steps.
Pratik agreed to this shape, and to these answers to their questions:

- **There is one wrapper, not one for each type** (create, read, save, delete, list). The type
  decides almost nothing: of 20 endpoints, 4 answer 201, 2 have an ETag, 3 replay, 1 has an
  `Idempotency-Key`.
- **The whole app has two functions.** `defineEntityEndpoint` (`@sidekick/synergy/server`) is for an
  endpoint that works with entities, in any feature. `defineEndpoint` (`@sidekick/core/api`) is for
  the others. A new feature adds none.
- **There is no option for the lock and none for a confirmation.** The lock follows the HTTP method,
  because a developer can forget an option. A confirmation needs the database, so it stays in the
  operation.
- **The wrapper runs a check only when the check needs no knowledge of the operation:**

| Check | What decides | Where it runs |
| --- | --- | --- |
| user lock | the method: each one except `GET` and `HEAD` | guard |
| route segments, query, body | the schemas in the definition | wrapper |
| status 201 | `status` in the definition | wrapper |
| ETag | `etag: true` in the definition; 304 only for `GET` and `HEAD` | wrapper |
| create or replay (D272) | `handle` calls `createOrReplay` | operation |
| `Idempotency-Key` | `handle` reads the header; one endpoint uses it, so it stays in that file | operation |

## 2. The two PRs

| PR | Title | What changes |
| --- | --- | --- |
| A | `refactor(api): make every endpoint from one definition` | `core/api`, the 20 endpoints, the 17 route files, the registry, and how the tests call an endpoint |
| B | `refactor(synergy): pass one context to every function` | the functions below the endpoints: `tx`, `actor`, `linkableTypes` and `enabledFeatures` become `context` |

Each PR has one idea, so each can be reviewed alone. In PR A a `handle` still calls the functions
below with their loose parameters, such as `requireLiveEntity(context.tx, id, context.linkableTypes,
context.enabledFeatures)`. PR B changes that to `requireLiveEntity(context, id)`.

Start PR A from `main` at 8a8e968 or later. That commit is PR #117 (the vertical slices, D332): read
that rule first, because your new files follow it. Prepare PR B in your clone while PR A is in
review, and push it after PR A is merged, from a fresh `main`. Pratik can make a PR of their own in
the same files. That PR goes first: merge `main` into your branch and solve the conflicts yourself.

## 3. The prototype

I built the design in a scratch copy, and all tests of synergy, notes and tasks passed on it. Fetch
it and read each file with `git show`:

```bash
git fetch <briefs>/row-14-16-one-wrapper/prototype.bundle scratch/define-endpoint:prototype
git log --oneline -5 prototype
#   6ac7b2c one endpoint builder for all 20 handlers           (PR A)
#   5ae03a4 one context object, expected failures are thrown   (the failures: PR A, the context: PR B)
git show prototype:packages/foundation/core/src/api/endpoint.ts
```

Three things to know about it:

1. **It has an older folder layout.** Find a function on `main` by its name, not by its path.
2. **It is older than PR #115 and #116.** Take only the shape from it. Where a body differs for
   another reason, `main` is right. `relationshipWithMembersSchema` and `RelationshipListRows` do
   not exist any more.
3. **It is not finished.** Section 4 is the truth where the two differ.

## 4. PR A

### 4.1 Core

`packages/foundation/core/src/api/endpoint.ts`, close to the prototype:

```ts
/** One endpoint as data: what it takes, what it answers, and the work */
export interface EndpointDefinition<Context, Params, Query, Body> {
   /** The route's dynamic segments. Segments that do not match answer 404 (D282). */
   params?: z.ZodType<Params>;
   /** The query string. A query that does not match answers 400. */
   query?: z.ZodType<Query>;
   /** The JSON body. A body that does not match, or is not JSON, answers 400. */
   body?: z.ZodType<Body>;
   /** The status of a success; 200 when left out */
   status?: HttpSuccessStatus;
   /** Answers with an ETag of the exact JSON, and a GET that already has it with 304 (D271) */
   etag?: boolean;
   /** The work. It returns what the client gets as JSON, or nothing for an empty body. */
   handle: (input: EndpointInput<Context, Params, Query, Body>) => Promise<unknown>;
}
```

`handle` gets `{ context, params, query, body, headers }`, never the request. A part without a
schema has the type `undefined`, so an endpoint that reads `params.id` without a `params` schema
does not compile. `Endpoint<Context>` holds its function under a symbol that is not exported, so
`withApiGuard` takes only what `defineEndpoint` makes, and a plain function is a type error. No new
lint rule is necessary.

Differences from the prototype:

1. **Types for statuses** in `core/http/status.ts`: `HttpSuccessStatus` (200, 201) for `status`, and
   `HttpErrorStatus` (400 and above) for `ApiError` and `SYNERGY_ERROR_STATUS`. So nobody can write
   an endpoint that succeeds with 404, or an error with 200.
2. **`status` counts also with `etag: true`.** The prototype ignores it.
3. **304 answers `GET` and `HEAD`**, as today. The prototype has only `GET`.
4. **A `handle` that returns a `Response` throws** a plain `Error` that says what to do (500,
   logged). Without this check, a developer who writes `return Response.json(note)` from habit sends
   `{}` with 200.
5. **The guard reads the body before it opens the transaction**, beside the route's `params`, and
   for the reason that the guard already gives for them: no pooled connection and no user lock may
   wait for a slow client. It reads text only, and not for `GET` and `HEAD`. The endpoint parses it
   at its normal place, so a caller without the feature still gets 403 and not 400 (D324).
6. **Names.** A constant that holds an endpoint ends in `Endpoint`: `applyTagEndpoint`. `applyTag`
   is already the name of the function that writes.

The other parts of core are right in the prototype:

- `api-error.ts` replaces `error-response.ts`: `ApiError` (code, status, details, `toBody()`).
  `createErrorResponse` goes away.
- `guard.ts`: catches an `ApiError` outside `withRLS`, so the transaction is rolled back, and
  answers with its status and body. `ErrorResponseRollback`, `ApiHandler`, `ApiHandlerArgs`,
  `NoRouteParams` and the `lockUser` option go away. The lock follows the method.
- `validation.ts`: the three parse functions return the data or throw. `idParamsSchema` is here.
- `create-or-replay.ts`: returns the row, or throws 409 `id_in_use`.
- `API_ERROR_CODE` in `http/status.ts`: `validation_failed`, `not_found`, `id_in_use`.
- `index.ts` exports only what another package uses. The parse functions stay internal.

### 4.2 Synergy, the registry and the features

- `src/commons/context.ts`: `SynergyContext` (`tx`, `userId`, `actor`, `linkableTypes`,
  `enabledFeatures`) and its part `EntityAccess` (`linkableTypes`, `enabledFeatures`).
- `src/commons/entity-endpoint.ts`: `defineEntityEndpoint` and `createSynergyContextWrapper` (the
  prototype's `synergy-handler.ts`). The prototype calls the first one `defineSynergyEndpoint`.
  Pratik read that as "endpoints of Synergy only", so the new name is a decision.
- `SynergyError` extends `ApiError` and takes its status from `SYNERGY_ERROR_STATUS`.
  `createSynergyErrorResponse` and every `try`/`catch` around a handler go away.
- `buildLinkableTypes` (`commons/linkable-type.ts`) makes the map and refuses a duplicate. The
  registry calls `createSynergyContextWrapper(…)` once and exports `withSynergyContext`. No route
  file imports `LINKABLE_TYPES` any more (row 7).
- The context reads the enabled features at once. That is one more query for the four endpoints that
  do not need them (delete a relationship, rename a tag, list tags, list relationship types). It is
  a fraction of a millisecond, and it keeps `enabledFeatures` a plain list.
- `commons/paging.ts`: `pageQuerySchema`, and `decodeCursor` that returns `undefined` for no cursor
  and throws `invalid_cursor` for a bad one.

A route file has one line for each method:

```ts
export const PATCH = withApiGuard(withSynergyContext(renameTagEndpoint));
export const PUT = withApiGuard(withSynergyContext(saveNoteEndpoint), { feature: 'sandbox-notes' });
```

The 20 endpoints. **`handle` declares its answer** with the contract type, so a reader sees at the
top what the endpoint takes and what it answers, and a forgotten `return` does not compile:

| Endpoint | `params` | `query` | `body` | `status` | `etag` | `handle` answers |
| --- | --- | --- | --- | --- | --- | --- |
| `readEntityEndpoint` | id | | | | yes | `EntityRead` |
| `changeEntityStatusEndpoint` | id | | `setEntityStatusRequestSchema` | | yes | `EntityRead` |
| `listEntityVersionsEndpoint` | id | page | | | | `VersionsPage` |
| `listRelationshipTypesEndpoint` | | | | | | `RelationshipType[]` |
| `createRelationshipEndpoint` | | | `createRelationshipRequestSchema` | 201 | | `unknown` (a replay sends the stored JSON as it was) |
| `readRelationshipEndpoint` | id | | | | | `Relationship` |
| `updateRelationshipEndpoint` | id | | `updateRelationshipRequestSchema` | | | `Relationship` |
| `deleteRelationshipEndpoint` | id | | | | | `void` |
| `listRelationshipsEndpoint` | id | its own | | | | `RelationshipsPage` |
| `moveRelationshipSnapshotEndpoint` | id | | its own | | | `Relationship` |
| `applyTagEndpoint` | id | | `tagNameRequestSchema` | 201 | | `Tag` |
| `removeTagEndpoint` | id, tagId | | | | | `void` |
| `renameTagEndpoint` | id | | `tagNameRequestSchema` | | | `Tag` |
| `listTagsEndpoint` | | page | | | | `TagsPage` |
| `createNoteEndpoint`, `createTaskEndpoint` | | | their own | 201 | | `Note`, `Task` |
| `saveNoteEndpoint`, `saveTaskEndpoint` | id | | their own | | | `Note`, `Task` |
| `deleteNoteEndpoint`, `deleteTaskEndpoint` | id | | | | | `void` |

The health route uses `defineEndpoint`. The order inside an operation file stays: constants and
schemas, the endpoint, then what it calls (D332). A schema must stand above the endpoint, because
the definition is read when the file loads.

### 4.3 Tests

- `core`: a unit test for `defineEndpoint`: a bad id answers 404 also when the body is bad; a bad
  query, a bad body and a body that is not JSON answer 400; `handle` gets the parsed values,
  defaults included; `status`; an empty answer; ETag, 304 for `GET` and `HEAD`, none for `PATCH`; a
  list of ETags, a weak one and `*`; a returned `Response` throws.
- `core`, types: `// @ts-expect-error` for a plain function given to `withApiGuard`, for `params.id`
  without a `params` schema, for `status: 404`, and in synergy for an entity endpoint without
  `withSynergyContext`.
- `core`, guard (17 unit tests, 5 integration tests): the same cases with `defineEndpoint`. Add: an
  `ApiError` rolls back what the endpoint wrote; each write method takes the lock, and `GET` and
  `HEAD` do not; the body is read before the transaction opens.
- `packages/platform/synergy/tests/helpers.ts`: the test copy of the linkable types, once (row 3),
  and `withSynergyContext` made from it. The notes and tasks tests get the same helper for their own
  types.
- **Do not change an assertion** of an integration test. They are the evidence that the API did not
  change. If one must change, name it and the reason in the PR body.

### 4.4 Docs

Find every page with `git grep -n -E
"ApiHandler|lockUser|createErrorResponse|createSynergyErrorResponse|ErrorResponseRollback|readEnabledFeatures|parseRequestBody|LINKABLE_TYPES"
-- content`. Lesson pages and Phase 2 pages are history: they keep their code. The lesson that built
the guard (Phase 2, lesson 4) and Synergy lesson 4 get one post note each, in the style of the notes
that #117 added.

- `03-system-design/non-functional/security/with-api-guard.md` is the spec. Write its signature,
  order of checks, errors and usage again. The usage section teaches a new developer: one complete
  entity endpoint (`tag/rename-tag.ts` with its route file and one test), one endpoint without
  entities, and the table of section 1.
- `08-ai-coding-harness/architecture-invariants.md`: D333 and D334 below, and the example in D273
  that names `createErrorResponse`.
- D268 (text below), D282 (the `params` schema checks the id, not the handler), and each passage
  that says "every write route sets `lockUser`".
- `agent-guide.md`: one line each for D333 and D334 in the list where D332 is. `error-handling.md`,
  `runtime-validations.md`, `row-level-security.md`, `database-and-security.md`,
  `idempotent-api.md`, the Synergy overview, and task 10.10 of the Watchtower plan.
- `04-phases/03-synergy/00-plan.md`, the section "Where the lesson files are now": one sentence that
  a handler is an endpoint now, with one example of old and new name.
- `06-decisions/log.md`: a row for D333 and D334, and one for the change of D268. Backlog B15: the
  `HttpErrorStatus` part is done, the rest stays open.

Datums. Check that the ids are free (`node apps/www/scripts/check-datums.mjs --next`), and keep each
one on one line:

```md
**D333** `rule` #api #architecture: Every endpoint is a definition, not a function: `defineEndpoint` from `@sidekick/core/api` makes it, or `defineEntityEndpoint` from `@sidekick/synergy/server` when it works with entities, in any package (Pratik, 2026-12-30). The definition names the schemas of the route's segments, the query and the body, the status of a success, and whether the answer has an ETag. `handle` does the work: it gets the parsed input and the context, never the request, and returns the JSON of the answer, or nothing. So no endpoint can parse its input in its own way or in another order, and `withApiGuard` takes nothing else. The wrapper runs a check only when the check needs no knowledge of the operation: a replay ([[D272]]) and a confirmation stay in `handle`.

**D334** `rule` #api #typescript: An expected failure is thrown, from any depth, as an `ApiError`: a code, its status, and facts that a client can act on (Pratik, 2026-12-30). `SynergyError` is Synergy's `ApiError`, and its code gives the status. The guard rolls the transaction back ([[D268]]) and answers with it. Anything else that is thrown is a bug: the guard logs it and answers 500. So an endpoint has no `try`/`catch` for a failure, and no function returns a result with an `ok` field.

**D268** `decision` #api #database: A request that fails changes nothing: whatever an endpoint throws rolls its transaction back, an `ApiError` too, and only a success commits.
```

## 5. PR B

- **The rule, D335:**

```md
**D335** `rule` #typescript #architecture: A function that writes, or whose answer depends on the caller, takes the context as its first argument; a function that only reads rows takes `tx` (Pratik, 2026-12-30). `SynergyContext` holds the transaction, the user, the actor, the linkable types and the caller's enabled features. A pure decision takes only the part it reads (`EntityAccess`). The context is an argument and not an `AsyncLocalStorage`, so a signature shows what a function needs, and a test or a job passes its own.
```

- `core/db/rls.ts`: `TxContext` (`{ tx }`). `withUserLock` wraps work whose first argument is a
  `TxContext`. `withRLS` keeps its signature. See the prototype.
- Remove `actor`, `linkableTypes` and `enabledFeatures` from every payload type of Synergy. A
  payload type with one field left becomes a plain argument.
- `registerEntity`, `saveEntityContent`, `saveEntityRefs` and `deleteEntity` take `context` first.
  These four are what a feature calls, so their JSDoc must teach a new developer.
- The message and the comment of `sidekick/require-user-lock` show the new form.
- `tests/helpers.ts`: `createTestContext` and `withTestContext`, as in the prototype. Again no
  changed assertion.
- Docs: D335 in `architecture-invariants.md`, the agent guide and the log; the Synergy overview,
  where it shows how a provider calls Synergy; D202 and D265 if their text names `tx`.

## 6. Checks

The commands, and how to get PostgreSQL 17 in the container, are in section 7 of
`../row-12-vertical-slices/brief.md`; the scripts are in its `scripts/` folder. Run checks that do
not depend on each other at the same time. For each PR: types (tests included), lint, format, unit
and integration tests of core, synergy, notes, tasks and features-registry; `next build` with
`verify-endpoints`, because Next.js checks the types of the route exports only there; the build of
`apps/www`; `check-content.mjs`. On `main` before PR A: synergy 228 unit and 261 integration tests
(1 skipped), notes 81, tasks 14, core 45 integration tests.

## 7. The PRs

- Base `main`, draft, title as in section 2. Do not merge, and do not ask Pratik for a review. When
  CI is green, send me the link and each difference from this brief.
- Body of PR A: what an endpoint is, in one example with its route file; the table of section 1;
  what a reader opens first (`tag/rename-tag.ts`, then `core/src/api/endpoint.ts`, then `guard.ts`);
  the evidence that the API did not change; the lines of handler code before and after.
- Body of PR B: the rule, one function before and after, and the number of parameters that are gone.

## 8. Not in these PRs

- The rest of backlog B15 (one style for the guard's own error codes), `withUserOnlyData`, the
  policy helper, a `code` in `api.request`, and a lint check for `feature`. Other rows of the review
  decide them.
- A stream or a file upload. No endpoint has one today. Say in the JSDoc of `EndpointDefinition`
  that the wrapper takes JSON and answers JSON, and that the first stream needs a decision, because
  a stream must not hold the transaction open.
- ETag and `Idempotency-Key` keep their behaviour. No table, migration, contract or lesson code
  changes.
````

## B3. Messages during the work

Two backlog items that the brief did not name:

```md
Two backlog items for the docs of PR A that my brief does not name. No answer needed.

B20 (validate large request bodies before the transaction): the guard now reads the body before it
opens the transaction, so a slow client holds no connection and no lock. Only the parse of a large
body stays inside. Revise the item to what is left.

B21 (test plumbing repeated per package): a route test no longer rebuilds `lockUser`, only
`feature`. Correct that sentence. The copies of `signInAs` stay open.
```

The review of #118:

```md
Checked ffe1d34. The design and the code are right. My own run: synergy 261 + 1 skipped, notes 81,
tasks 14, core 51 pass, and of 939 integration assertions only the ETag line changed. Please correct
these points in #118:

1. endpoint.ts: give `Context` the default `ApiContext` (type import from ./guard). Today an
   endpoint without entities that reads `context.tx` gets "context is of type unknown" and must name
   all four types. With the default it names none; types and lint pass here. Add that case to
   endpoint.types.test.ts, drop `<ApiContext>` where a test no longer needs it, and rewrite "If you
   name one, name all four" on the guard page.
2. READ_METHODS (guard.ts) and CONDITIONAL_METHODS (endpoint.ts) are the same list. Keep one.
3. Exports without a user: delete RelationshipRouteParams (relationship-response.ts); take
   identifyActor out of synergy/server.ts, because a feature reads context.actor; HttpStatus and
   EndpointArgs lose `export`.
4. Lint rule require-api-guard: its header and messages say withApiGuard(handler, options). Write
   `endpoint`.
5. Comments that still say "the handler": add-list-member, create-solo-relationship,
   create-relationship-list, list-relationships. The header of synergy/server.ts has a broken line
   wrap.
6. Docs: content-sequence.md still names createEntityETag, and graphql-and-relay.md says that the
   guard takes a handler function. On the guard page, `count: 3` is `referencedBy: 3`, and
   NOTES_FEATURE_KEY is FEATURE_KEY. Watchtower 10.10: [[D333]].

Push to the same branch and send me the new head when CI is green. I then read only the difference
and give Pratik the link. Pratik merges.
```

```md
PR #118 is merged: main is d430891, and its tree is the tree of your dc29c55. All six corrections
are right, and I found nothing new.

Next is the second PR, `refactor(synergy): pass one context to every function` (section 5 of your
brief, D335). Start from fresh main, not from your old branch, because #118 is one squashed commit
there. If you prepared the work on the old branch, move only your own new commits.

What I check in it, so that you can check it first:
- No assertion of an integration test changes. Only the calls and the helpers change.
- `actor`, `linkableTypes` and `enabledFeatures` are in no payload type of Synergy any more. A
  payload with one field left is a plain argument.
- A function that only reads rows still takes `tx`. A pure decision takes only `EntityAccess`.
- No export without a user, and no comment that names the old parameters.
- The code on the docs pages is the code of the repository, word for word.

Send me the PR when CI is green. I review it, and I merge it when it is good. Pratik gave me that
permission today; the message is attached, and it also asks you to finish this work after the usage
limit resets. So if the limit stops you, continue from where you were.

After it comes the PR for group 1 (rows 5, 6, 9, 10 and backlog B15), which Pratik agreed to. I send
its brief in a few minutes. You can prepare it on top of your second PR while I review.
```

The review of #120 found nothing to change. Its message is in C2, because it also starts the next pull request.

---

# C. The small changes, one create and one save

Used in steps [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough#Step 8 — The small changes (groups 1 and 2)|8]] and [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/01-walkthrough#Step 9 — One call creates and one call saves (row 23)|9]]. Results: [sidekick#121](https://github.com/mehtapratik/sidekick/pull/121) and [sidekick#122](https://github.com/mehtapratik/sidekick/pull/122).

## C1. The brief

````md
# Brief: the small changes after the wrapper (groups 1 and 2: rows 5, 6, 8, 9, 10, 17, 18, 23, 26 and backlog B15)

Two PRs, after both PRs of `../row-14-16-one-wrapper/brief.md` are merged. Prepare each one on top
of the PR before it while that one is in review, and push it from fresh `main` after the merge. If
Pratik has an open PR on the same code, that PR goes first and you solve the conflicts. Section 6
(checks) and section 7 (how to send a PR) of the wrapper brief are also valid here.

Pratik agreed to group 1 on 2026-12-30 ("Accept all") and to group 2 on 2026-12-31 ("All four, the
agent does them"). The thread "Decide each Synergy review recommendation" wrote this brief, answers
your questions, reviews each PR and merges it. Checked against `main` at d430891.

I built every change except B15 in a scratch copy, and all tests passed. Take the shape from the
patches beside this folder, not the paths: they are older than the vertical slices and the wrapper.

- `../row-05-10-quick-wins.patch`: rows 5, 9, 10
- `../row-08-17-18-23-other-rows.patch`: rows 18, then 17 and 23 (`saveEntity`), then 8, then 23
  (`createEntity`)

| PR | Title | Rows |
| --- | --- | --- |
| C | `fix(core): one error shape, one row policy, consistent reads, strict link marks` | 5, 6, 8, 9, 10, 17, 18, 26, B15 |
| D | `refactor(synergy): one call creates an entity and one call saves it` | 23 |

# PR C, one commit for each part

## 1. The policy helper moves to core (row 10)

`createOwnRowCondition` and `createOwnRowsPolicy` go from
`packages/platform/synergy/src/commons/db-schema/policies.ts` to
`packages/foundation/core/src/db/policies.ts`, with an entry `./db/policies` in the `exports` of
core. It needs its own entry, as `./db/columns` has: drizzle-kit loads the schema files in plain
Node and cannot load `@sidekick/core/db`. They know no entity, and two packages outside Synergy need
them, so D332 sends them to core.

- Notes and tasks use `createOwnRowsPolicy` in place of the policy that each writes by hand today.
  The names of the policies stay the same.
- **Proof:** `db:generate` finds no change in synergy, notes and tasks. Put the output in the PR
  body.
- This does not touch D267: each policy in the database still writes out its own check, and there is
  no central SQL function. Say so in one sentence under D267 in `row-level-security.md`, and correct
  the path of the helper on that page.
- Backlog B14 calls the helper Synergy's. Correct it.

## 2. Two policies of core compare uuids (row 10)

`users_own_profile` and `users_read_own_entitlements` (migrations 0002 and 0007) compare the ids as
text, so Postgres cannot use the index. One custom migration in core with two `ALTER POLICY`
statements; the SQL is in the patch. D172 asks for this in Phase 3: its last sentence becomes
"done", with the number of the migration. `row-level-security.md` says "as core's first policies
do": correct it.

I measured `getEnabledFeatures` with 5,000 users: 11 ms before, 0.1 ms after. Put these numbers in
the PR body and say that the review thread measured them.

Say in the PR body that Pratik runs `pnpm db:migrate` after the merge, and that the old code works
with the new policies too, so the order is free.

## 3. `withUserOnlyData` goes into `withRLS` (row 9)

It has one caller. `row-level-security.md` shows it under "RLS context injection helper": correct
the code and the text there. The pages of lesson 4 are history and stay.

`withRLS` keeps its name. The coding standards get item 16:

```md
16. An acronym in a name counts as one word: `RlsTx`, `ApiCaller`, `parseJsonBody` (Pratik, 2026-12-30). `withRLS` is older than this rule and keeps its name.
```

## 4. A read sees one moment and cannot write (row 18)

`RlsOptions` gets `readOnly`: the transaction opens with `{ isolationLevel: 'repeatable read',
accessMode: 'read only' }`. The guard sets it for `GET` and `HEAD`, where it does not take the lock,
so the options are `{ readOnly: true }` or `{ lockUser: true }`.

- **Why.** At the default level each query of a transaction sees the newest commit. A read that
  takes a note and then its `contentSeq` in two queries can give the client the old text with the
  new number. The next save then passes the check and deletes the text that the client never saw.
  Taxila's `GET /notes/:id` is the first endpoint that can do this.
- A read-only transaction at this level never fails with a serialization error, so no retry is
  necessary. Say so in the JSDoc.
- **Tests** (integration, in the guard test of core; both are in the patch): two queries of one
  `GET` see the same state when another connection commits between them; a write in a `GET` answers
  500 and changes nothing.
- Two tests there write in a `GET` today ("rolls back the endpoint's write …"). They become `POST`
  requests. Their assertions stay.

```md
**D336** `rule` #api #database: A request that only reads sees one moment of the database and cannot write: the guard runs each `GET` and `HEAD` in a `REPEATABLE READ`, `READ ONLY` transaction (Pratik, 2026-12-31). So an answer that needs several queries never mixes the state before a save with the state after it, and a `GET` that writes by mistake fails.
```

## 5. Lint finds a feature route without its `feature` (row 5)

In `require-api-guard`: a route file that imports from `@sidekick/<feature>/server` must name
`feature` in the options of each guard call. `core`, `synergy` and `features-registry` are open to
every signed-in user, so they are the only exceptions. Without this check a user who does not have
the module can still call its route, and no test fails.

Test the rule with the form of today: `withApiGuard(withSynergyContext(saveNoteEndpoint), { feature:
FEATURE_KEY })` passes, the same call without the second argument is reported, and a Synergy route
without `feature` passes. The message says "endpoint", not "handler". Add the check to the guard
page and to the agent guide, where `require-api-guard` is.

## 6. `requireScope` stays (row 6)

Only its comment changes: API keys use it from Phase 9, and before that it refuses nobody, because a
session has no scopes.

## 7. One shape for every error (B15)

The guard answers `{ code }`, like every other error. The English `error` field goes away, because
the client looks up the words for a code (D201).

| Status | Before | After |
| --- | --- | --- |
| 401 | `{ error: 'Unauthorized', code: 'UNAUTHENTICATED' }` | `{ code: 'unauthenticated' }` |
| 403 | `{ error: 'Forbidden', code: 'SCOPE_MISSING' }` | `{ code: 'scope_missing' }` |
| 403 | `{ error: 'Feature disabled', code: 'FEATURE_DISABLED' }` | `{ code: 'feature_disabled' }` |
| 500 | `{ error: 'Internal error', code: 'INTERNAL' }` | `{ code: 'internal' }` |

- The four codes join `API_ERROR_CODE` in `core/src/http/status.ts`, with a comment each, as the
  three codes there have. `DenyCode` in `observability/log.ts` takes its values from there, so
  `api.denied` logs the word that the client gets. Its comment names `{ error, code }`: correct it.
- **These assertions change on purpose:** `guard.test.ts`, `log.test.ts` and the guard integration
  test of core. Name them in the PR body.
- Nothing in the app reads the `error` field (I searched `apps/app/src`). No client reads the codes
  yet.
- **Docs:** `with-api-guard.md` (the order of checks, and the table of the guard's errors, which
  joins the text about core's codes), `error-handling.md` (the paragraph about the guard's old shape
  goes away), D324 (`feature_disabled`), task 10.5 of the Watchtower plan, one post note at "Error
  shape" in the Phase 2 contracts, the Checkpoint 3a brief where it plans B15, and a row in
  `06-decisions/log.md`. B15 leaves the backlog as other finished items did. Lesson pages are
  history and stay.

## 8. The log names the reason (rows 8 and 26)

`api.request` gets `code`: the `code` of the answer, for every answer that is an error. A 409 has
many reasons, and today the log shows only 409. The log line and the client then have the same word.
In the patch, the guard catches the `ApiError` in one place, beside the 500, so it knows the code
and does not read the body again. Docs: `centralized.md`, `with-api-guard.md` (the table of events).

## 9. A link mark without an id is a bad mark (row 17)

Today `extractRefs` reads it as no mark. So a broken editor can remove every link of a note with one
save, and the MVP has no restore. The mark must read as an empty id: `noteBodySchema` then refuses
the save with 400, as it already does for an id that is not a uuid.

- The change is one `.catch({ relationshipId: '' })` in
  `relationship/commons/contracts/entity-refs.ts`, for both mark types, with a comment that says
  why.
- The unit test "ignores a relationship mark without attrs" turns around. One integration test in
  the notes: such a save answers 400 and changes nothing.
- Say it in the Synergy overview, where the page describes how a save reads the marks.

# PR D: the four calls of a feature (row 23)

**Why.** A create takes three calls today (`createOrReplay`, `registerEntity`, `saveEntityRefs`) and
 a save takes two. If a feature forgets the last one, the text shows a link that Synergy does not
 know: no backlink, no protection against a delete, and no error. After this PR a feature learns
 four calls: `createEntity`, `saveEntity`, `deleteEntity`, `getEntity`.

```ts
const note = await createEntity(context, {
   id: request.id,
   provider: FEATURE_KEY,
   type: ENTITY_TYPE.NOTE,
   displayName: request.title,
   title: request.title,
   refs: toRefsToSave(request),          // required; a task writes 'none'
   find: () => findNote(context.tx, request.id),
   matches: (stored) => stored.title === request.title && isDeepStrictEqual(stored.body, request.body),
   insert: ({ contentSeq }) => insertNote(context, request, contentSeq),
});
```

- **Names.** The patch says `links` and `ContentLinks`. Use `refs` and `EntityRefsToSave`: D277
  keeps "link" out of the code, and `refs` is the word that `extractRefs` and `saveEntityRefs`
  already use. `EntityRefsToSave` is `EntityRefs` (mentions and anchors) plus
  `newMentionedRelationships` and `newAnchoredRelationships`, flat. Define it beside
  `saveEntityRefs`, and let that function take it too.
- **What `refs` is not.** It holds only what the text refers to. A relationship that the user makes
  in the links panel is not in it: the panel sends its own `POST /relationships`, and a save never
  touches it. Say this in the JSDoc of `EntityRefsToSave`, because Pratik asked exactly this
  question.
- **`createEntity`** runs `createOrReplay`, and `registerEntity` and `insert` for a new entity, and
  then `saveEntityRefs`, also for a replay: two bodies can be equal while their new relationships
  differ. It returns the row of the feature.
- **`saveEntity`** runs `saveEntityContent` and then `saveEntityRefs`, with `isNewVersion` from
  `bump`. It returns the index row.
- **Place.** Both combine an operation of `entity/` with one of `relationship/`, so they are
  top-level files: `src/create-entity.ts` and `src/save-entity.ts`. `src/` is the smallest folder
  that holds both nouns, and the lint rule already lets a top-level file import operations. Do not
  move `save-entity-refs/` into `entity/`: ten files of `relationship/commons/` would then go to
  `src/commons/`. D332 gets one sentence: "An operation that combines two nouns is a top-level file
  of `src/`."
- **`server.ts`** stops exporting `registerEntity`, `saveEntityContent`, `saveEntityRefs` and their
  payload types. Synergy's own tests keep them, from their files. Two tests of the notes register an
  entity of another feature: give them one helper that uses `createEntity`.
- **Tests.** No assertion of notes and tasks changes. Add: `// @ts-expect-error` for a create and a
  save without `refs`; a create with `insert` that throws leaves no entity.
- **Docs.** D337 below. The paragraph "In code" of `idempotent-api.md`. The Synergy overview: the
  passage "Built so far (lessons 9 to 11)", which says that a provider makes the save in two calls,
  and above the table of routes the four calls, one line for each, with the create of a note as the
  example. This is the page that the author of the next feature reads first. The "operation" bullet
  under D332 in `architecture-invariants.md` names `registerEntity` as a function that a provider
  calls: use `createEntity`.

```md
**D337** `rule` #synergy #api: A feature creates an entity with `createEntity` and saves it with `saveEntity`, and each call requires `refs`: what the content refers to, with the relationships that this save creates, or `'none'` for an entity without rich text (Pratik, 2026-12-31). So a feature cannot store a text and forget its links. `createEntity` also decides between a create and a replay ([[D272]]).
```

# Not in these PRs

- Lock times, query counts and step events in the log. They wait until a slow request needs them.
- The shared test kit for features. It waits for the first Taxila type, the third copy.
- The editor rules for an unknown mark, the default title of a new note, and the text of each
  version. The review thread writes them into the plans.
- Datum ids: D333 to D337 are taken by these four PRs, and D338 by a docs PR of the review thread.
````

## C2. The reviews
The message that gives the worker the brief, and the order of the work:

```md
Pratik agreed to group 1 and group 2, and wants all of it merged (message and card attached). The
brief for both is ready: <briefs>/groups-1-and-2/brief.md. The tested patches are beside its folder.

The order of your work:
1. The second wrapper PR (one context, D335), as you do now.
2. PR C, `fix(core): one error shape, one row policy, consistent reads, strict link marks`: nine
   parts, one commit for each part (D336).
3. PR D, `refactor(synergy): one call creates an entity and one call saves it` (D337).

Do not wait while I review. As soon as a PR is with me, prepare the next one on top of it in your
clone. Push it from fresh main after I merge the PR before it, and tell me then.

PR C also changes `core/src/db/rls.ts`, where your second wrapper PR changes `withUserLock`. So
build PR C on that branch, not on main.

I write the docs PR for the other rows myself (D338). It changes the Synergy overview, the Taxila
and Zinsser plans, `idempotent-api.md`, the backlog and the MVP scope page. If it lands before one
of your PRs, merge main into your branch.

Ask me when the brief is not clear or when the code shows that it is wrong. Do not ask Pratik.
```

After the merge of #120:

```md
PR 120 is merged (main is b0e36a9, the same tree as your head db5564c). I read the whole diff and
ran types, lint, unit and all integration tests: no finding. The three differences from the brief
are good. The system actor in removeAnchoredAssociations is the right shape.

Now push PR C from fresh main. Your local commits sit on the PR B branch, which main now holds as
one squash commit, so move only your PR C commits: git rebase --onto origin/main <last PR B commit>.
Keep one commit for each of the nine parts, because I review them one by one.

Three points to check before you push:
1. db:generate finds no change after part 1, and the migration of part 2 is 0011 in core.
2. Two docs pages are also in my open docs PR 119: the Synergy overview (version 1.29.0 there too)
   and the decisions log. Do not wait for 119. I solve those conflicts in 119.
3. List in the PR text each assertion that you changed on purpose, with the reason. I compare that
   list with my own.

After you open PR C, start PR D on top of it, as you did with C.
```

A question about `createEntity`, answered during the work:

```md
I review PR 121 now.

PR D: your shape is right. Keep the payload of saveEntityRefs as { entityId, refs: EntityRefsToSave,
isNewVersion }. "Flat" in the brief is about the inside of EntityRefsToSave: mentions, anchors,
newMentionedRelationships and newAnchoredRelationships are four fields at the same level, with no
nested EntityRefs. createEntity and saveEntity then pass their refs straight through.

Two points for PR D while you build it:
1. 'none' stops in createEntity and saveEntity. When refs is 'none' they do not call saveEntityRefs
   at all, so its type does not get 'none'.
2. A type that sends 'none' today can get rich text later. Say in the JSDoc of refs that the feature
   then changes 'none' to its extracted refs in the same change, because an entity saved with 'none'
   keeps the relationships it had.
```

After the merge of #121:

```md
PR 121 is merged (main is 31204d4, the same tree as your head 199afb0). All five differences from
the brief are good. I checked: all four packages with tables generate no migration, every
integration test passes, and the changed assertions are exactly your list.

Push PR D from fresh main: git rebase --onto origin/main 199afb0.

Take one small thing into PR D, as its own commit: the JSDoc of withApiGuard still says only "Every
method except GET and HEAD takes the user's lock first". Add the other half: GET and HEAD run in a
transaction that sees one moment and cannot write (D336).

What I look at first in PR D:
1. A feature can no longer reach registerEntity, saveEntityContent and saveEntityRefs. server.ts
   does not export them, and no package entry leads to them.
2. The replay path of createEntity: a repeated create with the same body and a different new
   relationship still answers 409 id_in_use, and a replay with a changed text still answers 409.
3. The order in createEntity: registerEntity, then insert, then saveEntityRefs, all in the
   transaction of the endpoint. A throw in any of them leaves no row.
4. The page that the author of the next feature reads: the four calls, one line for each, with the
   create of a note as the example that matches the real file word for word.
```

The review of #122:

```md
I read all of PR 122 and ran types, lint, unit and all integration tests: all pass, no assertion
changed. The design is right, and I accept your four differences. Five small corrections, then I
merge:

1. CreateEntityPayload: write find and matches out with their JSDoc, not as a Pick of
   CreateOrReplayOptions. Coding standards item 15: a cut is one more type to read, and the author
   of a feature reads this payload first.
2. The type test: @ts-expect-error accepts any error in the call, so it stays green when refs
   becomes optional and another field is wrong (you saw this in the integration file). Use the exact
   form, which I tried on your branch and which compiles:
   expectTypeOf<Omit<CreateEntityPayload<unknown>,
   'refs'>>().not.toExtend<CreateEntityPayload<unknown>>(), and the same for SaveEntityPayload. Name
   the file create-entity.types.test.ts, as endpoint.types.test.ts in core.
3. SaveEntityRefsPayload: remove export. No other file uses it now.
4. JSDoc of updateNote in the notes: the line breaks after "Throws SynergyError". Fill the lines
   again.
5. Synergy overview, "Built so far": "in its own transaction" reads as if saveEntity opens one.
   Write "in the endpoint's transaction".

Push them as one commit and tell me. The unit count of synergy stays 225.
```
