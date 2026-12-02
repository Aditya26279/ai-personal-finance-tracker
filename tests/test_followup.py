import csv
import io
import ssl
from concurrent.futures import ThreadPoolExecutor
from datetime import date, timedelta
from sqlalchemy import select, update

from backend import ml, security
from backend.config import ledger_today
from backend.db import Session, SessionToken, User
from backend.ledger import month_shift
from test_finwise import member, save


def test_expired_or_missing_session_can_clear_logout_cookie(client):
    assert client.post("/api/auth/logout").status_code == 204
    email = member(client)
    with Session.begin() as db:
        owner = db.scalar(select(User.id).where(User.email == email))
        db.execute(update(SessionToken).where(SessionToken.user_id == owner).values(expires=0))
    assert client.post("/api/auth/logout").status_code == 204
    assert client.cookies.get(security.COOKIE) is None
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/profile").status_code == 401


def test_theme_patch_preserves_newer_profile_fields(client):
    member(client, "Old profile")
    assert client.patch("/api/profile", json={"name":"Updated profile", "currency":"EUR"}).status_code == 200
    updated = client.patch("/api/profile", json={"theme":"dark"}).json()
    assert (updated["name"], updated["currency"], updated["theme"]) == ("Updated profile", "EUR", "dark")


def test_missing_or_invalid_smtp_configuration_does_not_break_public_options(client, monkeypatch):
    monkeypatch.delenv("SMTP_HOST", raising=False)
    monkeypatch.delenv("SMTP_FROM", raising=False)
    assert client.get("/api/options").json()["password_reset_enabled"] is False
    monkeypatch.setenv("SMTP_HOST", "relay.example.test")
    monkeypatch.setenv("SMTP_FROM", "@")
    assert client.get("/api/options").json()["password_reset_enabled"] is False


def test_remote_smtp_requires_verified_tls(monkeypatch):
    monkeypatch.setenv("SMTP_HOST", "relay.example.test")
    monkeypatch.setenv("SMTP_FROM", "finance@example.test")
    monkeypatch.setenv("SMTP_USER", "")
    monkeypatch.setenv("SMTP_PORT", "587")
    monkeypatch.setenv("SMTP_STARTTLS", "false")
    assert not security.reset_delivery_configured()
    monkeypatch.setenv("SMTP_STARTTLS", "true")
    calls = []

    class Relay:
        def __init__(self, host, port, timeout):
            assert host == "relay.example.test" and port == 587
        def __enter__(self):
            return self
        def __exit__(self, *_):
            return False
        def starttls(self, *, context):
            assert context.check_hostname and context.verify_mode == ssl.CERT_REQUIRED
            calls.append("verified TLS")
        def send_message(self, message, *, from_addr, to_addrs):
            assert from_addr == "finance@example.test"
            assert to_addrs == ["payee@example.test"]
            calls.append("sent")

    monkeypatch.setattr(security.smtplib, "SMTP", Relay)
    security.send_reset("payee@example.test", "synthetic-test-token")
    assert calls == ["verified TLS", "sent"]


def test_new_local_signing_key_is_consistent_across_initializers(tmp_path, monkeypatch):
    monkeypatch.delenv("JWT_SECRET", raising=False)
    monkeypatch.setattr(security, "ROOT", tmp_path)
    with ThreadPoolExecutor(max_workers=6) as workers:
        keys = set(workers.map(lambda _: security.signing_key(), range(12)))
    assert len(keys) == 1
    assert len(keys.pop()) >= 32


def test_pending_recurring_expenses_receive_distinct_reminders(client):
    member(client)
    due = (ledger_today() + timedelta(days=3)).isoformat()
    for _ in range(2):
        save(client, title="Monthly subscription", category="Subscriptions", amount="10", day=due, recurring=True)
    reminders = [row for row in client.get("/api/notifications").json() if row["kind"] == "Subscription reminder"]
    assert len(reminders) == 2 and reminders[0]["key"] != reminders[1]["key"]
    assert client.post(f"/api/notifications/{reminders[0]['key']}/read").status_code == 204
    assert sum(row["read"] for row in client.get("/api/notifications").json()) == 1


def test_budget_report_spending_respects_custom_dates(client):
    member(client)
    current = month_shift(ledger_today(), -1)
    save(client, title="Included payment", amount="20", day=current.replace(day=3).isoformat())
    save(client, title="Excluded payment", amount="100", day=current.replace(day=4).isoformat())
    assert client.post("/api/budgets", json={"category":"All expenses", "amount":"500", "month":str(current)}).status_code == 201
    day = current.replace(day=3)
    result = client.get(f"/api/reports/budgets?format=csv&start={day}&end={day}")
    assert result.status_code == 200
    rows = list(csv.reader(io.StringIO(result.text.lstrip("\ufeff"))))
    budget, = [row for row in rows if row[:2] == [str(current), "All expenses"]]
    assert float(budget[3]) == 20
    assert "Excluded payment" not in result.text


def test_known_remaining_commitments_are_added_to_current_spending():
    today = date(2026, 12, 10)
    def charge(day, amount):
        return dict(day=str(day), amount=amount, kind="expense", category="Shopping", recurring=False)
    records = [charge(month_shift(today, offset), 10) for offset in range(-3, 0)]
    records.append(charge(today, 60))
    forecast = ml.forecast(records, today, [dict(charge(today + timedelta(days=1), 60), series_id=None)])
    assert forecast["monthly"]["estimate"] == 46.67


def test_future_commitments_constrain_live_forecast_without_double_counting(client):
    member(client)
    today = ledger_today()
    for offset in range(-3, 0):
        save(client, title="Typical charge", amount="10", day=month_shift(today, offset).isoformat())
    next_month = month_shift(today, 1).isoformat()
    save(client, title="Planned repair", category="Shopping", amount="500", day=next_month)
    save(client, title="Future recurring fee", category="Subscriptions", amount="100", day=next_month, recurring=True)
    response = client.get("/api/predictions")
    assert response.status_code == 200
    prediction = response.json()
    assert prediction["monthly"]["estimate"] == 600
    assert prediction["monthly"]["history"] == 3
    by_category = {row["category"]: row for row in prediction["categories"]}
    assert by_category["Shopping"]["estimate"] == 500
    assert by_category["Subscriptions"]["estimate"] == 100
    assert client.get(f"/api/dashboard?start={next_month}&end={next_month}").json()["expense"] == 0

