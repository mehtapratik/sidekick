CREATE TABLE "relationships" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text DEFAULT 'solo' NOT NULL,
	"from_id" uuid NOT NULL,
	"to_id" uuid NOT NULL,
	"label" text,
	"type" text DEFAULT 'untyped' NOT NULL,
	"to_version" integer NOT NULL,
	"to_revision" integer NOT NULL,
	"cited" boolean DEFAULT false NOT NULL,
	"mentioned" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"deleted_at" timestamp with time zone,
	"deletion_batch_id" uuid,
	CONSTRAINT "relationships_role_check" CHECK ("relationships"."role" = 'solo'),
	CONSTRAINT "relationships_snapshot_check" CHECK ("relationships"."to_version" > 0 AND "relationships"."to_revision" >= 0),
	CONSTRAINT "relationships_live_check" CHECK ("relationships"."deleted_at" IS NOT NULL OR "relationships"."cited" OR "relationships"."mentioned"),
	CONSTRAINT "relationships_actor_kind_check" CHECK ("relationships"."actor_kind" IN ('human', 'system', 'agent', 'api_key')),
	CONSTRAINT "relationships_actor_id_check" CHECK (("relationships"."actor_kind" = 'system') = ("relationships"."actor_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "relationships" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_from_id_entity_index_id_fk" FOREIGN KEY ("from_id") REFERENCES "public"."entity_index"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_to_id_entity_index_id_fk" FOREIGN KEY ("to_id") REFERENCES "public"."entity_index"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_type_relation_types_source_key_fk" FOREIGN KEY ("type") REFERENCES "public"."relation_types"("source_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "relationships_to_id_idx" ON "relationships" USING btree ("to_id");--> statement-breakpoint
CREATE INDEX "relationships_from_id_idx" ON "relationships" USING btree ("from_id");--> statement-breakpoint
CREATE INDEX "relationships_user_id_type_idx" ON "relationships" USING btree ("user_id","type");--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_kind_check" CHECK ("outbox"."kind" IN ('entity.created', 'entity.content_saved', 'entity.version_bumped', 'entity.status_changed', 'relationship.created', 'relationship.updated', 'relationship.cited', 'relationship.uncited', 'relationship.deleted'));--> statement-breakpoint
CREATE POLICY "relationships_own_rows" ON "relationships" AS PERMISSIVE FOR ALL TO public USING ("relationships"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("relationships"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);

--> statement-breakpoint

-- Tombstones visible (D66), as for entity_index (0003): the policy above
-- compares only user_id, and these triggers hold the soft-delete rules for
-- every writer. FORCE makes the policy bind the table owner too.
ALTER TABLE relationships FORCE ROW LEVEL SECURITY;

-- Soft delete only: a DELETE is refused unless its transaction opts in with
-- SET LOCAL app.allow_hard_delete = 'true' (erasure). Core's shared function.
CREATE TRIGGER no_hard_delete_relationships
   BEFORE DELETE ON relationships
   FOR EACH ROW EXECUTE FUNCTION enforce_soft_delete();

-- A tombstone can be restored, but not otherwise updated. Synergy's own
-- function (0000), not core's block_update_on_deleted, which refuses restores.
CREATE TRIGGER no_update_deleted_relationships
   BEFORE UPDATE ON relationships
   FOR EACH ROW EXECUTE FUNCTION synergy_block_update_on_deleted();
