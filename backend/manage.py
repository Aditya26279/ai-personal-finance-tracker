"""Operational commands for an initialized FinWise database."""
import argparse
import json
import time
from pathlib import Path
from datetime import date
from sqlalchemy import delete, exists, select
from .config import ledger_today
from .db import Session, SessionToken, Training, User
from .ledger import CSV_COLUMNS, csv_text, rows

def main():
    cli = argparse.ArgumentParser(description=__doc__)
    commands = cli.add_subparsers(dest="command", required=True)
    commands.add_parser("train", help="Train and persist a new synthetic text categorizer")
    evaluation = commands.add_parser("evaluate", help="Measure the saved classifier and benchmark forecasts on a disposable synthetic ledger")
    evaluation.add_argument("--as-of", type=date.fromisoformat, default=ledger_today())
    commands.add_parser("prune", help="Remove expired sessions and demo accounts without active sessions")
    role = commands.add_parser("admin", help="Grant or revoke retraining access for an existing account")
    role.add_argument("email")
    role.add_argument("--revoke", action="store_true")
    export = commands.add_parser("synthetic", help="Write reproducible synthetic samples for coursework")
    export.add_argument("output", type=Path)
    arguments = cli.parse_args()
    if arguments.command == "synthetic":
        from .demo import demo_rows
        from .ml import synthetic_data
        arguments.output.mkdir(parents=True, exist_ok=True)
        (arguments.output / "synthetic-transactions.csv").write_text(
            csv_text((row.model_dump(mode="json") for row in demo_rows(ledger_today())), CSV_COLUMNS), encoding="utf-8")
        synthetic_data().to_csv(arguments.output / "synthetic-classification.csv", index=False)
        return

    if arguments.command == "evaluate":
        from .demo import create_demo
        from .finance import schedules
        from .ml import forecast, model_artifact
        with Session() as db:
            user = create_demo(db, arguments.as_of)
            _, classifier = model_artifact()
            result = forecast(rows(db, user.id, "INR"), arguments.as_of, schedules(db, user.id, "INR", arguments.as_of))
            print(json.dumps(dict(as_of=arguments.as_of.isoformat(), classifier=classifier,
                                  monthly=result["monthly"], weekly=result["weekly"]), indent=2))
        return

    with Session.begin() as db:
        if arguments.command == "train":
            from .ml import train
            metrics = train()
            db.add(Training(payload=json.dumps(metrics)))
            print(json.dumps(dict(model=metrics["winner"], test=metrics["test_metrics"], unseen=metrics["unseen_metrics"], trained_at=metrics["trained_at"])))
        elif arguments.command == "admin":
            user = db.scalar(select(User).where(User.demo.is_(False), User.email == arguments.email.strip().lower()))
            if user is None:
                cli.error("No matching personal account.")
            user.admin = not arguments.revoke
            print("Administrator enabled." if user.admin else "Administrator revoked.")
        elif arguments.command == "prune":
            db.execute(delete(SessionToken).where(SessionToken.expires <= int(time.time())))
            count = db.execute(delete(User).where(User.demo.is_(True), ~exists().where(SessionToken.user_id == User.id))).rowcount
            print(f"Pruned {count} expired demo accounts.")

if __name__ == "__main__":
    main()

