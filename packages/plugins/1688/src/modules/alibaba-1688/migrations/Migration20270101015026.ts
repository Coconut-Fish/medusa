import { Migration } from "@medusajs/framework/mikro-orm/migrations";

export class Migration20270101015026 extends Migration {

  override async up(): Promise<void> {
    this.addSql(`alter table if exists "alibaba_1688_product" drop constraint if exists "alibaba_1688_product_offer_id_unique";`);
    this.addSql(`create table if not exists "alibaba_1688_product" ("id" text not null, "offer_id" text not null, "product_id" text null, "payload_hash" text null, "last_imported_at" timestamptz null, "last_import_error" text null, "last_import_result" text null, "stock_synced_at" timestamptz null, "stock_sync_error" text null, "metadata" jsonb null, "created_at" timestamptz not null default now(), "updated_at" timestamptz not null default now(), "deleted_at" timestamptz null, constraint "alibaba_1688_product_pkey" primary key ("id"));`);
    this.addSql(`CREATE UNIQUE INDEX IF NOT EXISTS "IDX_alibaba_1688_product_offer_id_unique" ON "alibaba_1688_product" ("offer_id") WHERE deleted_at IS NULL;`);
    this.addSql(`CREATE INDEX IF NOT EXISTS "IDX_alibaba_1688_product_deleted_at" ON "alibaba_1688_product" ("deleted_at") WHERE deleted_at IS NULL;`);
  }

  override async down(): Promise<void> {
    this.addSql(`drop table if exists "alibaba_1688_product" cascade;`);
  }

}
