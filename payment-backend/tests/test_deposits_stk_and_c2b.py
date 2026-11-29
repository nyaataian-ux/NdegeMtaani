from decimal import Decimal
import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_daraja_client
from app.db.models import DepositRequest, Player, PlayerWallet, TransactionStatus, UnmatchedPayment
from app.main import app
from app.services.accounting import AccountingService
from app.services.mpesa import MpesaDarajaClient
from app.services.wallet import WalletService


class FakeDarajaClient(MpesaDarajaClient):
    def __init__(self):
        super().__init__()
        self.stk_calls = []

    async def stk_push(self, phone_number, amount, account_reference, transaction_desc, callback_url):
        self.stk_calls.append(
            {
                "phone_number": phone_number,
                "amount": amount,
                "account_reference": account_reference,
                "callback_url": callback_url,
            }
        )
        return {
            "MerchantRequestID": "MRQ-10001",
            "CheckoutRequestID": f"ws_CO_{len(self.stk_calls):05d}",
            "ResponseCode": "0",
            "ResponseDescription": "Success. Request accepted for processing",
            "CustomerMessage": "Success",
        }


@pytest.mark.asyncio
async def test_stk_push_never_credits_before_callback_and_deduplicates(
    client: AsyncClient, db_session: AsyncSession
):
    fake_daraja = FakeDarajaClient()
    app.dependency_overrides[get_daraja_client] = lambda: fake_daraja
    try:
        # 1. Initiate deposit
        res = await client.post(
            "/api/v1/deposits/initiate",
            json={
                "casino_user_id": "player_001",
                "amount": "500.00",
                "phone_number": "0712345678",
                "idempotency_key": "dep-key-001",
                "metadata": {"username": "juma", "full_name": "Juma Otieno"},
            },
        )
        assert res.status_code == 200, res.text
        data = res.json()
        assert data["account_reference"] == "CAS000001"
        assert data["checkout_request_id"] == "ws_CO_00001"
        assert data["status"] == "PENDING"

        # Verify wallet is STILL 0.00 before callback
        bal_res = await client.get("/api/v1/players/player_001/balance")
        assert Decimal(bal_res.json()["available_balance"]) == Decimal("0.00")

        # 2. Tampered callback amount must NOT credit wallet
        tampered_payload = {
            "Body": {
                "stkCallback": {
                    "MerchantRequestID": "MRQ-10001",
                    "CheckoutRequestID": "ws_CO_00001",
                    "ResultCode": 0,
                    "ResultDesc": "Success",
                    "CallbackMetadata": {
                        "Item": [
                            {"Name": "Amount", "Value": 99999},
                            {"Name": "MpesaReceiptNumber", "Value": "FAKE99999"},
                            {"Name": "TransactionDate", "Value": 20261129120000},
                            {"Name": "PhoneNumber", "Value": 254712345678},
                        ]
                    },
                }
            }
        }
        res_tamper = await client.post("/api/v1/callbacks/stk-result", json=tampered_payload)
        assert res_tamper.status_code == 200
        bal_after_tamper = await client.get("/api/v1/players/player_001/balance")
        assert Decimal(bal_after_tamper.json()["available_balance"]) == Decimal("0.00")

        # Reset STK status back to PENDING for valid test on second deposit
        res2 = await client.post(
            "/api/v1/deposits/initiate",
            json={
                "casino_user_id": "player_001",
                "amount": "500.00",
                "phone_number": "0712345678",
                "idempotency_key": "dep-key-002",
            },
        )
        assert res2.status_code == 200
        checkout_2 = res2.json()["checkout_request_id"]

        valid_cb = {
            "Body": {
                "stkCallback": {
                    "MerchantRequestID": "MRQ-10001",
                    "CheckoutRequestID": checkout_2,
                    "ResultCode": 0,
                    "ResultDesc": "The service request is processed successfully.",
                    "CallbackMetadata": {
                        "Item": [
                            {"Name": "Amount", "Value": 500},
                            {"Name": "MpesaReceiptNumber", "Value": "UAB12345XY"},
                            {"Name": "TransactionDate", "Value": 20261129120500},
                            {"Name": "PhoneNumber", "Value": 254712345678},
                        ]
                    },
                }
            }
        }
        cb1 = await client.post("/api/v1/callbacks/stk-result", json=valid_cb)
        assert cb1.status_code == 200

        # Replay duplicate callback -> wallet must NOT credit twice
        cb2 = await client.post("/api/v1/callbacks/stk-result", json=valid_cb)
        assert cb2.status_code == 200

        bal_final = await client.get("/api/v1/players/player_001/balance")
        assert Decimal(bal_final.json()["available_balance"]) == Decimal("500.00")

        # Cancelled STK push never credits
        res3 = await client.post(
            "/api/v1/deposits/initiate",
            json={
                "casino_user_id": "player_001",
                "amount": "300.00",
                "phone_number": "0712345678",
                "idempotency_key": "dep-key-003",
            },
        )
        checkout_3 = res3.json()["checkout_request_id"]
        cancel_cb = {
            "Body": {
                "stkCallback": {
                    "MerchantRequestID": "MRQ-10001",
                    "CheckoutRequestID": checkout_3,
                    "ResultCode": 1032,
                    "ResultDesc": "Request cancelled by user",
                }
            }
        }
        await client.post("/api/v1/callbacks/stk-result", json=cancel_cb)
        st3 = await client.get(f"/api/v1/deposits/{res3.json()['deposit_request_id']}/status")
        assert st3.json()["status"] == "CANCELLED"
        bal_still = await client.get("/api/v1/players/player_001/balance")
        assert Decimal(bal_still.json()["available_balance"]) == Decimal("500.00")

        # Check GL Trial Balance matches
        tb = await AccountingService(db_session).get_trial_balance()
        assert tb["is_balanced"] is True
    finally:
        app.dependency_overrides.pop(get_daraja_client, None)


@pytest.mark.asyncio
async def test_c2b_matched_duplicate_and_unmatched_admin_allocation(
    client: AsyncClient, db_session: AsyncSession, admin_tokens: dict[str, str]
):
    ws = WalletService(db_session)
    player = await ws.get_or_create_player(
        "c2b_player",
        {"username": "amina", "full_name": "Amina Hassan", "phone_number": "254722111222"},
    )
    await db_session.commit()

    # 1. Valid C2B validation
    val_res = await client.post(
        "/api/v1/callbacks/paybill-validate",
        json={"BillRefNumber": player.account_reference, "TransAmount": "1200.00", "MSISDN": "254722111222"},
    )
    assert val_res.status_code == 200
    assert val_res.json()["ResultCode"] == 0

    # 2. C2B Confirmation matched to CAS reference
    c2b_ok = {
        "TransID": "C2BRCP001",
        "TransAmount": "1200.00",
        "MSISDN": "254722111222",
        "BillRefNumber": player.account_reference.lower(),
        "TransTime": "20261129130000",
    }
    r1 = await client.post("/api/v1/callbacks/paybill-confirm", json=c2b_ok)
    assert r1.status_code == 200
    # Duplicate TransID ignored
    r2 = await client.post("/api/v1/callbacks/paybill-confirm", json=c2b_ok)
    assert r2.status_code == 200

    bal1 = await client.get("/api/v1/players/c2b_player/balance")
    assert Decimal(bal1.json()["available_balance"]) == Decimal("1200.00")

    # 3. Unmatched PayBill receipt -> UNALLOCATED queue, wallet NOT credited
    c2b_unmatched = {
        "TransID": "C2BUNM002",
        "TransAmount": "800.00",
        "MSISDN": "254722111222",
        "BillRefNumber": "WRONG-REF",
        "TransTime": "20261129131000",
    }
    r3 = await client.post("/api/v1/callbacks/paybill-confirm", json=c2b_unmatched)
    assert r3.status_code == 200

    bal2 = await client.get("/api/v1/players/c2b_player/balance")
    assert Decimal(bal2.json()["available_balance"]) == Decimal("1200.00")

    headers = {"Authorization": f"Bearer {admin_tokens['PAYMENT_OPERATOR']}"}
    unmatched_list = (await client.get("/api/v1/admin/unmatched-payments", headers=headers)).json()
    assert len(unmatched_list) == 1
    unmatched_id = unmatched_list[0]["id"]

    # 4. Admin allocates unmatched payment to player
    alloc = await client.post(
        f"/api/v1/admin/unmatched-payments/{unmatched_id}/allocate",
        headers=headers,
        json={"player_id": str(player.id), "resolution_note": "Verified customer MSISDN typo in BillRef"},
    )
    assert alloc.status_code == 200
    assert alloc.json()["status"] == "RESOLVED"

    bal3 = await client.get("/api/v1/players/c2b_player/balance")
    assert Decimal(bal3.json()["available_balance"]) == Decimal("2000.00")

    tb = await AccountingService(db_session).get_trial_balance()
    assert tb["is_balanced"] is True
