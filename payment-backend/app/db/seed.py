from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.models import AccountingAccount, AccountType, SystemSetting

SYSTEM_CHART_OF_ACCOUNTS = [
    ("1100", "M-Pesa Collection Account", AccountType.ASSET, "PayBill / STK collections held at Safaricom M-Pesa"),
    ("1110", "M-Pesa Payout Account", AccountType.ASSET, "B2C utility / payout float held at Safaricom M-Pesa"),
    ("1120", "Company Bank Settlement Account", AccountType.ASSET, "Commercial bank treasury & settlement sweeps"),
    ("2100", "Customer Wallet Liabilities", AccountType.LIABILITY, "Available real-money and bonus obligations owed to players"),
    ("2110", "Reserved Withdrawal Liabilities", AccountType.LIABILITY, "Player withdrawal funds locked pending B2C completion"),
    ("2120", "Unallocated Customer Payments", AccountType.LIABILITY, "Unmatched PayBill C2B receipts held pending admin allocation"),
    ("4100", "Gross Gaming Revenue", AccountType.REVENUE, "Valid real-money wagers net of player winnings"),
    ("4200", "Other Revenue", AccountType.REVENUE, "Non-gaming operational & adjustment revenue"),
    ("5100", "M-Pesa Transaction Charges", AccountType.EXPENSE, "Safaricom collection and disbursement tariffs"),
    ("5200", "White-Label Platform Fees", AccountType.EXPENSE, "Platform provider revenue share and licensing fees"),
    ("5300", "Game Provider Fees", AccountType.EXPENSE, "Third-party game aggregator royalty expenses"),
    ("5400", "Promotional & Bonus Expense", AccountType.EXPENSE, "Promotional credits and bonus awards cost"),
    ("5500", "Operating Expenses", AccountType.EXPENSE, "General casino financial operations expenses"),
]

DEFAULT_SYSTEM_SETTINGS = [
    ("min_deposit_kes", "10.00", "Minimum deposit amount in KES"),
    ("max_deposit_kes", "150000.00", "Maximum single deposit amount in KES"),
    ("min_withdrawal_kes", "50.00", "Minimum withdrawal amount in KES"),
    ("max_single_withdrawal_kes", "150000.00", "Maximum single withdrawal amount in KES"),
    ("max_daily_withdrawal_kes", "300000.00", "Maximum daily cumulative withdrawal per player in KES"),
    ("dual_approval_threshold_kes", "20000.00", "Withdrawal threshold requiring dual admin approval in KES"),
    ("require_kyc_for_withdrawal", "true", "Require verified KYC before withdrawal initiation"),
    ("allow_unallocated_c2b", "true", "Accept unmatched PayBill C2B payments into suspense queue"),
]


async def seed_chart_of_accounts(db: AsyncSession) -> dict[str, AccountingAccount]:
    accounts_by_code: dict[str, AccountingAccount] = {}
    for code, name, acc_type, description in SYSTEM_CHART_OF_ACCOUNTS:
        result = await db.execute(select(AccountingAccount).where(AccountingAccount.code == code))
        acc = result.scalar_one_or_none()
        if not acc:
            acc = AccountingAccount(
                code=code,
                name=name,
                account_type=acc_type,
                description=description,
                is_system_account=True,
                is_active=True,
                currency="KES",
            )
            db.add(acc)
            await db.flush()
        accounts_by_code[code] = acc
    return accounts_by_code


async def seed_system_settings(db: AsyncSession) -> None:
    for key, value, description in DEFAULT_SYSTEM_SETTINGS:
        result = await db.execute(select(SystemSetting).where(SystemSetting.key == key))
        setting = result.scalar_one_or_none()
        if not setting:
            db.add(
                SystemSetting(
                    key=key,
                    value=value,
                    description=description,
                    is_sensitive=False,
                )
            )
    await db.flush()
