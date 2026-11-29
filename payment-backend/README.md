# BetMtaani Financial & Payment Management Backend

Centralised payment management, wallet ledger, Safaricom M-Pesa Daraja integration, double-entry accounting, reconciliation, and reporting service for Kenya-licensed online casino operations.

This service lives in `payment-backend/` as an independent FastAPI + PostgreSQL + Celery + React Admin system alongside the existing web application at the repository root.

---

## Architecture & Module Inventory

| Module | Path | Responsibility |
| --- | --- | --- |
| Auth, RBAC & MFA | `app/api/routes/auth.py`, `app/core/security.py`, `app/api/deps.py` | JWT auth, 5 staff roles (`SUPER_ADMIN`, `FINANCE_ADMIN`, `PAYMENT_OPERATOR`, `COMPLIANCE_OFFICER`, `AUDITOR`), account lockout, PyOTP MFA |
| Player Management | `app/services/wallet.py`, `app/db/repositories/wallet.py` | Sequential PayBill references (`CAS000001`, `CAS000002`, ...), KYC statuses, multi-bucket wallet (`available`, `reserved`, `promotional`) |
| Deposit Management | `app/api/routes/payments.py`, `app/services/mpesa.py` | STK Push initiation, idempotency keys, pending deposits, direct PayBill C2B handling, unallocated suspense queue |
| Safaricom Daraja Client | `app/services/mpesa.py` | OAuth token caching, EAT timestamps, `2547`/`2541` MSISDN normalization, STK Push & Query, C2B RegisterURL, B2C v3 Disbursement, Account Balance, Transaction Status, Reversal |
| Withdrawal Management | `app/services/withdrawals.py` | KYC enforcement, single & 24h cumulative limits, immediate fund reservation (`available -> reserved`), dual-control approval (`>= KES 20,000`) |
| Wallet Ledger | `app/services/wallet.py` | Row-level locking (`SELECT ... FOR UPDATE`), append-only `WalletLedger` entries recording `available`, `reserved`, and `promotional` deltas |
| Financial Accounting | `app/services/accounting.py`, `app/db/seed.py` | Double-entry Chart of Accounts (`1100`–`5500`), strict `Debits == Credits` guard, trial balance, immutable reversing journal entries |
| Reconciliation | `app/services/reconciliation.py` | Automated daily & on-demand reconciliation across `MPESA_STK`, `MPESA_C2B`, `MPESA_B2C`, `WALLET_LEDGER`, `GL_CUSTOMER_LIABILITY`, `GL_TRIAL_BALANCE`, and optional `BANK_SETTLEMENT` |
| Reporting & Analytics | `app/services/reporting.py` | Daily / Weekly / Monthly summaries, Real-Money GGR, player statements, CSV and Excel (`.xlsx`) downloads |
| Administrative & Audit Trail | `app/api/routes/admin.py`, `app/core/logging.py` | Structured JSON logs with secret/PIN/passkey redaction, immutable `AuditLog` and sanitized `CallbackEvent` storage |
| White-Label Casino Adapter | `app/services/whitelabel.py`, `app/api/routes/provider.py` | HMAC-SHA256 + timestamp replay-protected player sync, balance lookups, and idempotent gaming transaction ingestion |
| Financial Admin Dashboard | `admin-ui/` | Standalone React + Vite + Tailwind operational dashboard |

---

## White-Label Provider Contract (`CASINO_API_BASE_URL` / `/api/v1/provider/*`)

Do **not** assume any third-party white-label gaming platform exposes a compatible wallet API without checking its official documentation. The included `WhiteLabelCasinoAdapter` implements a clear, isolated integration boundary:

- `POST /api/v1/provider/players/sync` — Registers or updates a player and assigns their unique `CASxxxxxx` PayBill reference.
- `GET /api/v1/provider/players/{casino_user_id}/balance` — Returns authoritative `available`, `reserved`, `promotional`, and `total` KES balances.
- `POST /api/v1/provider/transactions` — Ingests idempotent `BET_PLACEMENT`, `BET_SETTLEMENT`, `WINNING_CREDIT`, `BET_CANCELLATION`, `BET_REFUND`, `JACKPOT_CONTRIBUTION`, `JACKPOT_PAYOUT`, `BONUS_CREDIT`, and `PROMOTIONAL_ADJUSTMENT` events.

All inbound provider requests require:
- `X-Casino-Api-Key`: matches `CASINO_API_KEY`
- `X-Casino-Timestamp`: Unix epoch seconds within `CASINO_WEBHOOK_MAX_SKEW_SECONDS` (default 300s)
- `X-Casino-Signature`: lowercase hex `HMAC-SHA256(CASINO_WEBHOOK_SECRET, raw_request_body)` (canonical `timestamp.raw_body` compatibility should be confirmed against your white-label vendor's webhook specification before production cutover).

---

## Local Quickstart (Docker Compose)

1. Copy `.env.example` to `.env` and populate strong secrets and Daraja sandbox credentials:
   ```bash
   cp .env.example .env
   ```
2. Build and start PostgreSQL, Redis, FastAPI API, Celery Worker, Celery Beat, Admin UI, and Nginx:
   ```bash
   docker compose up -d --build
   ```
3. Run database migrations and seed the Chart of Accounts:
   ```bash
   docker compose exec payment-api alembic upgrade head
   docker compose exec payment-api python -m app.cli seed
   ```
4. Bootstrap the initial Super Admin operator securely (never hardcode passwords):
   ```bash
   docker compose exec -it payment-api python -m app.cli create-admin \
     --username superadmin \
     --email treasury@example.co.ke \
     --full-name "Treasury Super Admin" \
     --role SUPER_ADMIN
   ```
5. Access the services via Nginx (`http://localhost:8080`):
   - **Financial Admin Console:** `http://localhost:8080/`
   - **Swagger / OpenAPI Docs:** `http://localhost:8080/api/docs` (or directly on `http://localhost:8000/docs`)
   - **Health Check:** `http://localhost:8080/health`

---

## Running Automated Tests

Tests run against an async SQLite in-memory database using `FakeDarajaClient` so no live Safaricom credentials are required:

```bash
pytest -v -c pytest.ini tests/
```

To test PostgreSQL migrations cleanly offline:
```bash
alembic upgrade head --sql
```

---

## Database Backup & Restore (PostgreSQL)

**Daily encrypted backup (cron / object storage):**
```bash
pg_dump -Fc -U "$POSTGRES_USER" -h localhost "$POSTGRES_DB" > "backup_$(date -u +%Y%m%dT%H%M%SZ).dump"
```

**Restore verification:**
```bash
pg_restore --clean --if-exists -U "$POSTGRES_USER" -d "$POSTGRES_DB" backup_20261129T000000Z.dump
```
