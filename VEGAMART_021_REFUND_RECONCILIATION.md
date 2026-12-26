# VEGAMART-021 — Refund Incident Analysis & Read-Only Reconciliation Guide

**Reference branch:** `fix/vegamart-021-hardening` (base `dd8770bceca449bae3f3379da5041f40df75fbf2`)  
**Mode:** Local code repair and read-only reconciliation documentation only. **No production database queries, mutations, or refunds were executed.**

---

## 1. Incident Root-Cause Analysis (Screenshots + Source Evidence)

- **Observed symptom:** In the production screenshot of `/admin/refunds`, the older **Manual Order Refund Tool** labeled the field `ORDER UUID`, received an invoice-format identifier (`INV-E8B8021U3B`), and returned `"Database operation failed."` Separately, the disputes queue displayed a fully refunded ₹2 payment; the screenshot does not prove whether the ₹10 refund attempt belonged to the same transaction or what exact server commit/Prisma code was live in production.
- **Confirmed code path prior to `dd8770b`:** Pre-latest commit `d17fca3` sent raw text straight to `POST /api/v1/payments/:order_id/refund`, where `payment.service.ts` passed it directly into a PostgreSQL `@db.Uuid` query (`findOrderById`), causing Prisma `P2023` (masked by the generic error handler as `"Database operation failed."`).
- **Remaining gaps found at `dd8770b` and fixed locally in VEGAMART-021 B2:**
  - **R-01:** Removed the test-only `^order-` shortcut from production `paymentService.refund`; all lookups now route strictly through `UUID` or `orderRepo.findByIdentifier`.
  - **R-02:** `AdminRefunds.tsx` previously kept stale verified order snapshots when the input changed and allowed out-of-order lookup responses to overwrite state. Input changes now clear the snapshot/amount/confirmation modal immediately, sequence numbers ignore stale async responses, a single client `idempotency_key` is generated per confirmation modal, and `pending` gateway responses render as pending rather than processed.
  - **R-03:** `paymentRepo.findByOrderId` previously used an unordered `OR`. It now resolves an exact `order_id` payment first, then the newest `master_order_id` payment. Multi-vendor shared master payments constrain child refunds by child remaining allocation and fail closed (`409 AMBIGUOUS_MASTER_ALLOCATION`) if sibling totals do not match the payment total.
  - **R-04:** `razorpayGateway.refundPayment` previously sent `notes` as a raw string instead of a JSON object and omitted `receipt`. It now sends sanitized key-value `notes` + `receipt` with a 15-second `AbortSignal.timeout`. Pending provider refunds (`status !== "processed"`) do **not** mark payments `REFUNDED` or post `success` ledger credits.
  - **R-05:** Replaced transient-only `claimRefund` + unconditional `clearRefundClaim` with the additive `refund_attempts` table (`RESERVED`, `GATEWAY_PENDING`, `PROCESSED`, `FAILED_DEFINITIVE`, `UNKNOWN_REVIEW`). Idempotent replays with identical fingerprints return the stored result; reuse with different parameters rejects with `409 IDEMPOTENCY_KEY_REUSED`. Timeouts/5xx reconcile via `fetchPaymentRefunds(receipt)` and retain the reservation as `UNKNOWN_REVIEW` if unconfirmed. Only definitive 4xx gateway rejections release the claim.
  - **R-06:** `payment.controller.ts` previously invoked `refundOrderLifecycle` / `cancelOrderLifecycle` after `paymentService.refund`, risking a duplicate refund attempt. It now passes `skipRefund: true, confirmedPaymentStatus: "REFUNDED"` strictly on confirmed full refunds. Atomic `prisma.$transaction` commits `refund_attempts`, `payments`, `transactions`, and `reverseOrderEarnings` together.
  - **R-07:** `reverseOrderEarnings` previously summed **all** `vendor_earnings` rows with `type = "REFUND"`, mixing self-delivery COD commission deductions (`reference_id = 'commission-deduction-COD'`) with gateway refund reversals. It now excludes `commission-deduction-COD`.

---

## 2. Accounting Invariants Enforced

1. **Integer minor units (paise):** All refund bounds, remaining balances, confirmations, and reservations are computed in integer paise (`Math.round(amount * 100)`).
2. **Conservation:** `confirmed_refunded_paise + active_reserved_paise <= captured_payment_paise`.
3. **Child isolation:** For shared master payments, `child_confirmed_paise + child_reserved_paise <= child_order_total_paise`.
4. **No phantom settlements:** Neither `pending` gateway refunds nor `UNKNOWN_REVIEW` timeout attempts create `transactions(CREDIT, success)` or reverse earnings.
5. **COD separation:** Self-delivery COD commission deductions are created `SETTLED` (F-06) and excluded from prior refund reversal sums (R-07).

---

## 3. Read-Only Reconciliation Queries (Operator Runs Against Production Backup / Read Replica)

> Do **not** run mutating updates directly on production. Inspect output first, export CSVs, and reconcile against the Razorpay Dashboard export.

### 3.1 Payments marked `PAID` with non-payment IDs (QR / Link / synthetic IDs — F-02)
```sql
SELECT id, order_id, master_order_id, amount, currency, status, razorpay_order_id, razorpay_payment_id, updated_at
FROM payments
WHERE status IN ('PAID', 'PARTIALLY_REFUNDED', 'REFUNDED')
  AND (
    razorpay_payment_id IS NULL
    OR razorpay_payment_id NOT LIKE 'pay\_%'
  )
ORDER BY updated_at DESC;
```

### 3.2 Orphaned or mismatched online checkout sessions (F-01 / F-15 — post-migration)
```sql
SELECT id, user_id, razorpay_order_id, razorpay_payment_id, expected_amount_paise, payment_type, status, failure_reason, updated_at
FROM checkout_sessions
WHERE status IN ('MISMATCH_REVIEW', 'CAPTURE_ORPHANED')
ORDER BY updated_at DESC;
```

### 3.3 Pending or unknown refund attempts requiring manual Razorpay check (R-05 — post-migration)
```sql
SELECT id, payment_id, order_id, amount_paise, status, razorpay_refund_id, idempotency_key, error_message, updated_at
FROM refund_attempts
WHERE status IN ('RESERVED', 'GATEWAY_PENDING', 'UNKNOWN_REVIEW')
ORDER BY updated_at DESC;
```

### 3.4 Historical manual disbursements without matching completed `payout_requests` (F-05 — **DECIDE**, read-only only)
```sql
WITH settled AS (
  SELECT vendor_id, ROUND(SUM(amount)::numeric, 2) AS total_settled
  FROM vendor_earnings
  WHERE status = 'SETTLED'
  GROUP BY vendor_id
),
payouts AS (
  SELECT vendor_id,
         ROUND(COALESCE(SUM(CASE WHEN status = 'COMPLETED' THEN amount ELSE 0 END), 0)::numeric, 2) AS total_completed,
         ROUND(COALESCE(SUM(CASE WHEN status IN ('PENDING','PROCESSING') THEN amount ELSE 0 END), 0)::numeric, 2) AS total_in_flight
  FROM payout_requests
  GROUP BY vendor_id
)
SELECT s.vendor_id,
       vp.business_name,
       s.total_settled,
       COALESCE(p.total_completed, 0) AS total_completed,
       COALESCE(p.total_in_flight, 0) AS total_in_flight,
       (s.total_settled - COALESCE(p.total_completed, 0) - COALESCE(p.total_in_flight, 0)) AS currently_withdrawable
FROM settled s
JOIN vendor_profiles vp ON vp.id = s.vendor_id
LEFT JOIN payouts p ON p.vendor_id = s.vendor_id
WHERE (s.total_settled - COALESCE(p.total_completed, 0) - COALESCE(p.total_in_flight, 0)) > 0
ORDER BY currently_withdrawable DESC;
```
*Cross-check every vendor's bank statement/UTR log against `currently_withdrawable` before deciding whether to record any historical `COMPLETED` payout.*

### 3.5 Historical self-delivery COD commission rows still in `PENDING` (F-06 — **DECIDE**, read-only only)
```sql
SELECT ve.vendor_id,
       vp.business_name,
       COUNT(*) AS pending_cod_deduction_rows,
       ROUND(SUM(ve.amount)::numeric, 2) AS total_unapplied_deduction_inr
FROM vendor_earnings ve
JOIN vendor_profiles vp ON vp.id = ve.vendor_id
WHERE ve.type = 'REFUND'
  AND ve.reference_id = 'commission-deduction-COD'
  AND ve.status = 'PENDING'
GROUP BY ve.vendor_id, vp.business_name
ORDER BY total_unapplied_deduction_inr ASC;
```
*Dry-run repair plan (do **not** execute automatically — lowers affected vendor balances):* after owner review and written sign-off per vendor, a single human-approved SQL transaction would transition only approved `id`s from `PENDING` to `SETTLED` with `settled_at = NOW()`.

### 3.6 Shared master payments whose sibling order totals differ from `payments.amount` (R-03)
```sql
WITH sib AS (
  SELECT master_order_id, COUNT(*) AS sub_order_count, ROUND(SUM(total)::numeric, 2) AS sum_sub_total
  FROM orders
  WHERE master_order_id IS NOT NULL AND deleted_at IS NULL
  GROUP BY master_order_id
)
SELECT p.id AS payment_id, p.master_order_id, p.amount, p.refund_amount, p.status,
       sib.sub_order_count, sib.sum_sub_total
FROM payments p
JOIN sib ON sib.master_order_id = p.master_order_id
WHERE p.order_id IS NULL
  AND sib.sub_order_count > 1
  AND ABS(sib.sum_sub_total - p.amount) > 0.05
ORDER BY p.created_at DESC;
```

---

## 4. Unresolved Historical Items (Human Decisions Required)
- **F-05 past manual disbursements:** Read-only report above; no automatic historical `payout_requests` created.
- **F-06 historical `PENDING` COD commission deductions:** Read-only report above; no automatic balance deduction applied.
- **F-18 ADVANCE payment collection policy:** Current code marks single-store `ADVANCE` orders as `PAID` upon advance capture and checks `isPartialAdvance` in QR generation (unreachable while `payment_status === 'PAID'`). Clarify exact balance collection/ledger workflow before altering advance semantics.
- **F-19 rider personal UPI policy:** Hardcoded `vegamart@upi` and silent rider personal UPI fallback were removed; dynamic QR/payment link remains active. Confirm whether riders may ever display a personal UPI ID or only the configured `platform.upi_id` setting.
