import json
import logging
import os
import secrets
import smtplib
import time
from datetime import date, timedelta
from typing import Literal

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from starlette.exceptions import HTTPException as StarletteHTTPException

from . import finance, ml, reports
from .config import APP_URL, COOKIE_SECURE, DEMO_ENABLED, LOCAL_APP, ROOT, ledger_today
from .db import Account, Budget, Contribution, Feedback, Goal, Notification, Recurring, ResetToken, SessionToken, Settings, Training, Transaction, User, lock_user
from .demo import create_demo
from .ledger import CSV_COLUMNS, cents, csv_text, materialize, month_end, month_shift, owned, rows, save_transaction, scan_csv
from .schemas import BudgetInput, CSVInput, CategoryInput, ChatInput, ContributionInput, Currency, DeleteProfile, Forgot, GoalInput, LedgerDate, Login, Profile, Register, Reset, TransactionInput, CATEGORIES, PAYMENTS
from .security import COOKIE, current_user, db_session, dummy_hash, hasher, is_admin, lookup_session, profile, rate, register, reset_delivery_configured, reset_digest, send_reset, start_session, verify_password

app = FastAPI(title="FinWise AI", version="1.0.0", docs_url="/api/docs", openapi_url="/api/openapi.json")
logger = logging.getLogger("finwise")

def problem(status, message, fields=None, headers=None):
    return JSONResponse({"error": {"code": status, "message": message, "fields": fields or []}}, status_code=status, headers=headers)

@app.middleware("http")
async def protect(request: Request, call_next):
    api = request.url.path.startswith("/api/")
    if api and request.method not in {"GET", "HEAD", "OPTIONS"}:
        origin = request.headers.get("origin")
        allowed = {APP_URL}
        if LOCAL_APP:
            allowed.update({"http://127.0.0.1:5173", "http://localhost:5173", "http://localhost:8000"})
        if (origin and origin not in allowed) or request.headers.get("sec-fetch-site") == "cross-site":
            return problem(403, "This request must originate from FinWise.", headers={"Cache-Control": "no-store"})
        async for _ in _limit_body(request):
            return problem(413, "The request is too large.", headers={"Cache-Control": "no-store"})
    response = await call_next(request)
    if api and request.url.path not in {"/api/docs", "/api/openapi.json"}:
        response.headers["Cache-Control"] = "no-store"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    if api and request.url.path != "/api/docs":
        response.headers["Content-Security-Policy"] = "default-src 'none'; frame-ancestors 'none'"
    elif not api:
        response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; frame-ancestors 'none'; base-uri 'self'"
    return response

async def _limit_body(request):
    # Buffer only bounded JSON request bodies and replay the same bytes downstream.
    data = bytearray()
    try:
        if int(request.headers.get("content-length", "0")) > 750000:
            yield True
            return
    except ValueError:
        yield True
        return
    async for chunk in request.stream():
        data.extend(chunk)
        if len(data) > 750000:
            yield True
            return
    request._body = bytes(data)

@app.exception_handler(StarletteHTTPException)
async def http_error(_, exc):
    return problem(exc.status_code, str(exc.detail), headers=exc.headers)

@app.exception_handler(RequestValidationError)
async def validation_error(_, exc):
    errors = [{"field": ".".join(map(str, error["loc"])), "message": error["msg"]} for error in exc.errors()]
    return problem(422, errors[0]["message"] if errors else "Review the form and try again.", errors)

def conflict(db, message):
    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, message) from exc

def currency_for(db, user, currency):
    return currency or db.scalar(select(Settings.currency).where(Settings.user_id == user.id))

def ledger_for(db, user, currency=None):
    materialize(db, user.id)
    return rows(db, user.id, currency)

def selected_range(period, start, end, today):
    if start is not None or end is not None or period == "custom":
        if not start or not end or start > end or start.year < 1900 or end.year > 2200:
            raise HTTPException(422, "Choose a valid start and end date.")
        return start, end
    starts = {"daily": today, "weekly": today - timedelta(days=today.weekday()), "monthly": month_shift(today, 0),
              "yearly": date(today.year, 1, 1), "six-months": month_shift(today, -5)}
    return starts[period], today

@app.get("/api/health")
def health(db=Depends(db_session)):
    try:
        db.execute(select(Transaction.scheduled_occurrence).limit(1))
    except SQLAlchemyError as exc:
        raise HTTPException(503, "The database is unavailable or has not been initialized.") from exc
    return {"status": "ok"}

@app.get("/api/options")
def options():
    return {"categories": CATEGORIES, "payments": PAYMENTS, "demo_enabled": DEMO_ENABLED, "password_reset_enabled": reset_delivery_configured(), "ledger_day": ledger_today().isoformat()}

@app.post("/api/auth/register", status_code=201)
def signup(data: Register, request: Request, response: Response, db=Depends(db_session)):
    rate(request, "register", 8, 900)
    try:
        user = register(db, data.name, data.email, data.password)
        start_session(db, user, response)
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "That email address is already registered.") from exc
    return profile(db, user)

@app.post("/api/auth/login")
def login(data: Login, request: Request, response: Response, db=Depends(db_session)):
    rate(request, "login", 15, 300)
    user = db.scalar(select(User).where(User.email == data.email, User.demo.is_(False)))
    valid = verify_password(data.password, user.password if user else dummy_hash)
    if user is None or not valid:
        raise HTTPException(401, "Email or password is incorrect.")
    checked_password = user.password
    user = lock_user(db, user.id)
    if user is None or user.password != checked_password:
        raise HTTPException(401, "Email or password is incorrect.")
    start_session(db, user, response)
    return profile(db, user)

@app.post("/api/auth/demo", status_code=201)
def demo(request: Request, response: Response, db=Depends(db_session)):
    if not DEMO_ENABLED:
        raise HTTPException(404, "Demo access is disabled.")
    rate(request, "demo", 12, 600)
    user = create_demo(db, ledger_today())
    start_session(db, user, response)
    return profile(db, user)

@app.post("/api/auth/logout", status_code=204)
def logout(response: Response, request: Request, db=Depends(db_session)):
    session = lookup_session(request, db)
    if session is not None:
        db.delete(session)
        db.commit()
    response.delete_cookie(COOKIE, path="/", httponly=True, secure=COOKIE_SECURE, samesite="lax")

def reset_mail(email, token):
    try:
        send_reset(email, token)
    except (OSError, smtplib.SMTPException):
        logger.warning("Password reset email delivery failed")

@app.post("/api/auth/forgot", status_code=202)
def forgot(data: Forgot, request: Request, tasks: BackgroundTasks, db=Depends(db_session)):
    rate(request, "forgot", 5, 900)
    if not reset_delivery_configured():
        raise HTTPException(503, "Password reset email is unavailable on this FinWise instance.")
    user = db.scalar(select(User).where(User.email == data.email, User.demo.is_(False)))
    user = lock_user(db, user.id) if user else None
    if user:
        token = secrets.token_urlsafe(36)
        db.execute(delete(ResetToken).where(ResetToken.user_id == user.id))
        db.add(ResetToken(user_id=user.id, digest=reset_digest(token), expires=int(time.time()) + 1800))
        db.commit()
        tasks.add_task(reset_mail, user.email, token)
    return {"message": "If an account exists, reset instructions will be sent to its email address."}

@app.post("/api/auth/reset", status_code=204)
def reset(data: Reset, request: Request, response: Response, db=Depends(db_session)):
    rate(request, "reset", 8, 900)
    token = select(ResetToken.user_id).where(ResetToken.digest == reset_digest(data.token),
                                             ResetToken.expires > int(time.time()), ResetToken.used.is_(False))
    user_id = db.scalar(token)
    if user_id is None:
        raise HTTPException(400, "This reset link is invalid or no longer active.")
    password = hasher.hash(data.password)
    user = lock_user(db, user_id)
    if user is None or db.scalar(token.where(ResetToken.expires > int(time.time()))) is None:
        raise HTTPException(400, "This reset link is invalid or no longer active.")
    user.password = password
    db.execute(delete(ResetToken).where(ResetToken.user_id == user_id))
    db.execute(delete(SessionToken).where(SessionToken.user_id == user_id))
    db.commit()
    response.delete_cookie(COOKIE, path="/")

@app.get("/api/profile")
def get_profile(user=Depends(current_user), db=Depends(db_session)):
    return profile(db, user)

@app.patch("/api/profile")
def update_profile(payload: Profile, user=Depends(current_user), db=Depends(db_session)):
    if payload.name is not None:
        user.name = payload.name
    setting = db.scalar(select(Settings).where(Settings.user_id == user.id))
    if payload.currency is not None:
        setting.currency = payload.currency
    if payload.theme is not None:
        setting.theme = payload.theme
    db.commit()
    return profile(db, user)

@app.delete("/api/profile", status_code=204)
def remove_profile(data: DeleteProfile, response: Response, request: Request, user=Depends(current_user), db=Depends(db_session)):
    rate(request, "delete_profile", 5, 900)
    user = lock_user(db, user.id)
    if user is None:
        raise HTTPException(401, "Sign in to continue.")
    if not user.demo and not verify_password(data.password, user.password):
        raise HTTPException(403, "Enter your current password to delete the account.")
    db.delete(user)
    db.commit()
    response.delete_cookie(COOKIE, path="/")

def attachment(content, content_type, filename):
    return Response(content, media_type=content_type, headers={"Content-Disposition": f'attachment; filename="{filename}"'})

@app.get("/api/profile/export")
def export_profile(user=Depends(current_user), db=Depends(db_session)):
    ledgers = ledger_for(db, user)
    accounts = [dict(id=row.id, name=row.name, currency=row.currency)
                for row in db.scalars(select(Account).where(Account.user_id == user.id))]
    currencies = ["INR", "USD", "EUR", "GBP"]
    today = ledger_today()
    budgets = [dict(id=row.id, amount=row.amount / 100, category=row.category, month=row.month.isoformat(), currency=row.currency)
               for row in db.scalars(select(Budget).where(Budget.user_id == user.id))]
    recurring = [json.loads(row.payload) for row in db.scalars(select(Recurring).where(Recurring.user_id == user.id))]
    feedback = [dict(transaction_id=row.transaction_id, description=row.text, predicted=row.predicted, actual=row.actual)
                for row in db.scalars(select(Feedback).where(Feedback.user_id == user.id))]
    notifications = [dict(key=row.key, read=row.read) for row in db.scalars(select(Notification).where(Notification.user_id == user.id))]
    goals = [item for currency in currencies for item in finance.goal_rows(db, user.id, currency, today)]
    return attachment(json.dumps(dict(profile=profile(db, user), accounts=accounts, transactions=ledgers, budgets=budgets, goals=goals,
                                      recurring=recurring, category_feedback=feedback, notification_preferences=notifications), ensure_ascii=False, indent=2),
                      "application/json", "finwise-account.json")

@app.get("/api/transactions")
def transactions(currency: Currency | None = None, page: int = Query(1, ge=1), page_size: int = Query(20, ge=1, le=100),
                 search: str = Query("", max_length=140), kind: Literal["income", "expense"] | None = None, category: str | None = None,
                 payment: str | None = None, start: date | None = None, end: date | None = None, user=Depends(current_user), db=Depends(db_session)):
    if start and end and start > end:
        raise HTTPException(422, "Start date must come before the end date.")
    records = ledger_for(db, user, currency_for(db, user, currency))
    word = search.casefold().strip()
    filtered = [row for row in records if (not kind or row["kind"] == kind) and (not category or row["category"] == category)
                and (not payment or row["payment"] == payment) and (not start or row["day"] >= start.isoformat()) and (not end or row["day"] <= end.isoformat())
                and (not word or any(word in row[field].casefold() for field in ("title", "description", "notes", "category")))]
    offset = (page - 1) * page_size
    return {"items": filtered[offset:offset + page_size], "total": len(filtered), "page": page, "page_size": page_size}

def persist_transaction(db, user, data, record=None):
    try:
        result = save_transaction(db, user.id, data, existing=record)
        db.commit()
        return result
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(409, "A recurring transaction already exists for that date.") from exc

@app.post("/api/transactions", status_code=201)
def add_transaction(data: TransactionInput, user=Depends(current_user), db=Depends(db_session)):
    if lock_user(db, user.id) is None:
        raise HTTPException(401, "Sign in to continue.")
    return persist_transaction(db, user, data)

@app.get("/api/transactions/template")
def transaction_template(currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    example = dict(title="Example coffee purchase", amount="250.00", kind="expense", category="Food and Dining",
                   payment="UPI", day=ledger_today().isoformat(), currency=currency_for(db, user, currency), recurring=False)
    return attachment(csv_text([example], CSV_COLUMNS), "text/csv", "finwise-template.csv")

@app.get("/api/transactions/export")
def export_csv(currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    records = ledger_for(db, user, currency_for(db, user, currency))
    return attachment(csv_text((dict(row, recurring=False) for row in records), CSV_COLUMNS), "text/csv", "finwise-transactions.csv")

@app.post("/api/transactions/import/preview")
def preview_csv(data: CSVInput, request: Request, user=Depends(current_user), db=Depends(db_session)):
    rate(request, "csv-preview", 20)
    return {"rows": scan_csv(data.content, data.currency, ledger_for(db, user))}

@app.post("/api/transactions/import", status_code=201)
def import_csv(data: CSVInput, request: Request, user=Depends(current_user), db=Depends(db_session)):
    rate(request, "csv-save", 10)
    if lock_user(db, user.id) is None:
        raise HTTPException(401, "Sign in to continue.")
    materialize(db, user.id, has_write_lock=True)
    preview = scan_csv(data.content, data.currency, rows(db, user.id))
    candidates = [row for row in preview if row["status"] == "valid" or (row["status"] == "duplicate" and data.allow_duplicates)]
    if not candidates:
        raise HTTPException(422, "There are no importable rows.")
    for row in candidates:
        save_transaction(db, user.id, TransactionInput.model_validate(row["data"]), learn=False)
    conflict(db, "The ledger changed during import. Preview the file again.")
    return {"saved": len(candidates), "skipped": len(preview) - len(candidates)}

@app.patch("/api/transactions/{record_id}")
def edit_transaction(record_id: int, data: TransactionInput, user=Depends(current_user), db=Depends(db_session)):
    if lock_user(db, user.id) is None:
        raise HTTPException(401, "Sign in to continue.")
    record = owned(db, Transaction, user.id, record_id)
    result = persist_transaction(db, user, data, record)
    return result

@app.delete("/api/transactions/{record_id}", status_code=204)
def delete_transaction(record_id: int, stop_recurring: bool = False, user=Depends(current_user), db=Depends(db_session)):
    if lock_user(db, user.id) is None:
        raise HTTPException(401, "Sign in to continue.")
    record = owned(db, Transaction, user.id, record_id)
    if stop_recurring and record.series_id:
        db.delete(db.get(Recurring, record.series_id))
    db.delete(record)
    db.commit()

@app.post("/api/ml/categorize")
def categorize(data: CategoryInput, request: Request, user=Depends(current_user)):
    rate(request, "categorize", 90)
    try:
        return ml.classify(data.text)
    except ml.ModelUnavailable as exc:
        raise HTTPException(503, "Category suggestions are temporarily unavailable. Choose a category manually.") from exc

@app.get("/api/dashboard")
def dashboard(currency: Currency | None = None, period: Literal["daily", "weekly", "monthly", "yearly", "custom", "six-months"] = "monthly",
              start: date | None = None, end: date | None = None, user=Depends(current_user), db=Depends(db_session)):
    today = ledger_today()
    first, last = selected_range(period, start, end, today)
    currency = currency_for(db, user, currency)
    return finance.dashboard(db, user.id, currency, ledger_for(db, user, currency), first, last, today)

@app.get("/api/predictions")
def predictions(currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    currency = currency_for(db, user, currency)
    today = ledger_today()
    records = ledger_for(db, user, currency)
    output = finance.prediction(db, user.id, currency, records, today)
    planned = finance.budget_rows(db, user.id, currency, month_shift(today, 1), records, output)
    return dict(output, budgets=planned)

@app.get("/api/anomalies")
def anomaly_list(currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    return ml.anomalies(ledger_for(db, user, currency_for(db, user, currency)), ledger_today())

@app.post("/api/anomalies/{record_id}/dismiss", status_code=204)
def dismiss_anomaly(record_id: int, user=Depends(current_user), db=Depends(db_session)):
    owned(db, Transaction, user.id, record_id).dismissed = True
    db.commit()

@app.get("/api/budgets")
def budgets(month: LedgerDate | None = None, currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    today = ledger_today()
    month = month_shift(month or today, 0)
    currency = currency_for(db, user, currency)
    records = ledger_for(db, user, currency)
    forecast_result = finance.prediction(db, user.id, currency, records, today) if month == month_shift(today, 1) else None
    return finance.budget_rows(db, user.id, currency, month, records, forecast_result)

def budget_fields(record, data):
    record.currency, record.month, record.category, record.amount = data.currency, month_shift(data.month, 0), data.category, cents(data.amount)

@app.post("/api/budgets", status_code=201)
def create_budget(data: BudgetInput, user=Depends(current_user), db=Depends(db_session)):
    record = Budget(user_id=user.id)
    budget_fields(record, data)
    db.add(record)
    conflict(db, "A budget already exists for this month, category, and currency.")
    return {"id": record.id}

@app.patch("/api/budgets/{record_id}", status_code=204)
def update_budget(record_id: int, data: BudgetInput, user=Depends(current_user), db=Depends(db_session)):
    budget_fields(owned(db, Budget, user.id, record_id), data)
    conflict(db, "A budget already exists for this month, category, and currency.")

@app.delete("/api/budgets/{record_id}", status_code=204)
def delete_budget(record_id: int, user=Depends(current_user), db=Depends(db_session)):
    db.delete(owned(db, Budget, user.id, record_id))
    db.commit()

@app.get("/api/goals")
def goals(currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    return finance.goal_rows(db, user.id, currency_for(db, user, currency), ledger_today())

@app.post("/api/goals", status_code=201)
def add_goal(data: GoalInput, user=Depends(current_user), db=Depends(db_session)):
    record = Goal(user_id=user.id, currency=data.currency, title=data.title, amount=cents(data.amount), target=data.target)
    db.add(record)
    db.commit()
    return {"id": record.id}

@app.patch("/api/goals/{record_id}", status_code=204)
def edit_goal(record_id: int, data: GoalInput, user=Depends(current_user), db=Depends(db_session)):
    record = owned(db, Goal, user.id, record_id)
    if record.currency != data.currency:
        raise HTTPException(422, "The currency of an existing goal cannot be changed.")
    record.title, record.amount, record.target = data.title, cents(data.amount), data.target
    db.commit()

@app.delete("/api/goals/{record_id}", status_code=204)
def delete_goal(record_id: int, user=Depends(current_user), db=Depends(db_session)):
    db.delete(owned(db, Goal, user.id, record_id))
    db.commit()

@app.post("/api/goals/{record_id}/contributions", status_code=201)
def add_contribution(record_id: int, data: ContributionInput, user=Depends(current_user), db=Depends(db_session)):
    goal = owned(db, Goal, user.id, record_id)
    item = Contribution(user_id=user.id, goal_id=goal.id, amount=cents(data.amount), day=data.day)
    db.add(item)
    db.commit()
    return {"id": item.id}

@app.delete("/api/goals/{record_id}/contributions/{contribution_id}", status_code=204)
def delete_contribution(record_id: int, contribution_id: int, user=Depends(current_user), db=Depends(db_session)):
    item = owned(db, Contribution, user.id, contribution_id)
    if item.goal_id != record_id:
        raise HTTPException(404, "Contribution not found.")
    db.delete(item)
    db.commit()

def insights_for(db, user, currency):
    today = ledger_today()
    records = ledger_for(db, user, currency)
    current_budgets = finance.budget_rows(db, user.id, currency, month_shift(today, 0), records)
    predicted = finance.prediction(db, user.id, currency, records, today)
    next_budgets = finance.budget_rows(db, user.id, currency, month_shift(today, 1), records, predicted)
    return finance.insight_rows(db, user.id, currency, records, today, current_budgets, next_budgets)

@app.get("/api/insights")
def insights(currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    return insights_for(db, user, currency_for(db, user, currency))

@app.get("/api/notifications")
def notifications(currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    seen = set(db.scalars(select(Notification.key).where(Notification.user_id == user.id, Notification.read.is_(True))))
    return [dict(row, read=row["key"] in seen) for row in insights_for(db, user, currency_for(db, user, currency))]

@app.post("/api/notifications/{key}/read", status_code=204)
def read_notification(key: str, currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    currency = currency_for(db, user, currency)
    if not any(row["key"] == key for row in insights_for(db, user, currency)):
        raise HTTPException(404, "Notification not found.")
    try:
        with db.begin_nested():
            db.add(Notification(user_id=user.id, key=key))
        db.commit()
    except IntegrityError:
        db.rollback()

@app.post("/api/assistant")
def ask(data: ChatInput, request: Request, user=Depends(current_user), db=Depends(db_session)):
    rate(request, "assistant", 45)
    today = ledger_today()
    records = ledger_for(db, user, data.currency)
    return finance.assistant(data.question, data.currency, today, records,
        lambda: finance.prediction(db, user.id, data.currency, records, today),
        lambda month, projection=None: finance.budget_rows(db, user.id, data.currency, month, records, projection),
        lambda: finance.goal_rows(db, user.id, data.currency, today))

@app.get("/api/ml/performance")
def performance(currency: Currency | None = None, user=Depends(current_user), db=Depends(db_session)):
    currency = currency_for(db, user, currency)
    forecasts = finance.prediction(db, user.id, currency, ledger_for(db, user, currency), ledger_today())
    try:
        _, metrics = ml.model_artifact()
    except ml.ModelUnavailable as exc:
        raise HTTPException(503, "The category model is temporarily unavailable.") from exc
    return dict(classification=metrics, forecasting=forecasts["monthly"], forecasting_weekly=forecasts["weekly"], forecast_trained_at=forecasts["trained_at"],
                feedback_count=len(db.scalars(select(Feedback.id).where(Feedback.user_id == user.id)).all()))

@app.post("/api/ml/retrain")
def retrain(request: Request, user=Depends(current_user), db=Depends(db_session)):
    if not is_admin(user):
        raise HTTPException(403, "Only a configured administrator can retrain the shared model.")
    rate(request, "retrain", 3, 900)
    metrics = ml.train()
    db.add(Training(payload=json.dumps(metrics)))
    db.commit()
    return metrics

@app.get("/api/reports/{kind}")
def financial_report(kind: str, request: Request, format: Literal["csv", "pdf"] = "pdf",
                     start: date | None = None, end: date | None = None, currency: Currency | None = None,
                     user=Depends(current_user), db=Depends(db_session)):
    rate(request, "reports", 20)
    if kind not in reports.REPORTS:
        raise HTTPException(404, "Report type not found.")
    today = ledger_today()
    first, last = selected_range("yearly" if kind == "annual" else "monthly", start, end, today)
    currency = currency_for(db, user, currency)
    records = ledger_for(db, user, currency)
    months = (last.year - first.year) * 12 + last.month - first.month + 1
    if months > 120:
        raise HTTPException(422, "Choose a report period of ten years or less.")
    period = finance.between(records, first, min(last, today))
    stats = finance.dashboard(db, user.id, currency, records, first, last, today)
    projection = finance.prediction(db, user.id, currency, records, today)
    goals = finance.goal_rows(db, user.id, currency, today)
    planned = [budget for offset in range(months) for budget in finance.budget_rows(db, user.id, currency, month_shift(first, offset), period)] if kind == "budgets" else []
    sections = list(reports.report_sections(kind, stats, period, goals, projection, planned))
    if format == "csv":
        return attachment(reports.report_csv(sections), "text/csv", f"finwise-{kind}.csv")
    content = reports.report_pdf(reports.REPORTS[kind], currency, first, last, sections, stats["categories"])
    return attachment(content, "application/pdf", f"finwise-{kind}.pdf")

dist = ROOT / "dist"
if (dist / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=dist / "assets"), name="assets")

@app.get("/{path:path}", include_in_schema=False)
def serve_ui(path: str):
    if path == "api" or path.startswith("api/") or not (dist / "index.html").is_file():
        raise HTTPException(404, "Page not found.")
    return FileResponse(dist / "index.html", headers={"Cache-Control": "no-cache"})

