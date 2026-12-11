import {
  pgTable,
  pgEnum,
  serial,
  integer,
  bigint,
  text,
  varchar,
  boolean,
  timestamp,
  jsonb,
  uniqueIndex,
  index,
  numeric,
} from "drizzle-orm/pg-core";

export const roleEnum = pgEnum("role", [
  "admin",
  "manager",
  "verifier",
  "picker",
  "packer",
  "dispatch",
  "viewer",
]);

export const orderStatusEnum = pgEnum("order_status", [
  "new",
  "verifying",
  "on_hold",
  "released",
  "packed",
  "cn_assigned",
  "handed_over",
  "in_transit",
  "delivered",
  "exception",
  "returned",
  "cancelled",
]);

export const cnStatusEnum = pgEnum("cn_status", ["used", "void"]);
export const bookStatusEnum = pgEnum("book_status", ["open", "closed"]);

export const users = pgTable("users", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  badgeCode: varchar("badge_code", { length: 64 }).notNull().unique(),
  pinHash: text("pin_hash").notNull(),
  role: roleEnum("role").notNull(),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const stations = pgTable("stations", {
  id: serial("id").primaryKey(),
  code: varchar("code", { length: 32 }).notNull().unique(),
  name: text("name").notNull(),
});

export const skus = pgTable("skus", {
  id: serial("id").primaryKey(),
  shopifyVariantId: bigint("shopify_variant_id", { mode: "number" }).unique(),
  sku: varchar("sku", { length: 64 }),
  barcode: varchar("barcode", { length: 64 }).unique(),
  title: text("title").notNull(),
  imageUrl: text("image_url"),
  unitWeightG: integer("unit_weight_g").notNull().default(0),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const orders = pgTable(
  "orders",
  {
    id: serial("id").primaryKey(),
    shopifyOrderId: bigint("shopify_order_id", { mode: "number" }).notNull().unique(),
    shopifyGid: text("shopify_gid"),
    number: varchar("number", { length: 32 }).notNull(),
    status: orderStatusEnum("status").notNull().default("new"),
    financialStatus: varchar("financial_status", { length: 32 }),
    customerName: text("customer_name"),
    phone: varchar("phone", { length: 32 }),
    email: text("email"),
    address1: text("address1"),
    address2: text("address2"),
    city: text("city"),
    province: text("province"),
    zip: varchar("zip", { length: 16 }),
    totalPkr: numeric("total_pkr", { precision: 12, scale: 2 }),
    note: text("note"),
    holdReasons: jsonb("hold_reasons").$type<string[]>().notNull().default([]),
    riskLevel: varchar("risk_level", { length: 16 }),
    releasedManually: boolean("released_manually").notNull().default(false),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    shopifyCreatedAt: timestamp("shopify_created_at", { withTimezone: true }),
    shopifyUpdatedAt: timestamp("shopify_updated_at", { withTimezone: true }),
    fulfilledInShopify: boolean("fulfilled_in_shopify").notNull().default(false),
    fulfilmentError: text("fulfilment_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("orders_status_idx").on(t.status), index("orders_phone_idx").on(t.phone)],
);

export const orderLines = pgTable(
  "order_lines",
  {
    id: serial("id").primaryKey(),
    orderId: integer("order_id")
      .notNull()
      .references(() => orders.id, { onDelete: "cascade" }),
    shopifyLineId: bigint("shopify_line_id", { mode: "number" }),
    skuId: integer("sku_id").references(() => skus.id),
    title: text("title").notNull(),
    variantTitle: text("variant_title"),
    barcode: varchar("barcode", { length: 64 }),
    qtyOrdered: integer("qty_ordered").notNull(),
    qtyPacked: integer("qty_packed").notNull().default(0),
    unitWeightG: integer("unit_weight_g").notNull().default(0),
  },
  (t) => [index("order_lines_order_idx").on(t.orderId)],
);

export const cnBooks = pgTable("cn_books", {
  id: serial("id").primaryKey(),
  label: text("label").notNull(),
  prefix: varchar("prefix", { length: 16 }).notNull().default(""),
  firstNo: bigint("first_no", { mode: "number" }).notNull(),
  lastNo: bigint("last_no", { mode: "number" }).notNull(),
  digits: integer("digits").notNull(),
  stationId: integer("station_id").references(() => stations.id),
  status: bookStatusEnum("status").notNull().default("open"),
  receivedBy: integer("received_by").references(() => users.id),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});

export const cnNumbers = pgTable(
  "cn_numbers",
  {
    id: serial("id").primaryKey(),
    cn: varchar("cn", { length: 40 }).notNull().unique(),
    bookId: integer("book_id")
      .notNull()
      .references(() => cnBooks.id),
    status: cnStatusEnum("status").notNull(),
    orderId: integer("order_id").references(() => orders.id),
    voidReason: text("void_reason"),
    actorId: integer("actor_id").references(() => users.id),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cn_numbers_order_idx").on(t.orderId)],
);

export const packages = pgTable("packages", {
  id: serial("id").primaryKey(),
  orderId: integer("order_id")
    .notNull()
    .unique()
    .references(() => orders.id),
  cn: varchar("cn", { length: 40 }).unique(),
  boxType: varchar("box_type", { length: 32 }),
  expectedWeightG: integer("expected_weight_g"),
  actualWeightG: integer("actual_weight_g"),
  packedBy: integer("packed_by").references(() => users.id),
  stationId: integer("station_id").references(() => stations.id),
  packedAt: timestamp("packed_at", { withTimezone: true }),
});

export const manifests = pgTable(
  "manifests",
  {
    id: serial("id").primaryKey(),
    day: varchar("day", { length: 10 }).notNull(),
    courier: varchar("courier", { length: 32 }).notNull().default("Leopards"),
    riderName: text("rider_name"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: integer("closed_by").references(() => users.id),
    closeNote: text("close_note"),
  },
  (t) => [uniqueIndex("manifests_day_courier").on(t.day, t.courier)],
);

export const manifestItems = pgTable("manifest_items", {
  id: serial("id").primaryKey(),
  manifestId: integer("manifest_id")
    .notNull()
    .references(() => manifests.id),
  packageId: integer("package_id")
    .notNull()
    .unique()
    .references(() => packages.id),
  scannedAt: timestamp("scanned_at", { withTimezone: true }),
  scannedBy: integer("scanned_by").references(() => users.id),
});

export const auditLog = pgTable(
  "audit_log",
  {
    id: serial("id").primaryKey(),
    actorId: integer("actor_id").references(() => users.id),
    action: varchar("action", { length: 64 }).notNull(),
    entity: varchar("entity", { length: 32 }).notNull(),
    entityId: varchar("entity_id", { length: 64 }),
    data: jsonb("data"),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("audit_entity_idx").on(t.entity, t.entityId)],
);

export const webhookEvents = pgTable("webhook_events", {
  id: serial("id").primaryKey(),
  webhookId: varchar("webhook_id", { length: 128 }).notNull().unique(),
  topic: varchar("topic", { length: 64 }).notNull(),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull().defaultNow(),
});
