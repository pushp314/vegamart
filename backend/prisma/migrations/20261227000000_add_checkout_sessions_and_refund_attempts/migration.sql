-- Additive-only migration for VEGAMART-021 (F-01, F-15, R-05, R-06).
-- Does not alter, drop, or lock any existing table or column.
-- Safe for rollback: older application builds ignore these tables completely.

CREATE TABLE IF NOT EXISTS "checkout_sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "razorpay_order_id" VARCHAR(64) NOT NULL,
    "expected_amount_paise" INTEGER NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "payment_type" VARCHAR(20) NOT NULL DEFAULT 'FULL',
    "checkout_payload" JSONB NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'CREATED',
    "razorpay_payment_id" VARCHAR(64),
    "master_order_id" UUID,
    "failure_reason" VARCHAR(500),
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "checkout_sessions_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "checkout_sessions_razorpay_order_id_key" ON "checkout_sessions"("razorpay_order_id");
CREATE INDEX IF NOT EXISTS "checkout_sessions_user_id_created_at_idx" ON "checkout_sessions"("user_id", "created_at");
CREATE INDEX IF NOT EXISTS "checkout_sessions_status_idx" ON "checkout_sessions"("status");

CREATE TABLE IF NOT EXISTS "refund_attempts" (
    "id" UUID NOT NULL,
    "payment_id" UUID NOT NULL,
    "order_id" UUID,
    "idempotency_key" VARCHAR(128) NOT NULL,
    "request_fingerprint" VARCHAR(64) NOT NULL,
    "amount_paise" INTEGER NOT NULL,
    "currency" VARCHAR(10) NOT NULL DEFAULT 'INR',
    "status" VARCHAR(32) NOT NULL,
    "razorpay_refund_id" VARCHAR(64),
    "reason" VARCHAR(255),
    "actor_id" UUID,
    "error_message" VARCHAR(500),
    "raw_response" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "refund_attempts_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "refund_attempts_idempotency_key_key" ON "refund_attempts"("idempotency_key");
CREATE UNIQUE INDEX IF NOT EXISTS "refund_attempts_razorpay_refund_id_key" ON "refund_attempts"("razorpay_refund_id");
CREATE INDEX IF NOT EXISTS "refund_attempts_payment_id_status_idx" ON "refund_attempts"("payment_id", "status");
CREATE INDEX IF NOT EXISTS "refund_attempts_order_id_idx" ON "refund_attempts"("order_id");
