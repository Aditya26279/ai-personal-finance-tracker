import calendar
import csv
import io
from datetime import date, timedelta
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from pydantic import ValidationError
from .config import ledger_today
from .db import Account, Category, Feedback, Recurring, Transaction, lock_user
from .schemas import TransactionInput, CATEGORIES

CSV_COLUMNS = ("title", "description", "amount", "kind", "category", "payment", "day", "notes", "recurring", "currency")

def cents(amount):
    return int(Decimal(str(amount)) * 100)

def value(amount):
    return round(amount / 100, 2)

def month_shift(day, count):
    year, month = divmod(day.year * 12 + day.month - 1 + count, 12)
    return date(year, month + 1, 1)

def month_end(day):
    return month_shift(day, 1) - timedelta(days=1)

def recurring_date(anchor, offset):
    month = month_shift(anchor, offset)
    return month.replace(day=min(anchor.day, calendar.monthrange(month.year, month.month)[1]))

def next_installment(anchor, cursor):
    offset = max(1, (cursor.year - anchor.year) * 12 + cursor.month - anchor.month)
    candidate = recurring_date(anchor, offset)
    return recurring_date(anchor, offset + 1) if candidate <= cursor else candidate

def owned(db, model, user_id, record_id):
    record = db.scalar(select(model).where(model.id == record_id, model.user_id == user_id))
    if record is None:
        raise HTTPException(404, "Record not found.")
    return record

def serialize(record, category, currency):
    return dict(id=record.id, user_id=record.user_id, category=category, currency=currency,
                series_id=record.series_id, recurring=record.series_id is not None,
                scheduled_occurrence=record.scheduled_occurrence, dismissed=record.dismissed,
                amount=value(record.amount), title=record.title, description=record.description,
                kind=record.kind, payment=record.payment, day=record.day.isoformat(), notes=record.notes)

def rows(db, user_id, currency=None):
    query = (select(Transaction, Category.name, Account.currency)
             .join(Category, Transaction.category_id == Category.id)
             .join(Account, Transaction.account_id == Account.id)
             .where(Transaction.user_id == user_id)
             .order_by(Transaction.day.desc(), Transaction.id.desc()))
    if currency:
        query = query.where(Account.currency == currency)
    return [serialize(*row) for row in db.execute(query)]

def account(db, user_id, currency):
    result = db.scalar(select(Account).where(Account.user_id == user_id, Account.currency == currency))
    if result is None:
        try:
            with db.begin_nested():
                result = Account(user_id=user_id, currency=currency)
                db.add(result)
                db.flush()
        except IntegrityError:
            result = db.scalar(select(Account).where(Account.user_id == user_id, Account.currency == currency))
    return result

def save_transaction(db, user_id, entry, existing=None, series=None, learn=True):
    from .ml import ModelUnavailable, classify
    category = entry.category
    try:
        predicted = classify(f"{entry.title} {entry.description}") if learn else None
    except ModelUnavailable as exc:
        if category is None:
            raise HTTPException(503, "Choose a category manually while suggestions are unavailable.") from exc
        predicted = None
    if category is None:
        if predicted is None or not predicted["reliable"]:
            raise HTTPException(422, "Choose a category to confirm this transaction.")
        category = predicted["category"]
    if series is None and entry.recurring:
        if existing and existing.series_id:
            series = db.get(Recurring, existing.series_id)
        else:
            series = Recurring(user_id=user_id, anchor=entry.day, cursor=entry.day,
                               payload=entry.model_copy(update={"category": category}).model_dump_json())
            db.add(series)
            db.flush()
    elif existing and existing.series_id and not entry.recurring:
        db.delete(db.get(Recurring, existing.series_id))
    record = existing or Transaction(user_id=user_id)
    record.account_id = account(db, user_id, entry.currency).id
    record.category_id = db.scalar(select(Category.id).where(Category.name == category))
    record.series_id = series.id if series else None
    if series:
        record.scheduled_occurrence = True
    for name in ("title", "description", "notes", "kind", "payment", "day"):
        setattr(record, name, getattr(entry, name))
    record.amount = cents(entry.amount)
    db.add(record)
    db.flush()
    if predicted and entry.category and predicted["category"] != entry.category:
        db.add(Feedback(user_id=user_id, transaction_id=record.id, text=f"{entry.title} {entry.description}",
                        predicted=predicted["category"], actual=category))
    return serialize(record, category, entry.currency)

def materialize(db, user_id, today=None, *, has_write_lock=False):
    today = today or ledger_today()
    query = select(Recurring).where(Recurring.user_id == user_id, Recurring.cursor < today).order_by(Recurring.id)
    candidates = db.scalars(query).all()
    due = [series.id for series in candidates if next_installment(series.anchor, series.cursor) <= today]
    if not due:
        return
    # Match the owner-then-schedule lock order used by imports, edits and account deletion.
    if not has_write_lock and lock_user(db, user_id) is None:
        raise HTTPException(401, "Sign in to continue.")
    schedules = db.scalars(query.where(Recurring.id.in_(due)).with_for_update().execution_options(populate_existing=True)).all()
    for series in schedules:
        next_day = next_installment(series.anchor, series.cursor)
        entry = TransactionInput.model_validate_json(series.payload)
        while next_day <= today:
            try:
                with db.begin_nested():
                    save_transaction(db, user_id, entry.model_copy(update={"day": next_day}), series=series, learn=False)
            except IntegrityError:
                duplicate = db.scalar(select(Transaction.id).where(Transaction.series_id == series.id, Transaction.day == next_day))
                if duplicate is None:
                    raise
            series.cursor = next_day
            next_day = next_installment(series.anchor, series.cursor)
    if not has_write_lock:
        db.commit()

def identity(row):
    return (" ".join(row["title"].casefold().split()), str(row["day"]), cents(row["amount"]), row["kind"], row["currency"])

def scan_csv(content, currency, existing):
    reader = csv.DictReader(io.StringIO(content.lstrip("\ufeff"), newline=""), strict=True)
    output = []
    seen = {identity(row) for row in existing}
    try:
        if not reader.fieldnames:
            raise HTTPException(422, "The CSV is empty.")
        fieldnames = [field.strip().lower() for field in reader.fieldnames]
        if len(set(fieldnames)) != len(fieldnames) or not {"title", "amount", "kind", "day"}.issubset(fieldnames):
            raise HTTPException(422, "CSV headings must include title, amount, kind, and day.")
        reader.fieldnames = fieldnames
        for line, row in enumerate(reader, 2):
            if line > 1001:
                raise HTTPException(422, "Import up to 1,000 transactions at a time.")
            try:
                if None in row or any(value is None for value in row.values()):
                    raise ValueError("This row has an incorrect number of columns.")
                recurring = (row.get("recurring") or "false").strip().lower()
                if recurring not in {"true", "false", "1", "0", "yes", "no"}:
                    raise ValueError("Recurring must be true or false.")
                entry = TransactionInput.model_validate(dict(row, currency=(row.get("currency") or currency).strip().upper(),
                    category=(row.get("category") or "Other").strip(), kind=row["kind"].strip().lower(),
                    payment=(row.get("payment") or "UPI").strip(), recurring=recurring in {"true", "1", "yes"}))
                row_data = entry.model_dump(mode="json")
                duplicate = identity(row_data) in seen
                seen.add(identity(row_data))
                output.append({"line": line, "status": "duplicate" if duplicate else "valid", "data": row_data})
            except ValidationError as exc:
                error = exc.errors()[0]
                output.append({"line": line, "status": "error", "error": f"{error['loc'][0]}: {error['msg']}"})
            except ValueError as exc:
                output.append({"line": line, "status": "error", "error": str(exc)})
    except csv.Error as exc:
        raise HTTPException(422, "The CSV contains invalid quoting.") from exc
    return output

def csv_text(records, columns):
    output = io.StringIO(newline="")
    writer = csv.writer(output)
    writer.writerow(columns)
    for row in records:
        writer.writerow([safe_cell(row.get(name, "")) for name in columns])
    return "\ufeff" + output.getvalue()

def safe_cell(value):
    if isinstance(value, str) and value.lstrip().startswith(("=", "+", "-", "@")):
        return "'" + value
    return value

