from datetime import date, timedelta
from uuid import uuid4

from fastapi.testclient import TestClient

from backend.config import ledger_today
from backend.db import Feedback, Session, Training, User
from backend.ledger import month_shift
from backend.main import app
from backend.ml import anomalies, classify, forecast
from sqlalchemy import select

PASSWORD = "FinWise test passphrase 123!"

def member(client, name="Test User"):
    email = f"{uuid4().hex}@example.test"
    response = client.post("/api/auth/register", json={"name": name, "email": email, "password": PASSWORD})
    assert response.status_code == 201, response.text
    assert "HttpOnly" in response.headers["set-cookie"]
    return email

def entry(**overrides):
    return dict({"title": "Uber ride", "amount": "920.35", "category": "Transportation", "kind": "expense",
                 "day": ledger_today().isoformat(), "payment": "UPI", "currency": "INR"}, **overrides)

def save(client, **overrides):
    response = client.post("/api/transactions", json=entry(**overrides))
    assert response.status_code == 201, response.text
    return response.json()

def test_registration_session_logout_and_login(client):
    assert client.get("/api/dashboard").status_code == 401
    assert client.post("/api/auth/register", json={"name":"User", "email":"user@example.com", "password":"short"}).status_code == 422
    email = member(client)
    spoofed = client.patch("/api/profile", headers={"Origin": "https://foreign.test"}, json={"name": "Changed", "theme": "dark", "currency": "INR"})
    assert spoofed.status_code == 403
    assert client.get("/api/profile").json()["email"] == email
    prior = client.cookies.get("finwise_session")
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/profile", headers={"Cookie": "finwise_session=" + prior}).status_code == 401
    assert client.post("/api/auth/login", json={"email":email,"password":"incorrect"}).status_code == 401
    assert client.post("/api/auth/login", json={"email":email,"password":PASSWORD}).status_code == 200

def test_password_reset_email_token_and_revoked_sessions(client, monkeypatch):
    from backend import main
    email = member(client)
    sent = []
    monkeypatch.setattr(main, "reset_delivery_configured", lambda: True)
    monkeypatch.setattr(main, "send_reset", lambda to, token: sent.append((to, token)))
    unknown = client.post("/api/auth/forgot", json={"email":"absent@example.test"})
    requested = client.post("/api/auth/forgot", json={"email":email})
    assert unknown.json() == requested.json()
    assert len(sent) == 1 and sent[0][0] == email
    update = {"token":sent[0][1],"password":"New password for Test User"}
    assert client.post("/api/auth/reset", json=update).status_code == 204
    assert client.get("/api/profile").status_code == 401
    assert client.post("/api/auth/reset", json=update).status_code == 400
    assert client.post("/api/auth/login", json={"email":email,"password":update["password"]}).status_code == 200

def test_isolation_edit_search_and_privacy(client):
    member(client)
    row = save(client, title="Private receipt")
    identifier = row["id"]
    with TestClient(app) as other:
        member(other)
        assert other.get("/api/transactions").json()["total"] == 0
        assert other.patch(f"/api/transactions/{identifier}", json=entry()).status_code == 404
        assert other.delete(f"/api/transactions/{identifier}").status_code == 404
        assert other.post(f"/api/anomalies/{identifier}/dismiss").status_code == 404
        assert other.post("/api/ml/retrain").status_code == 403
    updated = client.patch(f"/api/transactions/{identifier}", json=entry(title="Updated receipt", amount="155.75"))
    assert updated.json()["amount"] == 155.75
    assert client.get("/api/transactions?search=updated").json()["total"] == 1
    assert client.get("/api/transactions?search=private").json()["total"] == 0
    assert client.get("/api/profile/export").json()["transactions"][0]["title"] == "Updated receipt"
    assert client.request("DELETE", "/api/profile", json={"password":"incorrect"}).status_code == 403
    assert client.request("DELETE", "/api/profile", json={"password":PASSWORD}).status_code == 204
    assert client.get("/api/profile").status_code == 401

def test_money_budgets_and_goals_are_currency_isolated(client):
    member(client)
    save(client, title="Salary", kind="income", category="Salary", amount="5000")
    save(client, amount="1000", category="Food and Dining")
    save(client, amount="50.25", currency="USD")
    month = month_shift(ledger_today(), 0).isoformat()
    budget_data = dict(month=month, category="Food and Dining", amount="1200", currency="INR")
    assert client.post("/api/budgets", json=budget_data).status_code == 201
    assert client.post("/api/budgets", json=budget_data).status_code == 409
    budget, = client.get("/api/budgets").json()
    assert budget["utilization"] == 83.3 and budget["status"] == "warning" and budget["remaining"] == 200
    goal = client.post("/api/goals", json={"title":"New Laptop","amount":"1500","target":month_shift(ledger_today(), 3).isoformat(),"currency":"INR"}).json()
    assert client.post(f"/api/goals/{goal['id']}/contributions", json={"amount":"300","day":ledger_today().isoformat()}).status_code == 201
    state, = client.get("/api/goals").json()
    assert state["saved"] == 300 and state["progress"] == 20
    dashboard = client.get("/api/dashboard").json()
    assert (dashboard["income"], dashboard["expense"], dashboard["balance"]) == (5000, 1000, 4000)
    assert dashboard["savings_rate"] == 80
    assert client.get("/api/dashboard?currency=USD").json()["balance"] == -50.25
    answer = client.post("/api/assistant", json={"question":"How much did I spend on food this month?"}).json()["answer"]
    assert "1,000" in answer and "Food and Dining" in answer

def test_csv_validation_preview_duplicate_and_export(client):
    member(client)
    data = {"content": f"title,amount,kind,day\nCoffee,120,expense,{ledger_today()}\nCoffee,120,expense,{ledger_today()}\nBad,NaN,expense,wrong"}
    result = client.post("/api/transactions/import/preview", json=data)
    assert result.status_code == 200
    assert [row["status"] for row in result.json()["rows"]] == ["valid", "duplicate", "error"]
    assert client.get("/api/transactions").json()["total"] == 0
    saved = client.post("/api/transactions/import", json=data)
    assert saved.status_code == 201, saved.text
    assert saved.json() == {"saved":1, "skipped":2}
    assert client.post("/api/transactions/import", json=data).status_code == 422
    assert "Coffee" in client.get("/api/transactions/export").text
    assert client.post("/api/transactions/import/preview", json={"content":"unrecognized,header\n1,2"}).status_code == 422
    save(client, title="=EXAMPLE()")
    assert "'=EXAMPLE()" in client.get("/api/transactions/export").text

def test_validation_and_empty_states(client):
    member(client)
    assert client.get("/api/dashboard").json()["categories"] == []
    assert client.get("/api/predictions").json()["monthly"]["estimate"] is None
    assert client.get("/api/anomalies").json() == []
    assert client.get("/api/dashboard?period=custom&start=2024-03-01").status_code == 422
    invalid = client.post("/api/transactions", json=entry(amount="0"))
    assert invalid.status_code == 422 and invalid.json()["error"]["fields"][0]["field"] == "body.amount"
    uncertain = client.post("/api/transactions", json=entry(title="zxq xqz", category=None))
    assert uncertain.status_code == 422

def test_categorizer_feedback_and_model_scores(client):
    member(client)
    for title, category in [("Swiggy order", "Food and Dining"), ("Uber ride", "Transportation"), ("Amazon purchase", "Shopping"),
                            ("Netflix subscription", "Entertainment"), ("electricity bill", "Electricity and Utilities"), ("monthly salary", "Salary")]:
        result = classify(title)
        assert result["category"] == category
        assert 0 < result["confidence"] <= 1
    item = save(client, category="Other")
    with Session() as db:
        row = db.scalar(select(Feedback).where(Feedback.transaction_id == item["id"]))
        assert row.actual == "Other" and row.predicted == "Transportation"
    result = client.get("/api/ml/performance").json()["classification"]
    assert len(result["comparison"]) == 3
    assert sum(map(sum, result["confusion"])) == result["test_size"]
    assert result["train_size"] + result["validation_size"] + result["test_size"] == result["dataset_size"]

def test_administrator_can_retrain_shared_synthetic_model(client):
    email = member(client)
    assert client.post("/api/ml/retrain").status_code == 403
    with Session.begin() as db:
        db.scalar(select(User).where(User.email == email)).admin = True
    response = client.post("/api/ml/retrain")
    assert response.status_code == 200
    assert response.json()["unseen_metrics"]["count"] == 45
    with Session() as db:
        assert db.scalar(select(Training)).payload

def test_recurring_month_end_materialization(client):
    member(client)
    anchor = month_shift(ledger_today(), -2)
    from backend.ledger import month_end
    save(client, title="Monthly recurring test", day=month_end(anchor).isoformat(), recurring=True)
    query = "/api/transactions?search=monthly+recurring+test"
    first = client.get(query).json()
    second = client.get(query).json()
    assert first["items"] == second["items"]
    assert month_end(month_shift(ledger_today(), -1)).isoformat() in [row["day"] for row in first["items"]]
    last = first["items"][0]["id"]
    assert client.delete(f"/api/transactions/{last}?stop_recurring=true").status_code == 204

def test_forecast_uses_complete_history_and_has_chronological_metrics():
    cut = date(2026, 12, 18)
    transactions = [dict(day=month_shift(cut, i).isoformat(), amount=2000+i*10, kind="expense", category="Shopping", recurring=False) for i in range(-16, 0)]
    transactions.append(dict(day=cut.isoformat(), amount=2000, kind="expense", category="Shopping", recurring=False))
    future = dict(day=(cut+timedelta(days=20)).isoformat(), amount=1_000_000, kind="expense", category="Shopping", recurring=False)
    result = forecast(transactions+[future], cut, [])
    clean = forecast(transactions, cut, [])
    monthly = result["monthly"]
    assert monthly == clean["monthly"]
    assert monthly["history"] == 16 and monthly["estimate"] < 5000
    assert monthly["lower"] <= monthly["estimate"] <= monthly["upper"]
    assert [point["period"] for point in monthly["points"]] == sorted(point["period"] for point in monthly["points"])
    assert all(metric["mae"] >= 0 and metric["rmse"] >= 0 for metric in monthly["comparison"])
    assert result["next_month"] == "2027-01-01"

def test_anomaly_isolation_forest_and_duplicate():
    today = date(2026, 11, 30)
    amounts = [100,102,103,104,108,98,99,97,96,95,100,102,99,117,105,5000]
    records = [dict(id=index+1, day=(today - timedelta(days=index)).isoformat(), amount=amount, title="Shop",
                    kind="expense", category="Shopping", dismissed=False, currency="INR") for index, amount in enumerate(amounts)]
    detected = anomalies(records + [dict(records[0], id=100)], today)
    assert any(row["id"] == 16 and row["score"] > 0 for row in detected)
    assert any(row["id"] == 100 and row["duplicate"] for row in detected)
    records[-1]["dismissed"] = True
    assert all(row["id"] != 16 for row in anomalies(records, today))

def test_demo_reports_and_synthetic_account_separation(client):
    response = client.post("/api/auth/demo")
    assert response.status_code == 201 and response.json()["demo"]
    stats = client.get("/api/dashboard?period=six-months").json()
    assert stats["balance"] > 0 and stats["forecast"] > 0 and len(stats["details"]) == 6
    report = client.get("/api/reports/monthly")
    assert report.status_code == 200 and report.content.startswith(b"%PDF")
    csv = client.get("/api/reports/forecast?format=csv")
    assert csv.status_code == 200 and "Actual versus predicted" in csv.text
    assert client.get("/api/reports/unrecognized").status_code == 404
    with TestClient(app) as other:
        member(other)
        assert other.get("/api/transactions").json()["total"] == 0
        assert other.get("/api/predictions").json()["monthly"]["estimate"] is None

