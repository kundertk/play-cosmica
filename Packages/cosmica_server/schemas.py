"""API request and response models (Pydantic). Separate from the tables, so private fields cannot leak into a response."""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class Body(BaseModel):
    model_config = ConfigDict(extra='forbid')


class ErrorDetail(BaseModel):
    code: str
    message: str


class ErrorBody(BaseModel):
    error: ErrorDetail


class Health(BaseModel):
    status: Literal['ok']


# ---- accounts ---------------------------------------------------------------------------------------------------
class RegisterIn(Body):
    email: str = Field(max_length=254)
    nickname: str = Field(max_length=60)
    password: str = Field(max_length=300)
    code: str | None = Field(default=None, max_length=40, description='A game code, or the one-time setup code.')


class LoginIn(Body):
    email: str = Field(max_length=254)
    password: str = Field(max_length=300)


class NicknameIn(Body):
    nickname: str = Field(max_length=60)


class PasswordIn(Body):
    current_password: str = Field(max_length=300)
    new_password: str = Field(max_length=300)


class AccountOut(BaseModel):
    """The signed-in person's own account. The email address is only ever shown to its owner and to admins."""
    id: str
    email: str
    nickname: str
    is_admin: bool
    created_at: datetime


class AdminAccountOut(AccountOut):
    disabled: bool


class AuthOut(BaseModel):
    account: AccountOut
    joined_game_id: str | None = None


class AuthConfig(BaseModel):
    registration: Literal['invite', 'open', 'closed']
    needs_setup: bool = Field(description='True until the first admin exists: register with the setup code from the server log.')
    signed_in: bool


class AdminAccountIn(Body):
    email: str = Field(max_length=254)
    nickname: str = Field(max_length=60)
    password: str = Field(max_length=300)
    is_admin: bool = False


class AdminAccountUpdate(Body):
    disabled: bool | None = None
    is_admin: bool | None = None
    new_password: str | None = Field(default=None, max_length=300)


# ---- games ------------------------------------------------------------------------------------------------------
class PlayerOut(BaseModel):
    nickname: str
    ready: bool | None = Field(description='Turn done. Null before the game runs.')
    is_you: bool
    account_id: str | None = Field(default=None, description='Admins only.')


class GameOut(BaseModel):
    id: str
    name: str
    kind: Literal['galaxy', 'arena']
    state: Literal['open', 'starting', 'running', 'finished']
    map: str | None
    max_players: int
    player_count: int
    round: int
    round_length_minutes: int
    round_ends_at: datetime | None
    created_at: datetime
    started_at: datetime | None
    players: list[PlayerOut]
    joined: bool
    my_empire_id: str | None
    settings: dict
    code: str | None = Field(default=None, description='The game code. Admins only.')
    last_error: str | None = Field(default=None, description='Admins only.')


class GameCreateIn(Body):
    name: str = Field(max_length=60)
    kind: Literal['galaxy', 'arena'] = 'galaxy'
    map: str | None = Field(default=None, description='Map file in Data/ (galaxy games).')
    max_players: int | None = Field(default=None, description='Arena games: 2 to 8. Galaxy games take it from the map.')
    round_length_minutes: int = 1440
    settings: dict = Field(default_factory=dict, description='Arena options: budget, captain ranks, number of rounds.')


class MapOut(BaseModel):
    file: str
    name: str
    max_players: int


class CodeOut(BaseModel):
    code: str


class ReadyIn(Body):
    ready: bool = True


class AdminStatus(BaseModel):
    registration: str
    accounts: int
    games: dict[str, int]
    dev_mode: bool
    engine: str
