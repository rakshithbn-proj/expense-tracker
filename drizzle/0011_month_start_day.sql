ALTER TABLE "budgets" DROP CONSTRAINT "budgets_period_start_first_of_month";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "month_start_day" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_month_start_day" CHECK ("users"."month_start_day" between 1 and 28);