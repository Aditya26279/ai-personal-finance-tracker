"""Preserve recurring history when a schedule stops."""
from alembic import op
import sqlalchemy as sa

revision = "0004"
down_revision = "0003"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("transactions", sa.Column("scheduled_occurrence", sa.Boolean(), nullable=False, server_default=sa.false()))
    transactions = sa.table("transactions", sa.column("series_id", sa.Integer()), sa.column("scheduled_occurrence", sa.Boolean()))
    op.execute(transactions.update().where(transactions.c.series_id.is_not(None)).values(scheduled_occurrence=True))

def downgrade():
    op.drop_column("transactions", "scheduled_occurrence")

