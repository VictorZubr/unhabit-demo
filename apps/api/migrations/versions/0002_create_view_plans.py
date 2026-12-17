"""Store habit plans and development-only one-shot failures."""

import sqlalchemy as sa
from alembic import op

revision = "0002_create_view_plans"
down_revision = "0001_email_access"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "habits",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("operation_id", sa.Uuid(), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("name", sa.Text(), nullable=False),
        sa.Column("definition", sa.Text(), nullable=False),
        sa.Column("plan", sa.Text(), nullable=False),
        sa.Column("start_date", sa.Date(), nullable=False),
        sa.UniqueConstraint("user_id", "operation_id", name="habit_creation_operation"),
        sa.UniqueConstraint("user_id", "position", name="habit_position"),
        sa.CheckConstraint("position > 0", name="habit_position_range"),
        sa.CheckConstraint("length(name) BETWEEN 1 AND 50", name="habit_name_length"),
        sa.CheckConstraint(
            "length(definition) BETWEEN 1 AND 200", name="habit_definition_length"
        ),
        sa.CheckConstraint("length(plan) BETWEEN 1 AND 300", name="habit_plan_length"),
    )
    op.create_table(
        "demo_habit_failures",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("operation", sa.Text(), nullable=False),
        sa.CheckConstraint(
            "operation IN ('create', 'list')", name="demo_habit_operation"
        ),
    )


def downgrade() -> None:
    op.drop_table("demo_habit_failures")
    op.drop_table("habits")
