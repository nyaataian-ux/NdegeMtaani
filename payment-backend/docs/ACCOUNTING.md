# Financial Accounting & Double-Entry Ledger Specification

All monetary amounts across PostgreSQL tables, Python services, and exports are represented using fixed-point `Decimal` (`Numeric(14, 2)` with `ROUND_HALF_UP`). Floating-point arithmetic is strictly prohibited.

Timestamps are persisted in **UTC** and displayed / exported in **EAT (`Africa/Nairobi`, UTC+03:00)**.

---

## 1. Chart of Accounts (COA)

| Code | Account Name | Type | Normal Balance | Purpose |
| --- | --- | --- | --- | --- |
| `1100` | M-Pesa Collection Control Account | ASSET | Debit | Funds collected via M-Pesa STK Push and C2B PayBill |
| `1110` | M-Pesa Payout Utility Account | ASSET | Debit | Utility prefunded float used for B2C customer withdrawals |
| `1120` | Company Operating Bank Account | ASSET | Debit | Swept settlement / treasury bank balances |
| `2100` | Customer Wallet Liabilities | LIABILITY | Credit | Player `available_balance` owed to customers |
| `2110` | Reserved Withdrawal Funds | LIABILITY | Credit | Player funds locked pending B2C approval/completion |
| `2120` | Unallocated Payments Suspense | LIABILITY | Credit | Unmatched C2B PayBill receipts awaiting investigation |
| `4100` | Gross Gaming Revenue (GGR) | REVENUE | Credit | Net gaming revenue earned from real-money bets vs winnings |
| `4200` | Other Operating Revenue | REVENUE | Credit | Ancillary fees / adjustments |
| `5100` | M-Pesa Transaction Fees | EXPENSE | Debit | Safaricom PayBill / B2C tariff fees |
| `5200` | Platform & Licensing Fees | EXPENSE | Debit | White-label platform & regulatory expenses |
| `5300` | Game Provider Revenue Share | EXPENSE | Debit | Third-party game studio share |
| `5400` | Promotional & Bonus Expenses | EXPENSE | Debit | Non-cashable bonus awards & promo credits |
| `5500` | Operating & Reversal Expenses | EXPENSE | Debit | Write-offs / reconciliation adjustments |

---

## 2. Double-Entry Posting Matrix

Every financial event posts a balanced `JournalEntry` (`SUM(debit) == SUM(credit) > 0`). Posted entries are append-only and cannot be edited or deleted; corrections use `reverse_journal_entry()`.

| Event | Debit Account | Credit Account | Notes |
| --- | --- | --- | --- |
| **Verified STK Push Deposit** | `1100` M-Pesa Collection | `2100` Customer Wallet Liabilities | Triggered **only** after `ResultCode == 0` callback & amount/receipt check |
| **Matched C2B PayBill Deposit** | `1100` M-Pesa Collection | `2100` Customer Wallet Liabilities | Matched case-insensitively on `CASxxxxxx` `BillRefNumber` |
| **Unmatched C2B PayBill Receipt** | `1100` M-Pesa Collection | `2120` Unallocated Payments Suspense | Placed in `UnmatchedPayment` queue; player wallet untouched |
| **Admin Allocation of Unmatched C2B** | `2120` Unallocated Payments Suspense | `2100` Customer Wallet Liabilities | Moves liability from suspense to verified player wallet with audit trail |
| **Withdrawal Request Created** | `2100` Customer Wallet Liabilities | `2110` Reserved Withdrawal Funds | Atomically moves funds `available -> reserved` |
| **Withdrawal Rejected / B2C Failed** | `2110` Reserved Withdrawal Funds | `2100` Customer Wallet Liabilities | Releases reserved funds back to `available_balance` |
| **B2C Payout Completed** | `2110` Reserved Withdrawal Funds | `1110` M-Pesa Payout Utility | Extinguishes customer liability upon Safaricom `ResultCode == 0` |
| **Real-Money Bet Placement** | `2100` Customer Wallet Liabilities | `4100` Gross Gaming Revenue | Deducts real cash wallet and recognizes wager revenue |
| **Real-Money Winning Credit** | `4100` Gross Gaming Revenue | `2100` Customer Wallet Liabilities | Credits real cash winnings and reduces GGR |
| **Real-Money Bet Void / Refund** | `4100` Gross Gaming Revenue | `2100` Customer Wallet Liabilities | Reverses wager back to player cash balance |
| **Promotional Bonus Credit** | `5400` Promotional & Bonus Expenses | `2100` Customer Wallet Liabilities (Memo) / Promo Wallet | Credited to `PlayerWallet.promotional_balance` only; **never** withdrawable as cash and excluded from GGR |

---

## 3. Gross Gaming Revenue (GGR) Formula

```
Valid Real-Money Wagers = SUM(|BET_PLACEMENT, BET_SETTLEMENT, JACKPOT_CONTRIBUTION| where is_real_money = true)
                        - SUM(|BET_CANCELLATION, BET_REFUND| where is_real_money = true)

Real-Money Winnings     = SUM(|WINNING_CREDIT, JACKPOT_PAYOUT| where is_real_money = true)

Gross Gaming Revenue    = Valid Real-Money Wagers - Real-Money Winnings
```

Promotional credits (`is_real_money = false`) are tracked in `PlayerWallet.promotional_balance` and reported separately so bonus campaigns never distort taxable GGR or withdrawable customer cash liabilities.

---

## 4. Daily Reconciliation Invariants

`ReconciliationService.run_reconciliation()` checks without forcing balances:

1. **`MPESA_STK`**: Sum of verified STK `MpesaTransaction` amounts vs completed `MPESA_STK_PUSH` `DepositRequest` amounts.
2. **`MPESA_C2B`**: Completed C2B deposits + `UnmatchedPayment` suspense vs confirmed C2B `MpesaTransaction` totals.
3. **`MPESA_B2C`**: Completed `B2CTransaction` amounts vs completed `WithdrawalRequest` amounts.
4. **`WALLET_LEDGER`**: Sum of each `PlayerWallet` (`available + reserved + promotional`) vs latest `WalletLedger` closing snapshots.
5. **`GL_CUSTOMER_LIABILITY`**: Sum of `PlayerWallet.available + reserved` vs GL (`2100 + 2110`) net balance.
6. **`GL_TRIAL_BALANCE`**: `SUM(JournalEntryLine.debit_amount) == SUM(JournalEntryLine.credit_amount)`.
7. **`BANK_SETTLEMENT`** *(optional)*: External settlement total vs M-Pesa collection net of B2C payouts.

Any non-zero difference emits a `DISCREPANCY` record requiring manual investigation and resolution notes (`RESOLVED`) by a `FINANCE_ADMIN` or `SUPER_ADMIN`.
