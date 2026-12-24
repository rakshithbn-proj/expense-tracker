ALTER TABLE "device_keys" ADD COLUMN "scope" text DEFAULT 'full' NOT NULL;--> statement-breakpoint
ALTER TABLE "financial_accounts" ADD COLUMN "share_with_user_id" uuid;--> statement-breakpoint
ALTER TABLE "transactions" ADD COLUMN "copied_from_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "reviewer_id" uuid;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "display_name" text;--> statement-breakpoint
ALTER TABLE "financial_accounts" ADD CONSTRAINT "financial_accounts_share_with_user_id_users_id_fk" FOREIGN KEY ("share_with_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "transactions" ADD CONSTRAINT "transactions_copied_from_id_transactions_id_fk" FOREIGN KEY ("copied_from_id") REFERENCES "public"."transactions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_reviewer_id_users_id_fk" FOREIGN KEY ("reviewer_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "transactions_copied_from_uq" ON "transactions" USING btree ("copied_from_id") WHERE "transactions"."copied_from_id" is not null;--> statement-breakpoint
ALTER TABLE "device_keys" ADD CONSTRAINT "device_keys_scope" CHECK ("device_keys"."scope" in ('full','submit'));