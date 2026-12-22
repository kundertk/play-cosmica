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


class GalaxyResourcesOut(BaseModel):
    alloy: float
    energy_crystals: float
    intelligent_arrays: float


class IndustryChangeOut(BaseModel):
    source_id: str
    target_id: str | None
    amount: int


class OrbitShipOut(BaseModel):
    hull: str
    size: Literal['tiny', 'small', 'large']


class VisibleEnemyShipOut(OrbitShipOut):
    empire_id: str
    count: int


class GalaxySystemOut(BaseModel):
    id: str
    name: str
    x: float
    y: float
    owner_id: str
    cities: int
    connections: list[str]
    resources: GalaxyResourcesOut | None
    production: GalaxyResourcesOut | None
    industry: dict[str, int] | None
    city_allocation: list[int] | None
    city_allocation_baseline: list[int] | None = None
    city_allocation_draft: list[int] | None = None
    industry_cities_used: int | None
    shipyard_capacity: int | None
    pending_industry: dict[str, int] | None
    pending_industry_changes: list[IndustryChangeOut] | None
    stationary_ships: int
    stationary_regiments: int
    orbit_ships: list[OrbitShipOut]
    enemy_ships: list[VisibleEnemyShipOut] = []


class CityAllocationIn(Body):
    alloy: int = Field(ge=0)
    energy_crystals: int = Field(ge=0)
    intelligent_arrays: int = Field(ge=0)


class ProductionOptionOut(BaseModel):
    id: str
    name: str
    researched: bool
    power: float | None = None
    bonuses: dict[str, float] | None = None
    cost: dict[str, float] | None = None


class ProductionOrderOut(BaseModel):
    id: str
    system_id: str
    operation: str
    value: str
    cost_paid: dict[str, float] | None = None
    shipyard_capacity_used: float | None = None
    military_capacity_used: float | None = None


class ProductionOut(BaseModel):
    ship_designs: list[ProductionOptionOut]
    regiments: list[ProductionOptionOut]
    orders: list[ProductionOrderOut]


class ProductionOrderIn(Body):
    request_id: str = Field(min_length=1, max_length=80)
    system_id: str = Field(min_length=1, max_length=40)
    operation: Literal['Add Ship', 'Add Regiment', 'Repair Starship', 'Upgrade Starship', 'Restore Regiment', 'Upgrade Regiment']
    value: str = Field(min_length=1, max_length=100)


class ProductionPreviewOut(BaseModel):
    credits: float
    alloy: float
    energy_crystals: float
    intelligent_arrays: float
    shipyard_used: float
    shipyard_available: float
    military_used: float
    military_available: float


class CaptainOut(BaseModel):
    id: str
    name: str
    rank: str
    experience: float
    ship_id: str


class CommandShipOut(BaseModel):
    id: str
    name: str
    design: str
    system_id: str
    destination_id: str
    captain_id: str
    structure: float
    max_structure: float


class CommandOut(BaseModel):
    captains: list[CaptainOut]
    ships: list[CommandShipOut]


class CaptainAssignmentIn(Body):
    ship_id: str = Field(min_length=1, max_length=40)
    captain_id: str = Field(min_length=1, max_length=40)


class CaptainNameIn(Body):
    name: str = Field(min_length=1, max_length=60)


class CaptainSortIn(Body):
    system_id: str = Field(min_length=1, max_length=40)


class GalaxyUnitOut(BaseModel):
    id: str
    name: str
    kind: Literal['ship', 'regiment']
    from_system: str
    to_system: str
    unit_type: str
    strength: float
    rank: str | None
    experience: float | None


class UnitMovementIn(Body):
    kind: Literal['ship', 'regiment']
    unit_ids: list[str] = Field(min_length=1, max_length=1000)
    destination: str | None = Field(default=None, max_length=40, description='Omit to cancel movement.')


class UnitMovementPreviewIn(Body):
    kind: Literal['ship', 'regiment']
    unit_ids: list[str] = Field(min_length=1, max_length=1000)


class UnitMovementDestinationOut(BaseModel):
    id: str
    status: Literal['valid', 'invalid', 'unknown']
    reason: str | None = None
    connected: bool
    warp_cost: int | None = None
    arrival_round: int


class GalaxyMessageIn(Body):
    request_id: str = Field(min_length=1, max_length=80)
    to_empire_id: str = Field(min_length=1, max_length=40)
    message: str = Field(min_length=1, max_length=4000)


class GalaxyMessageOut(BaseModel):
    id: str
    round: int
    sender_id: str
    message_type: str
    subject: str
    body: list[str]


class GalaxyBattleOut(BaseModel):
    id: str
    round: int
    system_id: str
    system_name: str
    rules_version: str
    ticks: int
    ended_by: str
    ships: int
    survivors: int


class ResearchTechnologyOut(BaseModel):
    id: str
    completed: bool
    current_points: int
    ordered_points: int


class ResearchOut(BaseModel):
    available_points: int
    used_points: int
    target_id: str | None = None
    target_ids: list[str] = []
    target_steps: dict[str, list[str]] = {}
    previous_allocations: dict[str, int] = {}
    technologies: list[ResearchTechnologyOut]


class ResearchAllocationIn(Body):
    points: int = Field(ge=0)


class ResearchTargetIn(Body):
    target_id: str | None = None


class ResearchTargetsIn(Body):
    target_ids: list[str] = Field(max_length=100)


class DiplomacyEmpireOut(BaseModel):
    id: str
    name: str
    alive: bool
    relation: str
    intent: str
    their_intent: str
    credits_pending: float


class DiplomacyOut(BaseModel):
    credits: float
    empires: list[DiplomacyEmpireOut]


class DiplomacyIntentIn(Body):
    intent: Literal['increase', 'decrease']


class CreditTransferIn(Body):
    amount: int = Field(ge=0, le=1000000000)


class MarketOrderIn(Body):
    request_id: str = Field(min_length=1, max_length=80)
    system_id: str = Field(min_length=1, max_length=40)
    action: Literal['buy-any', 'buy-all', 'sell']
    resource: Literal['AL', 'EC', 'IA']
    amount: float = Field(gt=0, le=1000000000, allow_inf_nan=False)
    price: float = Field(gt=0, le=1000000000, allow_inf_nan=False)


class MarketOrderOut(BaseModel):
    id: str
    system_id: str
    action: str
    resource: str
    amount: float
    price: float
    round: int


class MarketHistoryOut(BaseModel):
    round: int
    prices: dict[str, float]
    volumes: dict[str, float]


class MarketOut(BaseModel):
    prices: dict[str, float]
    orders: list[MarketOrderOut]
    history: list[MarketHistoryOut]


class TradeShipmentOut(BaseModel):
    current_system: str
    alloy: float
    energy_crystals: float
    intelligent_arrays: float
    remaining_path: list[str]


class GalaxyTradeRouteOut(BaseModel):
    id: str
    from_system: str
    to_system: str
    kind: Literal['REG', 'GEN']
    one_time: bool
    alloy: float
    energy_crystals: float
    intelligent_arrays: float
    can_cancel: bool
    multi_hop: bool = False
    path: list[str] = []
    shipments: list[TradeShipmentOut] = []
    status: str | None = None


class TradePathIn(Body):
    from_system: str
    to_system: str


class TradePathOut(BaseModel):
    status: Literal['available', 'unreachable', 'unknown']
    systems: list[str]
    hops: list[Literal['connection', 'warp']]


class TradeRouteIn(Body):
    replace_id: str | None = Field(default=None, max_length=120)
    request_id: str | None = Field(default=None, min_length=1, max_length=64, pattern=r'^[A-Za-z0-9_]+$')
    from_system: str
    to_system: str
    kind: Literal['REG', 'GEN'] = 'REG'
    one_time: bool = False
    alloy: float = Field(ge=0, allow_inf_nan=False)
    energy_crystals: float = Field(ge=0, allow_inf_nan=False)
    intelligent_arrays: float = Field(ge=0, allow_inf_nan=False)


class IndustryOptionOut(BaseModel):
    id: str
    name: str
    researched: bool
    cost_credits: float
    cost_alloy: float
    cost_energy_crystals: float
    cost_intelligent_arrays: float
    cities: int


class IndustryAllocationIn(Body):
    amount: int = Field(ge=0, le=10000)


class IndustryChangeIn(Body):
    amount: int = Field(ge=0, le=10000)
    target_id: str | None = Field(default=None, max_length=40)


class GalaxyMovementOut(BaseModel):
    from_system: str
    to_system: str
    kind: Literal['ship', 'regiment']
    count: int


class GalaxyMapOut(BaseModel):
    trade_routes: list[GalaxyTradeRouteOut]
    industry_options: list[IndustryOptionOut]
    empire_id: str
    research_points_available: int
    round: int
    systems: list[GalaxySystemOut]
    unit_movements: list[GalaxyMovementOut]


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


# ---- Arena: designs -----------------------------------------------------------------------------------------------
class WeaponSpec(Body):
    type: str = Field(max_length=4, description='Weapon id (weapondata.csv).')
    facing: float = Field(default=0, ge=0, lt=360, description='Degrees from straight ahead, clockwise.')
    drone: str | None = Field(default=None, max_length=40, description='Drone launchers only: the drone design (a library id or stock:XXX).')


class QuadSpec(Body):
    components: list[str] = Field(default_factory=list, max_length=60, description='Component ids; hit in this order.')
    weapons: list[WeaponSpec] = Field(default_factory=list, max_length=12)


class DesignIn(Body):
    kind: Literal['ship', 'drone']
    name: str = Field(min_length=1, max_length=40)
    hull: str = Field(max_length=4)
    quads: dict[Literal['fore', 'aft', 'port', 'star'], QuadSpec] = Field(default_factory=dict)


class DesignStats(BaseModel):
    battle_value: float
    cost: dict[str, float]
    mass: float
    accel: float
    rotation: float
    power: float
    battery: float
    weapon_power: float
    radar: int
    jamming: int
    repair: int
    marines: int
    max_hp: float
    comps: int
    shield: float
    armor: float
    quads: dict[str, dict[str, int]]


class DesignCheck(BaseModel):
    ok: bool
    errors: list[str]
    warnings: list[str]
    stats: DesignStats | None


class DesignOut(BaseModel):
    id: str
    name: str
    kind: Literal['ship', 'drone']
    hull: str
    hull_name: str
    hull_abr: str
    stock: bool
    role: str | None = None
    description: str | None = None
    quads: dict[str, QuadSpec]
    battle_value: float | None
    ok: bool
    errors: list[str]
    warnings: list[str]
    stats: DesignStats | None = None


class DesignImportIn(Body):
    format: Literal['cosmica-designs']
    version: Literal[1]
    designs: list[dict] = Field(max_length=100)


class DesignExportOut(BaseModel):
    format: Literal['cosmica-designs']
    version: int
    designs: list[dict]


class DesignImportOut(BaseModel):
    imported: list[DesignOut]


class CatalogOut(BaseModel):
    ship_hulls: list[dict]
    drone_hulls: list[dict]
    components: list[dict]
    weapons: list[dict]
    component_limits: dict[str, list[str]]
    weapon_limits: dict[str, list[str]]
    battle_value_weights: dict[str, float] | None = None


class GalaxyDesignOut(DesignOut):
    researched: bool


class GalaxyDesignerOut(BaseModel):
    catalog: CatalogOut
    designs: list[GalaxyDesignOut]
    designs_left: int


class ObserverEmpireOut(BaseModel):
    id: str
    name: str
    ai: bool
    alive: bool


class ObserverActivityOut(BaseModel):
    round: int
    time: str
    kind: Literal['stage', 'decision', 'error']
    message: str


class ObserverIntelOut(BaseModel):
    system_id: str
    category: str
    round: int
    source: str
    details: dict


class ObserverSnapshotOut(BaseModel):
    empire: ObserverEmpireOut
    map: GalaxyMapOut
    research: ResearchOut
    units: list[GalaxyUnitOut]
    production: ProductionOut
    designs: list[GalaxyDesignOut]
    diplomacy: DiplomacyOut
    market: MarketOut
    reports: list[GalaxyMessageOut]
    battles: list[GalaxyBattleOut]
    activity: list[ObserverActivityOut]
    intelligence: list[ObserverIntelOut]


# ---- Arena: fleets and rounds ------------------------------------------------------------------------------------------
class FleetEntryIn(Body):
    design_id: str = Field(max_length=40, description='A library design id or stock:XXX.')
    count: int = Field(ge=1, le=200)


class FleetIn(Body):
    entries: list[FleetEntryIn] = Field(max_length=40)
    flagship: str | None = Field(default=None, max_length=40, description='A design id in the entries; one of its ships gets the flagship captain.')


class FleetEntryOut(BaseModel):
    design_id: str
    name: str
    hull_abr: str
    count: int
    battle_value: float
    stale: bool = Field(description='The library design has changed since the fleet was saved. Save the fleet again to use the new one.')


class FleetOut(BaseModel):
    entries: list[FleetEntryOut]
    flagship: str | None
    ready: bool
    total_value: float
    ships: int


class ArenaPlayerOut(BaseModel):
    nickname: str
    ready: bool
    is_you: bool


class PlaceOut(BaseModel):
    nickname: str
    is_you: bool
    place: int
    points: int
    value_left: float
    ships_left: int
    value_start: float
    ships_start: int
    out_at: int | None = Field(description='Tick the fleet ran out of ships, if it did.')


class RoundShipOut(BaseModel):
    name: str
    status: Literal['survived', 'destroyed', 'captured', 'did_not_fight']
    hull_percent: int | None
    captured_by: str | None


class RoundFleetEntryOut(BaseModel):
    ref: str
    count: int
    ships: list[RoundShipOut] = Field(default_factory=list)


class RoundDesignOut(BaseModel):
    name: str
    kind: Literal['ship', 'drone']
    hull: str
    quads: dict[str, QuadSpec]
    bv: float
    comps: int
    max_hp: float


class RoundFleetOut(BaseModel):
    nickname: str
    flagship: str | None
    entries: list[RoundFleetEntryOut]
    designs: dict[str, RoundDesignOut]


class RoundOut(BaseModel):
    round: int
    seed: int
    ticks: int
    ended_by: str
    battle: bool = Field(description='False when no fight was needed (fewer than two fleets).')
    places: list[PlaceOut]
    fleets: list[RoundFleetOut]
    rules_version: str


class StandingOut(BaseModel):
    rank: int
    nickname: str
    is_you: bool
    points: int
    firsts: int
    value_left: float
    rounds: int


class ArenaOut(BaseModel):
    settings: dict
    budget: float
    rounds_total: int
    round: int
    state: Literal['open', 'starting', 'running', 'finished']
    round_ends_at: datetime | None
    players: list[ArenaPlayerOut]
    my_fleet: FleetOut | None
    last_fleet: list[FleetEntryIn] | None = Field(description='The fleet you fielded in the last round, to copy.')
    rounds: list[RoundOut]
    standings: list[StandingOut]
    podium: list[StandingOut] | None = Field(description='First to third, when the game is finished.')
