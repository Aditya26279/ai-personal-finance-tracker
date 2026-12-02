"""Exercise the integrated app against a disposable PostgreSQL database."""
from fastapi.testclient import TestClient
from sqlalchemy import text
from .db import Notification, Session, engine, lock_user
from .main import app

def main():
    if engine.dialect.name != "postgresql":
        raise SystemExit("Set DATABASE_URL to a disposable PostgreSQL database.")
    with TestClient(app) as client:
        demo = client.post("/api/auth/demo")
        demo.raise_for_status()
        user_id = demo.json()["id"]
        with Session.begin() as writer:
            lock_user(writer, user_id)
            with Session.begin() as check:
                check.execute(text("SET LOCAL lock_timeout = '1500ms'"))
                check.add(Notification(user_id=user_id, key="foreign-key-lock-smoke"))
                check.flush()
        dashboard = client.get("/api/dashboard?period=six-months")
        dashboard.raise_for_status()
        stats = dashboard.json()
        assert stats["balance"] > 0 and stats["forecast"] > 0 and len(stats["details"]) == 6
        export = client.get("/api/reports/monthly")
        export.raise_for_status()
        assert export.content.startswith(b"%PDF")
        client.request("DELETE", "/api/profile", json={"password": ""}).raise_for_status()
        assert client.get("/api/profile").status_code == 401
        print("PostgreSQL smoke checks passed")

if __name__ == "__main__":
    main()

