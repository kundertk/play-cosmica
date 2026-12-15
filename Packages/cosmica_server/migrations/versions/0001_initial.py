"""accounts, sessions, games, memberships, game codes, setup codes

Revision ID: 0001
Revises:
"""
from alembic import op
import sqlalchemy as sa

from cosmica_server.models import UtcDateTime

revision = '0001'
down_revision = None


def upgrade():
    op.create_table(
        'accounts',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('email', sa.String(254), nullable=False, unique=True),
        sa.Column('nickname', sa.String(24), nullable=False),
        sa.Column('nickname_key', sa.String(24), nullable=False, unique=True),
        sa.Column('password_hash', sa.String(255), nullable=False),
        sa.Column('is_admin', sa.Boolean, nullable=False),
        sa.Column('disabled', sa.Boolean, nullable=False),
        sa.Column('created_at', UtcDateTime, nullable=False),
    )
    op.create_table(
        'sessions',
        sa.Column('id', sa.String(64), primary_key=True),
        sa.Column('account_id', sa.String(36), sa.ForeignKey('accounts.id', ondelete='CASCADE'), nullable=False),
        sa.Column('created_at', UtcDateTime, nullable=False),
        sa.Column('last_seen', UtcDateTime, nullable=False),
        sa.Column('expires_at', UtcDateTime, nullable=False),
        sa.Column('user_agent', sa.String(200), nullable=False),
    )
    op.create_index('ix_sessions_account_id', 'sessions', ['account_id'])
    op.create_table(
        'games',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('name', sa.String(60), nullable=False),
        sa.Column('kind', sa.String(10), nullable=False),
        sa.Column('map_name', sa.String(80), nullable=True),
        sa.Column('state', sa.String(10), nullable=False),
        sa.Column('max_players', sa.Integer, nullable=False),
        sa.Column('round_length_minutes', sa.Integer, nullable=False),
        sa.Column('settings_json', sa.Text, nullable=False),
        sa.Column('galaxy_name', sa.String(40), nullable=False),
        sa.Column('created_by', sa.String(36), sa.ForeignKey('accounts.id', ondelete='SET NULL'), nullable=True),
        sa.Column('created_at', UtcDateTime, nullable=False),
        sa.Column('started_at', UtcDateTime, nullable=True),
        sa.Column('finished_at', UtcDateTime, nullable=True),
        sa.Column('current_round', sa.Integer, nullable=False),
        sa.Column('round_ends_at', UtcDateTime, nullable=True),
        sa.Column('warned_round', sa.Integer, nullable=False),
        sa.Column('last_error', sa.Text, nullable=True),
    )
    op.create_table(
        'memberships',
        sa.Column('game_id', sa.String(36), sa.ForeignKey('games.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('account_id', sa.String(36), sa.ForeignKey('accounts.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('empire_id', sa.String(4), nullable=True),
        sa.Column('joined_at', UtcDateTime, nullable=False),
        sa.UniqueConstraint('game_id', 'empire_id', name='uq_membership_empire'),
    )
    op.create_table(
        'game_codes',
        sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
        sa.Column('game_id', sa.String(36), sa.ForeignKey('games.id', ondelete='CASCADE'), nullable=False),
        sa.Column('code', sa.String(9), nullable=False, unique=True),
        sa.Column('created_at', UtcDateTime, nullable=False),
        sa.Column('revoked_at', UtcDateTime, nullable=True),
    )
    op.create_index('ix_game_codes_game_id', 'game_codes', ['game_id'])
    op.create_table(
        'setup_codes',
        sa.Column('id', sa.Integer, primary_key=True, autoincrement=True),
        sa.Column('code_hash', sa.String(64), nullable=False),
        sa.Column('created_at', UtcDateTime, nullable=False),
        sa.Column('used_at', UtcDateTime, nullable=True),
    )


def downgrade():
    for table in ('setup_codes', 'game_codes', 'memberships', 'games', 'sessions', 'accounts'):
        op.drop_table(table)
