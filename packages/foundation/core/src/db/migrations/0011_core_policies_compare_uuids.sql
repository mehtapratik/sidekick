-- The first two policies compared ids as text. Postgres cannot use an index on
-- a uuid column for that, so every read scanned the whole table. They now have
-- the condition every other table has (src/db/policies.ts).
-- nullif: once a withRLS transaction ends, its pooled connection reads the
-- setting back as '' (not NULL), and ''::uuid would throw.
ALTER POLICY "users_own_profile" ON public.profiles
  USING (id = nullif(current_setting('app.current_user_id', true), '')::uuid)
  WITH CHECK (id = nullif(current_setting('app.current_user_id', true), '')::uuid);
--> statement-breakpoint
ALTER POLICY "users_read_own_entitlements" ON public.user_feature_entitlements
  USING (user_id = nullif(current_setting('app.current_user_id', true), '')::uuid);
