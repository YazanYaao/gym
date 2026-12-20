CREATE TYPE "public"."payment_state" AS ENUM('CREATING', 'OPEN', 'PROCESSING', 'FULFILLED', 'FAILED', 'EXPIRED', 'REVIEW');--> statement-breakpoint
CREATE TABLE "payment_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"stripe_event_id" text NOT NULL,
	"payment_id" uuid NOT NULL,
	"event_type" text NOT NULL,
	"outcome" text NOT NULL,
	"created_at" timestamp (3) with time zone DEFAULT clock_timestamp() NOT NULL,
	"processed_at" timestamp (3) with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payment_events_stripe_event_id_unique" UNIQUE("stripe_event_id")
);
--> statement-breakpoint
CREATE TABLE "payment_requests" (
	"member_id" uuid NOT NULL,
	"key" uuid NOT NULL,
	"payment_id" uuid NOT NULL,
	CONSTRAINT "payment_requests_member_id_key_pk" PRIMARY KEY("member_id","key")
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"member_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"resulting_membership_id" uuid,
	"amount" integer NOT NULL,
	"currency" text NOT NULL,
	"renewal_days" integer NOT NULL,
	"status" "payment_state" DEFAULT 'CREATING' NOT NULL,
	"fingerprint" varchar(64) NOT NULL,
	"stripe_checkout_session_id" text,
	"stripe_payment_intent_id" text,
	"previous_expiration_date" date NOT NULL,
	"new_expiration_date" date,
	"fulfilled_at" timestamp (3) with time zone,
	"claim_until" timestamp (3) with time zone,
	"origin" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "payments_stripe_checkout_session_id_unique" UNIQUE("stripe_checkout_session_id"),
	CONSTRAINT "payments_stripe_payment_intent_id_unique" UNIQUE("stripe_payment_intent_id"),
	CONSTRAINT "renewal_terms" CHECK ("payments"."amount">0 and "payments"."renewal_days">0 and "payments"."currency"='sar'),
	CONSTRAINT "payment_completion" CHECK (("payments"."status"='FULFILLED')=("payments"."fulfilled_at" is not null) and ("payments"."fulfilled_at" is null or ("payments"."new_expiration_date" is not null and "payments"."resulting_membership_id" is not null and "payments"."stripe_payment_intent_id" is not null and "payments"."stripe_checkout_session_id" is not null)))
);
--> statement-breakpoint
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_member_id_users_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_requests" ADD CONSTRAINT "payment_requests_payment_id_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."payments"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_member_id_users_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."users"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_membership_id_memberships_id_fk" FOREIGN KEY ("membership_id") REFERENCES "public"."memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_resulting_membership_id_memberships_id_fk" FOREIGN KEY ("resulting_membership_id") REFERENCES "public"."memberships"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payment_audit" ON "payment_events" USING btree ("payment_id","created_at");--> statement-breakpoint
CREATE INDEX "payment_history" ON "payments" USING btree ("member_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "one_pending_renewal" ON "payments" USING btree ("member_id") WHERE "payments"."status" in ('CREATING','OPEN','PROCESSING','REVIEW');