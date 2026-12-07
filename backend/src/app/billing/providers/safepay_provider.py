"""Safepay Payment Provider implementation for Pakistani Rupee (PKR) transactions."""

from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import json
import os
import uuid
from datetime import UTC, datetime, timedelta
from typing import Any

from app.billing.providers.base import (
    CheckoutSessionResult,
    NormalizedWebhookEvent,
    PaymentProvider,
    PaymentVerificationResult,
    is_production_environment,
)


class SafepayProvider(PaymentProvider):
    """Safepay implementation of PaymentProvider."""

    name = "safepay"

    def __init__(
        self,
        api_key: str | None = None,
        webhook_secret: str | None = None,
        environment: str | None = None,
    ) -> None:
        self._explicit_api_key = api_key
        self._explicit_webhook_secret = webhook_secret
        self._explicit_environment = environment

    @property
    def api_key(self) -> str:
        if self._explicit_api_key is not None:
            return self._explicit_api_key
        return os.getenv("SAFEPAY_API_KEY", "")

    @api_key.setter
    def api_key(self, value: str) -> None:
        self._explicit_api_key = value

    @property
    def secret_key(self) -> str:
        return getattr(self, "_explicit_secret_key", None) or os.getenv("SAFEPAY_SECRET_KEY") or ""

    @secret_key.setter
    def secret_key(self, value: str) -> None:
        self._explicit_secret_key = value

    @property
    def webhook_secret(self) -> str:
        if self._explicit_webhook_secret is not None:
            return self._explicit_webhook_secret
        return os.getenv("SAFEPAY_WEBHOOK_SECRET", "")

    @webhook_secret.setter
    def webhook_secret(self, value: str) -> None:
        self._explicit_webhook_secret = value

    @property
    def environment(self) -> str:
        if self._explicit_environment is not None:
            return self._explicit_environment.lower()
        env_val = os.getenv("SAFEPAY_ENVIRONMENT", "sandbox") or "sandbox"
        return env_val.lower()

    @environment.setter
    def environment(self, value: str) -> None:
        self._explicit_environment = value

    @property
    def api_base_url(self) -> str:
        if self.environment == "production":
            return "https://api.getsafepay.com"
        return "https://sandbox.api.getsafepay.com"

    @property
    def checkout_base_url(self) -> str:
        if self.environment == "production":
            return "https://getsafepay.com/components"
        return "https://sandbox.api.getsafepay.com/components"

    def is_configured(self) -> bool:
        """Check if required Safepay API credentials are provided."""
        return bool(self.api_key and self.api_key.strip())

    def is_live_mode(self) -> bool:
        """Check if using Safepay production mode."""
        return self.environment == "production"

    async def create_checkout_session(
        self,
        user_id: str,
        email: str,
        plan_id: str,
        amount: float,
        currency: str = "PKR",
        return_url: str = "",
        cancel_url: str = "",
        metadata: dict[str, Any] | None = None,
    ) -> CheckoutSessionResult:
        """Safepay checkout is disabled until its live API contract is verified."""
        raise RuntimeError(
            "Safepay checkout is temporarily disabled pending verification of the merchant API contract."
        )

    async def verify_payment(
        self,
        session_or_tracker_id: str,
    ) -> PaymentVerificationResult:
        """Fail closed until the server-side tracker verification contract is confirmed."""
        return PaymentVerificationResult(
            payment_id=session_or_tracker_id,
            status="failed",
            amount=0.0,
            currency="PKR",
            provider=self.name,
            error_message="Safepay server-side payment verification is temporarily disabled.",
        )

    def verify_webhook_signature(
        self,
        headers: dict[str, str],
        raw_body: bytes,
    ) -> bool:
        """Validate Safepay's timestamped HMAC-SHA256 signature over the raw body."""
        signature = (
            headers.get("x-sfpy-signature")
            or headers.get("X-SFPY-SIGNATURE")
            or headers.get("x-safepay-signature")
        )
        timestamp = (
            headers.get("x-sfpy-timestamp")
            or headers.get("X-SFPY-TIMESTAMP")
            or headers.get("x-safepay-timestamp")
        )

        if not signature or not timestamp or not self.webhook_secret:
            return False

        try:
            timestamp_value = datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
            if timestamp_value.tzinfo is None or abs(datetime.now(UTC) - timestamp_value.astimezone(UTC)) > timedelta(minutes=5):
                return False
            secret = base64.b64decode(self.webhook_secret, validate=True)
            supplied = signature.removeprefix("sha256=").strip().lower()
            if len(supplied) != 64:
                return False
            signed = timestamp.encode("utf-8") + b"." + raw_body
            expected = hmac.new(secret, signed, hashlib.sha256).hexdigest()
            return hmac.compare_digest(expected, supplied)
        except (ValueError, TypeError, binascii.Error):
            return False

    def parse_webhook_event(
        self,
        headers: dict[str, str],
        raw_body: bytes,
    ) -> NormalizedWebhookEvent:
        """Parse raw Safepay webhook payload into NormalizedWebhookEvent."""
        data = json.loads(raw_body.decode("utf-8"))
        event_id = data.get("id") or data.get("tracker") or f"sfpy_evt_{uuid.uuid4().hex[:12]}"
        event_type = data.get("event") or data.get("type", "unknown")

        # Map Safepay event names to normalized names
        normalized_type = "unknown"
        if event_type in ("payment:created", "payment.created"):
            normalized_type = "payment.pending"
        elif event_type in ("payment:completed", "payment.completed", "payment:succeeded"):
            normalized_type = "payment.succeeded"
        elif event_type in ("payment:failed", "payment.failed"):
            normalized_type = "payment.failed"
        else:
            normalized_type = event_type

        # Extract details
        tracker = data.get("tracker") or data.get("data", {}).get("token")
        amount_val = data.get("amount") or data.get("data", {}).get("amount")
        amount = float(amount_val) if amount_val is not None else None
        currency = (
            data.get("currency")
            or data.get("data", {}).get("currency")
            or "PKR"
        ).upper()

        metadata = data.get("metadata") or data.get("data", {}).get("metadata") or {}
        customer_id = data.get("customer_id") or data.get("data", {}).get("customer")

        return NormalizedWebhookEvent(
            event_id=event_id,
            event_type=normalized_type,
            provider=self.name,
            customer_id=str(customer_id) if customer_id else None,
            subscription_id=None,
            payment_id=tracker,
            amount=amount,
            currency=currency,
            metadata=metadata,
            raw_data=data,
        )

    async def cancel_subscription(
        self,
        provider_subscription_id: str,
    ) -> bool:
        """Cancel subscription (Safepay primarily operates on tracked payments/orders)."""
        # Safepay does not have recurring auto-debit cancellations in standard API
        return not (is_production_environment() and not self.is_configured())
