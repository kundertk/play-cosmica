"""Arena: player design libraries, fleets, fought rounds

Revision ID: 0002
Revises: 0001
"""
from alembic import op
import sqlalchemy as sa

from cosmica_server.models import UtcDateTime

revision = '0002'
down_revision = '0001'


def upgrade():
    op.create_table(
        'designs',
        sa.Column('id', sa.String(36), primary_key=True),
        sa.Column('account_id', sa.String(36), sa.ForeignKey('accounts.id', ondelete='CASCADE'), nullable=False),
        sa.Column('name', sa.String(40), nullable=False),
        sa.Column('kind', sa.String(5), nullable=False),
        sa.Column('hull', sa.String(4), nullable=False),
        sa.Column('quads_json', sa.Text, nullable=False),
        sa.Column('created_at', UtcDateTime, nullable=False),
        sa.Column('updated_at', UtcDateTime, nullable=False),
    )
    op.create_index('ix_designs_account_id', 'designs', ['account_id'])
    op.create_table(
        'arena_fleets',
        sa.Column('game_id', sa.String(36), sa.ForeignKey('games.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('account_id', sa.String(36), sa.ForeignKey('accounts.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('round', sa.Integer, primary_key=True),
        sa.Column('entries_json', sa.Text, nullable=False),
        sa.Column('flagship', sa.String(60), nullable=True),
        sa.Column('designs_json', sa.Text, nullable=False),
        sa.Column('ready', sa.Boolean, nullable=False),
        sa.Column('updated_at', UtcDateTime, nullable=False),
    )
    op.create_table(
        'arena_rounds',
        sa.Column('game_id', sa.String(36), sa.ForeignKey('games.id', ondelete='CASCADE'), primary_key=True),
        sa.Column('round', sa.Integer, primary_key=True),
        sa.Column('seed', sa.BigInteger, nullable=False),
        sa.Column('ticks', sa.Integer, nullable=False),
        sa.Column('ended_by', sa.String(20), nullable=False),
        sa.Column('rules_version', sa.String(40), nullable=False),
        sa.Column('summary_json', sa.Text, nullable=False),
        sa.Column('created_at', UtcDateTime, nullable=False),
    )


def downgrade():
    op.drop_table('arena_rounds')
    op.drop_table('arena_fleets')
    op.drop_index('ix_designs_account_id', table_name='designs')
    op.drop_table('designs')
