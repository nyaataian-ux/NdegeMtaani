from datetime import timedelta
from decimal import Decimal
from typing import Optional
from uuid import UUID

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import (
    AuthorizationError,
    IdempotencyError,
    InvalidTransactionError,
    KycError,
    PlayerNotFoundError,
    WithdrawalLimitError,
)
from app.core.timezone import utc_now
from app.db.models import (
    AdminRole,
    AdminUser,
    AuditLog,
    PlayerKYCStatus,
    WithdrawalRequest,
    WithdrawalStatus,
)
from app.services.accounting import money
from app.services.mpesa import format_kenyan_msisdn
from app.services.wallet import WalletService


class WithdrawalService:
    """Enforces KYC, limits, fund reservation, and dual-control approval workflows."""

    def __init__(self, db: AsyncSession):
        self.db = db
        self.wallet_service = WalletService(db)

    async def create_withdrawal_request(
        self,
        casino_user_id: str,
        amount: Decimal,
        destination_phone: str,
        idempotency_key: str,
        meta: Optional[dict] = None,
    ) -> WithdrawalRequest:
        amt = money(amount)
        if amt < settings.MIN_WITHDRAWAL_KES:
            raise WithdrawalLimitError(f"Minimum withdrawal is KES {settings.MIN_WITHDRAWAL_KES}")
        if amt > settings.MAX_SINGLE_WITHDRAWAL_KES:
            raise WithdrawalLimitError(f"Maximum single withdrawal is KES {settings.MAX_SINGLE_WITHDRAWAL_KES}")

        existing = (
            await self.db.execute(
                select(WithdrawalRequest).where(WithdrawalRequest.idempotency_key == idempotency_key)
            )
        ).scalar_one_or_none()
        if existing:
            raise IdempotencyError("Duplicate withdrawal idempotency_key")

        player = await self.wallet_service.players.get_by_casino_user_id(casino_user_id)
        if not player:
            raise PlayerNotFoundError(f"Player {casino_user_id} not found")
        if not player.is_active:
            raise AuthorizationError("Player account is suspended")
        if settings.REQUIRE_KYC_FOR_WITHDRAWAL and player.kyc_status != PlayerKYCStatus.VERIFIED:
            raise KycError("KYC verification is required before initiating withdrawals")

        formatted_phone = format_kenyan_msisdn(destination_phone)

        # Daily cumulative withdrawal cap (pending + processing + completed in trailing 24h)
        day_start = utc_now() - timedelta(hours=24)
        daily_used = (
            await self.db.execute(
                select(func.coalesce(func.sum(WithdrawalRequest.amount), Decimal("0.00"))).where(
                    WithdrawalRequest.player_id == player.id,
                    WithdrawalRequest.created_at >= day_start,
                    WithdrawalRequest.status.in_(
                        [
                            WithdrawalStatus.PENDING,
                            WithdrawalStatus.PENDING_APPROVAL,
                            WithdrawalStatus.PARTIALLY_APPROVED,
                            WithdrawalStatus.APPROVED,
                            WithdrawalStatus.PROCESSING,
                            WithdrawalStatus.COMPLETED,
                        ]
                    ),
                )
            )
        ).scalar_one()
        if money(daily_used) + amt > settings.MAX_DAILY_WITHDRAWAL_KES:
            raise WithdrawalLimitError(
                f"Daily withdrawal limit of KES {settings.MAX_DAILY_WITHDRAWAL_KES} exceeded"
            )

        requires_dual = amt >= settings.DUAL_APPROVAL_THRESHOLD_KES
        withdrawal = WithdrawalRequest(
            player_id=player.id,
            amount=amt,
            currency="KES",
            destination_phone=formatted_phone,
            status=WithdrawalStatus.PENDING_APPROVAL,
            requires_dual_approval=requires_dual,
            idempotency_key=idempotency_key,
            meta=meta or {},
        )
        self.db.add(withdrawal)
        await self.db.flush()

        # Reserve funds atomically immediately so player cannot double-spend while awaiting approval
        await self.wallet_service.reserve_withdrawal_funds(withdrawal.id, amt)
        return withdrawal

    async def approve_withdrawal(
        self,
        withdrawal_id: UUID,
        approver: AdminUser,
        admin_note: Optional[str] = None,
    ) -> WithdrawalRequest:
        if approver.role not in (AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN, AdminRole.PAYMENT_OPERATOR):
            raise AuthorizationError("Role cannot approve withdrawals")

        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_id)
        if not withdrawal:
            raise InvalidTransactionError("Withdrawal request not found")

        now = utc_now()
        old_status = withdrawal.status.value

        if withdrawal.status == WithdrawalStatus.PENDING_APPROVAL:
            if withdrawal.requires_dual_approval:
                withdrawal.first_approved_by = approver.id
                withdrawal.first_approved_at = now
                withdrawal.status = WithdrawalStatus.PARTIALLY_APPROVED
                withdrawal.admin_note = admin_note
            else:
                withdrawal.approved_by = approver.id
                withdrawal.approved_at = now
                withdrawal.status = WithdrawalStatus.APPROVED
                withdrawal.admin_note = admin_note
        elif withdrawal.status == WithdrawalStatus.PARTIALLY_APPROVED:
            if withdrawal.first_approved_by == approver.id:
                raise AuthorizationError("Dual control requires a different second approver")
            if approver.role not in (AdminRole.SUPER_ADMIN, AdminRole.FINANCE_ADMIN):
                raise AuthorizationError("Final dual approval requires FINANCE_ADMIN or SUPER_ADMIN")
            withdrawal.approved_by = approver.id
            withdrawal.approved_at = now
            withdrawal.status = WithdrawalStatus.APPROVED
            if admin_note:
                withdrawal.admin_note = f"{withdrawal.admin_note or ''} | Final: {admin_note}".strip(" |")
        else:
            raise InvalidTransactionError(f"Cannot approve withdrawal in status {withdrawal.status.value}")

        self.db.add(
            AuditLog(
                admin_user_id=approver.id,
                action="APPROVE_WITHDRAWAL",
                resource_type="WITHDRAWAL_REQUEST",
                resource_id=withdrawal.id,
                old_values={"status": old_status},
                new_values={"status": withdrawal.status.value, "note": admin_note},
                success=True,
            )
        )
        await self.db.flush()
        return withdrawal

    async def reject_withdrawal(
        self,
        withdrawal_id: UUID,
        admin_user: AdminUser,
        reason: str,
    ) -> WithdrawalRequest:
        if admin_user.role not in (
            AdminRole.SUPER_ADMIN,
            AdminRole.FINANCE_ADMIN,
            AdminRole.PAYMENT_OPERATOR,
            AdminRole.COMPLIANCE_OFFICER,
        ):
            raise AuthorizationError("Role cannot reject withdrawals")

        withdrawal = await self.db.get(WithdrawalRequest, withdrawal_id)
        if not withdrawal:
            raise InvalidTransactionError("Withdrawal request not found")
        if withdrawal.status not in (
            WithdrawalStatus.PENDING,
            WithdrawalStatus.PENDING_APPROVAL,
            WithdrawalStatus.PARTIALLY_APPROVED,
            WithdrawalStatus.APPROVED,
        ):
            raise InvalidTransactionError(f"Cannot reject withdrawal in status {withdrawal.status.value}")

        old_status = withdrawal.status.value
        if withdrawal.reservation_ledger_id:
            await self.wallet_service.release_withdrawal_reservation(withdrawal.id, f"Rejected: {reason}")

        withdrawal.status = WithdrawalStatus.REJECTED
        withdrawal.rejection_reason = reason

        self.db.add(
            AuditLog(
                admin_user_id=admin_user.id,
                action="REJECT_WITHDRAWAL",
                resource_type="WITHDRAWAL_REQUEST",
                resource_id=withdrawal.id,
                old_values={"status": old_status},
                new_values={"status": "REJECTED", "reason": reason},
                success=True,
            )
        )
        await self.db.flush()
        return withdrawal
