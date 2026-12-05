ALTER TABLE "suppliers" ADD COLUMN "partner_type" varchar(16) DEFAULT 'distributor' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "brands" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "region" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "city" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "schemes" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "contact_name" text;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "whatsapp" varchar(32);--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "website" text;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "partner_status" varchar(16) DEFAULT 'prospect' NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "next_follow_up" varchar(10);--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "verified" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "source_url" text;--> statement-breakpoint
ALTER TABLE "suppliers" ADD COLUMN "notes" text DEFAULT '' NOT NULL;