from datetime import date, datetime, timezone
from sqlalchemy import Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, CheckConstraint, create_engine, event, false, select, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker
from .config import DB_URL

def now():
    return datetime.now(timezone.utc)

engine = create_engine(DB_URL, pool_pre_ping=True, hide_parameters=True, connect_args={"check_same_thread": False, "timeout": 15} if DB_URL.startswith("sqlite") else {})
if DB_URL.startswith("sqlite"):
    @event.listens_for(engine, "connect")
    def configure_sqlite(connection, _):
        connection.execute("PRAGMA foreign_keys = ON")
        connection.execute("PRAGMA journal_mode = WAL")

Session = sessionmaker(engine, expire_on_commit=False)

class Base(DeclarativeBase):
    pass

class Record:
    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=now)

class Owned(Record):
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)

class User(Record, Base):
    __tablename__ = "users"
    email: Mapped[str] = mapped_column(String(254), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(80))
    password: Mapped[str] = mapped_column(String(255))
    demo: Mapped[bool] = mapped_column(default=False)
    admin: Mapped[bool] = mapped_column(default=False, server_default=false())

def lock_user(db, user_id):
    if db.bind.dialect.name == "sqlite":
        db.execute(text("BEGIN IMMEDIATE"))
    # NO KEY UPDATE serializes writers while allowing foreign-key checks on owned rows.
    query = select(User).where(User.id == user_id).with_for_update(key_share=True).execution_options(populate_existing=True)
    return db.scalar(query)

class Settings(Owned, Base):
    __tablename__ = "user_settings"
    __table_args__ = (UniqueConstraint("user_id"),)
    currency: Mapped[str] = mapped_column(String(3), default="INR")
    theme: Mapped[str] = mapped_column(String(8), default="system")

class Account(Owned, Base):
    __tablename__ = "accounts"
    __table_args__ = (UniqueConstraint("user_id", "currency"),)
    name: Mapped[str] = mapped_column(String(80), default="Personal ledger")
    currency: Mapped[str] = mapped_column(String(3))

class Category(Record, Base):
    __tablename__ = "categories"
    name: Mapped[str] = mapped_column(String(60), unique=True)

class Transaction(Owned, Base):
    __tablename__ = "transactions"
    __table_args__ = (CheckConstraint("amount > 0"), CheckConstraint("kind IN ('income','expense')"), UniqueConstraint("series_id", "day"))
    account_id: Mapped[int] = mapped_column(ForeignKey("accounts.id", ondelete="CASCADE"), index=True)
    category_id: Mapped[int] = mapped_column(ForeignKey("categories.id"))
    series_id: Mapped[int | None] = mapped_column(ForeignKey("recurring_transactions.id", ondelete="SET NULL"), index=True)
    title: Mapped[str] = mapped_column(String(140))
    description: Mapped[str] = mapped_column(Text, default="")
    notes: Mapped[str] = mapped_column(Text, default="")
    amount: Mapped[int] = mapped_column(Integer)
    kind: Mapped[str] = mapped_column(String(8))
    payment: Mapped[str] = mapped_column(String(30))
    day: Mapped[date] = mapped_column(Date, index=True)
    dismissed: Mapped[bool] = mapped_column(default=False)
    scheduled_occurrence: Mapped[bool] = mapped_column(default=False, server_default=false())

class Recurring(Owned, Base):
    __tablename__ = "recurring_transactions"
    anchor: Mapped[date] = mapped_column(Date)
    cursor: Mapped[date] = mapped_column(Date, index=True)
    payload: Mapped[str] = mapped_column(Text)

class Budget(Owned, Base):
    __tablename__ = "budgets"
    __table_args__ = (UniqueConstraint("user_id", "currency", "month", "category"), CheckConstraint("amount > 0"))
    currency: Mapped[str] = mapped_column(String(3))
    month: Mapped[date] = mapped_column(Date, index=True)
    category: Mapped[str] = mapped_column(String(60))
    amount: Mapped[int] = mapped_column(Integer)

class Goal(Owned, Base):
    __tablename__ = "savings_goals"
    __table_args__ = (CheckConstraint("amount > 0"),)
    currency: Mapped[str] = mapped_column(String(3))
    title: Mapped[str] = mapped_column(String(100))
    amount: Mapped[int] = mapped_column(Integer)
    target: Mapped[date] = mapped_column(Date)

class Contribution(Owned, Base):
    __tablename__ = "savings_contributions"
    __table_args__ = (CheckConstraint("amount > 0"),)
    goal_id: Mapped[int] = mapped_column(ForeignKey("savings_goals.id", ondelete="CASCADE"), index=True)
    amount: Mapped[int]
    day: Mapped[date] = mapped_column(Date)

class SessionToken(Owned, Base):
    __tablename__ = "sessions"
    token_id: Mapped[str] = mapped_column(String(64), unique=True)
    expires: Mapped[int]

class ResetToken(Owned, Base):
    __tablename__ = "password_resets"
    digest: Mapped[str] = mapped_column(String(64), unique=True)
    expires: Mapped[int]
    used: Mapped[bool] = mapped_column(default=False)

class Feedback(Owned, Base):
    __tablename__ = "model_feedback"
    transaction_id: Mapped[int | None] = mapped_column(ForeignKey("transactions.id", ondelete="SET NULL"))
    text: Mapped[str] = mapped_column(Text)
    predicted: Mapped[str] = mapped_column(String(60))
    actual: Mapped[str] = mapped_column(String(60))

class Prediction(Owned, Base):
    __tablename__ = "expense_predictions"
    __table_args__ = (UniqueConstraint("user_id", "currency", "fingerprint"),)
    currency: Mapped[str] = mapped_column(String(3))
    fingerprint: Mapped[str] = mapped_column(String(64))
    payload: Mapped[str] = mapped_column(Text)

class Insight(Owned, Base):
    __tablename__ = "ai_insights"
    __table_args__ = (UniqueConstraint("user_id", "currency", "fingerprint"),)
    currency: Mapped[str] = mapped_column(String(3))
    fingerprint: Mapped[str] = mapped_column(String(64))
    payload: Mapped[str] = mapped_column(Text)

class Notification(Owned, Base):
    __tablename__ = "notifications"
    __table_args__ = (UniqueConstraint("user_id", "key"),)
    key: Mapped[str] = mapped_column(String(64))
    read: Mapped[bool] = mapped_column(default=True)

class Training(Record, Base):
    __tablename__ = "model_training_history"
    payload: Mapped[str] = mapped_column(Text)

