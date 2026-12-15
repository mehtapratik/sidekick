ALTER TABLE "relationships" DROP CONSTRAINT "relationships_role_check";--> statement-breakpoint
ALTER TABLE "relationships" ALTER COLUMN "to_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "relationships" ALTER COLUMN "to_version" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "relationships" ALTER COLUMN "to_revision" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "parent_id" uuid;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "parent_role" text GENERATED ALWAYS AS (CASE WHEN parent_id IS NULL THEN NULL ELSE 'list' END) STORED;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "position" text COLLATE "C";--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_list_key" UNIQUE("id","from_id","type","role");--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_parent_fk" FOREIGN KEY ("parent_id","from_id","type","parent_role") REFERENCES "public"."relationships"("id","from_id","type","role") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "relationships_parent_position_idx" ON "relationships" USING btree ("parent_id","position") WHERE "relationships"."deleted_at" IS NULL;--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_target_check" CHECK ((
            (
               "relationships"."role" = 'list' AND 
               num_nulls("relationships"."to_id", "relationships"."to_version", "relationships"."to_revision") = 3
            )
            OR 
            (
               "relationships"."role" != 'list' AND
               num_nulls("relationships"."to_id", "relationships"."to_version", "relationships"."to_revision") = 0
            )
         ));--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_member_check" CHECK ((
            (
               "relationships"."role" != 'member' AND
               num_nulls("relationships"."position", "relationships"."parent_id", "relationships"."parent_role") = 3
            )
            OR
            (
               "relationships"."role" = 'member' AND
               num_nulls("relationships"."position", "relationships"."parent_id", "relationships"."parent_role") = 0
            )
         ));--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_role_check" CHECK ("relationships"."role" IN ('solo', 'list', 'member'));