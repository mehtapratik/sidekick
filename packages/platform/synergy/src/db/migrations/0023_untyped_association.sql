-- A link without a type is an association (D325): "@Fix sink" in a daily note
-- mentions the task, it does not depend on it. Runs as the migration role,
-- which bypasses RLS.
UPDATE relationship_types
SET
   kind = 'association',
   updated_at = now()
WHERE source_key = 'untyped';