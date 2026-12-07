"""Billing repository for subscriptions, payments, payment methods, events, and credit wallets.

Provides both PostgreSQL async ORM persistence and thread-safe in-memory fallback
stores for environments without a database connection.
"""

from __future__ import annotations

import logging
import os
import threading
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.billing.providers.base import is_production_environment
from app.db import get_session_factory
from app.models.subscription import (
    CreditWallet,
    Payment,
    PaymentEvent,
    PaymentMethod,
    Subscription,
)

logger = logging.getLogger(__name__)

# Thread-safe in-memory stores for testing and offline development
_MEM_LOCK = threading.RLock()
_MEM_SUBSCRIPTIONS: dict[str, dict[str, Any]] = {}
_MEM_PAYMENT_METHODS: dict[str, list[dict[str, Any]]] = {}
_MEM_INVOICES: dict[str, list[dict[str, Any]]] = {}
_MEM_PAYMENTS: dict[str, list[dict[str, Any]]] = {}
_MEM_EVENTS: set[str] = set()
_MEM_CREDITED_EVENTS: set[str] = set()
_MEM_WALLETS: dict[str, dict[str, Any]] = {}


def clear_in_memory_stores() -> None:
    """Clear in-memory billing stores (useful for test isolation)."""
    with _MEM_LOCK:
        _MEM_SUBSCRIPTIONS.clear()
        _MEM_PAYMENT_METHODS.clear()
        _MEM_INVOICES.clear()
        _MEM_PAYMENTS.clear()
        _MEM_EVENTS.clear()
        _MEM_CREDITED_EVENTS.clear()
        _MEM_WALLETS.clear()


class BillingRepository:
    """Repository handling billing, subscriptions, payment records, and idempotency."""

    def __init__(self, session: AsyncSession | None = None) -> None:
        self._session = session

    @staticmethod
    def _is_production() -> bool:
        """Detect production environment."""
        return is_production_environment()

    def _get_factory(self) -> async_sessionmaker[AsyncSession] | None:
        if not os.environ.get("DATABASE_URL"):
            return None
        return get_session_factory()

    # -------------------------------------------------------------------------
    # Subscriptions
    # -------------------------------------------------------------------------

    async def get_subscription(self, user_id: str) -> dict[str, Any]:
        """Get active user subscription and payment details."""
        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    stmt = (
                        select(Subscription)
                        .where(Subscription.user_id == user_id)
                        .order_by(Subscription.created_at.desc())
                    )
                    res = await db.execute(stmt)
                    sub = res.scalars().first()
                    if sub:
                        pm_stmt = (
                            select(PaymentMethod)
                            .where(PaymentMethod.user_id == user_id, PaymentMethod.is_default.is_(True))
                        )
                        pm_res = await db.execute(pm_stmt)
                        pm = pm_res.scalars().first()
                        pm_dict = None
                        if pm:
                            pm_dict = {
                                "id": pm.id,
                                "brand": pm.brand,
                                "last4": pm.last4,
                                "exp_month": pm.exp_month,
                                "exp_year": pm.exp_year,
                                "is_default": pm.is_default,
                                "provider": pm.provider,
                                "powered_by": pm.provider.title(),
                            }
                        return {
                            "plan": {
                                "id": sub.plan,
                                "name": sub.plan.title() if sub.plan != "free" else "Free (BYOK)",
                                "provider": sub.provider,
                                "status": sub.status,
                                "price_usd": sub.amount_usd,
                                "price_pkr": sub.amount_pkr,
                                "next_billing_date": (
                                    sub.current_period_end.isoformat()
                                    if sub.current_period_end
                                    else None
                                ),
                                "cancel_at_period_end": sub.cancel_at_period_end,
                            },
                            "payment_method": pm_dict,
                        }
            except Exception as exc:
                logger.error(f"Database query failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"Database query failed in production: {exc}") from exc
                logger.warning(f"Falling back to in-memory store in non-production environment: {exc}")

        # In-memory store fallback (dev/test only)
        if not self._is_production() and user_id in _MEM_SUBSCRIPTIONS:
            return _MEM_SUBSCRIPTIONS[user_id]

        return {
            "plan": {
                "id": "free",
                "name": "Free (BYOK)",
                "provider": "stripe",
                "price_usd": 0.0,
                "price_pkr": 0.0,
                "status": "active",
                "next_billing_date": None,
                "cancel_at_period_end": False,
            },
            "payment_method": None,
        }

    async def update_or_create_subscription(
        self,
        user_id: str,
        plan_id: str,
        provider: str = "stripe",
        status: str = "active",
        amount_usd: float = 0.0,
        amount_pkr: float = 0.0,
        provider_customer_id: str | None = None,
        provider_subscription_id: str | None = None,
        cancel_at_period_end: bool = False,
    ) -> dict[str, Any]:
        """Update or create a user's subscription record."""
        now = datetime.now(UTC)
        next_date = now + timedelta(days=30)

        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    stmt = select(Subscription).where(Subscription.user_id == user_id)
                    res = await db.execute(stmt)
                    sub = res.scalars().first()
                    if not sub:
                        sub = Subscription(
                            user_id=user_id,
                            plan=plan_id,
                            provider=provider,
                            status=status,
                            amount_usd=amount_usd,
                            amount_pkr=amount_pkr,
                            provider_customer_id=provider_customer_id,
                            provider_subscription_id=provider_subscription_id,
                            cancel_at_period_end=cancel_at_period_end,
                            current_period_start=now,
                            current_period_end=next_date,
                        )
                        db.add(sub)
                    else:
                        sub.plan = plan_id
                        sub.provider = provider
                        sub.status = status
                        sub.amount_usd = amount_usd
                        sub.amount_pkr = amount_pkr
                        if provider_customer_id:
                            sub.provider_customer_id = provider_customer_id
                        if provider_subscription_id:
                            sub.provider_subscription_id = provider_subscription_id
                        sub.cancel_at_period_end = cancel_at_period_end
                        sub.current_period_end = next_date
                    await db.commit()
            except Exception as exc:
                logger.error(f"Database update failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"Database subscription update failed in production: {exc}") from exc
                logger.warning(f"Falling back to in-memory store in non-production environment: {exc}")
        elif self._is_production():
            raise RuntimeError("Durable database persistence required in production, but DATABASE_URL is not configured.")

        # Update in-memory store
        methods = _MEM_PAYMENT_METHODS.get(user_id, [])
        primary_pm = next((m for m in methods if m.get("is_default")), methods[0] if methods else None)
        sub_record = {
            "plan": {
                "id": plan_id,
                "name": plan_id.title() if plan_id != "free" else "Free (BYOK)",
                "provider": provider,
                "status": status,
                "price_usd": amount_usd,
                "price_pkr": amount_pkr,
                "next_billing_date": next_date.isoformat(),
                "cancel_at_period_end": cancel_at_period_end,
            },
            "payment_method": primary_pm,
        }
        _MEM_SUBSCRIPTIONS[user_id] = sub_record
        return sub_record

    async def cancel_subscription(self, user_id: str) -> dict[str, Any]:
        """Cancel subscription at end of billing cycle."""
        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    stmt = select(Subscription).where(Subscription.user_id == user_id)
                    res = await db.execute(stmt)
                    sub = res.scalars().first()
                    if sub:
                        sub.cancel_at_period_end = True
                        await db.commit()
            except Exception as exc:
                logger.error(f"Database cancel failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"Database cancel failed in production: {exc}") from exc
                logger.warning(f"Falling back to in-memory store in non-production environment: {exc}")
        elif self._is_production():
            raise RuntimeError("Durable database persistence required in production, but DATABASE_URL is not configured.")

        if user_id in _MEM_SUBSCRIPTIONS:
            _MEM_SUBSCRIPTIONS[user_id]["plan"]["cancel_at_period_end"] = True

        return {
            "status": "success",
            "message": "Subscription set to cancel at end of billing period.",
            "active_until": (datetime.now(UTC) + timedelta(days=21)).isoformat(),
        }

    # -------------------------------------------------------------------------
    # Payment Methods
    # -------------------------------------------------------------------------

    async def list_payment_methods(self, user_id: str) -> dict[str, Any]:
        """List payment methods for user with primary designation."""
        methods: list[dict[str, Any]] = []
        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    stmt = (
                        select(PaymentMethod)
                        .where(PaymentMethod.user_id == user_id)
                        .order_by(PaymentMethod.created_at.desc())
                    )
                    res = await db.execute(stmt)
                    pms = res.scalars().all()
                    if pms:
                        for pm in pms:
                            methods.append({
                                "id": pm.id,
                                "brand": pm.brand,
                                "last4": pm.last4,
                                "exp_month": pm.exp_month,
                                "exp_year": pm.exp_year,
                                "is_default": pm.is_default,
                                "provider": pm.provider,
                                "powered_by": pm.provider.title(),
                            })
            except Exception as exc:
                logger.error(f"DB list payment methods failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"DB list payment methods failed in production: {exc}") from exc
                logger.warning(f"Falling back to in-memory store in non-production environment: {exc}")

        if self._is_production() and factory is None:
            raise RuntimeError("Durable database persistence required in production, but DATABASE_URL is not configured.")

        if not methods:
            methods = _MEM_PAYMENT_METHODS.get(user_id, [])

        primary = next((m for m in methods if m.get("is_default")), methods[0] if methods else None)
        saved = [m for m in methods if m != primary]

        return {
            "primary": primary,
            "saved_methods": saved,
            "security_note": "All payments are securely processed and tokenized. No raw card data touches Roxy servers.",
        }

    async def add_payment_method(
        self,
        user_id: str,
        method_data: dict[str, Any],
    ) -> dict[str, Any]:
        """Add a saved payment method."""
        pm_id = method_data.get("payment_method_id") or method_data.get("id") or f"pm_{uuid.uuid4().hex[:12]}"
        is_default = bool(method_data.get("set_as_default", True) or method_data.get("is_default", True))
        provider = method_data.get("provider", "stripe")

        new_pm = {
            "id": pm_id,
            "brand": method_data.get("brand", "visa").lower(),
            "last4": method_data.get("last4", "4242"),
            "exp_month": int(method_data.get("exp_month", 12)),
            "exp_year": int(method_data.get("exp_year", 2028)),
            "is_default": is_default,
            "provider": provider,
            "powered_by": provider.title(),
        }

        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    if is_default:
                        stmt = select(PaymentMethod).where(PaymentMethod.user_id == user_id)
                        res = await db.execute(stmt)
                        for existing in res.scalars().all():
                            existing.is_default = False

                    db_pm = PaymentMethod(
                        id=pm_id,
                        user_id=user_id,
                        provider=provider,
                        brand=new_pm["brand"],
                        last4=new_pm["last4"],
                        exp_month=new_pm["exp_month"],
                        exp_year=new_pm["exp_year"],
                        is_default=is_default,
                    )
                    db.add(db_pm)
                    await db.commit()
            except Exception as exc:
                logger.error(f"DB add payment method failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"DB add payment method failed in production: {exc}") from exc
                logger.warning(f"Falling back to in-memory store in non-production environment: {exc}")
        elif self._is_production():
            raise RuntimeError("Durable database persistence required in production, but DATABASE_URL is not configured.")

        # In-memory storage
        if user_id not in _MEM_PAYMENT_METHODS:
            _MEM_PAYMENT_METHODS[user_id] = []
        if is_default:
            for m in _MEM_PAYMENT_METHODS[user_id]:
                m["is_default"] = False
        _MEM_PAYMENT_METHODS[user_id].insert(0, new_pm)

        # Update active subscription payment method preview
        if user_id in _MEM_SUBSCRIPTIONS:
            _MEM_SUBSCRIPTIONS[user_id]["payment_method"] = new_pm

        return new_pm

    async def delete_payment_method(self, user_id: str, pm_id: str) -> bool:
        """Delete a saved payment method."""
        deleted = False
        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    stmt = select(PaymentMethod).where(
                        PaymentMethod.user_id == user_id, PaymentMethod.id == pm_id
                    )
                    res = await db.execute(stmt)
                    pm = res.scalars().first()
                    if pm:
                        await db.delete(pm)
                        await db.commit()
                        deleted = True
            except Exception as exc:
                logger.error(f"DB delete payment method failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"DB delete payment method failed in production: {exc}") from exc
                logger.warning(f"Falling back to in-memory store in non-production environment: {exc}")
        elif self._is_production():
            raise RuntimeError("Durable database persistence required in production, but DATABASE_URL is not configured.")

        methods = _MEM_PAYMENT_METHODS.get(user_id, [])
        before = len(methods)
        _MEM_PAYMENT_METHODS[user_id] = [m for m in methods if m["id"] != pm_id]
        if len(_MEM_PAYMENT_METHODS[user_id]) < before:
            deleted = True

        # If deleted primary, update subscription
        if user_id in _MEM_SUBSCRIPTIONS and _MEM_SUBSCRIPTIONS[user_id].get("payment_method", {}).get("id") == pm_id:
            remaining = _MEM_PAYMENT_METHODS.get(user_id, [])
            _MEM_SUBSCRIPTIONS[user_id]["payment_method"] = remaining[0] if remaining else None

        return deleted

    # -------------------------------------------------------------------------
    # Invoices & Payments
    # -------------------------------------------------------------------------

    async def list_invoices(self, user_id: str) -> list[dict[str, Any]]:
        """List billing invoices for user."""
        factory = self._get_factory()
        if factory is not None:
            async with factory() as db:
                result = await db.execute(
                    select(Payment)
                    .where(Payment.user_id == user_id, Payment.status == "paid")
                    .order_by(Payment.updated_at.desc())
                )
                return [self._payment_invoice(row) for row in result.scalars().all()]
        return _MEM_INVOICES.get(user_id, [])

    @staticmethod
    def _payment_invoice(payment: Payment) -> dict[str, Any]:
        """Project a committed payment order as its invoice; no separate paid flag exists."""
        currency = payment.currency.upper()
        return {
            "id": payment.id,
            "date": payment.updated_at.strftime("%b %d, %Y"),
            "description": payment.metadata_json.get("description", f"Roxy-AI {payment.plan_id or 'Payment'}"),
            "amount_usd": payment.amount if currency == "USD" else 0.0,
            "amount_pkr": payment.amount if currency == "PKR" else 0.0,
            "currency": currency,
            "status": "Paid",
            "invoice_pdf_url": "#",
        }

    async def create_pending_payment_order(
        self,
        *,
        order_id: str,
        user_id: str,
        provider: str,
        amount: float,
        currency: str,
        payment_type: str,
        plan_id: str,
        metadata: dict[str, Any],
    ) -> None:
        """Persist the server-priced order before creating a provider checkout."""
        record = {
            "id": order_id,
            "user_id": user_id,
            "provider": provider,
            "provider_payment_id": None,
            "provider_customer_id": None,
            "provider_session_id": None,
            "amount": float(amount),
            "currency": currency.upper(),
            "status": "pending",
            "payment_type": payment_type,
            "plan_id": plan_id,
            "metadata_json": dict(metadata),
            "created_at": datetime.now(UTC).isoformat(),
        }
        factory = self._get_factory()
        if factory is not None:
            async with factory() as db:
                db.add(Payment(
                    id=order_id,
                    user_id=user_id,
                    provider=provider,
                    amount=float(amount),
                    currency=currency.upper(),
                    status="pending",
                    payment_type=payment_type,
                    plan_id=plan_id,
                    metadata_json=dict(metadata),
                ))
                await db.commit()
        elif self._is_production():
            raise RuntimeError("Durable payment order storage is required in production.")
        else:
            with _MEM_LOCK:
                _MEM_PAYMENTS.setdefault(user_id, []).insert(0, record)

    async def attach_provider_checkout_session(
        self,
        *,
        order_id: str,
        provider: str,
        session_id: str,
    ) -> None:
        """Bind the provider-created checkout ID to its previously stored order."""
        if not session_id or len(session_id) > 128:
            raise ValueError("Provider returned an invalid checkout session identifier.")
        factory = self._get_factory()
        if factory is not None:
            async with factory() as db:
                result = await db.execute(
                    select(Payment).where(Payment.id == order_id, Payment.provider == provider).with_for_update()
                )
                order = result.scalars().first()
                if order is None or order.status != "pending" or order.provider_session_id is not None:
                    raise RuntimeError("Pending payment order could not be bound to provider checkout.")
                order.provider_session_id = session_id
                await db.commit()
            return
        with _MEM_LOCK:
            for payments in _MEM_PAYMENTS.values():
                for memory_order in payments:
                    if memory_order["id"] == order_id and memory_order["provider"] == provider:
                        if memory_order["status"] != "pending" or memory_order["provider_session_id"] is not None:
                            raise RuntimeError("Pending payment order could not be bound to provider checkout.")
                        memory_order["provider_session_id"] = session_id
                        return
        raise RuntimeError("Pending payment order was not found.")

    async def has_checkout_order(self, *, provider: str, session_id: str) -> bool:
        """Cheap preflight lookup; finalization rechecks and locks the order atomically."""
        factory = self._get_factory()
        if factory is not None:
            async with factory() as db:
                result = await db.execute(
                    select(Payment.id).where(
                        Payment.provider == provider,
                        Payment.provider_session_id == session_id,
                    ).limit(1)
                )
                return result.scalar_one_or_none() is not None
        with _MEM_LOCK:
            return any(
                order["provider"] == provider and order.get("provider_session_id") == session_id
                for payments in _MEM_PAYMENTS.values()
                for order in payments
            )

    async def checkout_order_belongs_to_user(self, *, provider: str, session_id: str, user_id: str) -> bool:
        """Authorize a customer's payment-status lookup without exposing another order."""
        factory = self._get_factory()
        if factory is not None:
            async with factory() as db:
                result = await db.execute(
                    select(Payment.id).where(
                        Payment.provider == provider,
                        Payment.provider_session_id == session_id,
                        Payment.user_id == user_id,
                    ).limit(1)
                )
                return result.scalar_one_or_none() is not None
        with _MEM_LOCK:
            return any(
                order["provider"] == provider
                and order.get("provider_session_id") == session_id
                and order["user_id"] == user_id
                for payments in _MEM_PAYMENTS.values()
                for order in payments
            )

    async def finalize_verified_payment(
        self,
        *,
        provider: str,
        event_id: str,
        event_type: str,
        raw_payload: dict[str, Any],
        session_id: str,
        provider_payment_id: str | None,
        provider_customer_id: str | None,
        amount: float,
        currency: str,
        actual_account_fingerprint: str,
        verified_order_id: str | None,
        payment_status: str,
        checkout_status: str,
        checkout_mode: str | None,
        customer_email_hash: str | None,
    ) -> dict[str, Any]:
        """Validate and commit one paid order, entitlement, wallet, and event atomically."""
        factory = self._get_factory()
        if factory is None:
            if self._is_production():
                raise RuntimeError("Durable database storage is required to finalize a payment.")
            return self._finalize_verified_payment_in_memory(
                provider=provider,
                event_id=event_id,
                event_type=event_type,
                session_id=session_id,
                provider_payment_id=provider_payment_id,
                provider_customer_id=provider_customer_id,
                amount=amount,
                currency=currency,
                actual_account_fingerprint=actual_account_fingerprint,
                verified_order_id=verified_order_id,
                payment_status=payment_status,
                checkout_status=checkout_status,
                checkout_mode=checkout_mode,
                customer_email_hash=customer_email_hash,
            )

        try:
            async with factory() as db:  # noqa: SIM117 - session lifetime encloses transaction
                async with db.begin():
                    # Insert first to serialize concurrent deliveries on the unique event key.
                    dialect = db.bind.dialect.name if db.bind is not None else ""
                    event_insert: Any
                    if dialect == "postgresql":
                        from sqlalchemy.dialects.postgresql import insert as pg_event_insert
                        event_insert = pg_event_insert(PaymentEvent)
                    elif dialect == "sqlite":
                        from sqlalchemy.dialects.sqlite import insert as sqlite_event_insert
                        event_insert = sqlite_event_insert(PaymentEvent)
                    else:
                        raise RuntimeError(f"Unsupported transactional billing database: {dialect}")
                    await db.execute(
                        event_insert.values(
                            provider=provider,
                            provider_event_id=event_id,
                            event_id=event_id,
                            event_type=event_type,
                            payload=raw_payload,
                            processed=False,
                        )
                        .on_conflict_do_nothing(index_elements=["provider", "provider_event_id"])
                    )
                    event_result = await db.execute(
                        select(PaymentEvent)
                        .where(PaymentEvent.provider == provider, PaymentEvent.provider_event_id == event_id)
                        .with_for_update()
                    )
                    event = event_result.scalars().first()
                    if event is None:
                        raise RuntimeError("Webhook idempotency record could not be locked.")
                    if event.processed:
                        return {"status": "already_processed", "event_id": event_id}
                    if event_type != "payment.succeeded":
                        return {"status": "rejected", "reason": "non_success_event"}

                    order_result = await db.execute(
                        select(Payment)
                        .where(Payment.provider == provider, Payment.provider_session_id == session_id)
                        .with_for_update()
                    )
                    order = order_result.scalars().first()
                    if order is None:
                        return {"status": "rejected", "reason": "unknown_order"}
                    if (
                        order.metadata_json.get("account_fingerprint") != actual_account_fingerprint
                        or verified_order_id != order.id
                    ):
                        return {"status": "rejected", "reason": "order_binding_mismatch"}
                    if order.status != "pending":
                        if order.status == "paid":
                            event.processed = True
                            event.processed_at = datetime.now(UTC)
                            return {"status": "already_paid", "event_id": event_id}
                        return {"status": "rejected", "reason": "order_not_pending"}
                    if (
                        payment_status != "paid"
                        or checkout_status != "complete"
                        or checkout_mode != ("payment" if order.payment_type == "topup" else "subscription")
                    ):
                        return {"status": "rejected", "reason": "provider_payment_not_paid"}
                    if round(float(order.amount) * 100) != round(float(amount) * 100) or order.currency.upper() != currency.upper():
                        return {"status": "rejected", "reason": "amount_or_currency_mismatch"}
                    if not customer_email_hash or order.metadata_json.get("customer_email_hash") != customer_email_hash:
                        return {"status": "rejected", "reason": "customer_mismatch"}
                    expected_plan_id = order.plan_id
                    if order.payment_type not in ("subscription", "topup"):
                        return {"status": "rejected", "reason": "unknown_order_type"}

                    order.provider_payment_id = provider_payment_id or session_id
                    order.provider_customer_id = provider_customer_id
                    order.status = "paid"
                    order.updated_at = datetime.now(UTC)

                    # Serialize per-owner financial updates with the unique wallet row.
                    if order.payment_type == "topup":
                        if dialect == "sqlite":
                            from sqlalchemy.dialects.sqlite import insert as sqlite_insert
                            wallet_insert: Any = sqlite_insert(CreditWallet)
                        else:
                            from sqlalchemy.dialects.postgresql import insert as pg_insert
                            wallet_insert = pg_insert(CreditWallet)
                        await db.execute(
                            wallet_insert.values(
                                user_id=order.user_id,
                                remaining_credits=100.0,
                                used_this_month=0.0,
                                estimated_cost_usd=0.0,
                                estimated_cost_pkr=0.0,
                            ).on_conflict_do_nothing(index_elements=["user_id"])
                        )
                        wallet_result = await db.execute(
                            select(CreditWallet).where(CreditWallet.user_id == order.user_id).with_for_update()
                        )
                        wallet = wallet_result.scalars().first()
                        if wallet is None:
                            raise RuntimeError("Credit wallet row could not be locked.")
                        from app.billing.service import TOP_UP_PACKS
                        pack = next((item for item in TOP_UP_PACKS if item["id"] == expected_plan_id), None)
                        if pack is None:
                            raise RuntimeError("Stored payment order references an unknown top-up pack.")
                        wallet.remaining_credits += float(pack["credits"])
                        wallet.estimated_cost_usd = (wallet.estimated_cost_usd or 0.0) + (amount if currency.upper() == "USD" else 0.0)
                        wallet.estimated_cost_pkr = (wallet.estimated_cost_pkr or 0.0) + (amount if currency.upper() == "PKR" else 0.0)
                    else:
                        subscription_result = await db.execute(
                            select(Subscription).where(Subscription.user_id == order.user_id).order_by(Subscription.created_at.desc()).limit(1).with_for_update()
                        )
                        subscription = subscription_result.scalars().first()
                        from app.billing.service import PLANS
                        plan = next((item for item in PLANS if item["id"] == expected_plan_id), None)
                        if plan is None:
                            raise RuntimeError("Stored payment order references an unknown subscription plan.")
                        now = datetime.now(UTC)
                        values = {
                            "plan": expected_plan_id,
                            "provider": provider,
                            "status": "active",
                            "provider_customer_id": provider_customer_id,
                            "provider_subscription_id": None,
                            "amount_usd": float(plan["price_usd"]),
                            "amount_pkr": float(plan["price_pkr"]),
                            "cancel_at_period_end": False,
                            "current_period_start": now,
                            "current_period_end": now + timedelta(days=30),
                        }
                        if subscription is None:
                            db.add(Subscription(user_id=order.user_id, **values))
                        else:
                            for key, value in values.items():
                                setattr(subscription, key, value)

                    event.processed = True
                    event.processed_at = datetime.now(UTC)
            return {"status": "success", "event_id": event_id}
        except Exception as exc:
            logger.exception("Atomic verified payment finalization failed")
            raise RuntimeError("Atomic payment finalization failed; safe webhook retry required.") from exc

    def _finalize_verified_payment_in_memory(self, **kwargs: Any) -> dict[str, Any]:
        """Test-only in-memory equivalent, protected by one process-wide lock."""
        with _MEM_LOCK:
            provider = kwargs["provider"]
            event_id = kwargs["event_id"]
            event_key = f"{provider}:{event_id}"
            if event_key in _MEM_EVENTS:
                return {"status": "already_processed", "event_id": event_id}
            if kwargs["event_type"] != "payment.succeeded":
                return {"status": "rejected", "reason": "non_success_event"}
            order = next(
                (item for payments in _MEM_PAYMENTS.values() for item in payments
                 if item["provider"] == provider and item.get("provider_session_id") == kwargs["session_id"]),
                None,
            )
            if order is None:
                return {"status": "rejected", "reason": "unknown_order"}
            if (
                order["metadata_json"].get("account_fingerprint") != kwargs["actual_account_fingerprint"]
                or kwargs["verified_order_id"] != order["id"]
            ):
                return {"status": "rejected", "reason": "order_binding_mismatch"}
            if order["status"] == "paid":
                _MEM_EVENTS.add(event_key)
                return {"status": "already_paid", "event_id": event_id}
            if order["status"] != "pending":
                return {"status": "rejected", "reason": "order_not_pending"}
            if (
                kwargs["payment_status"] != "paid"
                or kwargs["checkout_status"] != "complete"
                or kwargs["checkout_mode"] != ("payment" if order["payment_type"] == "topup" else "subscription")
                or round(float(order["amount"]) * 100) != round(float(kwargs["amount"]) * 100)
                or order["currency"] != kwargs["currency"].upper()
                or not kwargs["customer_email_hash"]
                or order["metadata_json"].get("customer_email_hash") != kwargs["customer_email_hash"]
            ):
                return {"status": "rejected", "reason": "provider_or_order_mismatch"}
            order["status"] = "paid"
            order["provider_payment_id"] = kwargs["provider_payment_id"] or kwargs["session_id"]
            order["provider_customer_id"] = kwargs["provider_customer_id"]
            if order["payment_type"] == "topup":
                from app.billing.service import TOP_UP_PACKS
                pack = next(item for item in TOP_UP_PACKS if item["id"] == order["plan_id"])
                wallet = _MEM_WALLETS.setdefault(order["user_id"], {
                    "user_id": order["user_id"], "remaining_credits": 100.0,
                    "used_this_month": 0.0, "estimated_cost_usd": 0.0, "estimated_cost_pkr": 0.0,
                })
                wallet["remaining_credits"] += float(pack["credits"])
                if order["currency"] == "USD":
                    wallet["estimated_cost_usd"] += order["amount"]
                else:
                    wallet["estimated_cost_pkr"] += order["amount"]
            else:
                from app.billing.service import PLANS
                plan = next(item for item in PLANS if item["id"] == order["plan_id"])
                next_date = datetime.now(UTC) + timedelta(days=30)
                _MEM_SUBSCRIPTIONS[order["user_id"]] = {
                    "plan": {
                        "id": plan["id"], "name": plan["name"], "provider": provider,
                        "status": "active", "price_usd": plan["price_usd"], "price_pkr": plan["price_pkr"],
                        "next_billing_date": next_date.isoformat(), "cancel_at_period_end": False,
                    },
                    "payment_method": None,
                }
            plan_name = order["plan_id"]
            if order["payment_type"] == "subscription":
                from app.billing.service import PLANS
                plan_name = next(item["name"] for item in PLANS if item["id"] == order["plan_id"])
                description = f"Roxy-AI {plan_name} Subscription ({provider.title()})"
            else:
                description = f"Credit Top-Up ({order['plan_id']}) ({provider.title()})"
            _MEM_INVOICES.setdefault(order["user_id"], []).insert(0, {
                "id": order["id"], "date": datetime.now(UTC).strftime("%b %d, %Y"),
                "description": description,
                "amount_usd": order["amount"] if order["currency"] == "USD" else 0.0,
                "amount_pkr": order["amount"] if order["currency"] == "PKR" else 0.0,
                "currency": order["currency"], "status": "Paid", "invoice_pdf_url": "#",
            })
            _MEM_EVENTS.add(event_key)
            return {"status": "success", "event_id": event_id}

    async def add_invoice(self, user_id: str, invoice_data: dict[str, Any]) -> dict[str, Any]:
        """Add an invoice for user."""
        if user_id not in _MEM_INVOICES:
            _MEM_INVOICES[user_id] = []
        _MEM_INVOICES[user_id].insert(0, invoice_data)
        return invoice_data

    async def record_payment(self, user_id: str, payment_data: dict[str, Any]) -> dict[str, Any]:
        """Record normalized payment transaction in DB and memory."""
        p_id = payment_data.get("id") or str(uuid.uuid4())
        record = {
            "id": p_id,
            "user_id": user_id,
            "provider": payment_data.get("provider", "stripe"),
            "provider_payment_id": payment_data.get("provider_payment_id"),
            "provider_customer_id": payment_data.get("provider_customer_id"),
            "provider_session_id": payment_data.get("provider_session_id"),
            "amount": float(payment_data.get("amount", 0.0)),
            "currency": payment_data.get("currency", "USD").upper(),
            "status": payment_data.get("status", "paid"),
            "payment_type": payment_data.get("payment_type", "subscription"),
            "plan_id": payment_data.get("plan_id"),
            "created_at": datetime.now(UTC).isoformat(),
        }

        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    db_p = Payment(
                        id=p_id,
                        user_id=user_id,
                        provider=record["provider"],
                        provider_payment_id=record["provider_payment_id"],
                        provider_customer_id=record["provider_customer_id"],
                        provider_session_id=record["provider_session_id"],
                        amount=record["amount"],
                        currency=record["currency"],
                        status=record["status"],
                        payment_type=record["payment_type"],
                        plan_id=record["plan_id"],
                    )
                    db.add(db_p)
                    await db.commit()
            except Exception as exc:
                logger.error(f"DB record payment failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"DB record payment failed in production: {exc}") from exc
                logger.warning(f"Falling back to in-memory store in non-production environment: {exc}")
        elif self._is_production():
            raise RuntimeError("Durable database persistence required in production, but DATABASE_URL is not configured.")

        if user_id not in _MEM_PAYMENTS:
            _MEM_PAYMENTS[user_id] = []
        _MEM_PAYMENTS[user_id].insert(0, record)
        return record

    # -------------------------------------------------------------------------
    # Idempotent Webhook Event Deduplication
    # -------------------------------------------------------------------------

    async def record_webhook_event(
        self,
        event_id: str,
        provider: str,
        event_type: str,
        raw_payload: dict[str, Any] | None = None,
    ) -> bool:
        """Atomically record event ID. Return True if event should be processed (new or pending retry), False if already processed."""
        key = f"{provider}:{event_id}"
        with _MEM_LOCK:
            if key in _MEM_EVENTS:
                logger.info(f"Duplicate webhook event detected in memory: {key}")
                return False

        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    stmt = select(PaymentEvent).where(
                        PaymentEvent.provider == provider,
                        PaymentEvent.provider_event_id == event_id,
                    )
                    res = await db.execute(stmt)
                    existing = res.scalars().first()
                    if existing:
                        if existing.processed:
                            logger.info(f"Duplicate completed webhook event detected in DB: {key}")
                            with _MEM_LOCK:
                                _MEM_EVENTS.add(key)
                            return False
                        # If existing record has already credited wallet, prevent duplicate processing
                        if existing.payload and existing.payload.get("wallet_credited") is True:
                            logger.info(f"Webhook event already credited in DB, skipping duplicate processing: {key}")
                            return False
                        # If existing record is not yet marked processed, allow safe retry
                        logger.info(f"Retrying incomplete webhook event from DB: {key}")
                        return True

                    event = PaymentEvent(
                        provider=provider,
                        provider_event_id=event_id,
                        event_type=event_type,
                        payload=raw_payload or {},
                        processed=False,
                    )
                    db.add(event)
                    await db.commit()
            except IntegrityError:
                # Concurrent worker delivery conflict: another worker inserted this event row
                logger.info(f"Concurrent webhook insert conflict on {key}; verifying existing record.")
                try:
                    async with factory() as db_retry:
                        stmt = select(PaymentEvent).where(
                            PaymentEvent.provider == provider,
                            PaymentEvent.provider_event_id == event_id,
                        )
                        res = await db_retry.execute(stmt)
                        existing = res.scalars().first()
                        if existing:
                            return not (
                                existing.processed
                                or (existing.payload and existing.payload.get("wallet_credited") is True)
                            )
                except Exception as check_exc:
                    logger.error(f"Failed to check existing event after IntegrityError: {check_exc}")
                    return False
            except Exception as exc:
                logger.error(f"DB record webhook event error: {exc}")
                if self._is_production():
                    raise RuntimeError(f"DB record webhook event error in production: {exc}") from exc
                raise
        elif self._is_production():
            raise RuntimeError("Durable database persistence required in production, but DATABASE_URL is not configured.")

        return True

    async def mark_webhook_event_processed(
        self,
        provider: str,
        event_id: str,
    ) -> None:
        """Mark event processed=True only after all financial operations succeed."""
        key = f"{provider}:{event_id}"
        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    stmt = select(PaymentEvent).where(
                        PaymentEvent.provider == provider,
                        PaymentEvent.provider_event_id == event_id,
                    )
                    res = await db.execute(stmt)
                    event = res.scalars().first()
                    if event:
                        event.processed = True
                        event.processed_at = datetime.now(UTC)
                        await db.commit()
            except Exception as exc:
                logger.error(f"DB mark webhook event processed error: {exc}")
                if self._is_production():
                    raise RuntimeError(f"DB mark webhook event processed error in production: {exc}") from exc
                raise
        with _MEM_LOCK:
            _MEM_EVENTS.add(key)

    # -------------------------------------------------------------------------
    # Credit Wallet
    # -------------------------------------------------------------------------

    async def get_credit_wallet(self, user_id: str) -> dict[str, Any]:
        """Get or initialize user credit wallet."""
        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    stmt = select(CreditWallet).where(CreditWallet.user_id == user_id)
                    res = await db.execute(stmt)
                    wallet = res.scalars().first()
                    if wallet:
                        return {
                            "user_id": wallet.user_id,
                            "remaining_credits": wallet.remaining_credits,
                            "used_this_month": wallet.used_this_month,
                            "estimated_cost_usd": wallet.estimated_cost_usd,
                            "estimated_cost_pkr": wallet.estimated_cost_pkr,
                        }
            except Exception as exc:
                logger.error(f"DB get wallet failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"DB get wallet failed in production: {exc}") from exc
                logger.warning(f"Falling back to in-memory store in non-production environment: {exc}")

        if not self._is_production() and user_id in _MEM_WALLETS:
            return _MEM_WALLETS[user_id]

        initial = {
            "user_id": user_id,
            "remaining_credits": 100.0,
            "used_this_month": 0.0,
            "estimated_cost_usd": 0.0,
            "estimated_cost_pkr": 0.0,
        }
        with _MEM_LOCK:
            _MEM_WALLETS[user_id] = initial
        return initial

    async def credit_wallet(
        self,
        user_id: str,
        credits: float,
        cost_usd: float = 0.0,
        cost_pkr: float = 0.0,
        event_id: str | None = None,
        provider: str = "stripe",
    ) -> dict[str, Any]:
        """Add credits to user's wallet with durable event-bound idempotency."""
        mem_key = f"{provider}:{event_id}" if event_id else None
        with _MEM_LOCK:
            if mem_key and mem_key in _MEM_CREDITED_EVENTS:
                logger.info(f"In-memory duplicate credit prevented for event: {mem_key}")
                return await self.get_credit_wallet(user_id)

        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    # If event_id is supplied, check under row-lock if already credited
                    if event_id:
                        ev_stmt = (
                            select(PaymentEvent)
                            .where(
                                PaymentEvent.provider == provider,
                                PaymentEvent.provider_event_id == event_id,
                            )
                            .with_for_update()
                        )
                        ev_res = await db.execute(ev_stmt)
                        ev = ev_res.scalars().first()
                        if ev:
                            ev_payload = dict(ev.payload or {})
                            if ev_payload.get("wallet_credited") is True:
                                logger.info(f"Durable duplicate credit prevented for event: {event_id}")
                                w_stmt = select(CreditWallet).where(CreditWallet.user_id == user_id)
                                w_res = await db.execute(w_stmt)
                                w = w_res.scalars().first()
                                return {
                                    "user_id": user_id,
                                    "remaining_credits": w.remaining_credits if w else 100.0,
                                    "used_this_month": w.used_this_month if w else 0.0,
                                    "estimated_cost_usd": w.estimated_cost_usd if w else 0.0,
                                    "estimated_cost_pkr": w.estimated_cost_pkr if w else 0.0,
                                }
                            # Mark wallet credited on the event record
                            ev_payload["wallet_credited"] = True
                            ev_payload["credited_amount"] = credits
                            ev.payload = ev_payload

                    stmt = (
                        select(CreditWallet)
                        .where(CreditWallet.user_id == user_id)
                        .with_for_update()
                    )
                    res = await db.execute(stmt)
                    wallet = res.scalars().first()
                    if not wallet:
                        wallet = CreditWallet(
                            user_id=user_id,
                            remaining_credits=100.0 + credits,
                            used_this_month=0.0,
                            estimated_cost_usd=cost_usd,
                            estimated_cost_pkr=cost_pkr,
                        )
                        db.add(wallet)
                    else:
                        wallet.remaining_credits += credits
                        wallet.estimated_cost_usd = (wallet.estimated_cost_usd or 0.0) + cost_usd
                        wallet.estimated_cost_pkr = (wallet.estimated_cost_pkr or 0.0) + cost_pkr
                    await db.commit()
            except Exception as exc:
                logger.error(f"DB credit wallet failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"DB credit wallet failed in production: {exc}") from exc
                raise
        elif self._is_production():
            raise RuntimeError("Durable database persistence required in production, but DATABASE_URL is not configured.")

        if mem_key:
            with _MEM_LOCK:
                _MEM_CREDITED_EVENTS.add(mem_key)

        if factory is not None:
            wallet_mem = await self.get_credit_wallet(user_id)
            with _MEM_LOCK:
                _MEM_WALLETS[user_id] = wallet_mem
            return wallet_mem

        with _MEM_LOCK:
            wallet_mem = await self.get_credit_wallet(user_id)
            wallet_mem["remaining_credits"] += credits
            _MEM_WALLETS[user_id] = wallet_mem
            return wallet_mem

    async def deduct_credits(self, user_id: str, credits: float) -> bool:
        """Deduct credits from user wallet if sufficient balance exists."""
        wallet = await self.get_credit_wallet(user_id)
        if wallet["remaining_credits"] < credits:
            return False

        factory = self._get_factory()
        if factory is not None:
            try:
                async with factory() as db:
                    stmt = select(CreditWallet).where(CreditWallet.user_id == user_id)
                    res = await db.execute(stmt)
                    w = res.scalars().first()
                    if w:
                        w.remaining_credits -= credits
                        w.used_this_month += credits
                        await db.commit()
            except Exception as exc:
                logger.error(f"DB deduct credits failed: {exc}")
                if self._is_production():
                    raise RuntimeError(f"DB deduct credits failed in production: {exc}") from exc
                logger.warning(f"Falling back to in-memory store in non-production environment: {exc}")
        elif self._is_production():
            raise RuntimeError("Durable database persistence required in production, but DATABASE_URL is not configured.")

        wallet["remaining_credits"] -= credits
        wallet["used_this_month"] += credits
        _MEM_WALLETS[user_id] = wallet
        return True
