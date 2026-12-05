CREATE TABLE "site_content" (
	"key" varchar(48) NOT NULL,
	"country_code" varchar(2) NOT NULL,
	"lang" varchar(2) NOT NULL,
	"title" text,
	"body" text,
	"items" jsonb,
	"updated_by" uuid,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "site_content_key_country_code_lang_pk" PRIMARY KEY("key","country_code","lang")
);
--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "whatsapp" varchar(32);--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "maps_url" text;--> statement-breakpoint
ALTER TABLE "branches" ADD COLUMN "opening_hours" jsonb;--> statement-breakpoint
ALTER TABLE "site_content" ADD CONSTRAINT "site_content_country_code_countries_code_fk" FOREIGN KEY ("country_code") REFERENCES "public"."countries"("code") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "site_content" ADD CONSTRAINT "site_content_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;