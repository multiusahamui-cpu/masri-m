ALTER TABLE "order_items" ADD COLUMN "backorder_qty" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "is_preorder" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "preorder_eta" varchar(10);--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "stock_ready_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "preorder_enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "preorder_lead_days" integer DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE "products" ADD COLUMN "preorder_limit" integer;