"""The FastAPI app: routes, cookies, headers, WebSocket, the round check. Logic lives in accounts.py and games.py."""
import asyncio
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, FastAPI, Query, Request, Response, WebSocket, WebSocketDisconnect
from fastapi.exceptions import RequestValidationError
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import func, select
from starlette.concurrency import run_in_threadpool

from . import db as dbmod
from . import schemas as S
from .accounts import AccountService
from .config import Settings
from .errors import ApiError, forbidden
from .events import EventHub
from .games import GameService
from .models import Account, Game
from .security import RateLimiter

log = logging.getLogger('cosmica.app')

COOKIE = 'cosmica_session'
CSRF_HEADER = 'x-cosmica-client'
CSRF_VALUE = 'web'
API = '/api/v1'
ERRORS = {400: {'model': S.ErrorBody}, 401: {'model': S.ErrorBody}, 403: {'model': S.ErrorBody},
          404: {'model': S.ErrorBody}, 409: {'model': S.ErrorBody}, 429: {'model': S.ErrorBody}}


def client_ip(request, settings):
    if settings.trust_proxy:
        forwarded = request.headers.get('x-forwarded-for')
        if forwarded:
            return forwarded.split(',')[-1].strip()      # the address the proxy saw, not what the client claims
    return request.client.host if request.client else 'unknown'


def create_app(settings=None, factory=None):
    """Build the app. `factory` replaces the galaxy generator (tests)."""
    settings = settings or Settings.from_env()
    Path(settings.data_dir).mkdir(parents=True, exist_ok=True)
    url = 'sqlite:///%s' % settings.db_path
    dbmod.upgrade(url)
    engine = dbmod.make_engine(url)
    sessions = dbmod.make_session_factory(engine)
    hub = EventHub()
    limiter = RateLimiter()
    games = GameService(settings, sessions, engine, hub, factory=factory)
    accounts = AccountService(settings, sessions, limiter, games)

    @asynccontextmanager
    async def lifespan(app):
        games.startup()
        accounts.ensure_setup_code()
        hub.bind(asyncio.get_running_loop())
        task = asyncio.create_task(round_loop())
        try:
            yield
        finally:
            task.cancel()
            engine.dispose()

    async def round_loop():
        while True:
            await asyncio.sleep(settings.round_check_seconds)
            try:
                await asyncio.to_thread(games.check_rounds)
            except Exception:
                log.exception('round check failed')

    app = FastAPI(title='Cosmica', version='0.1.0', lifespan=lifespan, docs_url=None, redoc_url=None)
    app.state.settings = settings
    app.state.games = games
    app.state.accounts = accounts
    app.state.hub = hub
    app.state.limiter = limiter
    app.state.engine = engine

    # ---- errors, CSRF header, security headers --------------------------------------------------------------
    @app.exception_handler(ApiError)
    async def api_error(_request, exc):
        return JSONResponse({'error': {'code': exc.code, 'message': exc.message}}, status_code=exc.status)

    @app.exception_handler(RequestValidationError)
    async def validation_error(_request, exc):
        first = exc.errors()[0] if exc.errors() else {}
        where = '.'.join(str(p) for p in first.get('loc', ())[1:])
        return JSONResponse({'error': {'code': 'invalid_request', 'message': '%s: %s' % (where, first.get('msg', 'invalid'))}},
                            status_code=422)

    @app.middleware('http')
    async def guard(request, call_next):
        # State-changing API calls need a header a browser form or another site cannot add without our consent
        # (cross-origin requests with it are blocked, because the server sends no CORS headers).
        if (request.url.path.startswith(API) and request.method not in ('GET', 'HEAD', 'OPTIONS')
                and request.headers.get(CSRF_HEADER) != CSRF_VALUE):
            return JSONResponse({'error': {'code': 'csrf', 'message': 'Missing the X-Cosmica-Client header.'}}, status_code=403)
        response = await call_next(request)
        response.headers.setdefault('X-Content-Type-Options', 'nosniff')
        response.headers.setdefault('Referrer-Policy', 'same-origin')
        response.headers.setdefault('X-Frame-Options', 'DENY')
        if request.url.path.startswith(API):
            response.headers.setdefault('Cache-Control', 'no-store')
        return response

    # ---- dependencies ---------------------------------------------------------------------------------------
    def optional_account(request: Request):
        return accounts.account_for_token(request.cookies.get(COOKIE))

    def current_account(account=Depends(optional_account)):
        if account is None:
            raise ApiError(401, 'not_signed_in', 'Sign in first.')
        return account

    def admin_account(account=Depends(current_account)):
        if not account.is_admin:
            raise forbidden('admin_only', 'Admins only.')
        return account

    def set_cookie(response, token):
        response.set_cookie(COOKIE, token, max_age=settings.session_days * 86400, httponly=True,
                            secure=settings.secure_cookies, samesite='lax', path='/')

    def account_out(a, admin=False):
        data = dict(id=a.id, email=a.email, nickname=a.nickname, is_admin=a.is_admin, created_at=a.created_at)
        if admin:
            data['disabled'] = a.disabled
        return data

    @app.get('/healthz', response_model=S.Health, include_in_schema=False)
    def healthz():
        return {'status': 'ok'}

    # ---- auth -----------------------------------------------------------------------------------------------
    auth = APIRouter(prefix=API + '/auth', tags=['auth'], responses=ERRORS)

    @auth.get('/config', response_model=S.AuthConfig, summary='What the sign-in page needs to know')
    def auth_config(account=Depends(optional_account)):
        return {'registration': settings.registration, 'needs_setup': accounts.needs_setup(), 'signed_in': account is not None}

    @auth.post('/register', response_model=S.AuthOut, summary='Register with a game code (or the setup code)')
    def register(body: S.RegisterIn, request: Request, response: Response):
        account, token, game = accounts.register(body.email, body.nickname, body.password, body.code,
                                                 client_ip(request, settings), request.headers.get('user-agent', ''))
        set_cookie(response, token)
        return {'account': account_out(account), 'joined_game_id': game.id if game else None}

    @auth.post('/login', response_model=S.AuthOut)
    def login(body: S.LoginIn, request: Request, response: Response):
        account, token = accounts.login(body.email, body.password, client_ip(request, settings),
                                        request.headers.get('user-agent', ''))
        set_cookie(response, token)
        return {'account': account_out(account), 'joined_game_id': None}

    @auth.post('/logout', status_code=204)
    def logout(request: Request, response: Response):
        accounts.logout(request.cookies.get(COOKIE))
        response.delete_cookie(COOKIE, path='/')
        response.status_code = 204

    @auth.get('/me', response_model=S.AccountOut)
    def me(account=Depends(current_account)):
        return account_out(account)

    @auth.post('/nickname', response_model=S.AccountOut, summary='Change your nickname')
    def change_nickname(body: S.NicknameIn, account=Depends(current_account)):
        return account_out(accounts.change_nickname(account.id, body.nickname))

    @auth.post('/password', response_model=S.AccountOut, summary='Change your password; other sessions end')
    def change_password(body: S.PasswordIn, request: Request, response: Response, account=Depends(current_account)):
        token = accounts.change_password(account.id, body.current_password, body.new_password,
                                         request.headers.get('user-agent', ''))
        set_cookie(response, token)
        return account_out(account)

    app.include_router(auth)

    # ---- shared demo galaxy -----------------------------------------------------------------------------------
    demo = APIRouter(prefix=API + '/demo', tags=['demo'], responses=ERRORS)

    @demo.get('/map', response_model=S.GalaxyMapOut, summary='Shared demo galaxy')
    def demo_map():
        return games.demo_map()

    @demo.get('/battles', response_model=list[S.GalaxyBattleOut])
    def demo_battles():
        return games.demo_battles()

    @demo.get('/battles/{battle_id}', response_model=S.GalaxyBattleOut)
    def demo_battle(battle_id: str):
        return games.demo_battles(battle_id)

    @demo.get('/battles/{battle_id}/recording', response_class=FileResponse)
    def demo_battle_recording(battle_id: str):
        return FileResponse(games.demo_battles(battle_id, 'recording'), media_type='application/octet-stream')

    @demo.get('/battles/{battle_id}/rules', response_class=FileResponse)
    def demo_battle_rules(battle_id: str):
        return FileResponse(games.demo_battles(battle_id, 'rules'), media_type='application/json')

    @demo.get('/production', response_model=S.ProductionOut)
    def demo_production():
        return games.demo_production()

    @demo.post('/production/orders', response_model=S.ProductionOut)
    def demo_production_order(body: S.ProductionOrderIn):
        return games.demo_production(body=body.model_dump())

    @demo.post('/production/preview', response_model=S.ProductionPreviewOut)
    def demo_production_preview(body: S.ProductionOrderIn):
        return games.demo_production_preview(body.model_dump())

    @demo.get('/designer', response_model=S.GalaxyDesignerOut)
    def demo_designer():
        return games.demo_designer()

    @demo.get('/design-lab/catalog', response_model=S.CatalogOut)
    def design_lab_catalog():
        from anw.func import globals as game_globals
        lab = games.arena.lab
        catalog = lab.catalog()
        catalog['battle_value_weights'] = {
            'cr': 1, 'al': game_globals.cityCRGen / game_globals.cityALGen,
            'ec': game_globals.cityCRGen / game_globals.cityECGen,
            'ia': game_globals.cityCRGen / game_globals.cityIAGen,
        }
        for key, data in [('ship_hulls', lab.galaxy.shiphulldata), ('components', lab.galaxy.componentdata), ('weapons', lab.galaxy.weapondata)]:
            for item in catalog[key]:
                tech = lab.empire.techTree.get(data[item['id']].techReq)
                item['tech_age'] = int(tech.techAge) if tech else 1
        return catalog

    @demo.post('/design-lab/check', response_model=S.DesignCheck)
    def design_lab_check(body: S.DesignIn):
        return games.arena.lab.check(body.model_dump())

    @demo.post('/designer/check', response_model=S.DesignCheck)
    def demo_check_design(body: S.DesignIn):
        return games.demo_designer('check', body.model_dump())

    @demo.post('/designer/designs', response_model=str)
    def demo_save_design(body: S.DesignIn):
        return games.demo_designer('save', body.model_dump())

    @demo.put('/designer/designs/{ref}', response_model=str)
    def demo_update_design(ref: str, body: S.DesignIn):
        return games.demo_designer('save', body.model_dump(), ref)

    @demo.delete('/production/orders/{order_id}', response_model=S.ProductionOut)
    def demo_cancel_production(order_id: str):
        return games.demo_production(cancel_id=order_id)

    @demo.get('/command', response_model=S.CommandOut)
    def demo_command():
        return games.demo_command()

    @demo.put('/command/assignment', response_model=S.CommandOut)
    def demo_assignment(body: S.CaptainAssignmentIn):
        return games.demo_command('assign', body.model_dump())

    @demo.put('/command/captains/{captain_id}/name', response_model=S.CommandOut)
    def demo_captain_name(captain_id: str, body: S.CaptainNameIn):
        return games.demo_command('name', {'captain_id': captain_id, 'name': body.name})

    @demo.put('/command/sort', response_model=S.CommandOut)
    def demo_sort_captains(body: S.CaptainSortIn):
        return games.demo_command('sort', body.model_dump())

    @demo.get('/diplomacy', response_model=S.DiplomacyOut)
    def demo_diplomacy():
        return games.demo_diplomacy()

    @demo.put('/diplomacy/{empire_id}/intent', response_model=S.DiplomacyOut)
    def demo_diplomacy_intent(empire_id: str, body: S.DiplomacyIntentIn):
        return games.demo_diplomacy(target_id=empire_id, intent=body.intent)

    @demo.put('/diplomacy/{empire_id}/credits', response_model=S.DiplomacyOut)
    def demo_credits(empire_id: str, body: S.CreditTransferIn):
        return games.demo_diplomacy(target_id=empire_id, amount=body.amount)

    @demo.get('/market', response_model=S.MarketOut)
    def demo_market():
        return games.demo_market()

    @demo.post('/market/orders', response_model=S.MarketOut)
    def demo_market_order(body: S.MarketOrderIn):
        return games.demo_market(order=body.model_dump())

    @demo.delete('/market/orders/{order_id}', response_model=S.MarketOut)
    def demo_cancel_market(order_id: str):
        return games.demo_market(cancel_id=order_id)

    @demo.put('/trade', response_model=S.GalaxyMapOut)
    def demo_trade(body: S.TradeRouteIn):
        return games.demo_trade(route=body.model_dump())

    @demo.post('/trade/preview', response_model=S.TradePathOut)
    def demo_trade_preview(body: S.TradePathIn):
        return games.trade_path_preview(None, None, body.from_system, body.to_system, demo=True)

    @demo.delete('/trade/{route_id}', response_model=S.GalaxyMapOut)
    def demo_cancel_trade(route_id: str):
        return games.demo_trade(cancel_id=route_id)

    @demo.put('/systems/{system_id}/industry/{industry_id}', response_model=S.GalaxyMapOut)
    def demo_industry(system_id: str, industry_id: str, body: S.IndustryAllocationIn):
        return games.demo_set_industry(system_id, industry_id, body.amount)

    @demo.put('/systems/{system_id}/industry/{industry_id}/change', response_model=S.GalaxyMapOut)
    def demo_change_industry(system_id: str, industry_id: str, body: S.IndustryChangeIn):
        return games.demo_industry_change(system_id, industry_id, body.amount, body.target_id)

    @demo.get('/units', response_model=list[S.GalaxyUnitOut])
    def demo_units():
        return games.demo_units()

    @demo.put('/units/movement', response_model=list[S.GalaxyUnitOut])
    def demo_move_units(body: S.UnitMovementIn):
        return games.demo_units(body.model_dump())

    @demo.post('/units/movement-preview', response_model=list[S.UnitMovementDestinationOut])
    def demo_movement_preview(body: S.UnitMovementPreviewIn):
        return games.demo_movement_preview(body.kind, body.unit_ids)

    @demo.post('/mail', response_model=list[S.GalaxyMessageOut])
    def demo_send_message(body: S.GalaxyMessageIn):
        return games.demo_send_message(body.model_dump())

    @demo.get('/mail', response_model=list[S.GalaxyMessageOut], summary='Shared demo reports')
    def demo_mail():
        return games.demo_mail()

    @demo.get('/research', response_model=S.ResearchOut)
    def demo_research():
        return games.demo_research()

    @demo.put('/research/{technology_id}', response_model=S.ResearchOut)
    def demo_set_research(technology_id: str, body: S.ResearchAllocationIn):
        return games.demo_research(technology_id, body.points)

    @demo.put('/research-target', response_model=S.ResearchOut)
    def demo_research_target(body: S.ResearchTargetIn):
        return games.research_target(None, None, [body.target_id] if body.target_id else [], demo=True)

    @demo.put('/research-targets', response_model=S.ResearchOut)
    def demo_research_targets(body: S.ResearchTargetsIn):
        return games.research_target(None, None, body.target_ids, demo=True)

    @demo.put('/systems/{system_id}/city-allocation', response_model=S.GalaxyMapOut, summary='Set demo city production')
    def demo_city_allocation(system_id: str, body: S.CityAllocationIn):
        return games.demo_city_allocation(system_id, [body.alloy, body.energy_crystals, body.intelligent_arrays])

    @demo.post('/end-round', response_model=S.GalaxyMapOut, summary='Advance the shared demo galaxy')
    def demo_end_round():
        return games.demo_end_round()

    @demo.post('/reset', response_model=S.GalaxyMapOut, summary='Reset the shared demo galaxy for all visitors')
    def demo_reset():
        return games.demo_reset()

    app.include_router(demo)

    # ---- games ----------------------------------------------------------------------------------------------
    gr = APIRouter(prefix=API + '/games', tags=['games'], responses=ERRORS)

    @gr.get('', response_model=list[S.GameOut], summary='Open games and the ones you are in')
    def list_games(account=Depends(current_account)):
        return games.list_games(account)

    @gr.get('/{game_id}', response_model=S.GameOut)
    def get_game(game_id: str, account=Depends(current_account)):
        return games.get_game(game_id, account)

    @gr.get('/{game_id}/map', response_model=S.GalaxyMapOut, summary='Galaxy map visible to your empire')
    def galaxy_map(game_id: str, account=Depends(current_account)):
        return games.galaxy_map(account, game_id)

    @gr.get('/{game_id}/battles', response_model=list[S.GalaxyBattleOut])
    def galaxy_battles(game_id: str, account=Depends(current_account)):
        return games.galaxy_battles(account, game_id)

    @gr.get('/{game_id}/battles/{battle_id}', response_model=S.GalaxyBattleOut)
    def galaxy_battle(game_id: str, battle_id: str, account=Depends(current_account)):
        return games.galaxy_battles(account, game_id, battle_id)

    @gr.get('/{game_id}/battles/{battle_id}/recording', response_class=FileResponse)
    def galaxy_battle_recording(game_id: str, battle_id: str, account=Depends(current_account)):
        return FileResponse(games.galaxy_battles(account, game_id, battle_id, 'recording'), media_type='application/octet-stream')

    @gr.get('/{game_id}/battles/{battle_id}/rules', response_class=FileResponse)
    def galaxy_battle_rules(game_id: str, battle_id: str, account=Depends(current_account)):
        return FileResponse(games.galaxy_battles(account, game_id, battle_id, 'rules'), media_type='application/json')

    @gr.get('/{game_id}/production', response_model=S.ProductionOut)
    def production(game_id: str, account=Depends(current_account)):
        return games.production(account, game_id)

    @gr.post('/{game_id}/production/orders', response_model=S.ProductionOut)
    def production_order(game_id: str, body: S.ProductionOrderIn, account=Depends(current_account)):
        return games.production(account, game_id, body=body.model_dump())

    @gr.post('/{game_id}/production/preview', response_model=S.ProductionPreviewOut)
    def production_preview(game_id: str, body: S.ProductionOrderIn, account=Depends(current_account)):
        return games.production_preview(account, game_id, body.model_dump())

    @gr.get('/{game_id}/designer', response_model=S.GalaxyDesignerOut)
    def galaxy_designer(game_id: str, account=Depends(current_account)):
        return games.designer(account, game_id)

    @gr.post('/{game_id}/designer/check', response_model=S.DesignCheck)
    def galaxy_check_design(game_id: str, body: S.DesignIn, account=Depends(current_account)):
        return games.designer(account, game_id, 'check', body.model_dump())

    @gr.post('/{game_id}/designer/designs', response_model=str)
    def galaxy_save_design(game_id: str, body: S.DesignIn, account=Depends(current_account)):
        return games.designer(account, game_id, 'save', body.model_dump())

    @gr.put('/{game_id}/designer/designs/{ref}', response_model=str)
    def galaxy_update_design(game_id: str, ref: str, body: S.DesignIn, account=Depends(current_account)):
        return games.designer(account, game_id, 'save', body.model_dump(), ref)

    @gr.post('/{game_id}/designer/import/{ref}', response_model=str)
    def galaxy_import_design(game_id: str, ref: str, account=Depends(current_account)):
        return games.designer(account, game_id, 'import', ref=ref)

    @gr.delete('/{game_id}/production/orders/{order_id}', response_model=S.ProductionOut)
    def cancel_production(game_id: str, order_id: str, account=Depends(current_account)):
        return games.production(account, game_id, cancel_id=order_id)

    @gr.get('/{game_id}/command', response_model=S.CommandOut)
    def command(game_id: str, account=Depends(current_account)):
        return games.command(account, game_id)

    @gr.put('/{game_id}/command/assignment', response_model=S.CommandOut)
    def assignment(game_id: str, body: S.CaptainAssignmentIn, account=Depends(current_account)):
        return games.command(account, game_id, 'assign', body.model_dump())

    @gr.put('/{game_id}/command/captains/{captain_id}/name', response_model=S.CommandOut)
    def captain_name(game_id: str, captain_id: str, body: S.CaptainNameIn, account=Depends(current_account)):
        return games.command(account, game_id, 'name', {'captain_id': captain_id, 'name': body.name})

    @gr.put('/{game_id}/command/sort', response_model=S.CommandOut)
    def sort_captains(game_id: str, body: S.CaptainSortIn, account=Depends(current_account)):
        return games.command(account, game_id, 'sort', body.model_dump())

    @gr.get('/{game_id}/diplomacy', response_model=S.DiplomacyOut)
    def diplomacy(game_id: str, account=Depends(current_account)):
        return games.diplomacy(account, game_id)

    @gr.put('/{game_id}/diplomacy/{empire_id}/intent', response_model=S.DiplomacyOut)
    def diplomacy_intent(game_id: str, empire_id: str, body: S.DiplomacyIntentIn, account=Depends(current_account)):
        return games.diplomacy(account, game_id, target_id=empire_id, intent=body.intent)

    @gr.put('/{game_id}/diplomacy/{empire_id}/credits', response_model=S.DiplomacyOut)
    def send_credits(game_id: str, empire_id: str, body: S.CreditTransferIn, account=Depends(current_account)):
        return games.diplomacy(account, game_id, target_id=empire_id, amount=body.amount)

    @gr.get('/{game_id}/market', response_model=S.MarketOut)
    def market(game_id: str, account=Depends(current_account)):
        return games.market(account, game_id)

    @gr.post('/{game_id}/market/orders', response_model=S.MarketOut)
    def market_order(game_id: str, body: S.MarketOrderIn, account=Depends(current_account)):
        return games.market(account, game_id, order=body.model_dump())

    @gr.delete('/{game_id}/market/orders/{order_id}', response_model=S.MarketOut)
    def cancel_market(game_id: str, order_id: str, account=Depends(current_account)):
        return games.market(account, game_id, cancel_id=order_id)

    @gr.put('/{game_id}/trade', response_model=S.GalaxyMapOut)
    def set_trade(game_id: str, body: S.TradeRouteIn, account=Depends(current_account)):
        return games.trade(account, game_id, route=body.model_dump())

    @gr.post('/{game_id}/trade/preview', response_model=S.TradePathOut)
    def trade_preview(game_id: str, body: S.TradePathIn, account=Depends(current_account)):
        return games.trade_path_preview(account, game_id, body.from_system, body.to_system)

    @gr.delete('/{game_id}/trade/{route_id}', response_model=S.GalaxyMapOut)
    def cancel_trade(game_id: str, route_id: str, account=Depends(current_account)):
        return games.trade(account, game_id, cancel_id=route_id)

    @gr.put('/{game_id}/systems/{system_id}/industry/{industry_id}', response_model=S.GalaxyMapOut)
    def set_industry(game_id: str, system_id: str, industry_id: str, body: S.IndustryAllocationIn, account=Depends(current_account)):
        return games.set_industry(account, game_id, system_id, industry_id, body.amount)

    @gr.put('/{game_id}/systems/{system_id}/industry/{industry_id}/change', response_model=S.GalaxyMapOut)
    def change_industry(game_id: str, system_id: str, industry_id: str, body: S.IndustryChangeIn, account=Depends(current_account)):
        return games.industry_change(account, game_id, system_id, industry_id, body.amount, body.target_id)

    @gr.get('/{game_id}/units', response_model=list[S.GalaxyUnitOut])
    def galaxy_units(game_id: str, account=Depends(current_account)):
        return games.units(account, game_id)

    @gr.put('/{game_id}/units/movement', response_model=list[S.GalaxyUnitOut])
    def move_units(game_id: str, body: S.UnitMovementIn, account=Depends(current_account)):
        return games.units(account, game_id, body.model_dump())

    @gr.post('/{game_id}/units/movement-preview', response_model=list[S.UnitMovementDestinationOut])
    def movement_preview(game_id: str, body: S.UnitMovementPreviewIn, account=Depends(current_account)):
        return games.movement_preview(account, game_id, body.kind, body.unit_ids)

    @gr.post('/{game_id}/mail', response_model=list[S.GalaxyMessageOut])
    def send_message(game_id: str, body: S.GalaxyMessageIn, account=Depends(current_account)):
        return games.send_message(account, game_id, body.model_dump())

    @gr.get('/{game_id}/mail', response_model=list[S.GalaxyMessageOut], summary='Your in-game reports')
    def galaxy_mail(game_id: str, account=Depends(current_account)):
        return games.mail(account, game_id)

    @gr.get('/{game_id}/research', response_model=S.ResearchOut)
    def research(game_id: str, account=Depends(current_account)):
        return games.research(account, game_id)

    @gr.put('/{game_id}/research/{technology_id}', response_model=S.ResearchOut)
    def set_research(game_id: str, technology_id: str, body: S.ResearchAllocationIn, account=Depends(current_account)):
        return games.research(account, game_id, technology_id, body.points)

    @gr.put('/{game_id}/research-target', response_model=S.ResearchOut)
    def set_research_target(game_id: str, body: S.ResearchTargetIn, account=Depends(current_account)):
        return games.research_target(account, game_id, [body.target_id] if body.target_id else [])

    @gr.put('/{game_id}/research-targets', response_model=S.ResearchOut)
    def set_research_targets(game_id: str, body: S.ResearchTargetsIn, account=Depends(current_account)):
        return games.research_target(account, game_id, body.target_ids)

    @gr.put('/{game_id}/systems/{system_id}/city-allocation', response_model=S.GalaxyMapOut, summary='Set city production')
    def city_allocation(game_id: str, system_id: str, body: S.CityAllocationIn, account=Depends(current_account)):
        return games.set_city_allocation(account, game_id, system_id, [body.alloy, body.energy_crystals, body.intelligent_arrays])

    @gr.post('/{game_id}/join', response_model=S.GameOut)
    def join(game_id: str, account=Depends(current_account)):
        return games.join(account, game_id)

    @gr.post('/{game_id}/leave', response_model=S.GameOut)
    def leave(game_id: str, account=Depends(current_account)):
        return games.leave(account, game_id)

    @gr.post('/{game_id}/ready', response_model=S.GameOut, summary='End your turn (or take it back)')
    def ready(game_id: str, body: S.ReadyIn | None = None, account=Depends(current_account)):
        return games.set_ready(account, game_id, True if body is None else body.ready)

    @gr.get('/{game_id}/arena', response_model=S.ArenaOut, tags=['arena'], summary='The Arena state for you: your fleet, who is ready, results')
    def arena_state(game_id: str, account=Depends(current_account)):
        return games.arena.arena_state(account, game_id)

    @gr.put('/{game_id}/arena/fleet', response_model=S.FleetOut, tags=['arena'], summary='Save your fleet for this round')
    def save_fleet(game_id: str, body: S.FleetIn, account=Depends(current_account)):
        return games.arena.save_fleet(account, game_id, body.model_dump())

    @gr.get('/{game_id}/arena/rounds/{round_number}', response_model=S.RoundOut, tags=['arena'],
            summary='A fought round: places, points, and the fleets with their designs')
    def arena_round(game_id: str, round_number: int, account=Depends(current_account)):
        return games.arena.round_state(account, game_id, round_number)

    @gr.get('/{game_id}/arena/rounds/{round_number}/recording', tags=['arena'], response_class=FileResponse,
            summary='The gzipped recording of a fought round, for the viewer')
    def arena_recording(game_id: str, round_number: int, account=Depends(current_account)):
        return FileResponse(games.arena.round_file(account, game_id, round_number, 'recording.json.gz'),
                            media_type='application/octet-stream')

    app.include_router(gr)

    # ---- Arena: designs -------------------------------------------------------------------------------------------
    dr = APIRouter(prefix=API, tags=['arena'], responses=ERRORS)

    @dr.get('/arena/catalog', response_model=S.CatalogOut, summary='Hulls, components and weapons for the designer')
    def catalog(_account=Depends(current_account)):
        return games.arena.catalog()

    @dr.get('/rules/{version}', include_in_schema=False)
    def rules_file(version: str, _account=Depends(current_account)):
        return FileResponse(games.arena.rules_file(version), media_type='application/json')

    @dr.get('/designs', response_model=list[S.DesignOut], summary='The stock designs and your library')
    def list_designs(account=Depends(current_account)):
        return games.arena.list_designs(account)

    @dr.post('/designs', response_model=S.DesignOut, status_code=201, summary='Save a new design in your library')
    def create_design(body: S.DesignIn, account=Depends(current_account)):
        return games.arena.create_design(account, body.model_dump())

    @dr.post('/designs/check', response_model=S.DesignCheck, summary='Check a design and price it, without saving')
    def check_design(body: S.DesignIn, account=Depends(current_account)):
        return games.arena.check_spec(account, body.model_dump())

    @dr.get('/designs/export', response_model=S.DesignExportOut, summary='Your designs as a file to keep or share')
    def export_designs(ids: list[str] | None = Query(default=None), account=Depends(current_account)):
        return games.arena.export_designs(account, ids)

    @dr.post('/designs/import', response_model=S.DesignImportOut, status_code=201,
             summary='Add the designs in an exported file (all or none)')
    def import_designs(body: S.DesignImportIn, account=Depends(current_account)):
        return {'imported': games.arena.import_designs(account, body.model_dump())}

    @dr.get('/designs/{design_id}', response_model=S.DesignOut)
    def get_design(design_id: str, account=Depends(current_account)):
        return games.arena.get_design(account, design_id)

    @dr.put('/designs/{design_id}', response_model=S.DesignOut)
    def update_design(design_id: str, body: S.DesignIn, account=Depends(current_account)):
        return games.arena.update_design(account, design_id, body.model_dump())

    @dr.post('/designs/{design_id}/duplicate', response_model=S.DesignOut, status_code=201)
    def duplicate_design(design_id: str, account=Depends(current_account)):
        return games.arena.duplicate_design(account, design_id)

    @dr.delete('/designs/{design_id}', status_code=204)
    def delete_design(design_id: str, response: Response, account=Depends(current_account)):
        games.arena.delete_design(account, design_id)
        response.status_code = 204

    app.include_router(dr)

    # ---- admin ----------------------------------------------------------------------------------------------
    ad = APIRouter(prefix=API + '/admin', tags=['admin'], responses=ERRORS, dependencies=[Depends(admin_account)])

    @ad.get('/status', response_model=S.AdminStatus)
    def status():
        with sessions() as s:
            counts = dict(s.execute(select(Game.state, func.count()).group_by(Game.state)).all())
            n = s.scalar(select(func.count()).select_from(Account))
        return {'registration': settings.registration, 'accounts': n,
                'games': {k: counts.get(k, 0) for k in ('open', 'starting', 'running', 'finished')},
                'dev_mode': settings.dev, 'engine': ' '.join(settings.engine_command)}

    @ad.get('/maps', response_model=list[S.MapOut])
    def maps():
        return games.maps()

    @ad.get('/games', response_model=list[S.GameOut])
    def admin_games(account=Depends(admin_account)):
        return games.list_games(account, all_games=True)

    @ad.get('/games/{game_id}/observer/empires', response_model=list[S.ObserverEmpireOut], summary='Empires available for read-only observation')
    def observer_empires(game_id: str):
        return games.observer_empires(game_id)

    @ad.get('/games/{game_id}/observer/empires/{empire_id}', response_model=S.ObserverSnapshotOut, summary='Read an empire-scoped observer snapshot')
    def observer_snapshot(game_id: str, empire_id: str):
        return games.observer_snapshot(game_id, empire_id)

    @ad.get('/games/{game_id}/observer/empires/{empire_id}/battles/{battle_id}', response_model=S.GalaxyBattleOut)
    def observer_battle(game_id: str, empire_id: str, battle_id: str):
        return games.observer_battle(game_id, empire_id, battle_id)

    @ad.get('/games/{game_id}/observer/empires/{empire_id}/battles/{battle_id}/recording', response_class=FileResponse)
    def observer_battle_recording(game_id: str, empire_id: str, battle_id: str):
        return FileResponse(games.observer_battle(game_id, empire_id, battle_id, 'recording'), media_type='application/octet-stream')

    @ad.get('/games/{game_id}/observer/empires/{empire_id}/battles/{battle_id}/rules', response_class=FileResponse)
    def observer_battle_rules(game_id: str, empire_id: str, battle_id: str):
        return FileResponse(games.observer_battle(game_id, empire_id, battle_id, 'rules'), media_type='application/json')

    @ad.post('/games', response_model=S.GameOut, status_code=201)
    def create_game(body: S.GameCreateIn, account=Depends(admin_account)):
        return games.create_game(account, body.name, body.kind, body.map, body.max_players, body.round_length_minutes,
                                 body.settings)

    @ad.post('/games/{game_id}/start', response_model=S.GameOut, status_code=202,
             summary='Start a game; the galaxy is generated in the background')
    def start(game_id: str, account=Depends(admin_account)):
        games.start_game(game_id)
        return games.get_game(game_id, account)

    @ad.post('/games/{game_id}/end', response_model=S.GameOut)
    def end(game_id: str, account=Depends(admin_account)):
        games.end_game(game_id)
        return games.get_game(game_id, account)

    @ad.post('/games/{game_id}/force-round', response_model=S.GameOut, summary='End the round now')
    def force_round(game_id: str, account=Depends(admin_account)):
        games.force_end_round(game_id)
        return games.get_game(game_id, account)

    @ad.post('/games/{game_id}/new-code', response_model=S.CodeOut, summary='Replace the game code (when one leaks)')
    def new_code(game_id: str):
        return {'code': games.new_code(game_id)}

    @ad.delete('/games/{game_id}', status_code=204)
    def delete_game(game_id: str, response: Response):
        games.delete_game(game_id)
        response.status_code = 204

    @ad.get('/accounts', response_model=list[S.AdminAccountOut])
    def list_accounts():
        return [account_out(a, admin=True) for a in accounts.list_accounts()]

    @ad.post('/accounts', response_model=S.AdminAccountOut, status_code=201)
    def create_account(body: S.AdminAccountIn):
        return account_out(accounts.create_account(body.email, body.nickname, body.password, body.is_admin), admin=True)

    @ad.patch('/accounts/{account_id}', response_model=S.AdminAccountOut,
              summary='Disable or enable, promote or demote, reset the password')
    def update_account(account_id: str, body: S.AdminAccountUpdate, me=Depends(admin_account)):
        return account_out(accounts.admin_update(account_id, me.id, disabled=body.disabled, is_admin=body.is_admin,
                                                 new_password=body.new_password), admin=True)

    app.include_router(ad)

    # ---- WebSocket ------------------------------------------------------------------------------------------
    @app.websocket('/ws')
    async def ws(websocket: WebSocket):
        origin = websocket.headers.get('origin')
        if origin is not None and urlsplit(origin).netloc != websocket.headers.get('host'):
            await websocket.close(code=4403)             # another site's page: refuse (cross-site WebSocket hijacking)
            return
        account = await run_in_threadpool(accounts.account_for_token, websocket.cookies.get(COOKIE))
        if account is None:
            await websocket.close(code=4401)
            return
        await websocket.accept()
        sub = hub.subscribe(account.id, account.is_admin)
        try:
            await websocket.send_json({'type': 'hello', 'nickname': account.nickname})
            getter = asyncio.ensure_future(sub.queue.get())
            receiver = asyncio.ensure_future(websocket.receive())
            while True:
                done, _ = await asyncio.wait({getter, receiver}, return_when=asyncio.FIRST_COMPLETED)
                if receiver in done:
                    if receiver.result().get('type') == 'websocket.disconnect':
                        break
                    receiver = asyncio.ensure_future(websocket.receive())      # clients send nothing we need; ignore it
                if getter in done:
                    await websocket.send_json(getter.result())
                    getter = asyncio.ensure_future(sub.queue.get())
        except (WebSocketDisconnect, RuntimeError):
            pass
        finally:
            hub.unsubscribe(sub)
            for task in (getter, receiver):
                task.cancel()

    # ---- the built web app (production) ---------------------------------------------------------------------
    web = Path(settings.web_dir)
    if (web / 'index.html').exists():
        if (web / 'assets').exists():
            app.mount('/assets', StaticFiles(directory=web / 'assets'), name='assets')

        @app.get('/{path:path}', include_in_schema=False)
        def spa(path: str):
            if path.startswith(('api/', 'ws')):
                raise ApiError(404, 'not_found', 'Not found.')
            target = (web / path).resolve()
            if path and target.is_file() and web.resolve() in target.parents:
                return FileResponse(target)
            return FileResponse(web / 'index.html')

    return app
