ALTER TABLE "outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "anchored_text" text;--> statement-breakpoint
ALTER TABLE "relationships" ADD COLUMN "anchor_removed_in_version" integer;--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_kind_check" CHECK ("outbox"."kind" IN ('entity.created', 'entity.content_saved', 'entity.version_bumped', 'entity.status_changed', 'relationship.created', 'relationship.updated', 'relationship.attached', 'relationship.detached', 'relationship.deleted', 'relationship.snapshot_moved', 'relationship.anchor_removed', 'relationship.anchor_restored'));--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_anchor_check" CHECK ((
            ("relationships"."anchored_text" IS NULL OR "relationships"."to_id" IS NOT NULL)
            AND
            ("relationships"."anchor_removed_in_version" IS NULL OR "relationships"."anchored_text" IS NOT NULL)
         ));