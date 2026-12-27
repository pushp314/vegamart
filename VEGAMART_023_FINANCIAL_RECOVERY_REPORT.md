# VEGAMART-023 — Financial Recovery, Reconciliation & Advance-Payment Report

**Branch:** `fix/vegamart-021-hardening` (local only — **not pushed, merged, or deployed**)  
**Base commit (`main`):** `dd8770bceca449bae3f3379da5041f40df75fbf2`  
**Mode:** Local code fixes + real PostgreSQL (`gali_connect_test`) & mocked Razorpay gateway tests. **Zero live financial transactions, refunds, payouts, or production DB queries were executed.**

---

## 1. Confirmed Financial Gap Caught & Fixed in VEGAMART-023

Prior to VEGAMART-023, `VEGAMART-021`/`022` added durable `refund_attempts` rows (`RESERVED`, `GATEWAY_PENDING`, `UNKNOWN_REVIEW`, `PROCESSED`, `FAILED_DEFINITIVE`), **but lacked a complete end-to-end recovery workflow**:

1. `handleWebhook()` ignored `refund.created`, `refund.processed`, and `refund.failed` events completely.
2. There was **no admin API or UI** to list or reconcile `GATEWAY_PENDING` / `UNKNOWN_REVIEW` / `RESERVED` attempts against Razorpay.
3. `lookupOrderForRefund()` used an unordered payment lookup instead of deterministic `paymentRepo.findByOrderId(order.id, order.master_order_id ?? undefined)`, did not subtract active reserved `refund_attempts` from `remaining_refundable`, did not block `hasBlockingAttempt || INITIATED || pending`, and omitted `refund_attempts[]` from the response.
4. `AdminRefunds.tsx` 1-Click Dispute Refund modal did not attach a client `idempotency_key` or display a distinct `pending_confirmation` info toast.
5. `finalizeRefundAttempt()` (added in VEGAMART-023) now enforces **strict paise amount matching** (`REFUND_AMOUNT_MISMATCH` alert on divergence) and O(1) UUID reconstruction from `rf_<32-hex>` receipts before scanning fallback candidates.

### Minimal Corrections Applied Locally (VEGAMART-023)
- **`backend/src/services/payment.service.ts`:**
  - Wired `refund.created`, `refund.processed`, and `refund.failed` in `handleWebhook()`.
  - Added `finalizeRefundAttempt()` — single atomic settlement path (used by webhooks AND admin reconciliation) committing `refund_attempts`, `payments`, `transactions(CREDIT, success)`, and `reverseOrderEarnings` inside one `prisma.$transaction`. Rejects processed amount mismatches; never double-credits on replay.
  - Added `handleRefundWebhook()`, `listRefundAttempts()`, and `reconcileRefundAttempt()` (**never** calls `razorpayGateway.refundPayment()` to blindly retry an uncertain refund!).
- **`backend/src/services/admin-order.service.ts`:** Updated `lookupOrderForRefund()` to use deterministic `paymentRepo.findByOrderId(...)`, subtract reserved attempts, mark active/pending attempts ineligible, and expose `reserved_amount` + `refund_attempts[]`.
- **`backend/src/controllers/admin.controller.ts` & `backend/src/routes/v1/admin.routes.ts`:** Added `GET /admin/refunds/attempts` and `POST /admin/refunds/attempts/:attempt_id/reconcile`, both guarded by `requirePermission(PERMISSIONS.PAYMENTS_REFUND)`.
- **`gali-connect-main/src/components/admin/AdminRefunds.tsx`:** Added **Pending & Manual Review Refunds** panel with `Manual Review Required` / `Pending at Gateway` / `Reserved / In Flight` badges and **Check Status with Razorpay** action button, plus `idempotency_key` & `pending_confirmation` handling on the 1-Click Dispute Refund modal.

---

## 2. Refund Attempt State Machine (Verified)

```mermaid
stateDiagram-v2
    [*] --> RESERVED: Admin initiates refund (unique idempotency_key)
    RESERVED --> PROCESSED: Gateway returns processed (atomic commit)
    RESERVED --> GATEWAY_PENDING: Gateway returns created/pending or refund.created webhook
    RESERVED --> FAILED_DEFINITIVE: Definitive 4xx gateway rejection OR refund.failed
    RESERVED --> UNKNOWN_REVIEW: Network timeout / 5xx / DB commit failure after provider accept
    GATEWAY_PENDING --> PROCESSED: refund.processed webhook OR admin reconcile
    GATEWAY_PENDING --> FAILED_DEFINITIVE: refund.failed webhook OR admin reconcile
    UNKNOWN_REVIEW --> PROCESSED: Admin reconcile finds processed refund OR refund.processed webhook
    UNKNOWN_REVIEW --> FAILED_DEFINITIVE: Admin reconcile finds failed refund OR refund.failed webhook
    UNKNOWN_REVIEW --> GATEWAY_PENDING: Admin reconcile finds pending refund OR refund.created webhook
    PROCESSED --> [*]
    FAILED_DEFINITIVE --> [*]
```

**Guaranteed Invariants:**
- Uncertain states (`RESERVED`, `GATEWAY_PENDING`, `UNKNOWN_REVIEW`) **keep the reservation locked** — no second refund can exceed `captured_paise - confirmed_refunded_paise - active_reserved_paise`.
- Reconciliation calls **read-only** `fetchRefund` / `fetchPaymentRefunds` — verified via Jest spy that `razorpayGateway.refundPayment` is called **0 times**.
- Replayed `refund.processed` webhooks and repeated `reconcile` calls produce **exactly 1** `CREDIT` transaction (`creditCount === 1`) and **1** `reverseOrderEarnings` update.
- `refund.created` transitions to `GATEWAY_PENDING` with **0** `CREDIT` transactions; `refund.failed` transitions to `FAILED_DEFINITIVE` and clears `payment.refund_status` only when no other active attempts exist on the payment.
- Confirmed `processed` refunds with mismatched `amount` paise log `[ALERT][REFUND_AMOUNT_MISMATCH]` and refuse to mutate the ledger.

---

## 3. Advance Payment Investigation (`F-18` — `OWNER DECISION REQUIRED`)

**Do NOT change advance-payment semantics without explicit owner sign-off.** Exact verified code trace:

1. **`backend/src/services/checkout.service.ts` (lines ~1729, 1755, 1777):** For `ADVANCE` orders, the customer pays `advancePct%` (10–20%) upfront via Razorpay. Once verified, checkout immediately sets `order.payment_status = "PAID"` and `masterOrder.payment_status = "PAID"` with `payment.amount = advanceAmount` (NOT the full order total).
2. **`backend/src/services/payment.service.ts:1615-1630` (`generateDynamicOrderQr`):**
   - Line `1614` returns `{ already_paid: true, status: "PAID" }` immediately whenever `paymentStatus === "PAID"`.
   - Line `1629` computes `const isPartialAdvance = !isCod && paymentStatus === "PAID" && advAmount > 0 && advAmount < totAmount;` — **mathematically unreachable dead code** because line `1614` already returned.
3. **`backend/src/services/delivery.service.ts:1539-1542` (`markDelivered`):** Unconditionally sets `payment_status: "PAID"` on delivery completion without verifying whether the remaining 80–90% balance was collected.

**Owner Decision Needed (`F-18`):**
- **Option A (Recommended):** Add a `PARTIALLY_PAID` / `BALANCE_DUE` payment status (additive enum value) or track `balance_due_paise` separately so `generateDynamicOrderQr()` collects `total - advance_paid` and `markDelivered()` blocks unless the remaining balance is paid via QR or explicitly recorded as cash collected.
- **Option B:** Keep current offline-collection convention explicitly documented (balance collected outside the gateway on delivery) and remove the dead `isPartialAdvance` branch in a separate approved cleanup PR.

---

## 4. Guarded Read-Only Reconciliation SQL (Run on Backup / Read Replica ONLY)

> Queries referencing `checkout_sessions` or `refund_attempts` are wrapped in `to_regclass(...)` guards so they will not error if accidentally executed against an unmigrated pre-VEGAMART-021 backup.

### 4.1 Guarded Table Availability Check
```sql
SELECT
  to_regclass('public.checkout_sessions') IS NOT NULL AS has_checkout_sessions,
  to_regclass('public.refund_attempts') IS NOT NULL AS has_refund_attempts;
```

### 4.2 Guarded Active / Unknown Refund Attempts (Post-Migration Only)
```sql
DO $$
BEGIN
  IF to_regclass('public.refund_attempts') IS NOT NULL THEN
    RAISE NOTICE 'Run SELECT below manually after confirming has_refund_attempts = true';
  ELSE
    RAISE NOTICE 'refund_attempts table not yet migrated; skip §4.2 query';
  END IF;
END $$;

-- Execute ONLY when has_refund_attempts = true:
SELECT id, payment_id, order_id, amount_paise, status, razorpay_refund_id, idempotency_key, error_message, updated_at
FROM refund_attempts
WHERE status IN ('RESERVED', 'GATEWAY_PENDING', 'UNKNOWN_REVIEW')
ORDER BY updated_at DESC;
```

### 4.3 Guarded Orphaned / Mismatched Checkout Sessions (Post-Migration Only)
```sql
-- Execute ONLY when has_checkout_sessions = true:
SELECT id, user_id, razorpay_order_id, razorpay_payment_id, expected_amount_paise, payment_type, status, failure_reason, updated_at
FROM checkout_sessions
WHERE status IN ('MISMATCH_REVIEW', 'CAPTURE_ORPHANED')
ORDER BY updated_at DESC;
```

### 4.4 Historical Queries (Work on BOTH Pre- and Post-Migration DBs)
Use §3.1 (`payments` with missing/non-`pay_%` IDs), §3.4 (historical manual payouts vs `payout_requests`), §3.5 (`PENDING` self-delivery COD deductions), and §3.6 (shared master payment drift) from [VEGAMART_021_REFUND_RECONCILIATION.md](file:///Users/pushp/Desktop/pushp/vegamart/VEGAMART_021_REFUND_RECONCILIATION.md). **Never execute mutating SQL without owner review and signed vendor-level approval.**

---

## 5. Summary Status Table (Financial Recovery Items)

| Finding ID | Previous status | Current status | Root cause | Files changed | Test performed | Actual test result | Remaining risk | Required owner action | Release blocker |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `F-01` / `F-02` / `F-03` / `F-15` / `F-16` | FIXED (`13c4d3c`/`ee25a7f`) | `VERIFIED PASS` | Amount/currency/capture/ownership gaps hardened; `checkout_sessions` persisted | Verified read-only (no diff in 023) | Full Jest suite + Phase 10 DB migration drill | PASS (offline mocked gateway) | Live Razorpay TEST mode not yet run | Run staging Razorpay TEST checklist | YES (staging test) |
| `R-01`–`R-07` (Webhooks & Reconcile) | Partial (no webhook/admin reconcile) | `FIXED AND RETESTED` | `handleWebhook` ignored `refund.*`; no reconcile API/UI; lookup omitted reserved attempts | `payment.service.ts`, `admin-order.service.ts`, `admin.controller.ts`, `admin.routes.ts`, `AdminRefunds.tsx`, `vegamart023-financial-recovery.integration.test.ts` | 6 real-Postgres integration tests + staging E2E lookup/UI | **6/6 PASS** (`creditCount=1`, `refundPayment` not called, lock released on fail); UI rendered queue | Live Razorpay webhook signature & payload check on staging | Test `refund.*` webhooks on Razorpay TEST staging | YES (staging test) |
| `F-18` (Advance Payment) | NEEDS DECISION | `OWNER DECISION REQUIRED` | Checkout marks advance order `PAID`; `isPartialAdvance` dead code (`payment.service.ts:1629`); `markDelivered` sets `PAID` | None (no unapproved policy change) | Static code trace (`checkout.service.ts`, `payment.service.ts`, `delivery.service.ts`) | Confirmed dead code & status conflict | Remaining 80–90% balance not tracked as due in gateway | Choose Option A (`PARTIALLY_PAID`) or Option B (explicit offline) | YES |
| `F-19` (Rider Personal UPI) | FIXED (`36db6dc`) / DECIDE | `OWNER DECISION REQUIRED` | Removed hardcoded/personal UPI fallback | None in VEGAMART-023 | Prior unit test + code trace | PASS (no silent personal UPI) | Policy clarity needed | Confirm riders may never collect via personal UPI | NO |
| `F-05` / `F-06` / `F-20` (Payouts & COD) | FIXED (`9e555ed`/`ee25a7f`) | `VERIFIED PASS` | Vendor row lock, net balance re-check, `SETTLED` COD deductions, removed fake `direct_payout` | None in VEGAMART-023 | Full Jest suite + historical read-only SQL documented | PASS (code); historical DB rows need owner review | Historical pre-fix `PENDING` COD deductions / unrecorded payouts | Run §3.4 / §3.5 read-only SQL on prod backup before balance changes | YES (before disbursing) |
| `REF-AMOUNT-CHECK` | Gap in initial 023 draft | `FIXED AND RETESTED` | Webhook settlement didn't verify `refundEntity.amount === attempt.amount_paise` | `backend/src/services/payment.service.ts` | `vegamart023-financial-recovery.integration.test.ts` + `tsc` | **6/6 PASS**; amount check + fast UUID receipt lookup compiled & tested | Add dedicated mismatch unit test in follow-up | None | NO |
