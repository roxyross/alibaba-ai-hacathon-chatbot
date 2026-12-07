"""Payment Provider base abstraction interface and standardized data models."""

from __future__ import annotations

import hashlib
import os
from abc import ABC, abstractmethod
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any


def is_production_environment(env: Mapping[str, str] | None = None) -> bool:
    """Detect production environment including Vercel indicators."""
    source = env if env is not None else os.environ
    app_env = source.get("APP_ENV", "").strip().lower()
    env_name = source.get("ENV", "").strip().lower()
    environment = source.get("ENVIRONMENT", "").strip().lower()
    node_env = source.get("NODE_ENV", "").strip().lower()
    return (
        app_env in ("production", "prod")
        or env_name in ("production", "prod")
        or environment in ("production", "prod")
        or node_env in ("production", "prod")
        or bool(source.get("VERCEL"))
        or bool(source.get("VERCEL_ENV"))
        or bool(source.get("VERCEL_URL"))
        or bool(source.get("K_SERVICE"))
        or source.get("APP_BASE_URL", "").strip().lower().startswith("https://")
    )


def is_billing_test_mode() -> bool:
    """Allow explicit billing simulations only outside every production environment."""
    test_mode = os.environ.get("ROXY_BILLING_TEST_MODE", "").strip().lower() in ("1", "true")
    explicit_nonproduction = any(
        os.environ.get(name, "").strip().lower() in ("dev", "development", "local", "test", "testing")
        for name in ("APP_ENV", "ENV", "ENVIRONMENT", "NODE_ENV")
    )
    return test_mode and explicit_nonproduction and not is_production_environment()


@dataclass
class CheckoutSessionResult:
    """Standardized checkout session result across providers."""

    session_id: str
    checkout_url: str
    provider: str
    amount: float
    currency: str
    status: str = "pending"
    client_secret: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        return {
            "session_id": self.session_id,
            "checkout_url": self.checkout_url,
            "provider": self.provider,
            "amount": self.amount,
            "currency": self.currency,
            "status": self.status,
            "client_secret": self.client_secret,
            "metadata": self.metadata,
        }


@dataclass
class PaymentVerificationResult:
    """Standardized payment verification result."""

    payment_id: str
    status: str  # paid, pending, failed, canceled
    amount: float
    currency: str
    provider: str
    customer_id: str | None = None
    subscription_id: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)
    error_message: str | None = None
    checkout_status: str | None = None
    checkout_mode: str | None = None
    live_mode: bool | None = None
    customer_email: str | None = None
    merchant_id: str | None = None
    checkout_order_id: str | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "payment_id": self.payment_id,
            "status": self.status,
            "amount": self.amount,
            "currency": self.currency,
            "provider": self.provider,
            "customer_id": self.customer_id,
            "subscription_id": self.subscription_id,
            "metadata": self.metadata,
            "error_message": self.error_message,
        }


@dataclass
class NormalizedWebhookEvent:
    """Standardized webhook event payload across providers."""

    event_id: str
    event_type: str  # checkout.completed, payment.succeeded, payment.failed, subscription.deleted
    provider: str
    customer_id: str | None = None
    subscription_id: str | None = None
    payment_id: str | None = None
    amount: float | None = None
    currency: str | None = None
    metadata: dict[str, Any] = field(default_factory=dict)
    raw_data: dict[str, Any] = field(default_factory=dict)
    checkout_session_id: str | None = None
    merchant_id: str | None = None
    live_mode: bool | None = None


class PaymentProvider(ABC):
    """Abstract base payment provider interface."""

    name: str

    def account_fingerprint(self) -> str:
        """Non-reversible binding to the provider credentials used for an order."""
        identity = [self.name]
        for attribute in ("api_key", "client_id", "merchant_id", "environment"):
            value = getattr(self, attribute, "")
            if value:
                identity.append(str(value).strip().lower() if attribute == "environment" else str(value).strip())
        return hashlib.sha256("\0".join(identity).encode("utf-8")).hexdigest()

    @abstractmethod
    def is_configured(self) -> bool:
        """Return True if required API credentials for this provider are present."""
        ...

    @abstractmethod
    def is_live_mode(self) -> bool:
        """Return True if provider is using production/live credentials, False for test/sandbox."""
        ...

    @abstractmethod
    async def create_checkout_session(
        self,
        user_id: str,
        email: str,
        plan_id: str,
        amount: float,
        currency: str,
        return_url: str,
        cancel_url: str,
        metadata: dict[str, Any] | None = None,
    ) -> CheckoutSessionResult:
        """Create a payment or subscription checkout session."""
        ...

    @abstractmethod
    async def verify_payment(
        self,
        session_or_tracker_id: str,
    ) -> PaymentVerificationResult:
        """Verify payment status server-side."""
        ...

    @abstractmethod
    def verify_webhook_signature(
        self,
        headers: dict[str, str],
        raw_body: bytes,
    ) -> bool:
        """Validate cryptographic webhook signature from provider."""
        ...

    @abstractmethod
    def parse_webhook_event(
        self,
        headers: dict[str, str],
        raw_body: bytes,
    ) -> NormalizedWebhookEvent:
        """Parse raw webhook bytes into normalized event model."""
        ...

    @abstractmethod
    async def cancel_subscription(
        self,
        provider_subscription_id: str,
    ) -> bool:
        """Cancel a subscription with the payment provider."""
        ...
