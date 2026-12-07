"""Make provider checkout IDs unique across internal payment orders.

Revision ID: 015_payment_session_unique
Revises: 014_chat_session_project_id
"""

from collections.abc import Sequence

from alembic import op
import sqlalchemy as sa

revision: str = "015_payment_session_unique"
down_revision: str | None = "014_chat_session_project_id"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def upgrade() -> None:
    bind = op.get_bind()
    duplicates = bind.execute(
        sa.text(
            "SELECT provider, provider_session_id FROM payments "
            "WHERE provider_session_id IS NOT NULL "
            "GROUP BY provider, provider_session_id HAVING COUNT(*) > 1 LIMIT 1"
        )
    ).first()
    if duplicates:
        raise RuntimeError(
            "Cannot enforce unique provider checkout binding: duplicate payment session IDs exist. "
            "Resolve these records through billing operations before retrying this migration."
        )

    inspector = sa.inspect(bind)
    existing = {index["name"] for index in inspector.get_indexes("payments")}
    if "uq_payments_provider_session" not in existing:
        op.create_index(
            "uq_payments_provider_session",
            "payments",
            ["provider", "provider_session_id"],
            unique=True,
            postgresql_where=sa.text("provider_session_id IS NOT NULL"),
            sqlite_where=sa.text("provider_session_id IS NOT NULL"),
        )


def downgrade() -> None:
    inspector = sa.inspect(op.get_bind())
    existing = {index["name"] for index in inspector.get_indexes("payments")}
    if "uq_payments_provider_session" in existing:
        op.drop_index("uq_payments_provider_session", table_name="payments")
