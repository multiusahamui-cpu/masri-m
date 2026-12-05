ALTER TABLE "customers" ADD COLUMN "avatar_key" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "avatar_updated_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "gender" varchar(8);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "birth_place" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "domicile_same_as_id" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "domicile_address" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "domicile_village" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "domicile_district" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "domicile_city" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "domicile_province" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "domicile_postal_code" varchar(10);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "geo_lat" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "geo_lng" numeric(9, 6);--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "geo_accuracy_m" integer;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "geo_captured_at" timestamp with time zone;