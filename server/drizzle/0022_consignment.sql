CREATE TABLE "consignment_lots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lot_no" varchar(24) NOT NULL,
	"supplier_id" uuid NOT NULL,
	"country_code" varchar(2) NOT NULL,
	"branch_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"unit_cost" numeric(18, 2) NOT NULL,
	"qty_in" integer NOT NULL,
	"qty_sold" integer DEFAULT 0 NOT NULL,
	"qty_returned" integer DEFAULT 0 NOT NULL,
	"return_by" varchar(10),
	"supplier_ref" varchar(64),
	"note" text,
	"created_by" uuid NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consignment_lots_lot_no_unique" UNIQUE("lot_no"),
	CONSTRAINT "consign_lot_qty_ck" CHECK ("consignment_lots"."qty_in" > 0 and "consignment_lots"."qty_sold" >= 0 and "consignment_lots"."qty_returned" >= 0 and "consignment_lots"."qty_sold" + "consignment_lots"."qty_returned" <= "consignment_lots"."qty_in")
);
--> statement-breakpoint
CREATE TABLE "consignment_returns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"return_no" varchar(24) NOT NULL,
	"lot_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"note" text,
	"created_by" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consignment_returns_return_no_unique" UNIQUE("return_no"),
	CONSTRAINT "consign_ret_qty_ck" CHECK ("consignment_returns"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "consignment_sales" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lot_id" uuid NOT NULL,
	"supplier_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"unit_cost" numeric(18, 2) NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"reason" varchar(16) NOT NULL,
	"ref_type" varchar(24),
	"ref_id" text,
	"ref_no" varchar(32),
	"invoice_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "consign_sale_qty_ck" CHECK ("consignment_sales"."qty" > 0)
);
--> statement-breakpoint
ALTER TABLE "consignment_lots" ADD CONSTRAINT "consignment_lots_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_lots" ADD CONSTRAINT "consignment_lots_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_lots" ADD CONSTRAINT "consignment_lots_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_lots" ADD CONSTRAINT "consignment_lots_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_returns" ADD CONSTRAINT "consignment_returns_lot_id_consignment_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."consignment_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_returns" ADD CONSTRAINT "consignment_returns_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_returns" ADD CONSTRAINT "consignment_returns_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_sales" ADD CONSTRAINT "consignment_sales_lot_id_consignment_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."consignment_lots"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_sales" ADD CONSTRAINT "consignment_sales_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_sales" ADD CONSTRAINT "consignment_sales_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_sales" ADD CONSTRAINT "consignment_sales_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consignment_sales" ADD CONSTRAINT "consignment_sales_invoice_id_supplier_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."supplier_invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consign_lot_product_idx" ON "consignment_lots" USING btree ("product_id","country_code");--> statement-breakpoint
CREATE INDEX "consign_lot_supplier_idx" ON "consignment_lots" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "consign_sale_supplier_idx" ON "consignment_sales" USING btree ("supplier_id","invoice_id");--> statement-breakpoint
CREATE INDEX "consign_sale_ref_idx" ON "consignment_sales" USING btree ("ref_type","ref_id");