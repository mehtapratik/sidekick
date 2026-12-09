ALTER TABLE "relationships" RENAME COLUMN "cited" TO "attached";--> statement-breakpoint
ALTER TABLE "outbox" DROP CONSTRAINT "outbox_kind_check";--> statement-breakpoint
ALTER TABLE "relationships" DROP CONSTRAINT "relationships_live_check";--> statement-breakpoint
ALTER TABLE "outbox" ADD CONSTRAINT "outbox_kind_check" CHECK ("outbox"."kind" IN ('entity.created', 'entity.content_saved', 'entity.version_bumped', 'entity.status_changed', 'relationship.created', 'relationship.updated', 'relationship.attached', 'relationship.detached', 'relationship.deleted'));--> statement-breakpoint
ALTER TABLE "relationships" ADD CONSTRAINT "relationships_live_check" CHECK ("relationships"."deleted_at" IS NOT NULL OR "relationships"."attached" OR "relationships"."mentioned");