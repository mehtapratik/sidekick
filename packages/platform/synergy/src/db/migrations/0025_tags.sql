CREATE TABLE "tags" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "tags_name_check" CHECK ("tags"."name" ~ '^[a-z0-9]+(-[a-z0-9]+)*(:[a-z0-9]+(-[a-z0-9]+)*)?$' AND char_length("tags"."name") <= 64),
	CONSTRAINT "tags_actor_kind_check" CHECK ("tags"."actor_kind" IN ('human', 'system', 'agent', 'api_key')),
	CONSTRAINT "tags_actor_id_check" CHECK (("tags"."actor_kind" = 'system') = ("tags"."actor_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "tags" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tag_applications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"tag_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_kind" text NOT NULL,
	"actor_id" uuid,
	"reason" text,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "tag_applications_actor_kind_check" CHECK ("tag_applications"."actor_kind" IN ('human', 'system', 'agent', 'api_key')),
	CONSTRAINT "tag_applications_actor_id_check" CHECK (("tag_applications"."actor_kind" = 'system') = ("tag_applications"."actor_id" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "tag_applications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "tags" ADD CONSTRAINT "tags_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_applications" ADD CONSTRAINT "tag_applications_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_applications" ADD CONSTRAINT "tag_applications_entity_id_entity_index_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity_index"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tag_applications" ADD CONSTRAINT "tag_applications_tag_id_tags_id_fk" FOREIGN KEY ("tag_id") REFERENCES "public"."tags"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tags_user_id_name_key" ON "tags" USING btree ("user_id","name") WHERE "tags"."deleted_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tag_applications_entity_id_tag_id_key" ON "tag_applications" USING btree ("entity_id","tag_id") WHERE "tag_applications"."deleted_at" IS NULL;--> statement-breakpoint
CREATE INDEX "tag_applications_tag_id_idx" ON "tag_applications" USING btree ("tag_id") WHERE "tag_applications"."deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_kind_check" CHECK ("outbox"."kind" IN ('entity.created', 'entity.content_saved', 'entity.version_bumped', 'entity.status_changed', 'entity.deleted', 'relationship.created', 'relationship.updated', 'relationship.attached', 'relationship.detached', 'relationship.deleted', 'relationship.snapshot_moved', 'relationship.anchor_removed', 'relationship.anchor_restored', 'entity.tagged', 'entity.untagged', 'tag.renamed'));--> statement-breakpoint
CREATE POLICY "tags_own_rows" ON "tags" AS PERMISSIVE FOR ALL TO public USING ("tags"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("tags"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "tag_applications_own_rows" ON "tag_applications" AS PERMISSIVE FOR ALL TO public USING ("tag_applications"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("tag_applications"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);


--> statement-breakpoint

-- Tombstones visible (D66), as for relationships (0014): the policies above
-- compare only user_id, and these triggers hold the soft-delete rules.
ALTER TABLE tags FORCE ROW LEVEL SECURITY;
ALTER TABLE tag_applications FORCE ROW LEVEL SECURITY;

CREATE TRIGGER no_hard_delete_tags
   BEFORE DELETE ON tags
   FOR EACH ROW EXECUTE FUNCTION enforce_soft_delete();

CREATE TRIGGER no_update_deleted_tags
   BEFORE UPDATE ON tags
   FOR EACH ROW EXECUTE FUNCTION synergy_block_update_on_deleted();

CREATE TRIGGER no_hard_delete_tag_applications
   BEFORE DELETE ON tag_applications
   FOR EACH ROW EXECUTE FUNCTION enforce_soft_delete();

CREATE TRIGGER no_update_deleted_tag_applications
   BEFORE UPDATE ON tag_applications
   FOR EACH ROW EXECUTE FUNCTION synergy_block_update_on_deleted();