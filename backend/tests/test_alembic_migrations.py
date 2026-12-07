"""Comprehensive tests for Alembic migration history, single-head determinism, and revision schema limits."""

from __future__ import annotations

import importlib.util
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from sqlalchemy import create_engine, inspect, text


def _load_payment_session_migration():
    migration_path = Path(__file__).resolve().parents[1] / "alembic" / "versions" / "015_unique_provider_checkout_session.py"
    spec = importlib.util.spec_from_file_location("payment_session_migration", migration_path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_migration_chain_integrity_and_revision_id_lengths() -> None:
    """Audit that every revision ID is <= 32 characters and exactly 1 head exists."""
    alembic_ini_path = Path(__file__).resolve().parents[1] / "alembic.ini"
    config = Config(str(alembic_ini_path))
    config.set_main_option("script_location", str(alembic_ini_path.parent / "alembic"))
    script_dir = ScriptDirectory.from_config(config)

    heads = script_dir.get_heads()
    assert len(heads) == 1, f"Expected exactly 1 Alembic head, got {heads}"
    head_rev = heads[0]
    assert head_rev == "015_payment_session_unique"

    revisions = list(script_dir.walk_revisions("base", head_rev))
    assert len(revisions) == 15

    # Verify that NO revision ID exceeds the 32-character limit of alembic_version.version_num
    for rev in revisions:
        assert len(rev.revision) <= 32, (
            f"Revision ID '{rev.revision}' length {len(rev.revision)} exceeds 32 characters, "
            f"which will cause overflow in alembic_version.version_num!"
        )

    # Verify specific revisions
    rev_map = {r.revision: r for r in revisions}
    assert "010_cowork_artifacts_open_work" in rev_map
    assert rev_map["010_cowork_artifacts_open_work"].down_revision == "009_deep_app_catalog"
    assert rev_map["011_trust_reliability_hardening"].down_revision == "010_cowork_artifacts_open_work"
    assert rev_map["012_billing_connectors"].down_revision == "011_trust_reliability_hardening"
    assert rev_map["013_confirmation_challenges"].down_revision == "012_billing_connectors"
    assert rev_map["014_chat_session_project_id"].down_revision == "013_confirmation_challenges"


def test_migration_fresh_and_incremental_upgrade_paths() -> None:
    """Verify that Alembic can traverse upgrade paths for both fresh and incremental migrations."""
    alembic_ini_path = Path(__file__).resolve().parents[1] / "alembic.ini"
    config = Config(str(alembic_ini_path))
    config.set_main_option("script_location", str(alembic_ini_path.parent / "alembic"))
    script_dir = ScriptDirectory.from_config(config)

    # 1. Fresh path: base -> 014_chat_session_project_id
    path_fresh = list(script_dir.walk_revisions("base", "014_chat_session_project_id"))
    assert len(path_fresh) == 14

    # 2. Upgrade path from existing 013 -> 014
    path_from_013 = list(script_dir.walk_revisions("013_confirmation_challenges", "014_chat_session_project_id"))
    assert len(path_from_013) == 2
    assert [r.revision for r in path_from_013] == [
        "014_chat_session_project_id",
        "013_confirmation_challenges",
    ]

    # 3. Upgrade path from existing 012 -> 014
    path_from_012 = list(script_dir.walk_revisions("012_billing_connectors", "014_chat_session_project_id"))
    assert len(path_from_012) == 3
    assert [r.revision for r in path_from_012] == [
        "014_chat_session_project_id",
        "013_confirmation_challenges",
        "012_billing_connectors",
    ]


def test_payment_session_migration_enforces_unique_non_null_provider_sessions() -> None:
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE payments (provider VARCHAR(32), provider_session_id VARCHAR(128))"))
        migration = _load_payment_session_migration()
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
        indexes = {index["name"]: index for index in inspect(connection).get_indexes("payments")}
        assert bool(indexes["uq_payments_provider_session"]["unique"])


def test_payment_session_migration_aborts_on_existing_duplicate_binding() -> None:
    engine = create_engine("sqlite://")
    with engine.begin() as connection:
        connection.execute(text("CREATE TABLE payments (provider VARCHAR(32), provider_session_id VARCHAR(128))"))
        connection.execute(
            text("INSERT INTO payments VALUES ('stripe', 'cs-duplicate'), ('stripe', 'cs-duplicate')")
        )
        migration = _load_payment_session_migration()
        with (
            Operations.context(MigrationContext.configure(connection)),
            pytest.raises(RuntimeError, match="duplicate payment session IDs"),
        ):
            migration.upgrade()
