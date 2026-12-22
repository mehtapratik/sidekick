CREATE TABLE "entity_mentions" (
	"user_id" uuid NOT NULL,
	"entity_id" uuid NOT NULL,
	"relationship_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entity_mentions_entity_id_relationship_id_pk" PRIMARY KEY("entity_id","relationship_id")
);
--> statement-breakpoint
ALTER TABLE "entity_mentions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "entity_mentions" ADD CONSTRAINT "entity_mentions_user_id_profiles_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_mentions" ADD CONSTRAINT "entity_mentions_entity_id_entity_index_id_fk" FOREIGN KEY ("entity_id") REFERENCES "public"."entity_index"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "entity_mentions" ADD CONSTRAINT "entity_mentions_relationship_id_relationships_id_fk" FOREIGN KEY ("relationship_id") REFERENCES "public"."relationships"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "entity_mentions_relationship_id_idx" ON "entity_mentions" USING btree ("relationship_id");--> statement-breakpoint
CREATE POLICY "entity_mentions_own_rows" ON "entity_mentions" AS PERMISSIVE FOR ALL TO public USING ("entity_mentions"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid) WITH CHECK ("entity_mentions"."user_id" = nullif(current_setting('app.current_user_id', true), '')::uuid);

--> statement-breakpoint

-- Hard delete, non-syncable (as idempotency_keys, 0016): no soft-delete
-- triggers, because each save deletes the rows its content no longer mentions.
-- FORCE makes the policy bind the table owner too (see 0003).
ALTER TABLE entity_mentions FORCE ROW LEVEL SECURITY;