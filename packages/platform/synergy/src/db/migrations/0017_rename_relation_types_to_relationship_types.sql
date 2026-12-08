ALTER TABLE "relation_types" RENAME TO "relationship_types";--> statement-breakpoint
ALTER TABLE "relationship_types" RENAME CONSTRAINT "relation_types_pkey" TO "relationship_types_pkey";--> statement-breakpoint
ALTER TABLE "relationship_types" DROP CONSTRAINT "relation_types_kind_check";--> statement-breakpoint
ALTER TABLE "relationship_types" DROP CONSTRAINT "relation_types_status_check";--> statement-breakpoint
ALTER TABLE "relationships" DROP CONSTRAINT "relationships_type_relation_types_source_key_fk";
--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_type_relationship_types_source_key_fk" FOREIGN KEY ("type") REFERENCES "public"."relationship_types"("source_key") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "relationship_types" ADD CONSTRAINT "relationship_types_kind_check" CHECK ("relationship_types"."kind" IN ('reference', 'association'));--> statement-breakpoint
ALTER TABLE "relationship_types" ADD CONSTRAINT "relationship_types_status_check" CHECK ("relationship_types"."status" IN 
        ('active', 'deprecated'));--> statement-breakpoint
ALTER POLICY "relation_types_read_all" ON "relationship_types" RENAME TO "relationship_types_read_all";