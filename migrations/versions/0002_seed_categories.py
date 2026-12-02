"""Seed supported ledger categories."""
from alembic import op
import sqlalchemy as sa
from datetime import datetime, timezone

revision = "0002"
down_revision = "0001"
branch_labels = None
depends_on = None

NAMES = ("Food and Dining", "Groceries", "Shopping", "Transportation", "Entertainment", "Healthcare",
         "Education", "Rent and Housing", "Electricity and Utilities", "Travel", "Subscriptions",
         "Insurance", "Investments", "Salary", "Other")

def upgrade():
    categories = sa.table("categories", sa.column("name", sa.String), sa.column("created_at", sa.DateTime(timezone=True)))
    op.bulk_insert(categories, [{"name": name, "created_at": datetime.now(timezone.utc)} for name in NAMES])

def downgrade():
    categories = sa.table("categories", sa.column("name", sa.String))
    op.execute(categories.delete().where(categories.c.name.in_(NAMES)))
