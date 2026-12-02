"""Add an administrator role assigned by a database operator."""
from alembic import op
import sqlalchemy as sa

revision = "0003"
down_revision = "0002"
branch_labels = None
depends_on = None

def upgrade():
    op.add_column("users", sa.Column("admin", sa.Boolean(), nullable=False, server_default=sa.false()))

def downgrade():
    with op.batch_alter_table("users") as table:
        table.drop_column("admin")

