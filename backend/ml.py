import hashlib
import json
import os
import re
import tempfile
import threading
from collections import Counter
from datetime import date, datetime, timedelta, timezone

import joblib
import numpy as np
import pandas as pd
from sklearn.ensemble import IsolationForest, RandomForestClassifier, RandomForestRegressor
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.linear_model import LinearRegression, LogisticRegression
from sklearn.metrics import accuracy_score, confusion_matrix, mean_absolute_error, mean_squared_error, precision_recall_fscore_support, r2_score
from sklearn.naive_bayes import MultinomialNB
from sklearn.pipeline import make_pipeline
from .config import MODEL_DIR, ROOT
from .ledger import identity, month_end, month_shift
from .schemas import CATEGORIES

LOCK = threading.RLock()
ARTIFACT = MODEL_DIR / "categorizer-v2.joblib"
artifact = None
artifact_revision = None

class ModelUnavailable(RuntimeError):
    pass
TEMPLATES = (
    "{}",
    "paid {} by card",
    "upi transfer for {}",
    "online payment {}",
    "debit for {}",
    "receipt from {}",
    "transaction to {}",
    "purchase recorded for {}",
    "amount debited at {}",
    "statement entry {}",
)

def clean(text):
    return " ".join(re.sub(r"[^a-z ]", " ", text.lower()).split())

def synthetic_data():
    merchants = json.loads((ROOT / "data" / "merchants.json").read_text(encoding="utf-8"))
    return pd.DataFrame(
        ({"text": pattern.format(merchant), "category": category, "split": "test" if index >= 8 else ("validation" if index >= 6 else "train")}
         for category, names in merchants.items() for merchant in names for index, pattern in enumerate(TEMPLATES))
    )

def train():
    global artifact, artifact_revision
    with LOCK:
        dataset = synthetic_data()
        training = dataset[dataset.split == "train"]
        validation = dataset[dataset.split == "validation"]
        testing = dataset[dataset.split == "test"]
        candidates = {
            "Logistic Regression": LogisticRegression(C=14, max_iter=1500),
            "Multinomial Naive Bayes": MultinomialNB(alpha=0.05),
            "Random Forest": RandomForestClassifier(n_estimators=100, random_state=27, n_jobs=1),
        }
        metrics, fitted = [], {}
        for name, estimator in candidates.items():
            model = make_pipeline(TfidfVectorizer(ngram_range=(1, 2), preprocessor=clean, sublinear_tf=True), estimator)
            model.fit(training.text, training.category)
            predicted = model.predict(validation.text)
            precision, recall, f1, _ = precision_recall_fscore_support(validation.category, predicted, average="macro", zero_division=0)
            metrics.append(dict(name=name, accuracy=accuracy_score(validation.category, predicted), precision=precision, recall=recall, f1=f1))
            fitted[name] = model
        winner = max(metrics, key=lambda item: item["f1"])["name"]
        model = fitted[winner]
        development = dataset[dataset.split != "test"]
        model.fit(development.text, development.category)
        tested = model.predict(testing.text)
        precision, recall, f1, _ = precision_recall_fscore_support(testing.category, tested, average="macro", zero_division=0)
        novel = json.loads((ROOT / "data" / "unseen_merchants.json").read_text(encoding="utf-8"))
        novel_texts = [example for examples in novel.values() for example in examples]
        novel_labels = [category for category, examples in novel.items() for _ in examples]
        novel_predicted = model.predict(novel_texts)
        novel_precision, novel_recall, novel_f1, _ = precision_recall_fscore_support(
            novel_labels, novel_predicted, average="macro", zero_division=0)
        labels = list(CATEGORIES)
        metrics = dict(dataset_size=len(dataset), train_size=len(training), validation_size=len(validation), test_size=len(testing),
                       winner=winner, comparison=metrics, labels=labels, training_distribution=training.category.value_counts().to_dict(),
                       test_distribution=testing.category.value_counts().to_dict(), confusion=confusion_matrix(testing.category, tested, labels=labels).tolist(),
                       test_metrics=dict(accuracy=accuracy_score(testing.category, tested), precision=precision, recall=recall, f1=f1),
                       unseen_metrics=dict(count=len(novel_texts), accuracy=accuracy_score(novel_labels, novel_predicted),
                                           precision=novel_precision, recall=novel_recall, f1=novel_f1),
                       trained_at=datetime.now(timezone.utc).isoformat(),
                       limitations="Synthetic descriptions reuse known merchants across wording splits. The unseen-merchant benchmark uses separate synthetic descriptions. Neither benchmark estimates performance on real bank statements. Model probabilities are uncalibrated.")
        MODEL_DIR.mkdir(parents=True, exist_ok=True)
        pair = (model, metrics)
        with tempfile.NamedTemporaryFile(dir=MODEL_DIR, delete=False) as temporary:
            temporary_path = temporary.name
        try:
            joblib.dump(pair, temporary_path)
            os.replace(temporary_path, ARTIFACT)
        finally:
            if os.path.exists(temporary_path):
                os.unlink(temporary_path)
        artifact = pair
        artifact_revision = ARTIFACT.stat().st_mtime_ns
        return metrics

def model_artifact():
    global artifact, artifact_revision
    with LOCK:
        try:
            if not ARTIFACT.exists():
                train()
            revision = ARTIFACT.stat().st_mtime_ns
            if artifact is None or artifact_revision != revision:
                artifact = joblib.load(ARTIFACT)  # Deployment-controlled path only.
                artifact_revision = revision
            return artifact
        except (OSError, ValueError, EOFError, ImportError) as exc:
            raise ModelUnavailable("The category model could not be loaded") from exc

def classify(text):
    model, _ = model_artifact()
    transformer, classifier = model.steps[0][1], model.steps[1][1]
    encoded = transformer.transform([text])
    if encoded.nnz == 0:
        return {"category": "Other", "confidence": 0, "reliable": False}
    probabilities = classifier.predict_proba(encoded)[0]
    rank = np.argsort(probabilities)[::-1]
    index = rank[0]
    confidence = float(probabilities[index])
    reliable = confidence >= .55 and confidence - probabilities[rank[1]] >= .2
    return {"category": str(model.classes_[index]), "confidence": round(confidence, 4), "reliable": bool(reliable)}

def fit_series(frame, minimum, season, current_recurring, target_recurring, observed_current, detail=False):
    values = frame["expense"].to_numpy(float)
    periods = len(values)
    empty = {"estimate": None, "method": "Insufficient history", "history": periods, "comparison": [], "points": []}
    if periods < 2:
        return empty

    recent = values[-3:]
    if periods < minimum:
        intermediate = max(float(recent.mean()), float(observed_current), current_recurring)
        estimate = float(np.r_[recent[-2:], intermediate].mean())
        spread = 2 * float(np.std(recent, ddof=1))
        return dict(empty, estimate=round(max(estimate, target_recurring), 2),
                    lower=round(max(target_recurring, estimate - spread), 2),
                    upper=round(max(target_recurring, estimate + spread), 2), method="Moving average baseline")

    fold_size = max(2, (periods - 1) // 5)
    test_start = periods - fold_size
    validation_start = test_start - fold_size
    # The first forecast in each fold skips one complete period at its origin.
    # Use the same two-step horizon for model selection, testing, and live forecasts.
    train_size = validation_start - 2
    seasonal = validation_start - 1 >= season + minimum
    feature_names = ["Previous period", "Three-period average", "Prior income", "Prior transaction count", "Previous recurring expenses"]
    if seasonal:
        feature_names.extend(["Seasonal sine", "Seasonal cosine"])

    def features(index, previous, average, extras):
        result = [previous, average, *extras]
        if seasonal:
            angle = 2 * np.pi * index / season
            result.extend([np.sin(angle), np.cos(angle)])
        return result

    extras = frame[["income", "frequency", "recurring"]].to_numpy(float)
    X = np.array([features(i, values[i - 1], values[max(0, i - 3):i].mean(), extras[i - 1]) for i in range(1, periods)])
    y = values[1:]
    estimators = {
        "Linear Regression": LinearRegression(),
        "Random Forest Regression": RandomForestRegressor(n_estimators=60, min_samples_leaf=2, random_state=27, n_jobs=1),
    }
    candidates = ["Moving average", *estimators]
    if seasonal:
        candidates.append("Seasonal naive")

    def fit(name, count):
        return estimators[name].fit(X[:count], y[:count]) if name in estimators else None

    def project(name, estimator, target, observed=0, intermediate_recurring=None, minimum_target=0):
        prior = values[max(0, target - 4):target - 1]
        lagged = extras[target - 2]
        known_recurring = lagged[2] if intermediate_recurring is None else intermediate_recurring
        if name == "Seasonal naive":
            predicted = values[target - season]
        elif estimator is None:
            intermediate = max(prior.mean(), observed, known_recurring)
            predicted = np.r_[prior[-2:], intermediate].mean()
        else:
            intermediate = max(estimator.predict([features(target - 1, prior[-1], prior.mean(), lagged)])[0],
                               observed, known_recurring)
            next_features = features(target, intermediate, np.r_[prior[-2:], intermediate].mean(),
                                     [*lagged[:2], known_recurring])
            predicted = estimator.predict([next_features])[0]
        return float(max(0, predicted, minimum_target))

    def evaluate(name, start, stop):
        estimator = fit(name, start - 2)
        actual = values[start:stop]
        predicted = np.array([project(name, estimator, target) for target in range(start, stop)])
        metrics = dict(mae=float(mean_absolute_error(actual, predicted)),
                       rmse=float(np.sqrt(mean_squared_error(actual, predicted))),
                       r2=float(r2_score(actual, predicted)) if np.var(actual) else None)
        return metrics, predicted

    validation = {name: evaluate(name, validation_start, test_start)[0] for name in candidates}
    winner = min(validation, key=lambda name: validation[name]["mae"])
    test_metrics, test_predictions = evaluate(winner, test_start, periods)
    estimator = fit(winner, len(y))
    estimate = project(winner, estimator, periods + 1, observed_current, current_recurring, target_recurring)
    importance = []
    if estimator is not None:
        weights = estimator.feature_importances_ if hasattr(estimator, "feature_importances_") else np.abs(estimator.coef_) * X.std(axis=0)
        if weights.sum():
            importance = [dict(name=name, weight=round(float(weight / weights.sum()), 4)) for name, weight in zip(feature_names, weights)]

    def rounded(metrics):
        return {key: round(metric, 3 if key == "r2" else 2) if metric is not None else None for key, metric in metrics.items()}

    spread = test_metrics["rmse"] * 1.96
    return dict(estimate=round(estimate, 2), lower=round(max(target_recurring, estimate - spread), 2),
                upper=round(estimate + spread, 2), method=winner, history=periods, importance=importance,
                comparison=[dict(name=name, **rounded(metrics)) for name, metrics in validation.items()],
                train_size=train_size, validation_size=fold_size, test_size=fold_size, test_metrics=rounded(test_metrics),
                points=[dict(period=day.date().isoformat(), actual=round(float(actual), 2), predicted=round(float(predicted), 2))
                        for day, actual, predicted in zip(frame.index[test_start:], values[test_start:], test_predictions)] if detail else [])

def forecast(records, today, schedules):
    current = month_shift(today, 0)
    monday = today - timedelta(days=today.weekday())
    usable = [row for row in records if date.fromisoformat(row["day"]) <= today]
    if not usable:
        empty = {"estimate": None, "method": "Insufficient history", "history": 0, "comparison": [], "points": []}
        return dict(monthly=empty, weekly=empty, categories=[], savings=None, trained_at=None, next_month=month_shift(today, 1).isoformat(), next_week=(monday + timedelta(days=7)).isoformat())
    data = pd.DataFrame(usable)
    data["day"] = pd.to_datetime(data.day)
    data["expense"] = data.amount.where(data.kind == "expense", 0.0)
    data["income"] = data.amount.where(data.kind == "income", 0.0)
    data["frequency"] = 1
    historical_recurring = data["scheduled_occurrence"] if "scheduled_occurrence" in data else data["recurring"]
    data["recurring"] = data.expense.where(historical_recurring, 0.0)
    columns = ["expense", "income", "frequency", "recurring"]
    indexed = data.set_index("day")
    oldest = data.day.min().date()

    def frame_for(index, frequency, start, stop):
        if start > stop:
            return pd.DataFrame(columns=columns, index=pd.DatetimeIndex([]))
        periods = pd.date_range(start, stop, freq=frequency)
        return index[columns].resample(frequency).sum().reindex(periods, fill_value=0)

    def scheduled(start, end, category=None, *, recurring_only=False):
        return sum(row["amount"] for row in schedules if row["kind"] == "expense" and start <= date.fromisoformat(row["day"]) <= end
                   and (category is None or row["category"] == category)
                   and (not recurring_only or row.get("series_id", True) is not None))

    first_month = max(month_shift(oldest, int(oldest.day != 1)), month_shift(current, -60))
    first_week = max(oldest + timedelta(days=(-oldest.weekday()) % 7), monday - timedelta(weeks=104))
    months = frame_for(indexed, "MS", first_month, month_shift(current, -1))
    weeks = frame_for(indexed, "W-MON", first_week, monday - timedelta(weeks=1))
    if len(weeks):
        weekly = indexed[columns].resample("W-MON", label="left", closed="left").sum()
        weeks = weekly.reindex(weeks.index, fill_value=0)
    target_month = month_shift(current, 1)
    target_week = monday + timedelta(days=7)

    current_values = data.loc[data.day >= pd.Timestamp(current)]
    week_values = data.loc[data.day >= pd.Timestamp(monday)]
    current_end = month_end(current)
    week_end = monday + timedelta(days=6)
    current_floor = current_values["expense"].sum() + scheduled(current, current_end)
    week_floor = week_values["expense"].sum() + scheduled(monday, week_end)
    monthly = fit_series(months, 8, 12, current_values["recurring"].sum() + scheduled(current, current_end, recurring_only=True),
                         scheduled(target_month, month_end(target_month)), current_floor, True)
    weekly = fit_series(weeks, 12, 52, week_values["recurring"].sum() + scheduled(monday, week_end, recurring_only=True),
                        scheduled(target_week, target_week + timedelta(days=6)), week_floor, True)
    categories = []
    historical = dict(tuple(indexed[indexed.kind == "expense"].groupby("category")))
    planned = {row["category"] for row in schedules if row["kind"] == "expense"
               and target_month.isoformat() <= row["day"] <= month_end(target_month).isoformat()}
    for category in sorted(historical.keys() | planned):
        group = historical.get(category, indexed.iloc[0:0])
        by_month = frame_for(group, "MS", first_month, month_shift(current, -1))
        current_rows = group.loc[group.index >= pd.Timestamp(current)]
        category_floor = current_rows["expense"].sum() + scheduled(current, current_end, category)
        category_recurring = current_rows["recurring"].sum() + scheduled(current, current_end, category, recurring_only=True)
        fit = fit_series(by_month, 8, 12, category_recurring,
                         scheduled(target_month, month_end(target_month), category), category_floor)
        if fit["estimate"] is not None:
            categories.append({"category": category, "estimate": fit["estimate"], "lower": fit["lower"], "upper": fit["upper"], "method": fit["method"]})
    income = float(months.income.tail(3).mean()) if len(months) else None
    return dict(monthly=monthly, weekly=weekly, categories=sorted(categories, key=lambda row: -row["estimate"]),
                savings=round(income - monthly["estimate"], 2) if income is not None and monthly["estimate"] is not None else None,
                trained_at=datetime.now(timezone.utc).isoformat() if monthly["estimate"] is not None or weekly["estimate"] is not None else None,
                next_month=target_month.isoformat(), next_week=target_week.isoformat())

def anomalies(records, today):
    expenses = [row for row in records if row["kind"] == "expense" and date.fromisoformat(row["day"]) <= today]
    if not expenses:
        return []
    counts = Counter(identity(row) for row in expenses)
    daily = Counter(row["day"] for row in expenses)
    by_category = {cat: [row["amount"] for row in expenses if row["category"] == cat] for cat in CATEGORIES}
    features = []
    for row in expenses:
        median = max(1, float(np.median(by_category[row["category"]])))
        features.append([np.log1p(row["amount"]), np.log1p(row["amount"] / median), daily[row["day"]], date.fromisoformat(row["day"]).weekday()])
    scores = np.zeros(len(expenses))
    if len(expenses) >= 12:
        scores = -IsolationForest(n_estimators=100, contamination=.055, random_state=27, n_jobs=1).fit(features).decision_function(features)
    week_start = today - timedelta(days=today.weekday())
    weekly_spend = Counter()
    for row in expenses:
        row_day = date.fromisoformat(row["day"])
        week = row_day - timedelta(days=row_day.weekday())
        weekly_spend[(row["category"], week)] += row["amount"]
    spikes = {}
    for category in CATEGORIES:
        baseline = [weekly_spend[(category, week_start - timedelta(weeks=offset))] for offset in range(1, 7)]
        current_spend = weekly_spend[(category, week_start)]
        if sum(amount > 0 for amount in baseline) >= 4:
            median = float(np.median(baseline))
            if median > 0 and current_spend >= median * 3:
                spikes[category] = (current_spend, current_spend / median)
    output = []
    for index, row in enumerate(expenses):
        duplicate = counts[identity(row)] > 1
        spike = spikes.get(row["category"])
        spike_ratio = spike[1] if spike and row["day"] >= week_start.isoformat() and row["amount"] >= spike[0] / 3 else 0
        if row["dismissed"] or not (duplicate or scores[index] > 0 or spike_ratio):
            continue
        relative = np.expm1(features[index][1])
        reason = ("Matching title, amount, date and type" if duplicate else
                  f"{row['category']} spending this week is {spike_ratio:.1f}× its recent weekly median" if spike_ratio else
                  f"{relative:.1f}× the usual amount in {row['category']}" if relative >= 2 else
                  f"{daily[row['day']]} expenses recorded that day" if daily[row["day"]] >= 3 else
                  "Unusual combination of category amount and timing")
        output.append(dict(row, score=round(float(max(0, scores[index])), 4) if len(expenses) >= 12 else None, reason=reason, duplicate=duplicate))
    return sorted(output, key=lambda row: (row["duplicate"], row["score"] or 0), reverse=True)

if __name__ == "__main__":
    print(json.dumps(train(), indent=2))

