CREATE TYPE "public"."book_status" AS ENUM('open', 'closed');--> statement-breakpoint
CREATE TYPE "public"."cn_status" AS ENUM('used', 'void');--> statement-breakpoint
CREATE TYPE "public"."order_status" AS ENUM('new', 'verifying', 'on_hold', 'released', 'packed', 'cn_assigned', 'handed_over', 'in_transit', 'delivered', 'exception', 'returned', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('admin', 'manager', 'verifier', 'picker', 'packer', 'dispatch', 'viewer');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" serial PRIMARY KEY NOT NULL,
	"actor_id" integer,
	"action" varchar(64) NOT NULL,
	"entity" varchar(32) NOT NULL,
	"entity_id" varchar(64),
	"data" jsonb,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cn_books" (
	"id" serial PRIMARY KEY NOT NULL,
	"label" text NOT NULL,
	"prefix" varchar(16) DEFAULT '' NOT NULL,
	"first_no" bigint NOT NULL,
	"last_no" bigint NOT NULL,
	"digits" integer NOT NULL,
	"station_id" integer,
	"status" "book_status" DEFAULT 'open' NOT NULL,
	"received_by" integer,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "cn_numbers" (
	"id" serial PRIMARY KEY NOT NULL,
	"cn" varchar(40) NOT NULL,
	"book_id" integer NOT NULL,
	"status" "cn_status" NOT NULL,
	"order_id" integer,
	"void_reason" text,
	"actor_id" integer,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cn_numbers_cn_unique" UNIQUE("cn")
);
--> statement-breakpoint
CREATE TABLE "manifest_items" (
	"id" serial PRIMARY KEY NOT NULL,
	"manifest_id" integer NOT NULL,
	"package_id" integer NOT NULL,
	"scanned_at" timestamp with time zone,
	"scanned_by" integer,
	CONSTRAINT "manifest_items_package_id_unique" UNIQUE("package_id")
);
--> statement-breakpoint
CREATE TABLE "manifests" (
	"id" serial PRIMARY KEY NOT NULL,
	"day" varchar(10) NOT NULL,
	"courier" varchar(32) DEFAULT 'Leopards' NOT NULL,
	"rider_name" text,
	"closed_at" timestamp with time zone,
	"closed_by" integer,
	"close_note" text
);
--> statement-breakpoint
CREATE TABLE "order_lines" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"shopify_line_id" bigint,
	"sku_id" integer,
	"title" text NOT NULL,
	"variant_title" text,
	"barcode" varchar(64),
	"qty_ordered" integer NOT NULL,
	"qty_packed" integer DEFAULT 0 NOT NULL,
	"unit_weight_g" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "orders" (
	"id" serial PRIMARY KEY NOT NULL,
	"shopify_order_id" bigint NOT NULL,
	"shopify_gid" text,
	"number" varchar(32) NOT NULL,
	"status" "order_status" DEFAULT 'new' NOT NULL,
	"financial_status" varchar(32),
	"customer_name" text,
	"phone" varchar(32),
	"email" text,
	"address1" text,
	"address2" text,
	"city" text,
	"province" text,
	"zip" varchar(16),
	"total_pkr" numeric(12, 2),
	"note" text,
	"hold_reasons" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"risk_level" varchar(16),
	"released_manually" boolean DEFAULT false NOT NULL,
	"paid_at" timestamp with time zone,
	"shopify_created_at" timestamp with time zone,
	"shopify_updated_at" timestamp with time zone,
	"fulfilled_in_shopify" boolean DEFAULT false NOT NULL,
	"fulfilment_error" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "orders_shopify_order_id_unique" UNIQUE("shopify_order_id")
);
--> statement-breakpoint
CREATE TABLE "packages" (
	"id" serial PRIMARY KEY NOT NULL,
	"order_id" integer NOT NULL,
	"cn" varchar(40),
	"box_type" varchar(32),
	"expected_weight_g" integer,
	"actual_weight_g" integer,
	"packed_by" integer,
	"station_id" integer,
	"packed_at" timestamp with time zone,
	CONSTRAINT "packages_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "packages_cn_unique" UNIQUE("cn")
);
--> statement-breakpoint
CREATE TABLE "skus" (
	"id" serial PRIMARY KEY NOT NULL,
	"shopify_variant_id" bigint,
	"sku" varchar(64),
	"barcode" varchar(64),
	"title" text NOT NULL,
	"image_url" text,
	"unit_weight_g" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skus_shopify_variant_id_unique" UNIQUE("shopify_variant_id"),
	CONSTRAINT "skus_barcode_unique" UNIQUE("barcode")
);
--> statement-breakpoint
CREATE TABLE "stations" (
	"id" serial PRIMARY KEY NOT NULL,
	"code" varchar(32) NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "stations_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "users" (
	"id" serial PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"badge_code" varchar(64) NOT NULL,
	"pin_hash" text NOT NULL,
	"role" "role" NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "users_badge_code_unique" UNIQUE("badge_code")
);
--> statement-breakpoint
CREATE TABLE "webhook_events" (
	"id" serial PRIMARY KEY NOT NULL,
	"webhook_id" varchar(128) NOT NULL,
	"topic" varchar(64) NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "webhook_events_webhook_id_unique" UNIQUE("webhook_id")
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cn_books" ADD CONSTRAINT "cn_books_station_id_stations_id_fk" FOREIGN KEY ("station_id") REFERENCES "public"."stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cn_books" ADD CONSTRAINT "cn_books_received_by_users_id_fk" FOREIGN KEY ("received_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cn_numbers" ADD CONSTRAINT "cn_numbers_book_id_cn_books_id_fk" FOREIGN KEY ("book_id") REFERENCES "public"."cn_books"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cn_numbers" ADD CONSTRAINT "cn_numbers_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cn_numbers" ADD CONSTRAINT "cn_numbers_actor_id_users_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manifest_items" ADD CONSTRAINT "manifest_items_manifest_id_manifests_id_fk" FOREIGN KEY ("manifest_id") REFERENCES "public"."manifests"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manifest_items" ADD CONSTRAINT "manifest_items_package_id_packages_id_fk" FOREIGN KEY ("package_id") REFERENCES "public"."packages"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manifest_items" ADD CONSTRAINT "manifest_items_scanned_by_users_id_fk" FOREIGN KEY ("scanned_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "manifests" ADD CONSTRAINT "manifests_closed_by_users_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "order_lines" ADD CONSTRAINT "order_lines_sku_id_skus_id_fk" FOREIGN KEY ("sku_id") REFERENCES "public"."skus"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packages" ADD CONSTRAINT "packages_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packages" ADD CONSTRAINT "packages_packed_by_users_id_fk" FOREIGN KEY ("packed_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "packages" ADD CONSTRAINT "packages_station_id_stations_id_fk" FOREIGN KEY ("station_id") REFERENCES "public"."stations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_entity_idx" ON "audit_log" USING btree ("entity","entity_id");--> statement-breakpoint
CREATE INDEX "cn_numbers_order_idx" ON "cn_numbers" USING btree ("order_id");--> statement-breakpoint
CREATE UNIQUE INDEX "manifests_day_courier" ON "manifests" USING btree ("day","courier");--> statement-breakpoint
CREATE INDEX "order_lines_order_idx" ON "order_lines" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "orders_status_idx" ON "orders" USING btree ("status");--> statement-breakpoint
CREATE INDEX "orders_phone_idx" ON "orders" USING btree ("phone");