import json
import random
import secrets
from datetime import date, timedelta
from .config import ROOT
from .db import Budget, Contribution, Goal
from .ledger import cents, month_end, month_shift, save_transaction
from .schemas import TransactionInput
from .security import register

def demo_rows(today):
    generator = random.Random(211)
    merchants = json.loads((ROOT / "data" / "merchants.json").read_text(encoding="utf-8"))
    pay = ("UPI", "Debit Card", "Credit Card", "Digital Wallet", "Cash")
    rules = [
        ("Groceries", 5, 850, 2700), ("Food and Dining", 8, 180, 1400), ("Transportation", 7, 120, 640),
        ("Shopping", 4, 800, 5500), ("Healthcare", 2, 300, 2000), ("Education", 1, 500, 1600), ("Entertainment", 2, 400, 2000),
    ]
    scheduled = [
        (1, "Monthly salary", "Salary", "income", 87400, "Bank Transfer"),
        (2, "Apartment rent", "Rent and Housing", "expense", 18500, "Bank Transfer"),
        (4, "Electricity bill", "Electricity and Utilities", "expense", 1840, "UPI"),
        (7, "Netflix subscription", "Entertainment", "expense", 649, "Credit Card"),
        (12, "Google One storage", "Subscriptions", "expense", 650, "Credit Card"),
        (16, "Star Health premium", "Insurance", "expense", 1190, "Bank Transfer"),
        (22, "Jio broadband", "Electricity and Utilities", "expense", 999, "UPI"),
    ]
    def row(day, title, category, kind, amount, payment, recurring=False):
        return TransactionInput(day=day, title=title, category=category, kind=kind, amount=amount, payment=payment, recurring=recurring)
    for index in range(-18, 1):
        month = month_shift(today, index)
        for day, title, category, kind, amount, payment in scheduled:
            timestamp = month.replace(day=day)
            # Materialize the current schedule only from the latest actual installment.
            anchor = today.day >= day if index == 0 else today.day < day and index == -1
            if timestamp <= today:
                yield row(timestamp, title, category, kind, amount + (generator.randint(-1000, 2400) if kind == "income" else 0), payment, anchor and kind == "expense")
        for category, frequency, low, high in rules:
            for _ in range(frequency + generator.randint(-1, 2)):
                day = generator.randint(1, month_end(month).day)
                timestamp = month.replace(day=day)
                title = generator.choice(merchants[category])
                amount = generator.randint(low, high)
                payment = generator.choice(pay)
                if timestamp <= today:
                    yield row(timestamp, title, category, "expense", amount, payment)
        if index % 3 == 0:
            timestamp = month.replace(day=19)
            if timestamp <= today:
                yield row(timestamp, "IndiGo flight booking", "Travel", "expense", generator.randint(3800, 11500), "Credit Card")
    for offset, title, category, amount in [(0, "Swiggy order", "Food and Dining", 640), (1, "Uber ride", "Transportation", 385),
                                             (2, "Amazon purchase", "Shopping", 2499), (3, "BigBasket groceries", "Groceries", 1248)]:
        yield row(today - timedelta(days=offset), title, category, "expense", amount, "UPI")

def create_demo(db, today):
    user = register(db, "Aarav Mehta", f"demo-{secrets.token_hex(12)}@finwise.invalid", secrets.token_urlsafe(32), demo=True)
    for entry in demo_rows(today):
        save_transaction(db, user.id, entry, learn=False)
    for offset in (0, 1):
        for category, amount in [("All expenses", 63000), ("Food and Dining", 9500), ("Shopping", 12000), ("Groceries", 11500), ("Transportation", 6000)]:
            db.add(Budget(user_id=user.id, currency="INR", month=month_shift(today, offset), category=category, amount=cents(amount)))
    for name, target, amount, monthly in [("Emergency Fund", 12, 160000, 8500), ("Japan Trip", 6, 90000, 6800), ("New Laptop", 4, 85000, 3700)]:
        goal = Goal(user_id=user.id, currency="INR", title=name, target=month_shift(today, target), amount=cents(amount))
        db.add(goal)
        db.flush()
        db.add_all([Contribution(user_id=user.id, goal_id=goal.id, amount=cents(monthly), day=month_shift(today, offset).replace(day=18)) for offset in range(-6, 0)])
    return user

