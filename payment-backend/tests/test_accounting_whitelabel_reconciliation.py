import json
import time
from decimal import Decimal
import pyotp
import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import AccountingError
from app.core.security import compute_hmac_sha256, hash_password
from app.core.timezone import utc_now
from app.db.models import (
    AdminRole,
    AdminUser,
    DepositRequest,
    MpesaTransaction,
    MpesaTransactionType,
    PlayerKYCStatus,
    TransactionStatus,
)
from app.services.accounting import AccountingService
from app.services.wallet import WalletService


def _sign_body(payload: dict) -> tuple[bytes, dict[str, str]]:
    raw = json.dumps(payload).encode("utf-8")
    ts = str(int(time.time()))
    sig = compute_hmac_sha256(settings.CASINO_WEBHOOK_SECRET, raw, ts)
    return raw, {
        "Content-Type": "application/json",
        "X-Casino-Api-Key": settings.CASINO_API_KEY,
        "X-Casino-Timestamp": ts,
        "X-Casino-Signature": sig,
    }


@pytest.mark.asyncio
async def test_double_entry_unbalanced_rejected_and_reversal(db_session: AsyncSession):
    acc = AccountingService(db_session)
    accounts = await acc.get_system_accounts()

    with pytest.raises(AccountingError):
        await acc.create_and_post_journal_entry(
            reference="BAD-JE-001",
            description="Unbalanced entry",
            lines=[
                {"account_id": accounts["MPESA_COLLECTION"].id, "debit": Decimal("100.00"), "credit": Decimal("0.00")},
                {"account_id": accounts["CUSTOMER_WALLET"].id, "debit": Decimal("0.00"), "credit": Decimal("90.00")},
            ],
        )

    je = await acc.create_and_post_journal_entry(
        reference="GOOD-JE-001",
        description="Valid entry",
        lines=[
            {"account_id": accounts["COMPANY_BANK"].id, "debit": Decimal("500.00"), "credit": Decimal("0.00")},
            {"account_id": accounts["MPESA_COLLECTION"].id, "debit": Decimal("0.00"), "credit": Decimal("500.00")},
        ],
    )
    rev = await acc.reverse_journal_entry(je.id, je.id, "Bank sweep correction")
    assert rev.is_reversing is True
    tb = await acc.get_trial_balance()
    assert tb["is_balanced"] is True
    assert tb["total_debits"] == tb["total_credits"]


@pytest.mark.asyncio
async def test_whitelabel_ggr_recon_statements_exports_and_mfa(
    client: AsyncClient, db_session: AsyncSession, admin_tokens: dict[str, str]
):
    ws = WalletService(db_session)
    player = await ws.get_or_create_player(
        "gamer_1",
        {"username": "kipchoge", "full_name": "Kipchoge Test", "phone_number": "254712222333"},
    )
    player.kyc_status = PlayerKYCStatus.VERIFIED
    dep = DepositRequest(
        player_id=player.id,
        amount=Decimal("2000.00"),
        currency="KES",
        payment_method="MPESA_STK_PUSH",
        phone_number="254712222333",
        status=TransactionStatus.PENDING,
        idempotency_key="gamer-dep-1",
    )
    db_session.add(dep)
    await db_session.flush()
    await ws.credit_verified_deposit(dep.id, "GAMEDEP01", Decimal("2000.00"), utc_now())
    db_session.add(
        MpesaTransaction(
            player_id=player.id,
            transaction_type=MpesaTransactionType.STK_PUSH,
            amount=Decimal("2000.00"),
            phone_number="254712222333",
            account_reference=player.account_reference,
            mpesa_receipt_number="GAMEDEP01",
            transaction_date=utc_now(),
            status=TransactionStatus.COMPLETED,
            net_amount=Decimal("2000.00"),
            completed_at=utc_now(),
        )
    )
    await db_session.commit()

    # Invalid HMAC signature rejected
    bad_res = await client.post(
        "/api/v1/provider/transactions",
        headers={"X-Casino-Api-Key": settings.CASINO_API_KEY, "X-Casino-Timestamp": str(int(time.time())), "X-Casino-Signature": "bad"},
        json={
            "casino_user_id": "gamer_1",
            "transaction_type": "BET_PLACEMENT",
            "provider_transaction_id": "BET-1",
            "amount": "500.00",
            "idempotency_key": "idem-bet-1",
        },
    )
    assert bad_res.status_code == 401

    # Valid Bet 500, Win 200, Void 100 (should net valid wagers=400, win=200 -> GGR=200), Bonus 300 (excluded from GGR)
    for tx_type, tx_id, amt in [
        ("BET_PLACEMENT", "BET-100", "500.00"),
        ("WINNING_CREDIT", "WIN-100", "200.00"),
        ("BET_REFUND", "REF-100", "100.00"),
        ("BONUS_CREDIT", "BON-100", "300.00"),
    ]:
        body = {
            "casino_user_id": "gamer_1",
            "transaction_type": tx_type,
            "provider_transaction_id": tx_id,
            "amount": amt,
            "idempotency_key": f"idem-{tx_id}",
        }
        raw, hdrs = _sign_body(body)
        r = await client.post("/api/v1/provider/transactions", content=raw, headers=hdrs)
        assert r.status_code == 200, r.text

    # Idempotent retry returns same txn cleanly
    retry_body = {
        "casino_user_id": "gamer_1",
        "transaction_type": "BET_PLACEMENT",
        "provider_transaction_id": "BET-100",
        "amount": "500.00",
        "idempotency_key": "idem-BET-100",
    }
    raw_r, hdrs_r = _sign_body(retry_body)
    r_dup = await client.post("/api/v1/provider/transactions", content=raw_r, headers=hdrs_r)
    assert r_dup.status_code == 200
    assert r_dup.json()["idempotent_replay"] is True

    # Verify wallet invariant: available = 2000 - 500 + 200 + 100 = 1800, promo = 300
    inv = await ws.verify_wallet_ledger_invariant(player.id)
    assert inv["matches"] is True
    assert inv["wallet_available"] == Decimal("1800.00")
    assert inv["wallet_promotional"] == Decimal("300.00")

    fin_headers = {"Authorization": f"Bearer {admin_tokens['FINANCE_ADMIN']}"}

    # Daily financial report checks GGR = 200.00 (400 valid wagers - 200 wins)
    rep = await client.get("/api/v1/admin/reports/summary?period=daily", headers=fin_headers)
    assert rep.status_code == 200
    rep_json = rep.json()
    assert Decimal(str(rep_json["valid_real_money_wagers"])) == Decimal("400.00")
    assert Decimal(str(rep_json["gross_gaming_revenue"])) == Decimal("200.00")
    assert Decimal(str(rep_json["promotional_bonuses"])) == Decimal("300.00")

    # CSV and XLSX exports succeed
    csv_res = await client.get(f"/api/v1/admin/players/{player.id}/statement?format=csv", headers=fin_headers)
    assert csv_res.status_code == 200
    assert "GAMEDEP01" in csv_res.text

    xlsx_res = await client.get(f"/api/v1/admin/players/{player.id}/statement?format=xlsx", headers=fin_headers)
    assert xlsx_res.status_code == 200
    assert xlsx_res.content[:2] == b"PK"  # Valid ZIP/XLSX container

    # Run daily reconciliation
    recon_res = await client.post("/api/v1/admin/reconciliation/run", headers=fin_headers)
    assert recon_res.status_code == 200
    assert recon_res.json()["discrepancies"] == 0

    # Admin login + TOTP MFA lifecycle
    mfa_admin = AdminUser(
        username="mfa_tester",
        email="mfa@test.local",
        full_name="MFA Tester",
        hashed_password=hash_password("MfaSecurePass1!"),
        role=AdminRole.FINANCE_ADMIN,
        is_active=True,
    )
    db_session.add(mfa_admin)
    await db_session.commit()

    login_1 = await client.post("/api/v1/auth/login", json={"username": "mfa_tester", "password": "MfaSecurePass1!"})
    assert login_1.status_code == 200
    tok = login_1.json()["access_token"]

    setup_res = await client.post("/api/v1/auth/mfa/setup", headers={"Authorization": f"Bearer {tok}"})
    secret = setup_res.json()["secret"]
    code = pyotp.TOTP(secret).now()
    en_res = await client.post("/api/v1/auth/mfa/enable", headers={"Authorization": f"Bearer {tok}"}, json={"code": code})
    assert en_res.json()["mfa_enabled"] is True

    # Login without MFA code now rejected, with TOTP code succeeds
    no_code = await client.post("/api/v1/auth/login", json={"username": "mfa_tester", "password": "MfaSecurePass1!"})
    assert no_code.status_code == 401
    with_code = await client.post(
        "/api/v1/auth/login",
        json={"username": "mfa_tester", "password": "MfaSecurePass1!", "mfa_code": pyotp.TOTP(secret).now()},
    )
    assert with_code.status_code == 200


@pytest.mark.asyncio
async def test_reconciliation_discrepancy_detection_resolution_and_rbac(
    client: AsyncClient, db_session: AsyncSession, admin_tokens: dict[str, str]
):
    # Insert an orphan completed STK MpesaTransaction lacking any DepositRequest -> triggers DISCREPANCY
    db_session.add(
        MpesaTransaction(
            transaction_type=MpesaTransactionType.STK_PUSH,
            amount=Decimal("750.00"),
            phone_number="254719888777",
            account_reference="CAS999999",
            mpesa_receipt_number="ORPHAN750",
            transaction_date=utc_now(),
            status=TransactionStatus.COMPLETED,
            net_amount=Decimal("750.00"),
            completed_at=utc_now(),
        )
    )
    await db_session.commit()

    fin_headers = {"Authorization": f"Bearer {admin_tokens['FINANCE_ADMIN']}"}
    auditor_headers = {"Authorization": f"Bearer {admin_tokens['AUDITOR']}"}
    super_headers = {"Authorization": f"Bearer {admin_tokens['SUPER_ADMIN']}"}

    recon = await client.post("/api/v1/admin/reconciliation/run", headers=fin_headers)
    assert recon.status_code == 200
    assert recon.json()["discrepancies"] >= 1

    rows_res = await client.get("/api/v1/admin/reconciliation?status=DISCREPANCY", headers=fin_headers)
    assert rows_res.status_code == 200
    discrepancy_rows = rows_res.json()
    stk_disc = next(r for r in discrepancy_rows if r["source_type"] == "MPESA_STK")
    assert Decimal(str(stk_disc["difference"])) == Decimal("750.00")

    # AUDITOR cannot resolve discrepancies (403)
    aud_resolve = await client.post(
        f"/api/v1/admin/reconciliation/{stk_disc['id']}/resolve",
        headers=auditor_headers,
        json={"resolution_note": "Attempted by auditor"},
    )
    assert aud_resolve.status_code == 403

    # FINANCE_ADMIN resolves discrepancy with audit trail
    fin_resolve = await client.post(
        f"/api/v1/admin/reconciliation/{stk_disc['id']}/resolve",
        headers=fin_headers,
        json={"resolution_note": "Verified orphan Daraja sandbox test receipt"},
    )
    assert fin_resolve.status_code == 200
    assert fin_resolve.json()["status"] == "RESOLVED"

    # RBAC: FINANCE_ADMIN cannot create staff users (403), SUPER_ADMIN can (200)
    new_user = {
        "username": "new_auditor",
        "email": "auditor2@test.local",
        "full_name": "Second Auditor",
        "password": "StrongPassword9!",
        "role": "AUDITOR",
    }
    denied = await client.post("/api/v1/admin/users", headers=fin_headers, json=new_user)
    assert denied.status_code == 403
    created = await client.post("/api/v1/admin/users", headers=super_headers, json=new_user)
    assert created.status_code == 200
    assert created.json()["role"] == "AUDITOR"

