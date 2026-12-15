"""Database tables (SQLAlchemy 2.0). Ids are random UUIDs stored as text. Times are UTC."""
import uuid
from datetime import datetime, timezone

from sqlalchemy import BigInteger, Boolean, DateTime, ForeignKey, Integer, String, Text, TypeDecorator, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow():
    return datetime.now(timezone.utc)


def new_id():
    return str(uuid.uuid4())


class UtcDateTime(TypeDecorator):
    """Timezone-aware UTC in Python, naive UTC in the database (works the same on SQLite and Postgres)."""
    impl = DateTime
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            raise ValueError('naive datetime given; use UTC-aware times')
        return value.astimezone(timezone.utc).replace(tzinfo=None)

    def process_result_value(self, value, dialect):
        return None if value is None else value.replace(tzinfo=timezone.utc)


class Base(DeclarativeBase):
    pass


class Account(Base):
    __tablename__ = 'accounts'
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    email: Mapped[str] = mapped_column(String(254), unique=True)             # stored lower case
    nickname: Mapped[str] = mapped_column(String(24))
    nickname_key: Mapped[str] = mapped_column(String(24), unique=True)       # lower case, for the unique check
    password_hash: Mapped[str] = mapped_column(String(255))
    is_admin: Mapped[bool] = mapped_column(Boolean, default=False)
    disabled: Mapped[bool] = mapped_column(Boolean, default=False)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class UserSession(Base):
    __tablename__ = 'sessions'
    id: Mapped[str] = mapped_column(String(64), primary_key=True)            # SHA-256 of the cookie token
    account_id: Mapped[str] = mapped_column(ForeignKey('accounts.id', ondelete='CASCADE'), index=True)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    last_seen: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    expires_at: Mapped[datetime] = mapped_column(UtcDateTime)
    user_agent: Mapped[str] = mapped_column(String(200), default='')


class Game(Base):
    __tablename__ = 'games'
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(60))
    kind: Mapped[str] = mapped_column(String(10))                            # 'galaxy' or 'arena'
    map_name: Mapped[str | None] = mapped_column(String(80), nullable=True)  # file name in Data/, galaxy games
    state: Mapped[str] = mapped_column(String(10), default='open')          # open, starting, running, finished
    max_players: Mapped[int] = mapped_column(Integer)
    round_length_minutes: Mapped[int] = mapped_column(Integer, default=1440)
    settings_json: Mapped[str] = mapped_column(Text, default='{}')           # kind specific options (Arena)
    galaxy_name: Mapped[str] = mapped_column(String(40))
    created_by: Mapped[str | None] = mapped_column(ForeignKey('accounts.id', ondelete='SET NULL'), nullable=True)
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    started_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    current_round: Mapped[int] = mapped_column(Integer, default=0)
    round_ends_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)
    warned_round: Mapped[int] = mapped_column(Integer, default=-1)          # the round whose deadline warning was sent
    last_error: Mapped[str | None] = mapped_column(Text, nullable=True)
    memberships: Mapped[list['Membership']] = relationship(back_populates='game', cascade='all, delete-orphan',
                                                           order_by='Membership.joined_at')
    codes: Mapped[list['GameCode']] = relationship(cascade='all, delete-orphan', order_by='GameCode.id')


class Membership(Base):
    __tablename__ = 'memberships'
    __table_args__ = (UniqueConstraint('game_id', 'empire_id', name='uq_membership_empire'),)
    game_id: Mapped[str] = mapped_column(ForeignKey('games.id', ondelete='CASCADE'), primary_key=True)
    account_id: Mapped[str] = mapped_column(ForeignKey('accounts.id', ondelete='CASCADE'), primary_key=True)
    empire_id: Mapped[str | None] = mapped_column(String(4), nullable=True)  # set when the game starts
    joined_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    game: Mapped[Game] = relationship(back_populates='memberships')
    account: Mapped[Account] = relationship()


class GameCode(Base):
    __tablename__ = 'game_codes'
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    game_id: Mapped[str] = mapped_column(ForeignKey('games.id', ondelete='CASCADE'), index=True)
    code: Mapped[str] = mapped_column(String(9), unique=True)                # for example K7Q4-9XMB
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    revoked_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class SetupCode(Base):
    __tablename__ = 'setup_codes'
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    code_hash: Mapped[str] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    used_at: Mapped[datetime | None] = mapped_column(UtcDateTime, nullable=True)


class Design(Base):
    """A ship or drone design in a player's library (Arena). The stock designs are in Data/arena_designs.json, not here."""
    __tablename__ = 'designs'
    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=new_id)
    account_id: Mapped[str] = mapped_column(ForeignKey('accounts.id', ondelete='CASCADE'), index=True)
    name: Mapped[str] = mapped_column(String(40))
    kind: Mapped[str] = mapped_column(String(5))                             # 'ship' or 'drone'
    hull: Mapped[str] = mapped_column(String(4))
    quads_json: Mapped[str] = mapped_column(Text)                            # {quad: {components, weapons}}
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class ArenaFleet(Base):
    """A player's fleet for one round of an Arena game. `designs_json` is the game's own copy of every design the fleet uses,
    taken when the fleet was saved, so later edits of the library change nothing."""
    __tablename__ = 'arena_fleets'
    game_id: Mapped[str] = mapped_column(ForeignKey('games.id', ondelete='CASCADE'), primary_key=True)
    account_id: Mapped[str] = mapped_column(ForeignKey('accounts.id', ondelete='CASCADE'), primary_key=True)
    round: Mapped[int] = mapped_column(Integer, primary_key=True)
    entries_json: Mapped[str] = mapped_column(Text, default='[]')           # [{ref, count}]
    flagship: Mapped[str | None] = mapped_column(String(60), nullable=True)  # a design ref used in the entries
    designs_json: Mapped[str] = mapped_column(Text, default='{}')           # ref -> design copy
    ready: Mapped[bool] = mapped_column(Boolean, default=False)
    updated_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)


class ArenaRound(Base):
    """The outcome of one fought round of an Arena game."""
    __tablename__ = 'arena_rounds'
    game_id: Mapped[str] = mapped_column(ForeignKey('games.id', ondelete='CASCADE'), primary_key=True)
    round: Mapped[int] = mapped_column(Integer, primary_key=True)
    seed: Mapped[int] = mapped_column(BigInteger)
    ticks: Mapped[int] = mapped_column(Integer, default=0)
    ended_by: Mapped[str] = mapped_column(String(20), default='')          # allEmpiresDone, maxTicks, or noBattle
    rules_version: Mapped[str] = mapped_column(String(40), default='')
    summary_json: Mapped[str] = mapped_column(Text)                          # places, points, the fleets and their designs
    created_at: Mapped[datetime] = mapped_column(UtcDateTime, default=utcnow)
