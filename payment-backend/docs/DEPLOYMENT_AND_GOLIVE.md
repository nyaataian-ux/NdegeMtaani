# Deployment & Safaricom Daraja Production Go-Live Checklist

## 1. Environment & Network Topology

- **Transport Security (TLS 1.2+):** Terminate HTTPS at your edge load balancer or public Nginx server (Certbot / ACM / Cloudflare Origin CA) forwarding `/api/` and `/` cleanly to `payment-nginx`. Never expose unencrypted HTTP callbacks to Safaricom in production.
- **Database & Redis Isolation:** Bind `postgres` (`5432`) and `redis` (`6379`) to private VPC/Docker subnets only; remove public host port mappings before production deployment.
- **CORS:** Restrict `CORS_ORIGINS` strictly to your deployed Finance Admin origin(s).

---

## 2. Sandbox vs Production Separation

Default `.env.example` settings target **Safaricom Daraja Sandbox** (`MPESA_ENV=sandbox`, ShortCode `174379`). Never reuse sandbox keys, passkeys, or test shortcodes in production.

| Setting | Sandbox | Production |
| --- | --- | --- |
| `MPESA_ENV` | `sandbox` | `production` |
| `MPESA_BASE_URL` | `https://sandbox.safaricom.co.ke` | `https://api.safaricom.co.ke` |
| `MPESA_SHORTCODE` | Test shortcode (`174379`) | Licensed Business PayBill ShortCode |
| `MPESA_PARTY_B` | `174379` | Licensed Business PayBill ShortCode |
| `MPESA_PASSKEY` | Sandbox Daraja Passkey | Production Lipa Na M-Pesa Online Passkey (from Safaricom email/portal) |
| `MPESA_B2C_INITIATOR_NAME` | Sandbox API operator | Approved Safaricom Portal B2C API Initiator Username |
| `MPESA_B2C_SECURITY_CREDENTIAL` | Encrypted with Sandbox `.cer` | Initiator password encrypted with Safaricom **Production** public X.509 certificate |

---

## 3. Safaricom Daraja Production Go-Live Checklist

1. **Domain-Neutral Callback Paths:**
   Safaricom production rejects callback URLs containing reserved keywords (`mpesa`, `safaricom`, `vodafone`, `m-pesa`). This backend uses compliant paths:
   - STK Result: `https://<your-domain>/api/v1/callbacks/stk-result?token=<MPESA_CALLBACK_SECRET>`
   - C2B Validation: `https://<your-domain>/api/v1/callbacks/paybill-validate?token=<MPESA_CALLBACK_SECRET>`
   - C2B Confirmation: `https://<your-domain>/api/v1/callbacks/paybill-confirm?token=<MPESA_CALLBACK_SECRET>`
   - B2C Result: `https://<your-domain>/api/v1/callbacks/disbursement-result?token=<MPESA_CALLBACK_SECRET>`
   - B2C Timeout: `https://<your-domain>/api/v1/callbacks/disbursement-timeout?token=<MPESA_CALLBACK_SECRET>`

2. **Public Reachability Verification:**
   Verify from an external network that `POST https://<your-domain>/api/v1/callbacks/stk-result?token=...` reaches FastAPI over valid HTTPS without WAF/bot-protection challenges (Safaricom servers do not solve JS/CAPTCHA challenges).

3. **C2B PayBill URL Registration:**
   Register your production `ValidationURL` and `ConfirmationURL` once against the live PayBill ShortCode via `MpesaDarajaClient.register_c2b_urls()` (or Safaricom Daraja C2B v2 API), setting `ResponseType=Completed` or `Cancelled` per business continuity policy.

4. **Encrypt B2C Security Credential with Safaricom Production Certificate:**
   Download `ProductionCertificate.cer` from Safaricom Daraja Portal and generate `MPESA_B2C_SECURITY_CREDENTIAL` via OpenSSL RSA PKCS#1 v1.5 encryption of the B2C initiator password (`base64`).

5. **B2C Utility Float & Payout Dual Control:**
   - Pre-fund the Safaricom M-Pesa B2C Utility Account (`1110`).
   - Confirm `DUAL_APPROVAL_THRESHOLD_KES` (default `20000.00`), `MAX_SINGLE_WITHDRAWAL_KES`, `MAX_DAILY_WITHDRAWAL_KES`, and `REQUIRE_KYC_FOR_WITHDRAWAL=true`.
   - Ensure at least two distinct `FINANCE_ADMIN` / `SUPER_ADMIN` accounts exist with **TOTP MFA enabled** for dual-control payout approval.

6. **White-Label Casino Integration Verification:**
   - Confirm exact webhook endpoint paths, header names, and HMAC signature format (`raw_body` vs `timestamp.raw_body`) with the white-label casino provider's technical documentation.
   - Exchange production `CASINO_API_KEY` and `CASINO_WEBHOOK_SECRET`.

7. **Celery Beat Scheduled Jobs:**
   Confirm `celery-worker` and `celery-beat` containers are running cleanly so:
   - Stale pending STK deposits are queried via Daraja `STK Query`.
   - Timed-out B2C withdrawals trigger `TransactionStatus` queries (never blind retries).
   - Daily reconciliation runs automatically after midnight EAT (`21:30 UTC`).

8. **Dry-Run Live Smoke Test (KES 10.00):**
   Execute one live KES 10 STK deposit, one KES 10 direct PayBill C2B deposit using `CAS000001`, and one controlled KES 50 B2C withdrawal; inspect `CallbackEvent`, `WalletLedger`, `JournalEntry`, and `TrialBalance` (`is_balanced == true`) in the Admin Dashboard before opening to public player traffic.
