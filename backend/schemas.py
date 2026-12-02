from datetime import date
from email.errors import MessageError
from email.headerregistry import Address
from typing import Literal
from decimal import Decimal
from pydantic import AfterValidator, BaseModel, Field, StringConstraints, field_validator
from typing_extensions import Annotated
from .config import ledger_today

CATEGORIES = ("Food and Dining", "Groceries", "Shopping", "Transportation", "Entertainment", "Healthcare", "Education", "Rent and Housing", "Electricity and Utilities", "Travel", "Subscriptions", "Insurance", "Investments", "Salary", "Other")
PAYMENTS = ("UPI", "Cash", "Debit Card", "Credit Card", "Bank Transfer", "Digital Wallet")
Currency = Literal["INR", "USD", "EUR", "GBP"]
Amount = Annotated[Decimal, Field(gt=0, le=10000000, decimal_places=2)]
Email = Annotated[str, StringConstraints(strip_whitespace=True, to_lower=True, min_length=5, max_length=254, pattern=r"^[^\s@]+@[^\s@]+\.[^\s@]+$")]
Password = Annotated[str, Field(min_length=12, max_length=128)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
Kind = Literal["income", "expense"]

def validate_ledger_date(value):
    if not 1900 <= value.year <= 2200:
        raise ValueError("Choose a date between 1900 and 2200")
    return value

LedgerDate = Annotated[date, AfterValidator(validate_ledger_date)]

class Login(BaseModel):
    email: Email
    password: str = Field(min_length=1, max_length=128)

def single_mailbox(value):
    try:
        mailbox = Address(addr_spec=value)
    except (ValueError, MessageError) as exc:
        raise ValueError("Enter one valid email address") from exc
    if not mailbox.username or not mailbox.domain:
        raise ValueError("Enter one valid email address")
    return mailbox.addr_spec

RecoveryEmail = Annotated[Email, AfterValidator(single_mailbox)]

class Register(Login):
    email: RecoveryEmail
    password: Password
    name: Name

class Forgot(BaseModel):
    email: RecoveryEmail

class Reset(BaseModel):
    token: str = Field(min_length=30, max_length=100)
    password: Password

class DeleteProfile(BaseModel):
    password: str = Field(default="", max_length=128)

class Profile(BaseModel):
    name: Name | None = None
    currency: Currency | None = None
    theme: Literal["light", "dark", "system"] | None = None

class TransactionInput(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=140)]
    description: str = Field(default="", max_length=1000)
    notes: str = Field(default="", max_length=2000)
    amount: Amount
    kind: Kind
    category: str | None = None
    payment: str = "UPI"
    day: LedgerDate
    recurring: bool = False
    currency: Currency = "INR"

    @field_validator("category")
    @classmethod
    def category_exists(cls, value):
        if value is not None and value not in CATEGORIES:
            raise ValueError("Choose a supported category")
        return value

    @field_validator("payment")
    @classmethod
    def payment_exists(cls, value):
        if value not in PAYMENTS:
            raise ValueError("Choose a supported payment method")
        return value

class BudgetInput(BaseModel):
    amount: Amount
    category: str
    month: LedgerDate
    currency: Currency = "INR"

    @field_validator("category")
    @classmethod
    def category_exists(cls, value):
        if value not in (*CATEGORIES, "All expenses"):
            raise ValueError("Choose a supported budget category")
        return value

class GoalInput(BaseModel):
    title: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
    amount: Amount
    target: LedgerDate
    currency: Currency = "INR"

class ContributionInput(BaseModel):
    amount: Amount
    day: LedgerDate

    @field_validator("day")
    @classmethod
    def past_or_today(cls, value):
        if value > ledger_today():
            raise ValueError("A contribution cannot be dated in the future")
        return value

class CSVInput(BaseModel):
    content: str = Field(min_length=1, max_length=500000)
    currency: Currency = "INR"
    allow_duplicates: bool = False

class CategoryInput(BaseModel):
    text: str = Field(min_length=1, max_length=1200)

class ChatInput(BaseModel):
    question: str = Field(min_length=1, max_length=400)
    currency: Currency = "INR"

