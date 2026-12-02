import hashlib
import json
import math
import re
from collections import defaultdict
from datetime import date, timedelta
from threading import Lock

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from .config import ledger_today
from .db import Budget, Contribution, Goal, Insight, Prediction, Recurring, Transaction
from .ledger import cents, month_end, month_shift, recurring_date, value
from .ml import anomalies, forecast
from .schemas import CATEGORIES, TransactionInput

CACHE_LOCKS = tuple(Lock() for _ in range(64))

def total_minor(records, kind="expense"):
    return sum(cents(row["amount"]) for row in records if row["kind"] == kind)

def total(records, kind="expense"):
    return value(total_minor(records, kind))

def between(records, first, last):
    lo, hi = first.isoformat(), last.isoformat()
    return [row for row in records if lo <= row["day"] <= hi]

def category_totals(records):
    totals = defaultdict(int)
    for row in records:
        if row["kind"] == "expense":
            totals[row["category"]] += cents(row["amount"])
    return [dict(category=key, amount=value(amount)) for key, amount in sorted(totals.items(), key=lambda item: -item[1])]

def schedules(db, user_id, currency, today):
    booked = {tuple(row) for row in db.execute(select(Transaction.series_id, Transaction.day).where(
        Transaction.user_id == user_id, Transaction.series_id.is_not(None), Transaction.day > today))}
    output = []
    for series in db.scalars(select(Recurring).where(Recurring.user_id == user_id)):
        entry = TransactionInput.model_validate_json(series.payload)
        if entry.currency != currency:
            continue
        for offset in range(4):
            month = month_shift(today, offset)
            index = (month.year - series.anchor.year) * 12 + month.month - series.anchor.month
            if index < 0:
                continue
            day = recurring_date(series.anchor, index)
            if day > max(today, series.cursor) and (series.id, day) not in booked:
                output.append(dict(day=day.isoformat(), category=entry.category, kind=entry.kind, amount=float(entry.amount), title=entry.title, series_id=series.id))
    return output

def cached(db, model, user_id, currency, key, factory):
    fingerprint = hashlib.sha256(json.dumps(key, default=str, sort_keys=True).encode()).hexdigest()
    query = select(model).where(model.user_id == user_id, model.currency == currency, model.fingerprint == fingerprint)
    existing = db.scalar(query)
    if existing:
        return json.loads(existing.payload)
    # Navigating between views can request the same cold forecast concurrently.
    # Share the completed result within a worker and retain the database constraint across workers.
    with CACHE_LOCKS[int(fingerprint[:8], 16) % len(CACHE_LOCKS)]:
        existing = db.scalar(query)
        if existing:
            return json.loads(existing.payload)
        result = factory()
        try:
            with db.begin_nested():
                db.add(model(user_id=user_id, currency=currency, fingerprint=fingerprint, payload=json.dumps(result)))
            db.commit()
        except IntegrityError:
            db.rollback()
        return result

def upcoming_expenses(db, user_id, currency, records, today):
    return schedules(db, user_id, currency, today) + [
        row for row in records if row["kind"] == "expense" and row["day"] > today.isoformat()
    ]

def prediction(db, user_id, currency, records, today):
    commitments = upcoming_expenses(db, user_id, currency, records, today)
    return cached(db, Prediction, user_id, currency, ["forecast-v6", today, records, commitments],
                  lambda: forecast(records, today, commitments))

def budget_rows(db, user_id, currency, month, records, projection=None):
    period = between(records, month, min(ledger_today(), month_end(month)))
    by_category = {row["category"]: row["amount"] for row in category_totals(period)}
    all_spending = total(period)
    overall = projection.get("monthly", {}).get("estimate") if projection else None
    forecast_by_category = {row["category"]: row["estimate"] for row in projection.get("categories", [])} if projection else {}
    output = []
    budgets = db.scalars(select(Budget).where(Budget.user_id == user_id, Budget.currency == currency, Budget.month == month).order_by(Budget.id))
    for budget in budgets:
        limit = value(budget.amount)
        spending = all_spending if budget.category == "All expenses" else by_category.get(budget.category, 0)
        predicted = overall if budget.category == "All expenses" else forecast_by_category.get(budget.category)
        spent = cents(spending)
        utilization = round(spent * 100 / budget.amount, 1)
        status = ("exceeded" if spent > budget.amount else "critical" if spent * 100 >= budget.amount * 90 else
                  "warning" if spent * 100 >= budget.amount * 70 else "healthy")
        output.append(dict(id=budget.id, category=budget.category, amount=limit, spent=spending, currency=currency, month=month.isoformat(),
                           utilization=utilization, status=status, remaining=value(budget.amount - spent), predicted=predicted,
                           projected_overrun=round(predicted - limit, 2) if predicted is not None and predicted > limit else None))
    return output

def goal_rows(db, user_id, currency, today):
    goals = db.scalars(select(Goal).where(Goal.user_id == user_id, Goal.currency == currency).order_by(Goal.id)).all()
    output = []
    for goal in goals:
        contributions = db.scalars(select(Contribution).where(Contribution.goal_id == goal.id, Contribution.user_id == user_id).order_by(Contribution.day, Contribution.id)).all()
        saved = sum(row.amount for row in contributions)
        remaining = max(goal.amount - saved, 0)
        months_left = max(1, math.ceil((goal.target - today).days / 30.4375))
        history_months = max(1, (today.year - contributions[0].day.year) * 12 + today.month - contributions[0].day.month + 1) if contributions else 1
        pace = saved / history_months
        projected_days = math.ceil(remaining / pace * 30.4375) if pace else None
        projected = (today + timedelta(days=projected_days)).isoformat() if projected_days is not None and projected_days <= (date.max - today).days else None
        output.append(dict(id=goal.id, title=goal.title, target=goal.target.isoformat(), amount=value(goal.amount),
                           saved=value(saved), remaining=value(remaining), currency=currency, progress=round(saved / goal.amount * 100, 1),
                           required=value((remaining + months_left - 1) // months_left), projected=projected, pace=value(pace),
                           contributions=[dict(id=row.id, amount=value(row.amount), day=row.day.isoformat()) for row in contributions]))
    return output

def format_money(amount, currency):
    symbols = {"INR": "₹", "USD": "$", "EUR": "€", "GBP": "£"}
    sign = "-" if amount < 0 else ""
    integral, fraction = f"{abs(amount):.2f}".split(".")
    if currency == "INR" and len(integral) > 3:
        head, tail = integral[:-3], integral[-3:]
        groups = []
        while head:
            groups.insert(0, head[-2:])
            head = head[:-2]
        formatted = ",".join([*groups, tail])
    else:
        formatted = f"{int(integral):,}"
    return f"{sign}{symbols[currency]}{formatted}{'.' + fraction if fraction != '00' else ''}"

def insight_rows(db, user_id, currency, records, today, budgets, next_budgets):
    upcoming = upcoming_expenses(db, user_id, currency, records, today)
    goals = goal_rows(db, user_id, currency, today)
    def evaluate():
        output = []
        def add(kind, title, detail, key):
            token = hashlib.sha256(f"{currency}:{today:%Y-%m}:{key}".encode()).hexdigest()
            output.append(dict(kind=kind, title=title, detail=detail, key=token))
        current = month_shift(today, 0)
        previous = month_shift(today, -1)
        previous_day = min(today.day, month_end(previous).day)
        recent = between(records, current, today)
        prior = between(records, previous, previous.replace(day=previous_day))
        current_cat = {row["category"]: row["amount"] for row in category_totals(recent)}
        previous_cat = {row["category"]: row["amount"] for row in category_totals(prior)}
        for category in sorted(current_cat.keys() | previous_cat.keys(), key=lambda cat: -abs(current_cat.get(cat, 0) - previous_cat.get(cat, 0))):
            baseline, amount = previous_cat.get(category, 0), current_cat.get(category, 0)
            if baseline <= 0:
                continue
            delta = (amount / baseline - 1) * 100
            if abs(delta) < 15:
                continue
            verb = "up" if delta > 0 else "down"
            add("Spending alert" if delta > 0 else "Positive trend", f"{category} spending is {verb} {abs(delta):.0f}%",
                f"You spent {format_money(amount, currency)} this month to date, compared with {format_money(baseline, currency)} through day {previous_day} last month.", category)
        for item in budgets:
            if item["utilization"] >= 70:
                add("Budget warning", f"{item['category']} budget at {item['utilization']:g}%",
                    f"{format_money(item['spent'], currency)} used out of {format_money(item['amount'], currency)} this month.", f"budget-{item['id']}")
        for item in next_budgets:
            if item["projected_overrun"]:
                add("Budget warning", f"{item['category']} may exceed next month's budget",
                    f"The forecast is {format_money(item['projected_overrun'], currency)} over the planned limit.", f"next-budget-{item['id']}")
        flagged = anomalies(records, today)
        if flagged:
            latest = max(flagged, key=lambda item: item["day"])
            add("Unusual spending", f"{len(flagged)} unusual {'expense' if len(flagged) == 1 else 'expenses'} to review",
                f"Most recent: {latest['title']} for {format_money(latest['amount'], currency)}. {latest['reason']}.", "anomalies")
        renewals = sorted((row for row in upcoming if row["kind"] == "expense" and row.get("series_id") is not None
                           and row["category"] in {"Subscriptions", "Entertainment"}
                           and row["day"] <= (today + timedelta(days=14)).isoformat()),
                          key=lambda row: (row["day"], row["series_id"]))
        for item in renewals[:5]:
            add("Subscription reminder", f"{item['title']} renews soon",
                f"{format_money(item['amount'], currency)} is scheduled for {item['day']}.", f"renewal-{item['series_id']}-{item['day']}")
        if goals and recent:
            goal = max(goals, key=lambda item: item["required"] - item["pace"])
            if goal["required"] > goal["pace"]:
                add("Savings opportunity", f"Review contributions for {goal['title']}",
                    f"The goal needs {format_money(goal['required'], currency)} per month. Your recorded pace is {format_money(goal['pace'], currency)}.", f"goal-{goal['id']}")
        order = {"Budget warning": 0, "Spending alert": 1, "Subscription reminder": 2, "Savings opportunity": 3, "Unusual spending": 4, "Positive trend": 5}
        return sorted(output, key=lambda item: order[item["kind"]])
    return cached(db, Insight, user_id, currency, ["insights-v5", today, records, budgets, next_budgets, upcoming, goals], evaluate)

def dashboard(db, user_id, currency, records, start, end, today):
    all_actual = [row for row in records if row["day"] <= today.isoformat()]
    selected = between(all_actual, start, end)
    full_income, full_outflow = total_minor(all_actual, "income"), total_minor(all_actual)
    income, expense = total_minor(selected, "income"), total_minor(selected)
    current, previous = month_shift(today, 0), month_shift(today, -1)
    current_end = today
    previous_end = previous.replace(day=min(current_end.day, month_end(previous).day))
    current_rows, previous_rows = between(records, current, current_end), between(records, previous, previous_end)
    current_expense, previous_expense = total(current_rows), total(previous_rows)
    monthly_income = total(current_rows, "income")
    projection = prediction(db, user_id, currency, records, today)
    budgets = budget_rows(db, user_id, currency, current, records)
    next_budgets = budget_rows(db, user_id, currency, month_shift(today, 1), records, projection)
    overall = next((row for row in budgets if row["category"] == "All expenses"), None)
    limits = [overall] if overall else budgets
    buckets = []
    span = (end - start).days
    granularity = "day" if span < 32 else "month" if span < 730 else "year"
    if granularity == "day":
        periods = [(start + timedelta(days=offset), start + timedelta(days=offset)) for offset in range(span + 1)]
    elif granularity == "month":
        count = (end.year - start.year) * 12 + end.month - start.month + 1
        periods = [(max(start, month_shift(start, offset)), min(end, month_end(month_shift(start, offset)))) for offset in range(count)]
    else:
        periods = [(max(start, date(year, 1, 1)), min(end, date(year, 12, 31))) for year in range(start.year, end.year + 1)]
    earlier = [row for row in all_actual if row["day"] < start.isoformat()]
    accumulated = total_minor(earlier, "income") - total_minor(earlier)
    for first, last in periods:
        segment = between(selected, first, last)
        money_in, spent = total_minor(segment, "income"), total_minor(segment)
        accumulated += money_in - spent
        buckets.append(dict(period=first.isoformat(), income=value(money_in), expense=value(spent), savings=value(accumulated)))
    monthly = []
    for index in range(-5, 1):
        first = month_shift(end, index)
        these = between(all_actual, first, min(end, month_end(first)))
        monthly.append(dict(period=first.isoformat(), income=total(these, "income"), expense=total(these)))
    heatmap = defaultdict(int)
    for row in selected:
        if row["kind"] == "expense":
            heatmap[row["day"]] += cents(row["amount"])
    return dict(balance=value(full_income - full_outflow), income=value(income), expense=value(expense), savings=value(income - expense),
                savings_rate=round((monthly_income - current_expense) / monthly_income * 100, 1) if monthly_income else None,
                remaining_budget=round(sum(row["remaining"] for row in limits), 2) if limits else None, forecast=projection["monthly"]["estimate"],
                recent=selected[:6], details=buckets, monthly=monthly, categories=category_totals(selected), budgets=budgets,
                forecast_points=projection["monthly"]["points"],
                heatmap={key: value(amount) for key, amount in heatmap.items()},
                month_change=round((current_expense / previous_expense - 1) * 100, 1) if previous_expense else None,
                insights=insight_rows(db, user_id, currency, records, today, budgets, next_budgets), start=start.isoformat(), end=end.isoformat(), granularity=granularity)

ALIASES = {"food": "Food and Dining", "dining": "Food and Dining", "grocery": "Groceries", "transport": "Transportation",
           "utilities": "Electricity and Utilities", "rent": "Rent and Housing", "medical": "Healthcare", "subscription": "Subscriptions"}

def assistant(question, currency, today, records, get_forecast, get_budgets, get_goals):
    text = " ".join(re.findall(r"[a-z0-9]+", question.lower()))
    money = lambda amount: format_money(amount, currency)
    current = month_shift(today, 0)
    begin, end, label = current, today, "this month"
    if "last week" in text:
        end = today - timedelta(days=today.weekday() + 1)
        begin, label = end - timedelta(days=6), "last week"
    elif "this week" in text:
        begin, label = today - timedelta(days=today.weekday()), "this week"
    elif "last month" in text:
        begin, end, label = month_shift(current, -1), current - timedelta(days=1), "last month"
    elif "this year" in text:
        begin, label = date(today.year, 1, 1), "this year"
    elif "today" in text:
        begin, label = today, "today"
    scoped = between(records, begin, end)
    if re.search(r"\b(forecast|predict\w*|next month|next week|upcoming week)\b", text):
        if "budget" in text:
            planned = get_budgets(month_shift(current, 1), get_forecast())
            warnings = [f"{row['category']}: {money(row['projected_overrun'])} above limit" for row in planned if row["projected_overrun"]]
            reply = "Projected budget overruns for next month:\n" + "\n".join(warnings) if warnings else "There are no forecast budget overruns to show for next month. A forecast and a budget for that month are both needed for comparison."
            return {"answer": reply}
        forecast_result = get_forecast()
        weekly = "week" in text
        target = forecast_result["weekly" if weekly else "monthly"]
        if target["estimate"] is None:
            return {"answer": "I need at least two complete historical periods to estimate that spending."}
        return {"answer": f"The {target['method']} estimates {money(target['estimate'])} for next {'week' if weekly else 'month'} (approximate range {money(target['lower'])}–{money(target['upper'])}), based on {target['history']} complete periods."}
    if "budget" in text:
        budgets = get_budgets(month_shift(begin, 0))
        return {"answer": "\n".join(f"{row['category']}: {money(row['spent'])} of {money(row['amount'])} used ({row['utilization']:g}%)." for row in budgets) or "You have no budgets for this period."}
    if re.search(r"\b(goal|goals|contribute|reach)\b", text):
        goals = get_goals()
        named = [row for row in goals if row["title"].casefold() in question.casefold()]
        return {"answer": "\n".join(f"{row['title']}: save {money(row['required'])} monthly to reach {money(row['amount'])} by {row['target']}." for row in named or goals) or "You haven't created a savings goal yet."}
    if re.search(r"\b(compare|three months|3 months)\b", text):
        month_count = re.search(r"\b([2-9]|1[0-2]) months\b", text)
        count = int(month_count[1]) if month_count else 3
        return {"answer": "Expenses by month:\n" + "\n".join(
            f"{month:%B %Y}{' (to date)' if month == current else ''}: {money(total(between(records, month, min(today, month_end(month)))))}"
            for month in (month_shift(current, offset) for offset in range(1 - count, 1)))}
    if re.search(r"\bsubscriptions?\b", text):
        charges = defaultdict(int)
        for row in scoped:
            if row["kind"] == "expense" and (row["category"] == "Subscriptions" or (row["category"] == "Entertainment" and row.get("scheduled_occurrence", row["recurring"]))):
                charges[row["title"]] += cents(row["amount"])
        return {"answer": f"Subscription spending {label}:\n" + "\n".join(f"{title}: {money(value(amount))}" for title, amount in sorted(charges.items(), key=lambda item: -item[1])[:8]) if charges else f"No subscriptions were recorded {label}."}
    if re.search(r"\b(highest|top|largest|most)\b", text):
        categories = category_totals(scoped)
        return {"answer": f"Your largest spending category {label} was {categories[0]['category']}, at {money(categories[0]['amount'])}." if categories else f"No spending was recorded {label}."}
    category = next((cat for cat in CATEGORIES if cat.lower() in text), None)
    if not category:
        category = next((cat for key, cat in ALIASES.items() if re.search(rf"\b{key}\b", text)), None)
    if category == "Salary":
        return {"answer": f"Your recorded salary {label} was {money(total([row for row in scoped if row['category'] == category], 'income'))}."}
    if category:
        return {"answer": f"You spent {money(total([row for row in scoped if row['category'] == category]))} on {category} {label}."}
    if re.search(r"\b(income|earn\w*|salary)\b", text):
        return {"answer": f"Your recorded income {label} was {money(total(scoped, 'income'))}."}
    if re.search(r"\b(savings?|saved)\b", text):
        return {"answer": f"Your income less expenses {label} was {money(total(scoped, 'income') - total(scoped))}."}
    if re.search(r"\b(spend\w*|spent|expenses?|outflows?)\b", text):
        return {"answer": f"You spent {money(total(scoped))} {label}, across {sum(row['kind'] == 'expense' for row in scoped)} expense transactions."}
    return {"answer": "Ask me about your spending by date or category, income, savings goals, subscriptions, budget usage, or spending forecasts."}

