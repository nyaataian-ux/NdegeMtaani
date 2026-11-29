import asyncio
from decimal import Decimal
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_daraja_client
from app.core.timezone import utc_now
from app.db.models import DepositRequest, PlayerKYCStatus, TransactionStatus, WithdrawalRequest
from app.main import app
from app.services.accounting import AccountingService
from app.services.mpesa import MpesaDarajaClient
from app.services.wallet import WalletService


class FakeB2CDarajaClient(MpesaDarajaClient):
    def __init__(self):
        super().__init__()
        self.b2c_calls = []
        self.status_queries = []

    async def b2c_payment(self, originator_conversation_id, phone_number, amount, remarks, occasion=None, command_id=None, result_url=None, timeout_url=None):
        self.b2c_calls.append({"orig": originator_conversation_id, "amount": amount})
        return {
            "ConversationID": f"AG_CONV_{len(self.b2c_calls):04d}",
            "OriginatorConversationID": originator_conversation_id,
            "ResponseCode": "0",
            "ResponseDescription": "Accept the service request successfully.",
        }

    async def transaction_status(self, transaction_id, originator_conversation_id, result_url, timeout_url):
        self.status_queries.append(originator_conversation_id)
        return {"ResponseCode": "0", "ResponseDescription": "Query accepted"}


async def _seed_verified_funded_player(db_session: AsyncSession, casino_id: str, balance: Decimal):
    ws = WalletService(db_session)
    player = await ws.get_or_create_player(
        casino_id,
        {"username": casino_id, "full_name": "Verified Winner", "phone_number": "254711000111"},
    )
    player.kyc_status = PlayerKYCStatus.VERIFIED
    dep = DepositRequest(
        player_id=player.id,
        amount=balance,
        currency="KES",
        payment_method="MPESA_STK_PUSH",
        phone_number="254711000111",
        status=TransactionStatus.PENDING,
        idempotency_key=f"seed-dep-{casino_id}",
    )
    db_session.add(dep)
    await db_session.flush()
    await ws.credit_verified_deposit(dep.id, f"SEEDRCP{casino_id[:6].upper()}", balance, utc_now())
    await db_session.commit()
    return player


@pytest.mark.asyncio
async def test_withdrawal_kyc_reservation_dual_approval_and_b2c_lifecycle(
    client: AsyncClient, db_session: AsyncSession, admin_tokens: dict[str, str]
):
    fake_b2c = FakeB2CDarajaClient()
    app.dependency_overrides[get_daraja_client] = lambda: fake_b2c

    try:
        # Unverified player blocked
        ws = WalletService(db_session)
        await ws.get_or_create_player(
            "unverified_u",
            {"username": "unver", "full_name": "Unverified", "phone_number": "254711999888"},
        )
        await db_session.commit()
        r_kyc = await client.post(
            "/api/v1/withdrawals/initiate",
            json={
                "casino_user_id": "unverified_u",
                "amount": "500.00",
                "destination_phone": "254711999888",
                "idempotency_key": "wdr-kyc-1",
            },
        )
        assert r_kyc.status_code == 403

        # Funded verified player with KES 30,000
        await _seed_verified_funded_player(db_session, "winner_1", Decimal("30000.00"))

        # Initiate KES 25,000 withdrawal (>= dual approval threshold KES 20,000)
        r_wdr = await client.post(
            "/api/v1/withdrawals/initiate",
            json={
                "casino_user_id": "winner_1",
                "amount": "25000.00",
                "destination_phone": "254711000111",
                "idempotency_key": "wdr-high-1",
            },
        )
        assert r_wdr.status_code == 200
        wdr_id = r_wdr.json()["withdrawal_request_id"]
        assert r_wdr.json()["requires_dual_approval"] is True

        # Check funds moved immediately from available -> reserved
        bal1 = (await client.get("/api/v1/players/winner_1/balance")).json()
        assert Decimal(bal1["available_balance"]) == Decimal("5000.00")
        assert Decimal(bal1["reserved_balance"]) == Decimal("25000.00")

        # Auditor cannot approve
        r_aud = await client.post(
            f"/api/v1/admin/withdrawals/{wdr_id}/approve",
            headers={"Authorization": f"Bearer {admin_tokens['AUDITOR']}"},
            json={"admin_note": "Trying"},
        )
        assert r_aud.status_code == 403

        # First approval by PAYMENT_OPERATOR
        op_headers = {"Authorization": f"Bearer {admin_tokens['PAYMENT_OPERATOR']}"}
        fin_headers = {"Authorization": f"Bearer {admin_tokens['FINANCE_ADMIN']}"}

        r_app1 = await client.post(
            f"/api/v1/admin/withdrawals/{wdr_id}/approve",
            headers=op_headers,
            json={"admin_note": "First check ok"},
        )
        assert r_app1.status_code == 200
        assert r_app1.json()["status"] == "PARTIALLY_APPROVED"

        # Same operator CANNOT do second approval
        r_self = await client.post(
            f"/api/v1/admin/withdrawals/{wdr_id}/approve",
            headers=op_headers,
            json={"admin_note": "Self second check"},
        )
        assert r_self.status_code == 403

        # Distinct FINANCE_ADMIN approves + dispatches B2C
        r_app2 = await client.post(
            f"/api/v1/admin/withdrawals/{wdr_id}/approve",
            headers=fin_headers,
            json={"admin_note": "Final ok", "auto_dispatch_b2c": True},
        )
        assert r_app2.status_code == 200
        assert r_app2.json()["status"] == "PROCESSING"
        conv_id = r_app2.json()["b2c"]["conversation_id"]

        # B2C success callback arrives
        cb_res = await client.post(
            "/api/v1/callbacks/disbursement-result",
            json={
                "Result": {
                    "ResultCode": 0,
                    "ResultDesc": "The service request is processed successfully.",
                    "ConversationID": conv_id,
                    "OriginatorConversationID": r_app2.json()["b2c"]["originator_conversation_id"],
                    "TransactionID": "B2CPAY0001",
                    "ResultParameters": {"ResultParameter": [{"Key": "TransactionFee", "Value": 33}]},
                }
            },
        )
        assert cb_res.status_code == 200

        # Duplicate callback ignored
        cb_dup = await client.post(
            "/api/v1/callbacks/disbursement-result",
            json={
                "Result": {
                    "ResultCode": 0,
                    "ResultDesc": "Dup",
                    "ConversationID": conv_id,
                    "TransactionID": "B2CPAY0001",
                }
            },
        )
        assert cb_dup.status_code == 200

        bal2 = (await client.get("/api/v1/players/winner_1/balance")).json()
        assert Decimal(bal2["available_balance"]) == Decimal("5000.00")
        assert Decimal(bal2["reserved_balance"]) == Decimal("0.00")

        # Now request KES 3,000 withdrawal that FAILS on B2C -> must refund reserved -> available!
        r_fail_wdr = await client.post(
            "/api/v1/withdrawals/initiate",
            json={
                "casino_user_id": "winner_1",
                "amount": "3000.00",
                "destination_phone": "254711000111",
                "idempotency_key": "wdr-fail-2",
            },
        )
        wdr2_id = r_fail_wdr.json()["withdrawal_request_id"]
        app_fail = await client.post(
            f"/api/v1/admin/withdrawals/{wdr2_id}/approve",
            headers=fin_headers,
            json={"auto_dispatch_b2c": True},
        )
        conv2 = app_fail.json()["b2c"]["conversation_id"]
        await client.post(
            "/api/v1/callbacks/disbursement-result",
            json={
                "Result": {
                    "ResultCode": 2001,
                    "ResultDesc": "Insufficient utility balance",
                    "ConversationID": conv2,
                }
            },
        )
        bal3 = (await client.get("/api/v1/players/winner_1/balance")).json()
        assert Decimal(bal3["available_balance"]) == Decimal("5000.00")
        assert Decimal(bal3["reserved_balance"]) == Decimal("0.00")

        # Timeout case: does NOT release funds blindly; triggers TransactionStatus query
        r_to_wdr = await client.post(
            "/api/v1/withdrawals/initiate",
            json={
                "casino_user_id": "winner_1",
                "amount": "1000.00",
                "destination_phone": "254711000111",
                "idempotency_key": "wdr-to-3",
            },
        )
        wdr3_id = r_to_wdr.json()["withdrawal_request_id"]
        app_to = await client.post(
            f"/api/v1/admin/withdrawals/{wdr3_id}/approve",
            headers=fin_headers,
            json={"auto_dispatch_b2c": True},
        )
        conv3 = app_to.json()["b2c"]["conversation_id"]
        await client.post(
            "/api/v1/callbacks/disbursement-timeout",
            json={"Result": {"ConversationID": conv3, "ResultDesc": "Queue timeout"}},
        )
        bal_to = (await client.get("/api/v1/players/winner_1/balance")).json()
        assert Decimal(bal_to["reserved_balance"]) == Decimal("1000.00")
        q_res = await client.post(
            f"/api/v1/admin/withdrawals/{wdr3_id}/query-timeout",
            headers=fin_headers,
        )
        assert q_res.status_code == 200
        assert len(fake_b2c.status_queries) == 1

        tb = await AccountingService(db_session).get_trial_balance()
        assert tb["is_balanced"] is True
    finally:
        app.dependency_overrides.pop(get_daraja_client, None)


@pytest.mark.asyncio
async def test_concurrent_withdrawals_prevent_negative_balance(
    client: AsyncClient, db_session: AsyncSession
):
    await _seed_verified_funded_player(db_session, "racer_1", Decimal("1000.00"))

    async def req(idx: int):
        return await client.post(
            "/api/v1/withdrawals/initiate",
            json={
                "casino_user_id": "racer_1",
                "amount": "800.00",
                "destination_phone": "254711000111",
                "idempotency_key": f"race-key-{idx}",
            },
        )

    r1, r2 = await asyncio.gather(req(1), req(2))
    statuses = sorted([r1.status_code, r2.status_code])
    assert statuses == [200, 400]

    bal = (await client.get("/api/v1/players/racer_1/balance")).json()
    assert Decimal(bal["available_balance"]) == Decimal("200.00")
    assert Decimal(bal["reserved_balance"]) == Decimal("800.00")
