---
publish: true
id: build.phase-3.lesson-14
title: "Synergy Lesson 14 Walkthrough: Review and Refactor"
created: 2027-01-01
updated: 2027-01-01
kind: guidance
version: 1.0.0
tags:
   - build
   - walkthrough
   - phase-3
   - synergy
   - architecture
   - api
   - ai-harness
status: completed
applies_to:
   - "[[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief]]"
---

# Synergy Lesson 14 Walkthrough — Review and Refactor

This guide takes you from the code of [[04-phases/03-synergy/00-lessons/lesson-13-race-tests/01-walkthrough|lesson 13]] to the code of today. Before this lesson, one endpoint was spread over `api/`, `repository/`, `contracts/` and `db/`, and each handler repeated the same checks. After it, each operation has one file, each endpoint is a definition, and a feature makes four calls.

It shipped as eight pull requests: [#115](https://github.com/mehtapratik/sidekick/pull/115), [#116](https://github.com/mehtapratik/sidekick/pull/116), [#117](https://github.com/mehtapratik/sidekick/pull/117), [#118](https://github.com/mehtapratik/sidekick/pull/118), [#120](https://github.com/mehtapratik/sidekick/pull/120), [#121](https://github.com/mehtapratik/sidekick/pull/121), [#122](https://github.com/mehtapratik/sidekick/pull/122) and [#119](https://github.com/mehtapratik/sidekick/pull/119), in this order. The list of ideas and the rules that came out of it are in the [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief|brief]].

Pratik did not type this code. Pratik read, asked, decided and reviewed, and agents wrote the code. So this page is different from the walkthroughs before it: it has the prompts.

## Three ways to follow

An agent does not write the same code two times. So the prompts alone do not bring you to the same code. Choose the way that fits you:

| Way | What you do | What you get |
| --- | --- | --- |
| **A. Repeat the process** | Follow steps 1 to 11, and give the prompts to your own agent | The same decisions. Code with the same design, but not the same characters |
| **B. Write the final code** | Read the steps for the reasons, then write parts 1 to 6 of the code pages | The same code as this repo |
| **C. Take the code** | Read the steps, and take the commit at the end of each one | The same code as this repo, after each step |

You can mix them. If you work with an agent (way A), run the command of way C at the end of a step. Then the next step starts from the same code as ours, and no difference grows.

The parts for way B, in the order to write them:

1. [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|Where the code moved]]: the commands that move and delete files
2. [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/05-code-core|Core]]
3. [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/06-code-synergy-entities-and-tags|Entities, tags and versions]]
4. [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/07-code-synergy-relationships|Relationships]]
5. [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/08-code-features-routes-and-lint|Features, routes and lint]]
6. [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/09-code-integration-tests|Integration tests]]

The parts go directly to the final code. They do not stop after each pull request, because many files changed in four of them.

## How to read a step

- **A quote** is a message that Pratik wrote, word for word.
- **A card** is a question with options. The review session asked it, and Pratik picked one.
- **A code block under "Prompt for the agent"** is text that an agent got. The long ones are on [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/03-agent-briefs|their own page]].
- **Take the code of this step** is way C.

Run every command from the Sidekick repo root (`~/Projects/sidekick`).

## Before you start

You need the code of lesson 13 and the two dependency updates that came after it. Make a branch, and bring the code to that commit:

```bash
git switch main && git pull && git switch -c refactor/synergy/lesson-14
git fetch https://github.com/mehtapratik/sidekick.git b05b6870e01a1fb7c518e0168ab2adebfd9fae7a
git diff --stat FETCH_HEAD -- . ':!content'
```

The last command shows the difference between your code and ours. Read it before you continue:

- **No output:** you have the same code.
- **Only five files** (`package.json`, `pnpm-lock.yaml` and three other `package.json` files): you do not have the dependency updates ([#113](https://github.com/mehtapratik/sidekick/pull/113), [#114](https://github.com/mehtapratik/sidekick/pull/114)). Take them with the command below.
- **More files:** your code is different from ours. Commit your own work first. Then decide for each file if you keep yours. Parts 1 to 6 expect ours.

```bash
git restore --source=FETCH_HEAD --staged --worktree -- . ':!content'
pnpm install
git commit -m "chore: start lesson 14 from the code of lesson 13"
```

`git restore` replaces each file outside `content/` with ours, and deletes each tracked file that we do not have. If nothing changed, git says that there is nothing to commit.

Count the tests before you change anything:

```bash
pnpm turbo test --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

Expected:

| | core | synergy | lint plugin | registry | notes | tasks |
| --- | --- | --- | --- | --- | --- | --- |
| Unit | 44 | 217 | 30 | 6 | | |
| Integration | 45 | 259 (1 skipped) | | | 81 | 14 |

The other packages have unit tests too, and this lesson does not change their numbers.

---

# Step 1 — Read the code with a partner

> **What and why:** a review that starts with "what is wrong here?" gives a list of opinions. This one started with "here is how I think it works". Pratik explained the code from memory, and an agent compared each explanation with the files. Each difference was a mistake in the explanation or a mistake in the code. Both are useful.

The agent got two rules: put each idea on a list, and decide nothing. A decision in the middle of the reading stops the reading.

## The prompts

Before the reading, in the project chat:

> Please share review guide.

The start of the session:

> Please start a session for Q&A while I walk through the codebase, especially `synergy`, `core`, `feature-registry`, and sandbox packages. Before I begin your recall flows, I want to walkthrough this to make sure I understand everything

**The path of a request, and the guard:**

> Let's first begin with end to end flow: the flow each request goes through regardless of feature or type of request. We will start with `apps/app/src/app/api` and move backwards all the way upto core. Here's how I see things:
>
> 1. Request arrives at an endpoint. It invokes respective route file and finds appropriate method.
>    1. To each HTTP method, we assign a handler.
>    2. Each handler is guarded by `withAPIGuard`, which takes care of most auth, entitlement and other app wide common checks.
>    3. API layer passes three parameters to `withAPIGuard`:
>       1. should request obtain user lock?
>       2. which api scope is requested?
>       3. what feature is this?
>
>
> Before I talk about what API guard does, What I have told about API layer sounds accurate to you?

> Let's maintain a running list of potential opportunities to improve things. We will not make a call on whether to act on it or not. That will come later. We will take a look at the list hollistically and determine what's worth addressing pre-MVP. Are there any patterns, where we can get best of both worlds? Direct and declarative approach but non-repetitive declarations. Something like...
>
>
> ```
> routes with user locks([all routes that needs user locks])
> assign feature key to all routes(....);
> all put request api scope([ ... ]
> ```

That message set the rule for the rest of the review. It gave rows 5, 6 and 7.

> Request is now at `withApiGuard`.
>
> * We're doing basic instrumentation for observability of each incoming request at a guard level. What happens inside each step such as acting as `system` or `user`,  request replayed (instead of creating), is not observable. This is one opportunity where we should add into list, i.e. update global synergy workflow methods each entity will go through to get finer details into where and how request are processed, how long they are taking and where exactly they fail.
> * `resolveApiCaller` determines type of request. If it is a session based request of key based. Key based request are denied at the moment until later phase implements it.
> * `authorizeAndHandle`
>    * Rejects unauthenticated requests
>    * Rejects requests missing required api scope
>    * Invokes withRLS by passing `withUserLock` option forward to it. It also augments handler received from route to add additional checks before/after route handler is executed.
>       * Checks if user has access to requested feature
>       * Executes route handler
>       * If response code if 400 or higher, `ErrorResponseRollback` exception is thrown.
>       * Catch block returns the response received from `ErrorResponseRollback` exception's response attribute. For all other error type, it throws.

It gave row 8.

**`withRLS`.** The first version set the lock before the user. The lock key comes from the user, so the order matters. The second version is right:

> Here's RLS pseudocode in its core. implementation uses closures and functions but essentially it does this:
>
>
> ```
> function with_rls(user_id, route_handler, options)
> begin
> 	if with_user_lock prop of options true?
> 	begin
> 		open_user_lock
> 	end
>
> 	set_user_id_config_in_db_tx_for_rls_to_prevent_non_user_data_leak
>
> 	execute_route_handler
> end
> ```

> Does this look like more accurate representation of withRLS?
>
>
> ```
> function with_rls(user_id, route_handler, options)
> begin
> 	open_database_transaction
>
> 	rls:set_tx_wide_user_id_to_prevent_non_user_data_leak
>
> 	if with_user_lock prop of options true?
> 	begin
> 		open_tx_wide_user_lock
> 	end
>
> 	run route_handler
>
> 	close_database_transaction
> end
> ```

**The policies in the database:**

> Okay. Please let me know which rls policy sql file you want me to open?

> What does PERMISSIVE does here?
>
>
> ```
> CREATE POLICY "entity_index_own_rows" ON "entity_index" AS PERMISSIVE FOR ALL TO public USING ("entity_index"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("entity_index"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);
> ```

> Here's three SQL file in its core essence:
>
>
> ```
> function app_runtime_role_setup()
> begin
> 	- if not present, create an app_runtime role with restricted access
> 		1. cannot login unless db admin manually sets password
> 		2. cannot create db
> 		3. is not a super user
> 		4. cannot create roles
> 		5. cannot replicate data
> 	- grant public schema access
> 	- grant CRUD priviledges to all existing tables of public schema
> 	- grant access all existing sequences of public schema (such as
> 	  auto-increment column values).
> 	- alter default priviledges of public schema to grant CRUD access to all
> 	  newly created tables in future.
> 	- alter default priviledges of public schema to allow access to all
> 	  newly created sequences.
> end
>
> function enable_rls_on_table(table_name, force = true)
> begin
> 	- enable row level security on `table_name`
> 	- if force
> 		- force row level security even for table owner of `table_name`
> 	- if one exists, drop a policy named `users_own_<table_name>`
> 	- setup a new rls policy named `users_own_<table_name>` to
> 		  - limit query’s access to rows matching current user id set in
> 		    transaction
> 		  - permits mutations only if such mutation does not result in non-
> 		    current-user rows being updated
>
> end
>
> run app_runtime_role_setup()
> run enable_rls_on_table(‘profile’)
> run enable_rls_on_table(‘entity_index’)
> run enable_rls_on_table(‘version_log’)
> ```

> Sure. Let's add it.

They gave rows 9 and 10. The pseudocode missed `NOBYPASSRLS`, the most important setting of the role. It also gave all policies one name pattern, and the code did not have one.

**The layers:**

> Let's go to handler layer.

> Before I start there, can you explain me separation logic between different logical units: `api`, `contracts`, `registrations`, `repository`, and `db`? Also, there is going to be confusion between `@sidekick/core` and "Core Drive" feature. I don't remember but is `@sidekick/core` going to be home for everything related to Core Drive feature? If no, then I think we should add to our list to rename it to something else so not to confuse it with the feature Core Drive.

> Another item for backlog: modern take on folder structure organization is to slice the code vertically, i.e. by features and not horizontally. This is to collocate the code by feature and product requirement rather than which type of code it is. This makes the verticall slices more portable and moving features from one repo or platform to another much easier. I want to explore if we should do the same and organize our feature package's folder vertically, i.e. `relationships`, `entity-index`, `tags`, `outbox`, and `version-log`. Inside these folders, too, we can organize the code by feature rather than by horizontal slices, such as entire end to end implementation of entire endpoint. Common artifacts and shared utilities will found a common home inside local folders and they are uplifted as we find their reuse, not before. What do you think? Either ways, we should add this in a our log.

They gave rows 11 and 12.

**One handler from start to end:**

> I will share what happens now when request is received by `createReadEntityHandler`. You can keep listening and take notes until I say "I am done" so I can share what I know in multiple prompts. Does that sound good?

> By the time `createReadEntityHandler` receives the request, the request has been authenticated, feature access authorized, RLS context is setup, session/API scope has been verified and database transaction has been opened. All of this happens through `withRLS`, and `withAPIGuard` higher order function which acts as a middleware and takes care of common concerns.

> On top of what consumer sends as a part of their request and query parameters, `createReadEntityHandler` also receives additional information from these middleware as parameters. For example, Postgres transaction object, linkable types map, and enabled features reader. Based on the fact that whether the handler needs access to linkable types map, route handler may or may not be created via a higher order function that keeps linkable types map in a closure for handler to use when invoked. This map object is sent by consumer since feature and synergy packages cannot directly import from `feature-registry`.

> Here's what happens in `createReadEntityHandler`:
>
> * Reject the request if id param is not valid, NOT_FOUND
> * Fetch entity row
> * Reject the request if entity provider is locked, LOCKED.
> * Reject the request if entity row state is deleted, NOT FOUND.
> * Fetch outgoing references
> * Fetch associated tags
> * Prepare the response in desired API shape where entity attributes are present along with `rollUp` prop listing all relationships needing users attention and `tag` prop listing tags currently associated with this entity row.

> What happens at each level:
>
> * `api` -> usually relies on the artifacts from peer files, `repository` and `contracts` folder mostly. Most importantly, we should not see `db` folder imports here. Anything that requires database access level code, must go in `repository` folder.
> * `contracts` -> usually stands on its own. May rely on peer files and zod but other than that, it doesn’t import or rely on anything else. This folder represents a contract shared across the boundary between api consumer and provider.
> * `repository` -> the core implementation of the request broken down into many subroutines. This is the business logic and implementation layer of the given provider. Imports from peer files, `db`, `contract` and `registration`. Must not import any artifact from `api` as `repository` sits below api level.
> * `db` -> `schema` folder is where database table schema objects are maintained along with typescript definitions of related database level objects. `migration` folder is where Drizzle migrations are generated and maintained. Usually we do not change or modify these files by hands and let Drizzle generate and update them when we run `db:generate` script. If rare cases we do, they are only done after we run `db:generate` and before we run `db:migrate`.  Never imports `repository`, `contracts`, `api` folders.
>
>
> I am done.

The last message states rules for the layers. The code broke two of them, and that gave row 13.

> Few things we could improve upon:
>
> 1. There is a competing choice between explicitly passing all required parameters to every functions (and thus making code more declarative but also noisy) and storing global state information in store and passing only the relevant information to functions while letting functions access global state from store (this approach code more indirect and hard to understand and reason about such as where the state is initiatilized vs. which all places it is used). We are following declarative approach today passing all supporting information such as `linkableTypes`, `readEnabledFeatures`, `tx`,  `caller`. All of this information can remain same across the entire transaction and some across entire user session. Such inforamtion can be stored in transaction level or session level store to simplify function signature and let them focus only on required parameters. I want to explore this strategy and see which one is more suitable for Sidekick considering all pros/cons in mind.
> 2. We need cleanup between `repository`, `api`, `db`, `contracts` and `registrations` folder to move artifacts to right location. Right now a lot of code lives in repo or api which doesn't belong there.
> 3. Certain route handler concerns are repeating and could be centralized either as common function of wrapped in an higher order function. Example of these concerns are outlined below:
>
>
>
> ```tsx
> //we can probably generalize param parsing through zod schema defintions
>       const { id } = params;
>       if (z.uuid().safeParse(id).error) {
>          return createErrorResponse(
>             SYNERGY_ERROR_CODE.NOT_FOUND,
>             HTTP_STATUS.NOT_FOUND,
>          );
>       }
>
> //irrelevant code
> //...
> //...
>
> try {
>    //call actual route handler with generic parameters and parse req, param schema object
>    const response = handler(param, request)
>
>    if(req.headers.get('if-none-match')) {
>    const etag = createEntityETag(entity);
>          const headers = createEntityHeaders(etag);
>
>          if (matchesIfNoneMatch(req.headers.get('if-none-match'), etag)) {
>             return new Response(null, {
>                status: HTTP_STATUS.NOT_MODIFIED,
>                headers,
>             });
>          }
>    }
> }
> catch (ex) {
>   return createSynergyErrorResponse(error);
> }
> ```

It gave rows 14, 15 and 16.

> I just noticed that the function name is `decideRelationshipState` misleading. It is used in `readEntity` handler also to determin entity's state. Shouldn't this be `decideEntityState`?

It changed row 2: the function has the same wrong word as the type.

**The create of a relationship, and three tools that look alike:**

> Once we close discussion on create relationship flow: Refresh my understanding and their difference between etags, idempotency keys, and createOrReplay architecture.
>
> This is how I think create relationship flow works at a high level. Relationships entity is one of the most complex entity we've worked on so far. So, I have dramatically generalized its implementation to keep things focused and simple. As needed, we can dive deeper later.
>
>
> ````
> ```
> # Route handler receives control from API and RLS guard, which ensures
> # that all incoming requests are authenticated, authorized for eligible
> # features, RLS context is setup, session/API scope has been verified
> # and database transaction has been opened.
>
> # Handle that implements route specific implementation,  i.e. route handler,
> # recieves required informations as input parametes: Postgres transaction object,
> # http request object, http parameters, eligible features reader and linkable
> # types map.
>
> function create_route_handler(linkable_types)
> 	return function route_handler(tx, params, request, read_enabled_features)
> 	begin
> 		if(request does not meet desired schema)
> 			reject the request
>
> 		if(is idempotency key present but invalid)
> 			reject the request
>
> 		request_hash = hash current request object
>
> 		if(idempotency key present)
> 			stored_res = find stored res that matches current idempotency key
>
> 			if(stored_res found)
> 				if(request_hash of stored response does not match current hash)
> 					reject the request
>
> 				return stored response that matches current request hash
>
> 		try {
> 			var ok = false
> 			var row = null
>
> 			var outcome = null
> 			# create relationship based on role (generic flow goes like this)
> 			const existing_row = find relationship row with same id in database
> 			if(existing_row not found)
> 				outcome = ok: true, row: newly created row
> 			else if(existing_row values are not identical requested one)
> 				outcome = ok:false
> 			else
> 				outcome = ok: true, row: existing_row
>
> 			const result = parse `outcome` to desired api shape
>
> 			if(outcome.ok = false)
> 				reject the request: ID_IN_USE
>
> 			if(idempotency_key provided)
> 				store `result` mapped to provided key for future use
>
>
> 			return response(body: json_of_result, status: 201)
>
> 		} catch {
> 			if(synergy_error)
> 				reject the request with provided error code
> 			else
> 				rethrow
> 		}
> 	end
> end
> ```
> ````

> Before we do that work, can you tell me if idempotency key and createOrReply both are required and how they are different? I wonder if we need both. Finally, can you tell me the point of implementing etag? I see in read-entity that by the time we match etag entity is already been loaded. Even if etag matches,  we are not saving any work. Database call is already been made and entity is already been fetched. What is the reason (usecase) where etags are useful?

> You can remove etag and idempotency key related question because I know we have plans to check if data changed since last request to update client when necessary. Also, we have some use-cases where ids will be generated on server side (for examples `tags` table already uses server generated ids). It's another thing that we don't need idempotency key for that but we will need that in future.

**The end:**

> Understanding up to this level is sufficient for now. My plan is to do iterative refactor. So far, we've dived into folder structure, how requests flow from client to api and so on. Based on this understanding, we took some notes and identified few opportunities for improvements. Based on what we decide, we will make those improvements first before we dive into individual business entities and improve their code individually. At that point, we will go into contract, api, repository and other implementation to simplify, organize and make it more reusable. In this manner, refactor process will be iterative and in many steps before we start phase 3b.
>
> I should also share the report that I generated with help of another agent to identify architectural strengths and weaknesses of Sidekick. Attached are these reports.
>
> 1. One of them focuses exclusively on synergy and identifies its strengths and weaknesses.
> 2. Another one looks at Sidekick in general and provides recommendation
>
>
> Let's update our docs based on this and prepare that doc to handover to coordinator.

The two reports came from another agent and are not published. They gave rows 17 to 27.

> I am happy with what we've recorded so far. You can handover this to coordinator.

## To repeat it

Start a session that can read the repo, and give it this text. We wrote it afterwards, from the way the session worked:

```md
Be my partner while I read the code of packages/platform/synergy, packages/foundation/core,
packages/features-registry and the sandbox packages. Do not change any code.

1. I explain how a part works. Compare my explanation with the files on main. Say first if it is
   right, then correct each difference, with the file and the line.
2. Keep one list of ideas to improve the code. Give each idea a number, the place, and what it costs
   to wait. Do not decide any of them, and do not ask me to decide.
3. When I say "I am done", answer all my messages together.
```

**Verify:** you have a list, and each row has a number. Ours has 27 rows, in the [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/00-brief#The list: 27 rows and their results|brief]].

---

# Step 2 — Decide how to decide

> **What and why:** a list of 27 rows is not a plan. A first session checked each row on `main` and proposed an order. Pratik answered the first row, saw that each row needs its own discussion, and started again with a fresh session.

> Let's start with item # 1. Refactoring Relationships schema and model to discreminated union. What is your verdict? Why should we make it part of entity pass? Relationship noun (entity) is one of the hardest and most complicated one and I would like to isolate that into its own phase and spend most time refactoring and solidifying this portion. I know this will slow me down but this is core feature. Getting synergy wrong will have downstream impact on everything. Plus, we're establishing coding standards, patterns, working style, guidelines as we go. What we will do in Synergy will, by default, become standard for Sidekick. I want to make sure I lay solid foundation upon which Sidekick can rely on. This includes documentation too.

> Please start new session (Opus 5.6 Max) from scratch where I can go through each and every recommendation (row item) one-by-one to discuss, debate and finalize the decision. I want advise on these matters not only from engineering perspective but also from product perspective. The reason, I am taking so long on Synergy is because…
>
> 1. we’re establishing core framework of the product upon which every Sidekick’s feature will rely on. The harder it is to understand and integrate features with Synergy, harder will be its adoption. Easier they are use and learn, more successful the product will be.
> 2. what we are building now will become standard way of coding and implementation for rest of the features. Therefore, I want to take time in reviewing and refactoring Synergy’s every elements before we proceed to Taxila so that remaining features have a strong base to inspire and copy from.
>
> At the same time, though, I don’t want to take forever on this phase and delay the delivery and launch of Sidekick anymore than I have to. Therefore, as long as the code we’ve written and feature we’ve build have a strong foundation, easy to change and refactor in future, we should be fine.
> Keeping these concerns and objective in mind, let’s start a new session where we will go by each row item one by one and decide whether to act on it and whether to do it myself or let you do it on my behalf.

The review session then did the same for each row: what is the problem, with an example; what does it cost a user and a developer; one recommendation; who writes it. Each row ended with a card.

Later that evening Pratik set the order by importance, not by number:

> I will end today's session for now. We can resume tomorrow and first thing I want to chat tomorrow are most important concerns to me and some of the easy wins.

> Most important to me: row # 12, 13, 14, 15, 16
> Likely a quick wins: row # 5, 6, 7, 9, 10, 11
>
> We can start with row # 12 tomorrow.

**The lesson:** rows 12, 14 and 16 also settled rows 3, 4, 7, 13 and 15, and a part of row 5. Start with the row that changes the most, because the small rows can disappear.

---

# Step 3 — `Relationship` is a union on `role` (row 1)

**The problem.** The table `relationships` has three kinds of rows: a solo, a list and a member of a list. They had one type with seven optional fields, because a list has no target. A bug that dropped `toVersion` from a solo still fit the type and the contract.

**Card:** "Do it, Claude writes all of it".

**Prompt for the agent.** The review session wrote this code itself, so there was no brief. To repeat it, give your agent this text. We wrote it afterwards:

```md
Make `Relationship` a discriminated union on `role` in packages/platform/synergy. One pull request,
no migration.

1. Contract (src/contracts/relationship.ts): one schema for a solo, one for a member, one for a list,
   and `relationshipSchema = z.discriminatedUnion('role', [...])`. A list has its `members` in every
   answer, so there is only one schema for a relationship.
2. Rows (a new file src/repository/relationship-row.ts): one interface for the row of each role.
   `toRelationshipRow` checks a row one time, as it leaves the database, and throws if the columns do
   not fit the role. Remove `hasTarget`, `requireTarget` and `requireMember`.
3. Mapper (src/api/relationship.ts): one function for each role.
4. The JSON stays the same, with one exception: PATCH /relationships/:id answers a list with its
   members, as GET and POST do.
5. Write the rule into the architecture invariants and the coding standards.

Prove it: all unit and integration tests pass, and you changed no assertion except the one for
point 4.
```

**What changes.** The contract now says which role has which field:

```ts
const soloRelationshipSchema = targetedRelationshipSchema.extend({
   role: z.literal('solo'),
});
```

```ts
const memberRelationshipSchema = targetedRelationshipSchema.extend({
   role: z.literal('member'),
   // The list it belongs to, and its place in that list
   parentId: z.uuid(),
   position: z.string(),
});
```

```ts
const listRelationshipSchema = relationshipBaseSchema.extend({
   role: z.literal('list'),
   // Its live members, in position order
   members: z.array(memberRelationshipSchema),
});
```

```ts
/**
 * A relationship as Synergy's API returns it, the same for a create, a read and
 * an update: its fields, never its owner or provenance. `role` says which
 * fields it has (D331). Timestamps are ISO 8601 strings.
 */
export const relationshipSchema = z.discriminatedUnion('role', [
   soloRelationshipSchema,
   listRelationshipSchema,
   memberRelationshipSchema,
]);
```

A row is narrowed one time, in `packages/platform/synergy/src/repository/relationship-row.ts`. After that, the compiler knows the columns:

```ts
/**
 * Tells whether a row has the columns of its role and no column of another
 * role. The table enforces the same with `relationships_target_check` and
 * `relationships_member_check`.
 */
function hasColumnsOfRole(row: FlatRelationshipRow): row is RelationshipRow {
   const target = [row.toId, row.toVersion, row.toRevision];
   const placeInList = [row.parentId, row.position];

   switch (row.role) {
      case 'solo':
         return isNoneNull(target) && areAllNull(placeInList);
      case 'member':
         return isNoneNull(target) && isNoneNull(placeInList);
      case 'list':
         return areAllNull(target) && areAllNull(placeInList);
   }
}
```

```ts
/**
 * Narrows a row to the shape of its role, as it leaves the database. The
 * table's CHECK constraints guarantee that shape, so a row that does not have
 * it is a bug.
 */
export function toRelationshipRow(row: FlatRelationshipRow): RelationshipRow {
   if (!hasColumnsOfRole(row)) {
      throw new Error(
         `Relationship ${row.id} does not have the columns of a ${row.role}`,
      );
   }

   return row;
}
```

The rule is [[D331]].

**Pratik's review.** First Pratik asked the session to wait:

> Please hold to making any further changes in PR until I finish review and let you know that I am ready for you to review and make changes in PR # 115.

Then came four comments on the pull request:

> By name purpose of this schema is not clear. The words "withMembers" indicates that it would be list and members relationship only but it has solo relationships also. Why do we need this schema and where are we using this?

The name was wrong, and the schema was not necessary. It existed because `PATCH` answered a list without its members. Now every answer has them, and the second schema is gone.

> should this be `entityRelationshipFields` since it provides information about relationship status on a specific entity? Moreover, the prop `relatedEntity` sounds like a from entity (source). If this is meant to signify other end of the relationship, i.e. if you're source relatedEntity is target and if you're target relatedEntity is source, then we should rename this prop to `entityOnOtherEnd`. Thoughts?

The first name changed. `relatedEntity` stayed, and it got a comment that says which end it is.

> General coding practice question and you don't have to change anything for this PR but for the going forward coding sessions, should we stop refining types like you've done here? That is, why do `Pick<RelationshipRow, 'fromId' | 'toId'>` instead of just doing `RelationshipRow`? Why declare unnecessary custom types which are just sub types of main schema defintions?

This is now item 15 of the [[08-ai-coding-harness/coding-standards|coding standards]]: take the whole type, not a cut of it.

> nit; rename `RelationshipListRows` to `ListedRelationshipRows` to make it similar to `TargetedRelationshipRow`?

"Listed" means "it is in a list", and this type is the list. The agent proposed `ListRelationshipDetailRows`.

> Left some minor comments. Let me know what you think. Feel free to commit and push to what you already agree upon.

**Card:** "Keep the first, my name for the second": `relatedEntity` stays, and the agent's name wins.

**Verify:**

```bash
pnpm turbo typecheck lint test --force --output-logs=errors-only
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

Expected: Synergy has **228** unit tests (+11) and **261** integration tests (+2). The other numbers are the same.

**Take the code of this step:**

```bash
git fetch https://github.com/mehtapratik/sidekick.git 4b4175c4d7801408ab86a88ce131b16cfcbfeaa5
git restore --source=FETCH_HEAD --staged --worktree -- . ':!content'
```

---

# Step 4 — "State" becomes "availability" (row 2)

**The problem.** A note has a link to a plan, and you delete the plan. The list of links answered `"state": "deleted"` on the link. But the link is alive, and the plan is deleted. A screen that hides the row hides the one fact that the author must see.

**Card:** "Rename and move it, Claude writes it".

**Prompt for the agent** (written afterwards, as in step 3):

```md
Rename the "state" of a relationship to the "availability" of an entity, in
packages/platform/synergy. One pull request, no migration.

1. `RelationshipState` becomes `EntityAvailability`, `RELATIONSHIP_STATES` becomes
   `ENTITY_AVAILABILITIES`, `decideRelationshipState` becomes `decideEntityAvailability`, and
   `otherEndState` becomes `otherEndAvailability`. Rename the files too, with `git mv`.
2. In the JSON of GET /api/synergy/entities/:id/relationships, move the field from the link into
   `relatedEntity`, with the name `availability`.
3. The four values and the rule that decides them stay as they are.
4. The word "state" stays free for the link's own `no_longer_linked`. Correct the word list in D277.
   Old lesson pages keep the old names.
```

**What changes.** The type is in `packages/platform/synergy/src/contracts/entity-availability.ts`:

```ts
/**
 * What this caller may see of an entity, decided on the server before any
 * resolver runs: `live` (everything), `unknown` (no provider registered the
 * entity's type; shown like `locked`), `locked` (the caller lacks the type's
 * entitlement) or `deleted`. It belongs to the entity, not to the link that
 * points at it: a live link can point at a deleted entity.
 */
export const ENTITY_AVAILABILITIES = [
   'live',
   'unknown',
   'locked',
   'deleted',
] as const;

/** An entity's availability to the caller. One of `ENTITY_AVAILABILITIES` values. */
export type EntityAvailability = (typeof ENTITY_AVAILABILITIES)[number];
```

And the JSON:

```diff
 {
    "role": "solo",
-   "state": "deleted",
    "relatedEntity": {
       "displayName": "Old plan",
       "status": "active",
+      "availability": "deleted"
    }
 }
```

**Pratik's review:**

> I don't have any comments for 116. Please fix the merge conflict and have the PR ready to merge.

**Verify:** the commands of step 3. Expected: the same numbers as after step 3.

**Take the code of this step:**

```bash
git fetch https://github.com/mehtapratik/sidekick.git 9635f7e4e691bcd752bc353d7f9f8dc71d7ada65
git restore --source=FETCH_HEAD --staged --worktree -- . ':!content'
```

---

# Step 5 — Vertical slices (rows 12, 13 and 15)

**The problem.** To read "create a relationship", you opened a handler in `api/`, a part of `repository/relationships.ts` (1,500 lines), the plan files, a contract and a table. Five folders, for one operation.

**The discussion.** The agent first proposed to slice only the largest noun. Pratik refused two systems in one package:

> My intention behind setting the folder structure and writing the code in Synergy by vertical slices is that this is going to establish the foundation for everything that we do next. so I either want to have a horizontal slices or vertical slices, but not both. The vertical slices I'm going for is by feature that will be a main folder. So for example, relationships will be one folder. Inside that, each endpoint would be its own file or folder. Let's say create relationship or rename relationship or list relationships. All those will be its own file. And all the shared artifact will go inside a common folder inside the relationships folder. So the contracts, the helper method, the utilities, all those things will live inside there. So that between the artifacts that are shared between the multiple endpoints are located inside that shared folder. That is what I'm thinking. What do you think?

> ```
> synergy-root
> -> src
>   -> db
>        -> migrations
>        -> schema.ts
>    -> relationship
>       -> commons
>          - types.ts
>          - facade.ts
>          - utils.ts
>       -> db-schema
>          relationships.ts
>          relationship-types.ts
>       - create-relationship.ts
>       - edit-relationship.ts
>    -> tag
>    -> entity
>    -> version-history
> ```
>
>
>
> Above is the example of layout I am think of. Of course, based what we agree we can change it.

> So in this new architecture or the design pattern, every code that we write will begin with same folder, and same file that we are writing in, unless second or third file starts using it, at which point we promote it into a commons folder or move it out of a noun folder if it's more global and used across multiple nouns. So in that way, we only promote an artifact that are truly reused. Otherwise, everything remains local. And there is no separation of concern horizontally. In other words, everything that is needed for creating relationship including contract, its repository, its API shape, its transforming to row to API shape methods, all those will go into same file.

The last message is the rule: code starts in the file that needs it, and it moves up only when a second user needs it. It is now [[D332]].

| Who uses the code | Where it lives |
| --- | --- |
| One operation | `<noun>/<operation>.ts` |
| Two or more operations of one noun | `<noun>/commons/` |
| Two or more nouns | `src/commons/` |
| Two or more packages | `@sidekick/core` |

**One exception.** A contract that the browser needs stays in `commons/contracts/`, and not in the file of the operation. We tried it the other way: the build of the login page failed with 16 errors, because the browser then loads the database code.

Then Pratik gave the work away:

> You agree with this? I agree with your decision of doing this with your help. You take care of entire work on my behalf and restructure it. And then I'll merge that PR and take one final look on my own and raise one more PR on my own which you will be reviewing on my behalf.

> Instead of you doing this work yourself, I recommend kicking off subagent (Opus 5.5 High) to do this work on your behalf. That way, you're free to discuss remaining rows with me.

**Prompt for the agent.** [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/03-agent-briefs#A. One folder for each noun, one file for each operation|Brief A]]: the start message, the brief, the proof script and the review.

**What changes.** 383 declarations got a new place. [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/04-where-the-code-moved|Where the code moved]] has the full table. Two lint rules keep the layout: `sidekick/no-cross-slice-imports` and the import rules of the package.

**Verify.** Nobody can review a move of 169 files line by line. So a script compared each declaration before and after:

```bash
node <briefs>/same-code.cjs . packages/platform/synergy 9635f7e 8a8e968
```

Use your own commits in place of the two. Expected for ours: 378 the same, 3 with only another comment, 2 with a new return type, 0 gone, 0 new. Then run the commands of step 3. Expected: the lint plugin has **66** tests (+36), and the other numbers are the same.

**The merge:**

> Once you're done with review of 117, feel free to merge it on my behalf

**Take the code of this step:**

```bash
git fetch https://github.com/mehtapratik/sidekick.git 8a8e968491d2a59be9d8c211cee234a1963f78a4
git restore --source=FETCH_HEAD --staged --worktree -- . ':!content'
```

---

# Step 6 — One endpoint definition (rows 14 and 16)

**The problem.** Each of the 20 handlers checked the id, parsed the body, caught the errors and made the answer. This is `rename-tag.ts` after step 5:

```ts
/**
 * `PATCH /api/synergy/tags/:id` with `{ "name": "machine-learning" }`: renames
 * the tag on every entity that has it, and answers the tag. The name it already
 * has answers 200 and writes nothing (D272); a name that another tag in use has
 * answers 409 `tag_name_in_use` (D329). It names no entity, so it needs no
 * entitlement (D324). Another user's id and an id that never existed answer 404.
 */
export const renameTagHandler: ApiHandler<TagRouteParams> =
   async function handleRenameTag({ tx, req, params, caller }) {
      const { id } = params;
      if (z.uuid().safeParse(id).error) {
         return createErrorResponse(
            SYNERGY_ERROR_CODE.NOT_FOUND,
            HTTP_STATUS.NOT_FOUND,
         );
      }

      const parsed = await parseRequestBody(req, tagNameRequestSchema);
      if (!parsed.ok) {
         return parsed.response;
      }

      try {
         const tag = await renameTag(tx, {
            id,
            name: parsed.data.name,
            actor: identifyActor(caller),
         });

         return Response.json(toTag(tag));
      } catch (error) {
         return createSynergyErrorResponse(error);
      }
   };
```

**The discussion.** The agent proposed helpers that each handler calls. Pratik saw the hole in it:

> ```ts
> export const saveNoteHandler: SynergyHandler = async function handleSaveNote({
>    context, req, params,
> }) {
>    const { id } = parseRouteParams(params, idParamsSchema);            // throws 404
>    const request = await parseRequestBody(req, saveNoteRequestSchema); // throws 400
>
>    const note = await updateNote(context, id, request);                // throws 409
>    await saveEntityRefs(context, { entityId: id, refs: extractRefs(request.body), … });
>
>    return Response.json(note);
> };
> ```
>
> Your approach relies on the fact that developer remembers to use helper methods you created. For example, there is no stopping from developer writing their own code to parse parameters instead of using `parseRouteParams`. Moreover, the order in which these methods will be used will also lead to inconsistant implementation. For instance, soneone may parse body first and then param and that will result in subtle behavioral changes. I suggest we do combination of two things:
>
> A higher order function like `with RLS` for most common types of handlers, e.g. withCreateHandler, withReadHandler, withSaveHandler, withListHandler and so on. We standardize everything inside these methods and write linter rule for every exported handler to use these higher order functions. Where allowed, developers may pass options to change the the behavior of these higher order functions. For example: options.withUserLock, options.deletionConfirmed, etc. What do you think of this approach?

The aim is right, and it became the design. Two details changed in the discussion:

- **One wrapper, not one for each type.** Of the 20 endpoints, 4 answer 201, 2 have an ETag, 3 replay, and 1 reads an `Idempotency-Key`. "Create" or "read" decides almost nothing, so the definition says what the endpoint needs.
- **No option for the lock.** A developer can forget an option. So the guard reads the HTTP method: each method except `GET` and `HEAD` takes the lock.

> This higher order function takes care of synergy endpoints only. How about other features? Do we have to create same for each feature?

No. The app has two functions, and a new feature adds none: `defineEndpoint` in core, and `defineEntityEndpoint` in Synergy for each endpoint that works with entities.

> What about HTTP method specific checks and routes such as eTags, create or reply, idempotency check etc? How will `defineSynergyEndpoint` know which to run when?

The wrapper does a check only when the check needs no knowledge of the operation. `etag: true` is in the definition. A replay needs the rows, so it stays in the operation.

> I agree with your proposal for higher order functions as well. Feel free to kick of an agent for that as well - Opus 5.5 High.

**Prompt for the agent.** [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/03-agent-briefs#B. One way to write an endpoint, and one context|Brief B]], section 4 (PR A), and the messages below it.

**What changes.** The same endpoint after this step:

```ts
/**
 * `PATCH /api/synergy/tags/:id` with `{ "name": "machine-learning" }`: renames
 * the tag on every entity that has it, and answers the tag. The name it already
 * has answers 200 and writes nothing (D272); a name that another tag in use has
 * answers 409 `tag_name_in_use` (D329). It names no entity, so it needs no
 * entitlement (D324). Another user's id and an id that never existed answer 404.
 */
export const renameTagEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: tagNameRequestSchema,
   async handle({ context, params: { id }, body: { name } }): Promise<Tag> {
      const tag = await renameTag(context.tx, {
         id,
         name,
         actor: context.actor,
      });

      return toTag(tag);
   },
});
```

- The order of the checks is in one place: `defineEndpoint` in `packages/foundation/core/src/api/endpoint.ts` ([[D333]]).
- An expected failure is thrown as an `ApiError`, from any depth ([[D334]]). The guard makes the answer and rolls back.
- `withApiGuard` takes only an `Endpoint`. A plain function is a type error, so nobody can skip the steps.
- The registry binds the linkable types one time, in `withSynergyContext`. The 12 route files that passed them do not any more.

**Verify:** the commands of step 3. Expected: core has **83** unit tests (+39) and **51** integration tests (+6). Synergy has **223** unit tests (−5) and the registry **5** (−1): the tests of the removed helpers went with them, and core tests the wrapper one time. No integration test of Synergy, notes or tasks is gone.

**Take the code of this step:**

```bash
git fetch https://github.com/mehtapratik/sidekick.git d4308918d325d9fad1c86c7aaeaa3a4582e637a6
git restore --source=FETCH_HEAD --staged --worktree -- . ':!content'
```

---

# Step 7 — One context (row 14)

**The problem.** `tx`, `actor`, `linkableTypes` and `enabledFeatures` went through almost every function. Pratik's first idea in step 1 was a store that each function can read. The answer was no: with a store, a signature does not show what a function needs, and each test must fill the store first.

**The decision.** One object, passed by hand ([[D335]]): a function that writes takes `context` first. A function that only reads rows takes `tx`. So the signature tells you which functions write, or ask what the caller may see.

File: `packages/platform/synergy/src/commons/context.ts`.

```ts
import type { TxContext } from '@sidekick/core/db';

import type { Actor } from './actor';
import type { LinkableTypes } from './linkable-type';

/** What decides which entities a caller may see and link (decideEntityAvailability) */
export interface EntityAccess {
   /** The registry's map of linkable types */
   linkableTypes: LinkableTypes;
   /** The caller's enabled feature keys */
   enabledFeatures: ReadonlyArray<string>;
}

/**
 * Who does the work, in which transaction, and what they may see: what every
 * endpoint made by defineEntityEndpoint gets as its context (D335). A function
 * that writes, or whose answer depends on the caller, takes it as its first
 * argument. A function that only reads rows takes `tx`, and a pure decision
 * takes only the part it reads (EntityAccess).
 */
export interface SynergyContext extends TxContext, EntityAccess {
   /** The user who owns the data */
   userId: string;
   /** Who the rows and events of a write name as the writer */
   actor: Actor;
}
```

**Prompt for the agent.** Section 5 (PR B) of [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/03-agent-briefs#B. One way to write an endpoint, and one context|brief B]].

**What changes.** The same endpoint again:

```ts
/**
 * `PATCH /api/synergy/tags/:id` with `{ "name": "machine-learning" }`: renames
 * the tag on every entity that has it, and answers the tag. The name it already
 * has answers 200 and writes nothing (D272); a name that another tag in use has
 * answers 409 `tag_name_in_use` (D329). It names no entity, so it needs no
 * entitlement (D324). Another user's id and an id that never existed answer 404.
 */
export const renameTagEndpoint = defineEntityEndpoint({
   params: idParamsSchema,
   body: tagNameRequestSchema,
   async handle({ context, params: { id }, body: { name } }): Promise<Tag> {
      const tag = await renameTag(context, { id, name });

      return toTag(tag);
   },
});
```

62 parameters and fields are gone, and 117 lines that passed them on.

**Verify:** the commands of step 3. Expected: the same numbers as after step 6, and no changed assertion.

**Take the code of this step:**

```bash
git fetch https://github.com/mehtapratik/sidekick.git b0e36a9bdd139a79f3bd48c44730d300dae8a492
git restore --source=FETCH_HEAD --staged --worktree -- . ':!content'
```

---

# Step 8 — The small changes (groups 1 and 2)

> How many rows are left to discuss in review recommendation?

The rows that were left went into three groups, with one message and one card for each group.

**Group 1: rows 5, 6, 7, 9, 10 and 11. Card:** "Accept all".

**Group 2: rows 8, 17, 18 and 23 (with 26).** Two of them needed a discussion first. Row 17 is about a link mark without an id. Row 23 is about a feature that forgets a call:

> > links: toContentLinks(request),
>
> what if the link was created in links panel? How will that be recognized?
>
> > The server cannot see this mistake
>
> Doesn't server have contentSeq for this exact reason so it can reject the save coming from stale baseline?

- A link from the panel is `attached`, and a link in the text is `mentioned`. A save changes only `mentioned`, so it does not touch a link from the panel.
- `contentSeq` finds old **content**. It cannot find an old **app**, and the next message asks what that is:

> > For a link that exists, a save changes only mentioned. The mark in the text carries the id of the link, so the save finds the same row and makes no second link.
>
> I am referring to a scenario where you just create a note, open links panel and link to a target task. In this case, note has to be created first before link panel can create relationship between current note and task. How will that workflow work?
>
> | Step | Old content | Old app |
> | --- | --- | --- |
> | 1 | Laptop and phone open the note at 7 | Laptop saves a new kind of mark, and the note is at 7 |
> | 2 | Laptop saves, and the note is at 8 | Phone opens the note and gets the newest text and 7 |
> | 3 | You type on the phone, and it saves with baseline 7 | The old editor does not know the mark and shows an empty page |
> | 4 | 7 is not 8: the server answers 409 | You type "Hi", and the phone saves "Hi" with baseline 7 |
> | 5 | The text is safe | 7 is 7: the server accepts, and the old text is gone |
>
> 7 and 8 is content baseline here, correct? Not app versions. What is old app? What do you mean by old app?
>
> Moreover, if I remember ocrrectly, when laptop adds mark, it will bump the `entity_index` version to 8. Next time when phone opens, if it gets newest text, newest text will always come with contentSeq of 8, isn't it? There will never be a scenario where you get new text from notes table but get old version entity_index. Because, if I am not wrong, both queries run from same transactions.

An old app is the old JavaScript in a tab that stays open after a deploy. It gets the newest text and the newest `contentSeq`. But its editor does not know a new kind of mark, so it shows an empty page, and the next save erases the text. The server cannot see that. This became the editor rule [[D338]].

**Card:** "All four, the agent does them".

> > There is one gap. The sandbox refuses a note without a title, so you could not link a new note before you type one. Taxila must accept an empty title. The plan does not describe this flow, so I add it to task 4.12 of the Taxila plan.
>
> Every note is created with in UI with default title of some sort, e.g. `Title of the note' etc.

> We're done for the day. Please kick-off agents, review their PRs, give feedback, and merge the changes for all agreed changes upto Group 2.

**Prompt for the agent.** [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/03-agent-briefs#C. The small changes, one create and one save|Brief C]], PR C.

**What changes.** Nine parts:

| Part | Row |
| --- | --- |
| The policy helper `createOwnRowsPolicy` moves from Synergy to core, and notes and tasks use it | 10 |
| Two policies of core compare uuids and not text, in migration `0011`. With 5,000 users, one read went from 11 ms to 0.1 ms | 10 |
| `withUserOnlyData` goes into `withRLS`, its one caller | 9 |
| Each `GET` runs in a read-only transaction that sees one moment ([[D336]]) | 18 |
| Lint: the route of a feature must name its `feature` | 5 |
| `requireScope` stays, and its comment says when it starts to refuse | 6 |
| The guard answers `{ "code": "…" }`, as every other error | B15 |
| `api.request` logs the code of the error | 8, 26 |
| A link mark without an id makes the save fail with 400. Before, the save removed the link | 17 |

The read-only transaction is one option in `packages/foundation/core/src/db/rls.ts`:

```ts
/**
 * Opens a transaction as the given user, so RLS filters every query to that
 * user's rows, and runs fn in it. The only public way into user data.
 */
export async function withRLS<T>(
   userId: string,
   fn: RlsTxHandler<T>,
   options: RlsOptions = {},
): Promise<T> {
   return getUnsafeDb().transaction(
      async (tx) => {
         // is_local = true: the user ends with the transaction, so it can't leak
         // to the next request on the pooled connection
         await tx.execute(
            sql`select set_config('app.current_user_id', ${userId}, true)`,
         );
         // Before fn touches a row, so two of the user's requests can't take
         // locks in opposite orders and deadlock
         if (options.lockUser) {
            await lockCurrentUser(tx);
         }
         return fn(tx);
      },
      options.readOnly
         ? { isolationLevel: 'repeatable read', accessMode: 'read only' }
         : undefined,
   );
}
```

**Migrate your own database** after this step. The test database gets each migration by itself, but yours does not:

```bash
pnpm db:migrate
```

**Verify:** the commands of step 3. Expected: Synergy **224** unit tests (+1), the lint plugin **69** (+3), core **53** integration tests (+2), notes **82** (+1). Some assertions change on purpose, and [#121](https://github.com/mehtapratik/sidekick/pull/121) names each one.

**Take the code of this step:**

```bash
git fetch https://github.com/mehtapratik/sidekick.git 31204d4e24eaf405910bbec4e8d9c8a457b0e3e4
git restore --source=FETCH_HEAD --staged --worktree -- . ':!content'
```

---

# Step 9 — One call creates and one call saves (row 23)

**The problem.** To create a note, the feature made three calls: `createOrReplay`, `registerEntity` and `saveEntityRefs`. A feature that forgets the last one stores a text whose links Synergy does not know. Nothing fails, and the links are not there.

**The decision.** `createEntity` and `saveEntity` require `refs` ([[D337]]). An entity without rich text writes `'none'`, so the author must think about it one time. The card of step 8 also decided this.

**Prompt for the agent.** [[04-phases/03-synergy/00-lessons/lesson-14-synergy-refactor/03-agent-briefs#C. The small changes, one create and one save|Brief C]], PR D.

**What changes.** File: `packages/platform/synergy/src/create-entity.ts`.

```ts
/**
 * Creates an entity: registers it in Synergy, lets the feature insert its own
 * row, and saves what its content refers to, all in the endpoint's transaction
 * (D337). The notes package calls it from its create endpoint:
 *
 * ```ts
 * const { id, title, body } = request;
 *
 * return createEntity(context, {
 *    id,
 *    provider: FEATURE_KEY,
 *    type: ENTITY_TYPE.NOTE,
 *    displayName: title,
 *    title,
 *    refs: toRefsToSave(request), // a task passes 'none'
 *    find: () => findNote(context.tx, id),
 *    matches: (stored) =>
 *       stored.title === title && isDeepStrictEqual(stored.body, body),
 *    insert: ({ contentSeq }) => insertNote(context, request, contentSeq),
 * });
 * ```
 *
 * Safe to repeat (D272): a repeated id gives the stored row when `matches`
 * says it is the same, and throws `id_in_use` when it is not. The refs are
 * saved also for a replay, because two texts can be equal while the
 * relationships they create differ: saveEntityRefs compares them.
 * @param context The endpoint's SynergyContext (D335)
 * @param payload The entity's names, its refs, and how to find, compare and insert the feature's row
 * @returns The feature's row, new or stored
 */
export async function createEntity<Row>(
   context: SynergyContext,
   payload: CreateEntityPayload<Row>,
): Promise<Row> {
   const { refs, find, matches, insert, ...registration } = payload;

   const row = await createOrReplay({
      find,
      matches,
      create: async () => insert(await registerEntity(context, registration)),
   });

   if (refs !== 'none') {
      await saveEntityRefs(context, {
         entityId: registration.id,
         refs,
         isNewVersion: false,
      });
   }

   return row;
}
```

And this is all that the notes write to create a note, in `packages/features/_sandbox/notes/src/server.ts`:

```ts
/**
 * `POST /api/sandbox/notes`: creates a note with its entity in Synergy and the
 * links its body declares (createEntity), in the guard's transaction. Answers
 * 201 with the note.
 *
 * Repeat-safe (D272): a repeated id answers 201 with the stored note and writes
 * nothing when the title, the body and every new link it sends match what is
 * stored; otherwise it answers 409 `id_in_use`.
 */
export const createNoteEndpoint = defineEntityEndpoint({
   body: createNoteRequestSchema,
   status: HTTP_STATUS.CREATED,
   async handle({ context, body: request }): Promise<Note> {
      const { id, title, body } = request;

      return createEntity(context, {
         id,
         provider: FEATURE_KEY,
         type: ENTITY_TYPE.NOTE,
         displayName: title,
         title,
         refs: toRefsToSave(request),
         find: () => findNote(context.tx, id),
         matches: (stored) =>
            stored.title === title && isDeepStrictEqual(stored.body, body),
         insert: ({ contentSeq }) => insertNote(context, request, contentSeq),
      });
   },
});
```

A feature makes four calls now: `createEntity`, `saveEntity`, `deleteEntity` and `getEntity`.

**Verify:** the commands of step 3. Expected: Synergy **225** unit tests (+1) and **262** integration tests (+1, and 1 skipped).

**Take the code of this step:**

```bash
git fetch https://github.com/mehtapratik/sidekick.git fdddd6a3f7269a12a117fc7e2cc8ed9cc2d908b7
git restore --source=FETCH_HEAD --staged --worktree -- . ':!content'
```

---

# Step 10 — The rows that need no code (group 3)

Rows 19, 20, 21, 22, 24, 25 and 27. **Card:** "As written, Claude does it".

The review session wrote this pull request itself ([#119](https://github.com/mehtapratik/sidekick/pull/119)). It changes only docs:

- The [[03-system-design/functional-design/04-synergy/00-overview|Synergy overview]]: a replay answers what was stored, and no event tells that a mention changed.
- The Taxila plan: Taxila stores the text of each version, and a new note gets a default title.
- The backlog: B42, a backup before the first real note.
- The editor rule [[D338]].

**Verify:** nothing to run. Each row of your list has a result.

---

# Step 11 — The final check

```bash
pnpm turbo typecheck lint test build --force --output-logs=errors-only
pnpm prettier:check
pnpm turbo test --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
pnpm test:integration --force --output-logs=full 2>&1 | sed 's/\x1b\[[0-9;]*m//g' | grep -E "Tests "
```

Expected: every task passes, and the numbers are:

| | core | synergy | lint plugin | registry | notes | tasks |
| --- | --- | --- | --- | --- | --- | --- |
| Unit | 83 | 225 | 69 | 5 | | |
| Integration | 53 | 262 (1 skipped) | | | 82 | 14 |

Compare your code with ours:

```bash
git fetch https://github.com/mehtapratik/sidekick.git 9b69404022e718c02d467ebca177c92fe326cf17
git add -A && git diff --cached --stat FETCH_HEAD -- . ':!content'
```

- **Way C:** no output.
- **Way B:** two files, `meta/0011_snapshot.json` and `meta/_journal.json`. They have a random id and the time of your migration.
- **Way A:** your agent's code. The numbers of the tests can be different too. The integration tests are the contract: take ours from the commit and run them on your code.

Commit your work:

```bash
git commit -m "refactor(synergy): one file for each operation, one definition for each endpoint"
```

---

# How we ran the agents

These prompts did not decide any code. They show how one person keeps several agents at work.

**Stop for the night, and move the session off the laptop:**

> Can you move this session to cloud so I can close the laptop?

**Keep the work going when a usage limit stops it:**

> We're about to run out of session limit. When it resets, please resume the agents that you started, have them finish their work, you can review their PRs, submit them feedback and merge the code when changes look good. Keep doing this until all agreed changes are merged.

What worked:

1. **One session decides, and another one writes.** The discussion of the next row goes on while the code of the last one is written.
2. **The brief has the reasons, the traps and the checks.** The worker asked few questions, and it found mistakes in the brief, because the brief said what must be true.
3. **The reviewer runs the checks again**, and does not trust the report. It compares the list of changed assertions with its own list.
4. **Say "merge it" one time, and say for what.** Pratik gave that permission for named pull requests, and not for all of them.
