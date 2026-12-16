"""Create email sign-in tables."""

import sqlalchemy as sa
from alembic import op

revision = "0001_email_access"
down_revision = None
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "users",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("email", sa.Text(), nullable=False, unique=True),
        sa.Column("is_test", sa.Boolean(), nullable=False),
    )
    op.create_table(
        "auth_codes",
        sa.Column("email", sa.Text(), primary_key=True),
        sa.Column("generation", sa.Uuid(), nullable=False),
        sa.Column("code_hash", sa.Text(), nullable=False),
        sa.Column("sent_at", sa.DateTime(timezone=True)),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("used", sa.Boolean(), nullable=False),
        sa.CheckConstraint("attempts BETWEEN 0 AND 5", name="auth_code_attempts"),
    )
    op.create_table(
        "sessions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("token_hash", sa.Text(), nullable=False, unique=True),
    )
    op.create_index("ix_sessions_user_id", "sessions", ["user_id"])
    op.create_table(
        "request_limits",
        sa.Column("key", sa.Text(), primary_key=True),
        sa.Column("count", sa.Integer(), nullable=False),
        sa.Column("until", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "demo_send_failures", sa.Column("browser", sa.Text(), primary_key=True)
    )


def downgrade() -> None:
    op.drop_table("demo_send_failures")
    op.drop_table("request_limits")
    op.drop_table("sessions")
    op.drop_table("auth_codes")
    op.drop_table("users")
