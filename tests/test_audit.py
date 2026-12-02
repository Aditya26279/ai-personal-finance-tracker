import csv
import io
from datetime import timedelta

import pandas as pd
from sqlalchemy import select

from backend import ml
from backend.config import ledger_today
from backend.db import Recurring, Session
from backend.ledger import month_shift
from test_finwise import entry, member, save


def test_future_entries_are_visible_but_excluded_from_actuals(client):
    member(client)
    today = ledger_today()
    next_day = today + timedelta(days=1)
    save(client, title="Actual coffee", amount="15.01")
    save(client, title="Planned payment", amount="120", day=next_day.isoformat())
    assert client.get("/api/transactions?search=planned").json()["total"] == 1
    period = f"start={today}&end={next_day}"
    actual = client.get(f"/api/dashboard?{period}").json()
    assert actual["expense"] == 15.01
    assert actual["balance"] == -15.01 and actual["details"][-1]["savings"] == -15.01
    assert len(actual["recent"]) == 1 and next_day.isoformat() not in actual["heatmap"]
    month = month_shift(next_day, 0)
    response = client.post("/api/budgets", json={"category":"All expenses", "amount":"100", "month":str(month)})
    assert response.status_code == 201
    budget, = client.get(f"/api/budgets?month={month}").json()
    assert budget["spent"] == (15.01 if today.month == next_day.month else 0)
    report = client.get(f"/api/reports/monthly?format=csv&{period}")
    assert "Actual coffee" in report.text and "Planned payment" not in report.text


def test_budget_thresholds_use_unrounded_minor_units(client):
    member(client)
    save(client, amount="100.01")
    assert client.post("/api/budgets", json={
        "category":"All expenses", "amount":"100", "month":ledger_today().isoformat()
    }).status_code == 201
    item, = client.get("/api/budgets").json()
    assert item["utilization"] == 100.0 and item["status"] == "exceeded"
    assert item["remaining"] == -0.01
    assert client.get("/api/budgets?month=9999-12-01").status_code == 422


def test_editing_an_occurrence_preserves_schedule_and_export_never_multiplies_it(client):
    member(client)
    initial_day = month_shift(ledger_today(), -2)
    original = save(client, title="Monthly transit", amount="100", day=initial_day.isoformat(), recurring=True)
    url = "/api/transactions/" + str(original["id"])
    changed = client.patch(url, json=entry(title="One revised transit receipt", amount="110",
                                          day=initial_day.isoformat(), recurring=True))
    assert changed.status_code == 200
    booked = client.get("/api/transactions?search=monthly+transit").json()["items"]
    assert booked and all(row["scheduled_occurrence"] and row["amount"] == 100 for row in booked)
    exported = client.get("/api/transactions/export").text
    exported_rows = list(csv.DictReader(io.StringIO(exported.lstrip("\ufeff"))))
    assert {row["recurring"].lower() for row in exported_rows} == {"false"}
    with Session() as db:
        schedule = db.scalar(select(Recurring).where(Recurring.user_id == original["user_id"]))
        assert schedule.anchor == initial_day
        assert '"Monthly transit"' in schedule.payload
    stopped = client.patch(url, json=entry(title="Formerly recurring", day=initial_day.isoformat(), recurring=False))
    assert stopped.status_code == 200
    assert stopped.json()["scheduled_occurrence"] and not stopped.json()["recurring"]
    remaining = client.get("/api/transactions?search=monthly+transit").json()["items"]
    assert all(row["scheduled_occurrence"] and not row["recurring"] for row in remaining)


def test_two_period_backtest_does_not_read_intermediate_actuals():
    dates = pd.date_range("2025-05-01", periods=19, freq="MS")
    frame = pd.DataFrame({"expense":[1000 + 30 * i + (i % 4) * 26 for i in range(len(dates))],
                          "income":5000, "frequency":18, "recurring":120}, index=dates)
    before = ml.fit_series(frame, 8, 12, 120, 120, 0, True)
    first_test_date = pd.Timestamp(before["points"][0]["period"])
    frame.loc[first_test_date, ["expense", "income", "frequency", "recurring"]] = [99999, 99999, 999, 99999]
    after = ml.fit_series(frame, 8, 12, 120, 120, 0, True)
    assert before["comparison"] == after["comparison"]
    assert before["method"] == after["method"]
    assert [row["predicted"] for row in before["points"][:2]] == [row["predicted"] for row in after["points"][:2]]
    assert before["test_metrics"] != after["test_metrics"]


def test_manual_categorization_survives_unavailable_model(client, monkeypatch):
    member(client)
    def unavailable(_):
        raise ml.ModelUnavailable()
    monkeypatch.setattr(ml, "classify", unavailable)
    reply = client.post("/api/ml/categorize", json={"text":"fresh coffee"})
    assert reply.status_code == 503 and "manually" in reply.json()["error"]["message"]
    assert save(client, category="Food and Dining")["category"] == "Food and Dining"
    assert client.post("/api/transactions", json=entry(category=None)).status_code == 503


def test_readiness_local_options_and_authenticated_csv_template(client, monkeypatch):
    from backend import main
    monkeypatch.setattr(main, "reset_delivery_configured", lambda: False)
    assert client.get("/api/health").json() == {"status":"ok"}
    assert client.get("/api/options").json()["password_reset_enabled"] is False
    assert client.post("/api/auth/forgot", json={"email":"someone@example.test"}).status_code == 503
    assert client.get("/api/transactions/template").status_code == 401
    member(client)
    response = client.get("/api/transactions/template?currency=USD")
    assert response.status_code == 200
    record, = csv.DictReader(io.StringIO(response.text.lstrip("\ufeff")))
    assert record["currency"] == "USD" and record["day"] == ledger_today().isoformat()


def test_recovery_supersedes_previous_email_and_replaces_password(client, monkeypatch):
    from backend import main
    email = member(client)
    delivered = []
    monkeypatch.setattr(main, "reset_delivery_configured", lambda: True)
    monkeypatch.setattr(main, "send_reset", lambda _email, token: delivered.append(token))
    for _ in range(2):
        assert client.post("/api/auth/forgot", json={"email":email}).status_code == 202
    for token, expected in zip(delivered, [400, 204]):
        response = client.post("/api/auth/reset", json={"token":token, "password":"replacement secure password"})
        assert response.status_code == expected
    assert client.get("/api/profile").status_code == 401
    assert client.post("/api/auth/login", json={"email":email,"password":"replacement secure password"}).status_code == 200

