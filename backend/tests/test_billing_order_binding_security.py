"""Deterministic payment-order binding and fail-closed configuration tests."""

from __future__ import annotations

import asyncio
import hashlib

import pytest

from app.billing.providers.base import is_billing_test_mode, is_production_environment
from app.billing.providers.safepay_provider import SafepayProvider
from app.billing.providers.stripe_provider import StripeProvider
from app.billing.repository import BillingRepository, clear_in_memory_stores

FINGERPRINT = "configured-stripe-account-fingerprint"
EMAIL_HASH = hashlib.sha256(b"owner@example.test").hexdigest()


@pytest.fixture(autouse=True)
def _billing_memory(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("ROXY_BILLING_TEST_MODE", "true")
    for key in ("APP_ENV", "ENV", "ENVIRONMENT", "NODE_ENV", "VERCEL", "VERCEL_ENV", "VERCEL_URL", "K_SERVICE", "APP_BASE_URL"):
        monkeypatch.delenv(key, raising=False)
    monkeypatch.setenv("APP_ENV", "test")
    clear_in_memory_stores()
    yield
    clear_in_memory_stores()


async def _create_order(repo: BillingRepository, *, order_id: str = "order-1", kind: str = "topup") -> None:
    await repo.create_pending_payment_order(
        order_id=order_id,
        user_id="owner-1",
        provider="stripe",
        amount=5.0 if kind == "topup" else 19.0,
        currency="USD",
        payment_type=kind,
        plan_id="pack_5" if kind == "topup" else "pro",
        metadata={
            "account_fingerprint": FINGERPRINT,
            "customer_email_hash": EMAIL_HASH,
            "description": "test order",
        },
    )
    await repo.attach_provider_checkout_session(order_id=order_id, provider="stripe", session_id="cs-1")


def _verified(**overrides: object) -> dict[str, object]:
    values: dict[str, object] = {
        "provider": "stripe",
        "event_id": "evt-1",
        "event_type": "payment.succeeded",
        "raw_payload": {"metadata": {"user_id": "attacker", "plan_id": "team"}},
        "session_id": "cs-1",
        "provider_payment_id": "cs-1",
        "provider_customer_id": "cus-1",
        "amount": 5.0,
        "currency": "USD",
        "actual_account_fingerprint": FINGERPRINT,
        "verified_order_id": "order-1",
        "payment_status": "paid",
        "checkout_status": "complete",
        "checkout_mode": "payment",
        "customer_email_hash": EMAIL_HASH,
    }
    values.update(overrides)
    return values


@pytest.mark.asyncio
async def test_only_bound_paid_order_grants_once_and_duplicate_is_idempotent() -> None:
    repo = BillingRepository()
    await _create_order(repo)
    assert await repo.checkout_order_belongs_to_user(
        provider="stripe", session_id="cs-1", user_id="owner-1"
    )
    assert not await repo.checkout_order_belongs_to_user(
        provider="stripe", session_id="cs-1", user_id="attacker"
    )
    first = await repo.finalize_verified_payment(**_verified())  # type: ignore[arg-type]
    duplicate = await repo.finalize_verified_payment(**_verified())  # type: ignore[arg-type]
    assert first["status"] == "success"
    assert duplicate["status"] == "already_processed"
    wallet = await repo.get_credit_wallet("owner-1")
    assert wallet["remaining_credits"] == 500100.0
    assert (await repo.get_credit_wallet("attacker"))["remaining_credits"] == 100.0
    invoices = await repo.list_invoices("owner-1")
    assert len(invoices) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "overrides",
    [
        {"session_id": "unknown-session"},
        {"actual_account_fingerprint": "other-account"},
        {"verified_order_id": "forged-order"},
        {"provider": "safepay"},
        {"amount": 4.99},
        {"currency": "PKR"},
        {"payment_status": "pending"},
        {"event_type": "payment.failed"},
        {"checkout_status": "expired"},
        {"checkout_mode": "subscription"},
        {"customer_email_hash": None},
        {"customer_email_hash": hashlib.sha256(b"attacker@example.test").hexdigest()},
    ],
)
async def test_mismatched_or_unpaid_order_never_grants_entitlement(overrides: dict[str, object]) -> None:
    repo = BillingRepository()
    await _create_order(repo)
    result = await repo.finalize_verified_payment(**_verified(**overrides))  # type: ignore[arg-type]
    assert result["status"] == "rejected"
    wallet = await repo.get_credit_wallet("owner-1")
    assert wallet["remaining_credits"] == 100.0
    assert await repo.list_invoices("owner-1") == []


@pytest.mark.asyncio
async def test_concurrent_distinct_events_for_same_order_credit_once() -> None:
    repo = BillingRepository()
    await _create_order(repo)
    a = _verified(event_id="evt-a")
    b = _verified(event_id="evt-b")
    results = await asyncio.gather(
        repo.finalize_verified_payment(**a),  # type: ignore[arg-type]
        repo.finalize_verified_payment(**b),  # type: ignore[arg-type]
    )
    assert sorted(result["status"] for result in results) == ["already_paid", "success"]
    wallet = await repo.get_credit_wallet("owner-1")
    assert wallet["remaining_credits"] == 500100.0
    assert len(await repo.list_invoices("owner-1")) == 1


@pytest.mark.parametrize(
    "env",
    [
        {"APP_ENV": "PrOdUcTiOn"},
        {"ENV": "PROD"},
        {"ENVIRONMENT": "production"},
        {"NODE_ENV": "Production"},
        {"VERCEL": "false"},
        {"VERCEL_ENV": "preview"},
        {"VERCEL_URL": "roxy.example"},
        {"K_SERVICE": "billing"},
        {"APP_BASE_URL": "HTTPS://roxy.example"},
    ],
)
def test_test_mode_fails_closed_for_production_indicators(env: dict[str, str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ROXY_BILLING_TEST_MODE", "true")
    for key, value in env.items():
        monkeypatch.setenv(key, value)
    assert is_production_environment(env)
    assert not is_billing_test_mode()


def test_test_mode_fails_closed_when_environment_is_unknown(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ROXY_BILLING_TEST_MODE", "true")
    for key in ("APP_ENV", "ENV", "ENVIRONMENT", "NODE_ENV"):
        monkeypatch.delenv(key, raising=False)
    assert not is_billing_test_mode()


@pytest.mark.asyncio
async def test_unknown_safepay_contract_cannot_create_checkout() -> None:
    provider = SafepayProvider(api_key="configured")
    with pytest.raises(RuntimeError, match="temporarily disabled"):
        await provider.create_checkout_session("u", "e@example.test", "pro", 19, "PKR")
    assert (await provider.verify_payment("tracker-1")).status == "failed"


@pytest.mark.asyncio
async def test_unconfigured_stripe_verification_never_simulates_paid_status() -> None:
    result = await StripeProvider(api_key="").verify_payment("cs-unverified")
    assert result.status == "failed"
    assert result.amount == 0.0
