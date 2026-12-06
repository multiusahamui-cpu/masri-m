CREATE TABLE "payment_order_items" (
	"spb_id" uuid NOT NULL,
	"invoice_id" uuid NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	CONSTRAINT "payment_order_items_spb_id_invoice_id_pk" PRIMARY KEY("spb_id","invoice_id"),
	CONSTRAINT "spb_item_amount_ck" CHECK ("payment_order_items"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"spb_no" varchar(24) NOT NULL,
	"supplier_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"currency" varchar(3) NOT NULL,
	"amount" numeric(18, 2) NOT NULL,
	"method" varchar(16) NOT NULL,
	"status" varchar(16) DEFAULT 'submitted' NOT NULL,
	"required_approvals" integer DEFAULT 0 NOT NULL,
	"note" text,
	"decision_note" text,
	"bank_name" text,
	"account_no" varchar(40),
	"account_name" text,
	"created_by" uuid NOT NULL,
	"approved_at" timestamp with time zone,
	"paid_at" timestamp with time zone,
	"paid_by" uuid,
	"paid_ref" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_orders_spb_no_unique" UNIQUE("spb_no"),
	CONSTRAINT "spb_amount_ck" CHECK ("payment_orders"."amount" > 0)
);
--> statement-breakpoint
CREATE TABLE "procurement_approvals" (
	"doc_type" varchar(8) NOT NULL,
	"doc_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"decision" varchar(8) NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "procurement_approvals_doc_type_doc_id_user_id_pk" PRIMARY KEY("doc_type","doc_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "purchase_order_items" (
	"po_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"unit_cost" numeric(18, 2) NOT NULL,
	"qty_received" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "purchase_order_items_po_id_product_id_pk" PRIMARY KEY("po_id","product_id"),
	CONSTRAINT "po_item_qty_ck" CHECK ("purchase_order_items"."qty" > 0 and "purchase_order_items"."qty_received" >= 0)
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"po_no" varchar(24) NOT NULL,
	"supplier_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"currency" varchar(3) NOT NULL,
	"status" varchar(20) DEFAULT 'submitted' NOT NULL,
	"expected_date" varchar(10),
	"subtotal" numeric(18, 2) NOT NULL,
	"required_approvals" integer DEFAULT 0 NOT NULL,
	"note" text,
	"decision_note" text,
	"created_by" uuid NOT NULL,
	"approved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_orders_po_no_unique" UNIQUE("po_no")
);
--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD COLUMN "purchase_order_id" uuid;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD COLUMN "match_status" varchar(16);--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD COLUMN "match_note" text;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD COLUMN "attachment_key" text;--> statement-breakpoint
ALTER TABLE "supplier_invoices" ADD COLUMN "attachment_name" text;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD COLUMN "payment_order_id" uuid;--> statement-breakpoint
ALTER TABLE "supplier_payments" ADD COLUMN "shift_id" uuid;--> statement-breakpoint
ALTER TABLE "payment_order_items" ADD CONSTRAINT "payment_order_items_spb_id_payment_orders_id_fk" FOREIGN KEY ("spb_id") REFERENCES "public"."payment_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_order_items" ADD CONSTRAINT "payment_order_items_invoice_id_supplier_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."supplier_invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_orders" ADD CONSTRAINT "payment_orders_paid_by_users_id_fk" FOREIGN KEY ("paid_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "procurement_approvals" ADD CONSTRAINT "procurement_approvals_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_po_id_purchase_orders_id_fk" FOREIGN KEY ("po_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_items" ADD CONSTRAINT "purchase_order_items_product_id_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."products"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_suppliers_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."suppliers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_branch_id_branches_id_fk" FOREIGN KEY ("branch_id") REFERENCES "public"."branches"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "spb_status_idx" ON "payment_orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "po_status_idx" ON "purchase_orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "po_supplier_idx" ON "purchase_orders" USING btree ("supplier_id");