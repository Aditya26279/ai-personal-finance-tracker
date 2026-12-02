import os
import secrets
import tempfile
from pathlib import Path

test_data = tempfile.TemporaryDirectory(prefix="finwise-tests-")
root = Path(test_data.name)
os.environ["DATABASE_URL"] = f"sqlite:///{(root / 'tests.sqlite3').as_posix()}"
os.environ["MODEL_DIR"] = str(root / "models")
os.environ["JWT_SECRET"] = secrets.token_urlsafe(48)
os.environ["DEMO_ENABLED"] = "true"
os.environ["COOKIE_SECURE"] = "false"
os.environ["APP_URL"] = "http://127.0.0.1:8000"

import pytest
from alembic import command
from alembic.config import Config
from fastapi.testclient import TestClient
from backend.db import engine
from backend.main import app
from backend.security import buckets

@pytest.fixture(scope="session", autouse=True)
def migrate_test_database():
    command.upgrade(Config("alembic.ini"), "head")
    yield
    engine.dispose()
    test_data.cleanup()

@pytest.fixture
def client():
    buckets.clear()
    with TestClient(app) as client:
        yield client

