"""Store episodes and the development account clock."""

import sqlalchemy as sa
from alembic import op

revision = "0003_record_cancel_episodes"
down_revision = "0002_create_view_plans"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "episodes",
        sa.Column(
            "habit_id",
            sa.Uuid(),
            sa.ForeignKey("habits.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("local_date", sa.Date(), primary_key=True),
        sa.Column("pressed_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("operation_id", sa.Uuid(), nullable=False),
    )
    op.create_table(
        "demo_clocks",
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("anchor_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("base_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("paused", sa.Boolean(), nullable=False),
    )
    op.drop_constraint("demo_habit_operation", "demo_habit_failures", type_="check")
    op.create_check_constraint(
        "demo_habit_operation",
        "demo_habit_failures",
        "operation IN ('create', 'list', 'episode')",
    )


def downgrade() -> None:
    op.execute("DELETE FROM demo_habit_failures WHERE operation = 'episode'")
    op.drop_constraint("demo_habit_operation", "demo_habit_failures", type_="check")
    op.create_check_constraint(
        "demo_habit_operation", "demo_habit_failures", "operation IN ('create', 'list')"
    )
    op.drop_table("demo_clocks")
    op.drop_table("episodes")
