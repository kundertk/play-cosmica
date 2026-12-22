"""GameService: games, membership, galaxy start, rounds. No web code in here (app.py calls it).

One lock (`self.lock`) covers every change to a game. Anything slow (generating a galaxy, ending a round, fighting
battles) runs in a worker thread: the HTTP handlers are plain functions that FastAPI runs in its thread pool, the
round check runs in `asyncio.to_thread`, and a galaxy is generated in its own thread.
"""
import ast
import json
import logging
import os
import pickle
import shutil
import threading
import tempfile
from datetime import timedelta
from pathlib import Path

from sqlalchemy import select
from sqlalchemy.orm import selectinload

from . import galaxies, galaxy_designs, security
from .arena import ArenaService, normalize_settings
from .db import backup_sqlite
from .errors import ApiError, bad_request, conflict, forbidden, not_found
from .models import Account, Game, GameCode, Membership, new_id, utcnow

log = logging.getLogger('cosmica.games')

KINDS = ('galaxy', 'arena')
BACKUPS_KEPT = 20


class GameService:
    def __init__(self, settings, session_factory, engine, hub, factory=None):
        self.settings = settings
        self.db = session_factory
        self.sql_engine = engine
        self.hub = hub
        self.lock = threading.RLock()
        self._gen_lock = threading.Lock()           # one galaxy is generated at a time
        self._galaxies = {}                         # game id -> Galaxy in memory
        self.game_data_dir = Path(settings.game_data_dir)
        # factory(map_file, galaxy_name, humans) -> Galaxy. Tests replace it with a fast stand-in.
        self.factory = factory or (lambda m, n, h: galaxies.generate_galaxy(m, n, h, self.game_data_dir))
        self._maps = galaxies.list_maps(self.game_data_dir)
        self.arena = ArenaService(self)

    # ---- start up -----------------------------------------------------------------------------------------------
    def startup(self):
        """Work directory, engine settings; a game left 'starting' by a crash goes back to 'open'."""
        data = Path(self.settings.data_dir)
        galaxies.prepare_runtime(data, self.game_data_dir)
        command = list(self.settings.engine_command)
        if shutil.which(command[0]) is None:
            raise RuntimeError("battle engine: '%s' not found (install Node, or set COSMICA_ENGINE)" % command[0])
        if len(command) > 1 and command[1].endswith('.mjs') and not os.path.isfile(command[1]):
            raise RuntimeError('battle engine: %s is missing; build it with: scripts/node run npm run build -w engine-cli' % command[1])
        galaxies.game_globals.battleEngineCommand = command
        galaxies.game_globals.battleRulesDir = str(data.resolve() / 'rules')
        self.arena.startup()
        with self.db() as s:
            for game in s.scalars(select(Game).where(Game.state == 'starting')):
                game.state = 'open'
                game.last_error = 'The server stopped while the game was starting.'
                for m in game.memberships:
                    m.empire_id = None
            s.commit()

    def maps(self):
        return list(self._maps)

    # ---- paths --------------------------------------------------------------------------------------------------
    def _game_dir(self, game_id):
        return Path(self.settings.data_dir) / 'games' / game_id

    def _galaxy_path(self, game_id):
        return self._game_dir(game_id) / 'galaxy.pickle'

    def _galaxy(self, game):
        galaxy = self._galaxies.get(game.id)
        if galaxy is None:
            galaxy = galaxies.load_galaxy(self._galaxy_path(game.id))
            self._galaxies[game.id] = galaxy
        return galaxy

    # ---- codes --------------------------------------------------------------------------------------------------
    @staticmethod
    def active_code(game):
        live = [c for c in game.codes if c.revoked_at is None]
        return live[-1].code if live else None

    def game_for_code(self, s, code):
        """The open game with room that this game code belongs to, or None."""
        row = s.scalar(select(GameCode).where(GameCode.code == code, GameCode.revoked_at.is_(None)))
        if row is None:
            return None
        game = s.get(Game, row.game_id)
        if game is None or game.state != 'open' or len(game.memberships) >= game.max_players:
            return None
        return game

    def _make_code(self, s, game):
        for c in game.codes:
            if c.revoked_at is None:
                c.revoked_at = utcnow()
        for _ in range(20):
            code = security.new_game_code()
            if s.scalar(select(GameCode.id).where(GameCode.code == code)) is None:
                game.codes.append(GameCode(code=code))
                return code
        raise RuntimeError('could not make a free game code')

    def new_code(self, game_id):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            if game.state != 'open':
                raise conflict('game_started', 'A game that has started has no code.')
            code = self._make_code(s, game)
            s.commit()
            return code

    # ---- reading ------------------------------------------------------------------------------------------------
    def _get(self, s, game_id):
        game = s.get(Game, game_id, options=[selectinload(Game.memberships).selectinload(Membership.account),
                                             selectinload(Game.codes)])
        if game is None:
            raise not_found('No such game.')
        return game

    def _visible(self, game, account):
        return account.is_admin or game.state == 'open' or any(m.account_id == account.id for m in game.memberships)

    def get_game(self, game_id, account):
        with self.db() as s:
            game = self._get(s, game_id)
            if not self._visible(game, account):
                raise not_found('No such game.')
            return self.view(game, account)

    def galaxy_map(self, account, game_id):
        """Return a map using the existing per-empire visibility rules."""
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running':
                raise conflict('not_running', 'The galaxy game is not running.')
            if member.empire_id is None:
                raise not_found('You are not in this game.')
            galaxy = self._galaxy(game)
            return self._map_view(galaxy, member.empire_id)

    @staticmethod
    def _map_view(galaxy, empire_id):
        systems = []
        empire = galaxy.empires[empire_id]
        pending = {}
        changes = {}
        stationary = {}
        orbit_ships = {}
        enemy_ships = {}
        movements = {}
        for kind, collection in (('ship', galaxy.ships), ('regiment', galaxy.regiments)):
            for unit in collection.values():
                if unit.empireID != empire_id:
                    if (kind == 'ship' and unit.fromSystem == unit.toSystem
                            and unit.fromSystem in galaxy.systems
                            and galaxy.systems[unit.fromSystem].myEmpireID == empire_id):
                        key = (unit.fromSystem, unit.empireID, unit.myShipHull.abr, unit.myShipHull.size)
                        enemy_ships[key] = enemy_ships.get(key, 0) + 1
                    continue
                if unit.fromSystem == unit.toSystem:
                    key = (unit.fromSystem, kind)
                    stationary[key] = stationary.get(key, 0) + 1
                    if kind == 'ship':
                        ships = orbit_ships.setdefault(unit.fromSystem, [])
                        if len(ships) < 8:
                            ships.append({'hull': unit.myShipHull.abr, 'size': unit.myShipHull.size})
                else:
                    key = (unit.fromSystem, unit.toSystem, kind)
                    movements[key] = movements.get(key, 0) + 1
        for order in empire.industryOrders.values():
            if order.round == galaxy.currentRound and order.type == 'Add Industry':
                amount, industry_id = order.value.split('-')
                pending.setdefault(order.system, {})[industry_id] = int(amount)
            elif order.round == galaxy.currentRound and hasattr(order, 'web_industry_change'):
                change = order.web_industry_change
                changes.setdefault(order.system, []).append({key: change[key] for key in ('source_id', 'target_id', 'amount')})
        for data in galaxy.getAllSystemInfo(empire_id).values():
            def resources(prefix):
                return {'alloy': data[prefix + 'AL'], 'energy_crystals': data[prefix + 'EC'],
                        'intelligent_arrays': data[prefix + 'IA']}

            systems.append({
                'id': data['id'], 'name': data['name'], 'x': data['x'], 'y': data['y'],
                'owner_id': data['myEmpireID'], 'cities': data['cities'],
                'connections': data['connectedSystems'],
                'resources': resources('') if 'AL' in data else None,
                'production': resources('prod') if 'prodAL' in data else None,
                'industry': dict(data['myIndustry']) if 'myIndustry' in data else None,
                'city_allocation': list(data['cityIndustry']) if 'cityIndustry' in data else None,
                'city_allocation_baseline': (list(galaxy.systems[data['id']].web_city_allocation_baseline) if getattr(galaxy.systems[data['id']], 'web_city_allocation_baseline_round', None) == galaxy.currentRound else list(data['cityIndustry'])) if 'cityIndustry' in data else None,
                'city_allocation_draft': (list(galaxy.systems[data['id']].web_city_allocation_draft) if getattr(galaxy.systems[data['id']], 'web_city_allocation_baseline_round', None) == galaxy.currentRound and hasattr(galaxy.systems[data['id']], 'web_city_allocation_draft') else None) if 'cityIndustry' in data else None,
                'industry_cities_used': (galaxy.systems[data['id']].citiesUsed + GameService._pending_city_release(galaxy, empire, data['id'])) if data['myEmpireID'] == empire_id else None,
                'shipyard_capacity': data.get('availSYC'),
                'pending_industry': pending.get(data['id'], {}) if data['myEmpireID'] == empire_id else None,
                'pending_industry_changes': changes.get(data['id'], []) if data['myEmpireID'] == empire_id else None,
                'stationary_ships': stationary.get((data['id'], 'ship'), 0),
                'stationary_regiments': stationary.get((data['id'], 'regiment'), 0),
                'orbit_ships': orbit_ships.get(data['id'], []),
                'enemy_ships': [{'empire_id': owner, 'hull': hull, 'size': size, 'count': count}
                                for (system_id, owner, hull, size), count in enemy_ships.items()
                                if system_id == data['id']],
            })
        options = [{'id': industry.id, 'name': industry.name,
                    'researched': bool(empire.techTree[industry.techReq].complete),
                    'cost_credits': industry.costCR, 'cost_alloy': industry.costAL,
                    'cost_energy_crystals': industry.costEC, 'cost_intelligent_arrays': industry.costIA,
                    'cities': industry.cities} for industry in galaxy.industrydata.values()]
        routes = [{'id': route['id'], 'from_system': route['fromSystem'], 'to_system': route['toSystem'],
                   'kind': route['type'], 'one_time': bool(route['oneTime']), 'alloy': route['AL'],
                   'energy_crystals': route['EC'], 'intelligent_arrays': route['IA'],
                   'can_cancel': galaxy.systems[route['fromSystem']].myEmpireID == empire_id}
                  for route in galaxy.getMyTradeRouteInfo(empire_id).values()]
        from cosmica_server import multi_trade
        routes.extend({'id': route['id'], 'from_system': route['from_system'], 'to_system': route['to_system'],
                       'kind': route['kind'], 'one_time': route['one_time'],
                       'alloy': route['cargo'][0], 'energy_crystals': route['cargo'][1],
                       'intelligent_arrays': route['cargo'][2], 'can_cancel': True, 'multi_hop': True,
                       'path': route['path'], 'status': route.get('status', 'queued'),
                       'shipments': [{'current_system': batch['at'], 'alloy': batch['cargo'][0],
                                      'energy_crystals': batch['cargo'][1], 'intelligent_arrays': batch['cargo'][2],
                                      'remaining_path': batch['path']} for batch in route['shipments']]}
                      for route in multi_trade.routes(galaxy).values() if route['owner'] == empire_id)
        return {'empire_id': empire_id, 'research_points_available': empire.rpAvail, 'round': galaxy.currentRound, 'systems': systems,
                'industry_options': options, 'trade_routes': routes,
                'unit_movements': [{'from_system': start, 'to_system': end, 'kind': kind, 'count': count}
                                   for (start, end, kind), count in sorted(movements.items())]}

    @staticmethod
    def _observer_empire(empire):
        return {'id': empire.id, 'name': empire.name, 'ai': bool(empire.ai), 'alive': bool(empire.alive)}

    def observer_empires(self, game_id):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            if game.kind != 'galaxy' or game.state not in ('running', 'finished'):
                raise conflict('not_running', 'The galaxy game is not available.')
            galaxy = self._galaxy(game)
            return [self._observer_empire(empire) for empire in galaxy.empires.values() if empire.id != '0']

    @staticmethod
    def _observer_intelligence(galaxy, empire_id):
        empire = galaxy.empires[empire_id]
        ai = getattr(empire, 'myAIPlayer', None)
        memory = {system_id: dict(fields) for system_id, fields in getattr(ai, 'lastKnownIntel', {}).items()} if ai else {}
        for system in galaxy.systems.values():
            radar = system.intelReport.get(empire_id, {})
            round_number = radar.get('round', 0)
            if not round_number:
                continue
            fields = memory.setdefault(system.id, {})
            for category in ('shipReport', 'marineReport', 'industryReport'):
                old = fields.get(category)
                if old is None or round_number > old.get('round', 0) or (round_number == old.get('round', 0) and old.get('source') == 'radar'):
                    fields[category] = {'round': round_number, 'source': 'radar', 'data': dict(radar.get(category, {}))}
        return [{'system_id': system_id, 'category': category, 'round': int(observation.get('round', 0)),
                 'source': str(observation.get('source', 'unknown')),
                 'details': {key: value for key, value in observation.items() if key not in ('round', 'source')}}
                for system_id, fields in memory.items() for category, observation in fields.items()
                if system_id in galaxy.systems and isinstance(observation, dict)]

    def observer_snapshot(self, game_id, empire_id):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            if game.kind != 'galaxy' or game.state not in ('running', 'finished'):
                raise conflict('not_running', 'The galaxy game is not available.')
            galaxy = self._galaxy(game)
            empire = galaxy.empires.get(empire_id)
            if empire is None or empire_id == '0':
                raise not_found('Empire is unavailable.')
            # The normal designer reader uses a copy because deriving stats can mutate objects.
            design_galaxy = pickle.loads(pickle.dumps(galaxy))
            ai = getattr(empire, 'myAIPlayer', None) if empire.ai else None
            return {'empire': self._observer_empire(empire), 'map': self._map_view(galaxy, empire_id),
                    'research': self._research_view(galaxy, empire_id), 'units': self._units_view(galaxy, empire_id),
                    'production': self._production_view(galaxy, empire_id),
                    'designs': self._designer_action(design_galaxy, empire_id, 'read')['designs'],
                    'diplomacy': self._diplomacy_view(galaxy, empire_id), 'market': self._market_view(galaxy, empire_id),
                    'reports': self._mail_view(galaxy, empire_id), 'battles': self._battle_history(galaxy, empire_id, self._game_dir(game_id)),
                    'activity': list(getattr(ai, 'observerActivity', [])) if ai else [],
                    'intelligence': self._observer_intelligence(galaxy, empire_id)}

    def observer_battle(self, game_id, empire_id, battle_id, file=None):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            if game.kind != 'galaxy' or game.state not in ('running', 'finished'):
                raise conflict('not_running', 'The galaxy game is not available.')
            galaxy = self._galaxy(game)
            if empire_id == '0' or empire_id not in galaxy.empires:
                raise not_found('Empire is unavailable.')
            return self._battle_access(galaxy, empire_id, self._game_dir(game_id), battle_id, file)

    @staticmethod
    def _production_view(galaxy, empire_id):
        empire = galaxy.empires[empire_id]
        designs = [{'id': design.id, 'name': design.name, 'researched': bool(design.hasAllTech)}
                   for design in empire.shipDesigns.values() if not design.obsolete]
        regiments = [{'id': unit.id, 'name': unit.name,
                      'researched': bool(empire.techTree[unit.techReq].complete),
                      'power': unit.power,
                      'bonuses': {'militia': unit.L, 'infantry': unit.I, 'mechanized': unit.M, 'artillery': unit.A},
                      'cost': {'cr': unit.costCR, 'al': unit.costAL, 'ec': unit.costEC, 'ia': unit.costIA}}
                     for unit in galaxy.regimentdata.values()]
        operations = {'Add Ship', 'Add Regiment', 'Repair Starship', 'Upgrade Starship', 'Restore Regiment', 'Upgrade Regiment'}
        orders = []
        for order in empire.industryOrders.values():
            if order.round != galaxy.currentRound or order.type not in operations:
                continue
            reserved = getattr(order, 'web_reserved', None)
            orders.append({'id': order.id, 'system_id': order.system, 'operation': order.type, 'value': order.value,
                           'cost_paid': dict(zip(('cr', 'al', 'ec', 'ia'), reserved['resources'])) if reserved else None,
                           'shipyard_capacity_used': reserved['shipyard'] if reserved else None,
                           'military_capacity_used': reserved['military'] if reserved else None})
        return {'ship_designs': designs, 'regiments': regiments, 'orders': orders}

    @staticmethod
    def _change_production(galaxy, empire_id, body, cancel_id):
        empire = galaxy.empires[empire_id]
        operations = {'Add Ship', 'Add Regiment', 'Repair Starship', 'Upgrade Starship', 'Restore Regiment', 'Upgrade Regiment'}
        if cancel_id is not None:
            order = empire.industryOrders.get(cancel_id)
            if order is None:
                return
            if order.round != galaxy.currentRound or order.type not in operations:
                raise not_found('Production order is unavailable.')
            system = galaxy.systems.get(order.system)
            if system is None or system.myEmpireID != empire_id:
                raise not_found('Production order is unavailable.')
            if hasattr(order, 'web_reserved'):
                reserved = order.web_reserved
                result = system.payResources(*[-value for value in reserved['resources']])
                if result != 1:
                    raise bad_request('production_error', str(result))
                system.usedSYC -= reserved['shipyard']
                system.usedMIC -= reserved['military']
                del empire.industryOrders[order.id]
            else:
                result = empire.cancelIndustryOrder(order.id)
                if result != 1:
                    raise bad_request('production_error', str(result))
            return
        system = galaxy.systems.get(body['system_id'])
        if system is None or system.myEmpireID != empire_id:
            raise not_found('System is not available to your empire.')
        if not hasattr(galaxy, 'web_production_requests'):
            galaxy.web_production_requests = {}
        request_key = '%s:%s' % (empire_id, body['request_id'])
        if request_key in galaxy.web_production_requests:
            if galaxy.web_production_requests[request_key] != body:
                raise conflict('request_id_reused', 'This request ID was already used for a different order.')
            return
        operation, value = body['operation'], body['value']
        if operation in ('Add Ship', 'Add Regiment'):
            parts = value.split('-')
            if len(parts) != 2 or not parts[0].isdigit() or not 1 <= int(parts[0]) <= 10000:
                raise bad_request('invalid_production', 'Enter a positive quantity and a valid design or regiment.')
            if operation == 'Add Ship':
                design = empire.shipDesigns.get(parts[1])
                if design is None or design.obsolete:
                    raise not_found('Ship design is unavailable.')
                for drone in empire.droneDesigns.values():
                    drone.setMyStatus()
                design.setMyStatus()
                if not design.hasAllTech:
                    raise bad_request('invalid_production', 'The ship design requires unresearched technology.')
            else:
                regiment = galaxy.regimentdata.get(parts[1])
                if regiment is None or not empire.techTree[regiment.techReq].complete:
                    raise bad_request('invalid_production', 'The regiment requires unresearched technology.')
        else:
            unit_id = value.split('-')[0]
            collection = galaxy.ships if operation in ('Repair Starship', 'Upgrade Starship') else galaxy.regiments
            unit = collection.get(unit_id)
            if unit is None or unit.empireID != empire_id or unit.fromSystem != system.id or unit.toSystem != system.id:
                raise not_found('Unit is not available at this system.')
            if any(order.round == galaxy.currentRound and order.type in operations - {'Add Ship', 'Add Regiment'}
                   and order.value.split('-')[0] == unit_id and
                   ((order.type.endswith('Starship')) == (operation.endswith('Starship')))
                   for order in empire.industryOrders.values()):
                raise conflict('duplicate_order', 'This unit already has a production order.')
            if operation == 'Upgrade Starship':
                parts = value.split('-')
                design = empire.shipDesigns.get(parts[1]) if len(parts) == 2 else None
                if design is None or design.obsolete:
                    raise not_found('Ship design is unavailable.')
                for drone in empire.droneDesigns.values():
                    drone.setMyStatus()
                design.setMyStatus()
                if not design.hasAllTech:
                    raise bad_request('invalid_production', 'The ship design requires unresearched technology.')
        before = (empire.CR, system.AL, system.EC, system.IA, system.usedSYC, system.usedMIC)
        old_ids = set(empire.industryOrders)
        result = empire.genIndustryOrder({'type': operation, 'value': value, 'system': system.id, 'round': galaxy.currentRound})
        if result != 1:
            raise bad_request('invalid_production', str(result))
        order_id = next(iter(set(empire.industryOrders) - old_ids))
        after = (empire.CR, system.AL, system.EC, system.IA, system.usedSYC, system.usedMIC)
        empire.industryOrders[order_id].web_reserved = {'resources': [before[i] - after[i] for i in range(4)],
                                                        'shipyard': after[4] - before[4], 'military': after[5] - before[5]}
        galaxy.web_production_requests[request_key] = dict(body)

    def production(self, account, game_id, body=None, cancel_id=None):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            if body is None and cancel_id is None:
                return self._production_view(original, member.empire_id)
            if original.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            if body is not None:
                request_key = '%s:%s' % (member.empire_id, body['request_id'])
                previous = getattr(original, 'web_production_requests', {}).get(request_key)
                if previous is not None:
                    if previous != body:
                        raise conflict('request_id_reused', 'This request ID was already used for a different order.')
                    return self._production_view(original, member.empire_id)
            galaxy = pickle.loads(pickle.dumps(original))
            actual = self._resolve_library_production(galaxy, member.empire_id, account, body) if body else body
            self._change_production(galaxy, member.empire_id, actual, cancel_id)
            if body is not None:
                galaxy.web_production_requests[request_key] = dict(body)
            galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            self._galaxies[game_id] = galaxy
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._production_view(galaxy, member.empire_id)

    def demo_production(self, body=None, cancel_id=None):
        with self.lock:
            galaxy = self._demo_galaxy()
            if body is not None or cancel_id is not None:
                self._change_production(galaxy, '1', body, cancel_id)
                galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._production_view(galaxy, '1')

    @staticmethod
    def _production_preview(original, empire_id, body):
        galaxy = pickle.loads(pickle.dumps(original))
        system = galaxy.systems.get(body['system_id'])
        if system is None or system.myEmpireID != empire_id:
            raise not_found('System is not available to your empire.')
        empire = galaxy.empires[empire_id]
        before = (empire.CR, system.AL, system.EC, system.IA, system.usedSYC, system.usedMIC)
        # A preview is a fresh hypothetical order, even if the caller is retrying a submission.
        body = {**body, 'request_id': '__preview__'}
        if hasattr(galaxy, 'web_production_requests'):
            galaxy.web_production_requests.pop('%s:__preview__' % empire_id, None)
        GameService._change_production(galaxy, empire_id, body, None)
        after = (empire.CR, system.AL, system.EC, system.IA, system.usedSYC, system.usedMIC)
        return {'credits': before[0] - after[0], 'alloy': before[1] - after[1],
                'energy_crystals': before[2] - after[2], 'intelligent_arrays': before[3] - after[3],
                'shipyard_used': after[4] - before[4], 'shipyard_available': system.availSYC - before[4],
                'military_used': after[5] - before[5], 'military_available': system.availMIC - before[5]}

    def production_preview(self, account, game_id, body):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            galaxy = pickle.loads(pickle.dumps(original))
            actual = self._resolve_library_production(galaxy, member.empire_id, account, body)
            return self._production_preview(galaxy, member.empire_id, actual)

    def demo_production_preview(self, body):
        with self.lock:
            return self._production_preview(self._demo_galaxy(), '1', body)

    def _import_library_design(self, galaxy, empire_id, account, ref, reuse=False):
        imported = {}
        visiting = set()
        empire = galaxy.empires[empire_id]

        def import_design(source):
            if source in imported:
                return imported[source]
            if source in visiting:
                raise bad_request('invalid_design', 'Designs cannot contain cyclic drone references.')
            visiting.add(source)
            design, _ = self.arena._lookup(account.id, source)
            design = pickle.loads(pickle.dumps(design))
            for quad in design['quads'].values():
                for weapon in quad['weapons']:
                    if weapon.get('drone'):
                        drone, _ = self.arena._lookup(account.id, weapon['drone'])
                        if drone['kind'] != 'drone':
                            raise bad_request('invalid_design', 'A launcher requires a drone design.')
                        weapon['drone'] = import_design(weapon['drone'])
            if reuse:
                table = empire.shipDesigns if design['kind'] == 'ship' else empire.droneDesigns
                for existing in table.values():
                    if not existing.obsolete and galaxy_designs.spec_of(existing, design['kind']) == design:
                        check = galaxy_designs.checked(self.arena.lab, galaxy, empire, design)
                        if not check['ok']:
                            raise bad_request('invalid_design', ' '.join(check['errors']))
                        imported[source] = design['kind'] + ':' + existing.id
                        visiting.remove(source)
                        return imported[source]
            imported[source] = galaxy_designs.save(self.arena.lab, galaxy, empire, design)
            visiting.remove(source)
            return imported[source]
        return import_design(ref)

    def _resolve_library_production(self, galaxy, empire_id, account, body):
        if body['operation'] != 'Add Ship':
            return body
        parts = body['value'].split('-', 1)
        if len(parts) != 2 or not parts[1].startswith('library:'):
            return body
        source = parts[1][len('library:'):]
        spec, _ = self.arena._lookup(account.id, source)
        if spec['kind'] != 'ship':
            raise bad_request('invalid_production', 'Choose a ship design.')
        ref = self._import_library_design(galaxy, empire_id, account, source, reuse=True)
        return {**body, 'value': parts[0] + '-' + ref.removeprefix('ship:')}

    def _designer_action(self, galaxy, empire_id, action, spec=None, ref=None):
        empire = galaxy.empires[empire_id]
        lab = self.arena.lab
        if action == 'check':
            from .arena_lab import normalize_quads
            return galaxy_designs.checked(lab, galaxy, empire, {**spec, 'quads': normalize_quads(spec['quads'])})
        if action == 'save':
            return galaxy_designs.save(lab, galaxy, empire, spec, ref)
        return {'catalog': galaxy_designs.catalog_for(lab, galaxy, empire),
                'designs': galaxy_designs.library(lab, galaxy, empire), 'designs_left': empire.designsLeft}

    def designer(self, account, game_id, action='read', spec=None, ref=None):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            if action in ('save', 'import') and original.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing designs.')
            galaxy = pickle.loads(pickle.dumps(original))
            if action == 'import':
                result = self._import_library_design(galaxy, member.empire_id, account, ref)
            else:
                result = self._designer_action(galaxy, member.empire_id, action, spec, ref)
            if action in ('save', 'import'):
                galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
                self._galaxies[game_id] = galaxy
                self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return result

    def demo_designer(self, action='read', spec=None, ref=None):
        with self.lock:
            galaxy = self._demo_galaxy()
            result = self._designer_action(galaxy, '1', action, spec, ref)
            if action == 'save':
                galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return result

    @staticmethod
    def _command_view(galaxy, empire_id):
        captains = [{'id': captain.id, 'name': captain.name, 'rank': captain.rank,
                     'experience': captain.experience, 'ship_id': captain.myShipID}
                    for captain in galaxy.captains.values() if captain.empireID == empire_id]
        ships = [{'id': ship.id, 'name': ship.name, 'design': ship.myDesign.name,
                  'system_id': ship.fromSystem, 'destination_id': ship.toSystem, 'captain_id': ship.captainID,
                  'structure': ship.currentISP, 'max_structure': ship.myShipHull.maxISP}
                 for ship in galaxy.ships.values() if ship.empireID == empire_id]
        return {'captains': captains, 'ships': ships}

    @staticmethod
    def _change_command(galaxy, empire_id, action, body):
        if action == 'assign':
            ship = galaxy.ships.get(body['ship_id'])
            captain = galaxy.captains.get(body['captain_id'])
            if ship is None or captain is None or ship.empireID != empire_id or captain.empireID != empire_id:
                raise not_found('Ship or captain is unavailable.')
            if ship.captainID == captain.id:
                return
            other = galaxy.ships.get(captain.myShipID)
            if other is None or other.empireID != empire_id or other.captainID != captain.id:
                raise bad_request('invalid_assignment', 'The selected captain is not assigned to an available ship.')
            result = galaxy.swapCaptains(empire_id, ship.id, other.id)
        elif action == 'name':
            captain = galaxy.captains.get(body['captain_id'])
            if captain is None or captain.empireID != empire_id:
                raise not_found('Captain is unavailable.')
            name = body['name'].strip()
            if not name:
                raise bad_request('invalid_name', 'Enter a captain name.')
            result = galaxy.setCaptainName(empire_id, captain.id, name)
        else:
            system = galaxy.systems.get(body['system_id'])
            if system is None:
                raise not_found('System is unavailable.')
            ships = [ship for ship in galaxy.ships.values() if ship.empireID == empire_id
                     and ship.fromSystem == system.id and ship.toSystem == system.id]
            captains = sorted((ship.myCaptain for ship in ships), key=lambda captain: (captain.experience, captain.id))
            ships.sort(key=lambda ship: (ship.myDesign.getMyBattleValue(), ship.id))
            for ship, captain in zip(ships, captains):
                ship.setMyCaptain(captain)
            return
        if result != 1:
            raise bad_request('invalid_command', str(result))

    def command(self, account, game_id, action=None, body=None):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            if action is None:
                return self._command_view(original, member.empire_id)
            if original.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            galaxy = pickle.loads(pickle.dumps(original))
            self._change_command(galaxy, member.empire_id, action, body)
            galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            self._galaxies[game_id] = galaxy
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._command_view(galaxy, member.empire_id)

    def demo_command(self, action=None, body=None):
        with self.lock:
            galaxy = self._demo_galaxy()
            if action is not None:
                self._change_command(galaxy, '1', action, body)
                galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._command_view(galaxy, '1')

    @staticmethod
    def _diplomacy_view(galaxy, empire_id):
        empire = galaxy.empires[empire_id]
        empires = []
        for other_id, other in galaxy.empires.items():
            if other_id in ('0', empire_id):
                continue
            relation = empire.diplomacy[other_id]
            empires.append({'id': other_id, 'name': other.name, 'alive': bool(other.alive),
                            'relation': galaxies.game_globals.diplomacy[relation.diplomacyID]['name'],
                            'intent': relation.myIntent, 'their_intent': relation.empireIntent,
                            'credits_pending': empire.creditsInLieu.get(other_id, 0)})
        return {'credits': empire.CR, 'empires': empires}

    @staticmethod
    def _change_diplomacy(galaxy, empire_id, target_id, intent, amount):
        target = galaxy.empires.get(target_id)
        if target is None or target_id in ('0', empire_id) or not target.alive:
            raise not_found('Empire is unavailable.')
        empire = galaxy.empires[empire_id]
        if intent is not None:
            result = empire.increaseDiplomacy(target_id) if intent == 'increase' else empire.decreaseDiplomacy(target_id)
        else:
            previous = empire.creditsInLieu.get(target_id, 0)
            if previous == amount:
                return
            if previous:
                result = empire.cancelCreditsInLieu(target_id)
                if result != 1:
                    raise bad_request('invalid_transfer', str(result))
            result = empire.sendCreditsInLieu(target_id, amount) if amount else 1
        if result != 1:
            raise bad_request('invalid_diplomacy', str(result))

    def diplomacy(self, account, game_id, target_id=None, intent=None, amount=None):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            if target_id is None:
                return self._diplomacy_view(original, member.empire_id)
            if original.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            galaxy = pickle.loads(pickle.dumps(original))
            self._change_diplomacy(galaxy, member.empire_id, target_id, intent, amount)
            galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            self._galaxies[game_id] = galaxy
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._diplomacy_view(galaxy, member.empire_id)

    def demo_diplomacy(self, target_id=None, intent=None, amount=None):
        with self.lock:
            galaxy = self._demo_galaxy()
            if target_id is not None:
                self._change_diplomacy(galaxy, '1', target_id, intent, amount)
                galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._diplomacy_view(galaxy, '1')

    @staticmethod
    def _market_view(galaxy, empire_id):
        orders = []
        for order in galaxy.marketOrders.values():
            system = galaxy.systems.get(order.system)
            if system is not None and system.myEmpireID == empire_id:
                orders.append({'id': order.id, 'system_id': order.system, 'action': order.type,
                               'resource': order.value, 'amount': order.amount,
                               'price': order.min if order.type == 'sell' else order.max, 'round': order.round})
        history = [{'round': int(stat.id),
                    'prices': {key: getattr(stat, 'avgSold' + key) for key in ('AL', 'EC', 'IA')},
                    'volumes': {key: getattr(stat, 'volSold' + key) for key in ('AL', 'EC', 'IA')}}
                   for stat in galaxy.marketStats.values()]
        return {'prices': {key: galaxy.prices.get(key, 0) for key in ('AL', 'EC', 'IA')},
                'orders': orders, 'history': sorted(history, key=lambda row: row['round'], reverse=True)}

    @staticmethod
    def _change_market(galaxy, empire_id, order, cancel_id):
        if cancel_id is not None:
            existing = galaxy.marketOrders.get(cancel_id)
            if existing is None:
                return
            system = galaxy.systems.get(existing.system)
            if system is None or system.myEmpireID != empire_id:
                raise not_found('Market order is unavailable.')
            result = galaxy.cancelMarketOrder(cancel_id)
            if result != 1:
                raise bad_request('invalid_market_order', str(result))
            return
        system = galaxy.systems.get(order['system_id'])
        if system is None or system.myEmpireID != empire_id:
            raise not_found('System is not available to your empire.')
        if not hasattr(galaxy, 'web_market_requests'):
            galaxy.web_market_requests = {}
        key = '%s:%s' % (empire_id, order['request_id'])
        if key in galaxy.web_market_requests:
            if galaxy.web_market_requests[key] != order:
                raise conflict('request_id_reused', 'This request ID was already used for a different order.')
            return
        data = {'system': system.id, 'type': order['action'], 'value': order['resource'],
                'amount': order['amount'], 'min': order['price'] if order['action'] == 'sell' else 0,
                'max': order['price'] if order['action'] != 'sell' else 0}
        result = galaxy.genMarketOrder(data)
        if not isinstance(result, dict):
            raise bad_request('invalid_market_order', str(result))
        galaxy.web_market_requests[key] = dict(order)

    def market(self, account, game_id, order=None, cancel_id=None):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            if order is None and cancel_id is None:
                return self._market_view(original, member.empire_id)
            if original.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            galaxy = pickle.loads(pickle.dumps(original))
            self._change_market(galaxy, member.empire_id, order, cancel_id)
            galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            self._galaxies[game_id] = galaxy
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._market_view(galaxy, member.empire_id)

    def demo_market(self, order=None, cancel_id=None):
        with self.lock:
            galaxy = self._demo_galaxy()
            if order is not None or cancel_id is not None:
                self._change_market(galaxy, '1', order, cancel_id)
                galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._market_view(galaxy, '1')

    @staticmethod
    def _trade_path_preview(galaxy, empire_id, source_id, destination_id):
        from cosmica_server.trade_paths import shortest_trade_path
        source = galaxy.systems.get(source_id)
        destination = galaxy.systems.get(destination_id)
        if source is None or source.myEmpireID != empire_id or destination is None:
            raise not_found('Trade source or destination is unavailable.')
        if source_id == destination_id:
            raise bad_request('invalid_trade', 'Choose a different destination.')
        # The route graph may contain private foreign gate details. Do not expose them.
        if destination.myEmpireID != empire_id:
            return {'status': 'unknown', 'systems': [], 'hops': []}
        systems = {id: system for id, system in galaxy.systems.items() if system.myEmpireID == empire_id}
        path = shortest_trade_path(systems, source_id, destination_id)
        if path is None:
            return {'status': 'unreachable', 'systems': [], 'hops': []}
        return {'status': 'available', 'systems': path[0], 'hops': path[1]}

    def trade_path_preview(self, account, game_id, source_id, destination_id, demo=False):
        with self.lock:
            if demo:
                return self._trade_path_preview(self._demo_galaxy(), '1', source_id, destination_id)
            with self.db() as session:
                game, member = self.member_game(session, account, game_id)
                if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                    raise conflict('not_running', 'The galaxy game is not running.')
                return self._trade_path_preview(self._galaxy(game), member.empire_id, source_id, destination_id)

    @staticmethod
    def _change_trade(galaxy, empire_id, route, cancel_id):
        from cosmica_server import multi_trade
        if cancel_id is not None:
            if cancel_id in multi_trade.routes(galaxy):
                multi_trade.cancel(galaxy, empire_id, cancel_id)
                return
            existing = galaxy.tradeRoutes.get(cancel_id)
            if existing is None:
                return
            if galaxy.systems[existing.fromSystem].myEmpireID != empire_id:
                raise not_found('Trade route is unavailable.')
            result = galaxy.cancelTradeRoute(cancel_id, galaxy.currentRound)
        else:
            source = galaxy.systems.get(route['from_system'])
            destination = galaxy.systems.get(route['to_system'])
            if source is None or destination is None or source.myEmpireID != empire_id:
                raise not_found('Trade source or destination is unavailable.')
            if source.id == destination.id:
                raise bad_request('invalid_trade', 'Choose a different destination.')
            route_id = '%s-%s-%s' % (source.id, destination.id, route['kind'])
            replace_id = route.get('replace_id')
            request_id = route.get('request_id')
            request_key = None
            fingerprint = None
            if request_id is not None:
                if replace_id is not None or route['kind'] != 'REG':
                    raise bad_request('invalid_trade', 'A trade request ID is only valid for a new regular trade.')
                request_key = '%s:%s' % (empire_id, request_id)
                fingerprint = {key: route[key] for key in ('from_system', 'to_system', 'kind', 'one_time', 'alloy', 'energy_crystals', 'intelligent_arrays')}
                previous = getattr(galaxy, 'web_trade_requests', {}).get(request_key)
                if previous is not None:
                    if previous != fingerprint:
                        raise conflict('request_id_reused', 'This trade request ID was already used for a different trade.')
                    return
                route_id += '-o' + request_id
            if replace_id in multi_trade.routes(galaxy):
                raise bad_request('invalid_trade', 'Cancel this multi-hop route before changing it. Cargo will be left at its current planet.')
            if replace_id is None and route_id in multi_trade.routes(galaxy):
                multi_trade.create(galaxy, empire_id, route_id, route, multi_trade.routes(galaxy)[route_id]['path'])
                return
            if route['kind'] == 'GEN' and any(item['kind'] == 'GEN' and item['from_system'] == source.id and item['id'] != route_id for item in multi_trade.routes(galaxy).values()):
                raise bad_request('invalid_trade', 'This planet already has an all-production route.')
            if replace_id is None and destination.myEmpireID == empire_id:
                preview = GameService._trade_path_preview(galaxy, empire_id, source.id, destination.id)
                if preview['status'] == 'available' and len(preview['hops']) > 1:
                    multi_trade.create(galaxy, empire_id, route_id, route, preview['systems'])
                    if request_key is not None:
                        if not hasattr(galaxy, 'web_trade_requests'):
                            galaxy.web_trade_requests = {}
                        galaxy.web_trade_requests[request_key] = fingerprint
                    return
            if replace_id is not None:
                original = galaxy.tradeRoutes.get(replace_id)
                if original is None or original.fromSystem != source.id:
                    raise not_found('Trade route is unavailable.')
                legacy_id = '%s-%s-%s' % (original.fromSystem, original.toSystem, original.type)
                if original.id != legacy_id and route['kind'] == 'REG':
                    route_id = original.id
                if route_id != replace_id and route_id in galaxy.tradeRoutes:
                    raise bad_request('invalid_trade', 'A trade route already exists for that destination and type.')
                result = galaxy.cancelTradeRoute(replace_id, galaxy.currentRound)
                if result != 1:
                    raise bad_request('invalid_trade', str(result))
            existing = galaxy.tradeRoutes.get(route_id)
            if existing and (existing.oneTime, existing.AL, existing.EC, existing.IA) == (
                    int(route['one_time']), route['alloy'], route['energy_crystals'], route['intelligent_arrays']):
                return
            data = {'id': route_id, 'fromSystem': source.id, 'toSystem': destination.id, 'type': route['kind'],
                    'oneTime': int(route['one_time']), 'AL': route['alloy'],
                    'EC': route['energy_crystals'], 'IA': route['intelligent_arrays']}
            result = galaxy.genTradeRoute(data)
        if result != 1:
            raise bad_request('invalid_trade', str(result))
        if cancel_id is None and request_key is not None:
            if not hasattr(galaxy, 'web_trade_requests'):
                galaxy.web_trade_requests = {}
            galaxy.web_trade_requests[request_key] = fingerprint

    def trade(self, account, game_id, route=None, cancel_id=None):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            if original.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            galaxy = pickle.loads(pickle.dumps(original))
            self._change_trade(galaxy, member.empire_id, route, cancel_id)
            galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            self._galaxies[game_id] = galaxy
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._map_view(galaxy, member.empire_id)

    def demo_trade(self, route=None, cancel_id=None):
        with self.lock:
            galaxy = self._demo_galaxy()
            self._change_trade(galaxy, '1', route, cancel_id)
            galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._map_view(galaxy, '1')

    @staticmethod
    def _pending_city_release(galaxy, empire, system_id, normalize=False):
        """Account for removals queued before city reuse was supported."""
        adjustment = 0
        for order in empire.industryOrders.values():
            if order.round != galaxy.currentRound or order.system != system_id or not hasattr(order, 'web_industry_change'):
                continue
            change = order.web_industry_change
            source = galaxy.industrydata.get(change['source_id'])
            target = galaxy.industrydata.get(change['target_id']) if change['target_id'] else None
            if source is None:
                continue
            desired = (target.cities if target else 0) * change['amount'] - source.cities * change['amount']
            recorded = change.get('cities_delta', 0)
            if desired < 0 and recorded >= 0:
                adjustment += desired - recorded
                if normalize:
                    change['cities_delta'] = desired
        if normalize:
            galaxy.systems[system_id].citiesUsed += adjustment
        return adjustment

    @staticmethod
    def _set_industry(galaxy, empire_id, system_id, industry_id, amount):
        from anw.aw.order import IndustryOrder

        system = galaxy.systems.get(system_id)
        if system is None or system.myEmpireID != empire_id:
            raise not_found('System is not available to your empire.')
        industry = galaxy.industrydata.get(industry_id)
        if industry is None:
            raise not_found('No such industry.')
        empire = galaxy.empires[empire_id]
        GameService._pending_city_release(galaxy, empire, system_id, normalize=True)
        previous = next((order for order in empire.industryOrders.values()
                         if order.round == galaxy.currentRound and order.type == 'Add Industry'
                         and order.system == system_id and order.value.split('-')[-1] == industry_id
                         and hasattr(order, 'reserved_cost')), None)
        if previous:
            old_amount = int(previous.value.split('-')[0])
            system.citiesUsed -= industry.cities * old_amount
            result = system.payResources(*[-cost for cost in previous.reserved_cost])
            if result != 1:
                raise bad_request('industry_error', str(result))
            del empire.industryOrders[previous.id]
        if not amount:
            return
        result = system.validateAddIndustry(empire_id, amount, industry_id)
        if result != 1:
            required_cities = industry.cities * amount
            available_cities = system.cities - system.citiesUsed
            if required_cities > available_cities:
                result = '%s (cities: %s required, %s available)' % (result, required_cities, max(0, available_cities))
            elif str(result).startswith('You Require:'):
                credits = industry.costCR * system.getCRToChargeToAddIndustry(amount, industry_id)
                resources = [('Credits', credits, max(0, empire.CR)),
                             ('Alloy', industry.costAL * amount, system.AL),
                             ('Energy Crystals', industry.costEC * amount, system.EC),
                             ('Intelligent Arrays', industry.costIA * amount, system.IA)]
                shortages = ['%s: %s required, %s available' % (name, needed, available)
                             for name, needed, available in resources if needed > available]
                if shortages:
                    result = 'Not enough resources: ' + '; '.join(shortages) + '.'
            raise bad_request('invalid_industry', str(result))
        credits = industry.costCR * system.getCRToChargeToAddIndustry(amount, industry_id)
        cost = [credits, industry.costAL * amount, industry.costEC * amount, industry.costIA * amount]
        result = system.payForAddIndustry(amount, industry_id)
        if result != 1:
            raise bad_request('invalid_industry', str(result))
        order_id = empire.getNextID(empire.industryOrders)
        order = IndustryOrder({'id': order_id, 'type': 'Add Industry', 'system': system_id,
                               'value': '%d-%s' % (amount, industry_id), 'round': galaxy.currentRound})
        order.reserved_cost = cost
        empire.industryOrders[order_id] = order

    def set_industry(self, account, game_id, system_id, industry_id, amount):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            if original.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            galaxy = pickle.loads(pickle.dumps(original))
            self._set_industry(galaxy, member.empire_id, system_id, industry_id, amount)
            galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            self._galaxies[game_id] = galaxy
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._map_view(galaxy, member.empire_id)

    def demo_set_industry(self, system_id, industry_id, amount):
        with self.lock:
            galaxy = self._demo_galaxy()
            self._set_industry(galaxy, '1', system_id, industry_id, amount)
            galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._map_view(galaxy, '1')

    @staticmethod
    def _change_industry(galaxy, empire_id, system_id, source_id, amount, target_id):
        from anw.aw.order import IndustryOrder
        system = galaxy.systems.get(system_id)
        if system is None or system.myEmpireID != empire_id:
            raise not_found('System is not available to your empire.')
        source = galaxy.industrydata.get(source_id)
        if source is None:
            raise not_found('Industry is unavailable.')
        empire = galaxy.empires[empire_id]
        GameService._pending_city_release(galaxy, empire, system_id, normalize=True)
        previous = next((order for order in empire.industryOrders.values()
                         if order.round == galaxy.currentRound and order.system == system_id
                         and hasattr(order, 'web_industry_change') and order.web_industry_change['source_id'] == source_id), None)
        if previous:
            change = previous.web_industry_change
            target_for_cities = galaxy.industrydata.get(target_id) if target_id else None
            next_delta = amount * ((target_for_cities.cities if target_for_cities else 0) - source.cities)
            if system.citiesUsed - change.get('cities_delta', 0) + next_delta > system.cities:
                raise bad_request('industry_error', 'Cities released by this order are reserved by other construction. Cancel that construction first.')
            reverse = [-value for value in change['reserved']]
            if system.checkResources(*reverse) != 1:
                raise bad_request('industry_error', 'The refund was spent; restore the resources before changing this order.')
            result = system.payResources(*reverse)
            if result != 1:
                raise bad_request('industry_error', str(result))
            system.citiesUsed -= change['cities_delta']
            del empire.industryOrders[previous.id]
        if not amount:
            return
        target = galaxy.industrydata.get(target_id) if target_id else None
        if target_id:
            # The rules data groups each facility's Basic, Advanced and Intelligent tiers together.
            if (target is None or not source_id.isdigit() or int(source_id) % 3 == 0 or
                    target_id != str(int(source_id) + 1) or
                    source.name.split(' ', 1)[-1] != target.name.split(' ', 1)[-1]):
                raise bad_request('invalid_industry', 'Choose the next upgrade for this facility.')
            if not empire.techTree[target.techReq].complete:
                raise bad_request('invalid_industry', '%s must be researched first.' % empire.techTree[target.techReq].name)
        result = system.validateRemoveIndustry(empire_id, amount, source_id)
        if result != 1:
            raise bad_request('invalid_industry', str(result))
        before = (empire.CR, system.AL, system.EC, system.IA, system.citiesUsed)
        result = system.removeIndustry(amount, source_id)
        if result == 1:
            result = system.refundForRemoveIndustry(amount, source_id)
        if result == 1 and target:
            result = system.validateAddIndustry(empire_id, amount, target_id)
            if result == 1:
                result = system.payForAddIndustry(amount, target_id)
        if result != 1:
            raise bad_request('invalid_industry', str(result))
        after = (empire.CR, system.AL, system.EC, system.IA, system.citiesUsed)
        # Hold refunds until the facilities actually change at round end. Charge only the net cost now.
        refund = [max(0, after[i] - before[i]) for i in range(4)]
        if any(refund):
            result = system.payResources(*refund)
            if result != 1:
                raise bad_request('industry_error', str(result))
        # Facilities remain visible and operational until round processing.
        system.myIndustry[source_id] += amount
        system.citiesUsed = after[4]
        change = {'source_id': source_id, 'target_id': target_id, 'amount': amount,
                  'reserved': [max(0, before[i] - after[i]) for i in range(4)], 'refund': refund,
                  'cities_delta': system.citiesUsed - before[4]}
        order_id = empire.getNextID(empire.industryOrders)
        order = IndustryOrder({'id': order_id, 'type': 'Upgrade Industry' if target else 'Remove Industry',
                               'system': system_id, 'value': '%d-%s' % (amount, source_id), 'round': galaxy.currentRound})
        order.web_industry_change = change
        empire.industryOrders[order_id] = order

    def industry_change(self, account, game_id, system_id, source_id, amount, target_id):
        with self.lock, self.db() as s:
            game, member = self.member_game(s, account, game_id)
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            if original.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            galaxy = pickle.loads(pickle.dumps(original))
            self._change_industry(galaxy, member.empire_id, system_id, source_id, amount, target_id)
            galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            self._galaxies[game_id] = galaxy
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._map_view(galaxy, member.empire_id)

    def demo_industry_change(self, system_id, source_id, amount, target_id):
        with self.lock:
            galaxy = self._demo_galaxy()
            self._change_industry(galaxy, '1', system_id, source_id, amount, target_id)
            galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._map_view(galaxy, '1')

    @staticmethod
    def _units_view(galaxy, empire_id):
        units = []
        for kind, collection in (('ship', galaxy.ships), ('regiment', galaxy.regiments)):
            units.extend({'id': unit.id, 'name': unit.name, 'kind': kind,
                          'from_system': unit.fromSystem, 'to_system': unit.toSystem,
                          'unit_type': unit.myDesign.name if kind == 'ship' else unit.myRegimentData.name,
                          'strength': unit.strength,
                          'rank': unit.myCaptain.rank if kind == 'ship' else unit.rank,
                          'experience': unit.myCaptain.experience if kind == 'ship' else unit.glory}
                         for unit in collection.values() if unit.empireID == empire_id)
        return units

    @staticmethod
    def _move_units(galaxy, empire_id, kind, unit_ids, destination):
        if len(set(unit_ids)) != len(unit_ids):
            raise bad_request('invalid_movement', 'Select each unit only once.')
        collection = galaxy.ships if kind == 'ship' else galaxy.regiments
        units = [collection.get(unit_id) for unit_id in unit_ids]
        if any(unit is None or unit.empireID != empire_id for unit in units):
            raise not_found('One or more units are unavailable.')
        if destination is None:
            unit_ids = [unit.id for unit in units if unit.fromSystem != unit.toSystem]
            if not unit_ids:
                return
            result = (galaxy.cancelMoveShips(unit_ids, empire_id) if kind == 'ship'
                      else galaxy.cancelMoveReg(unit_ids, empire_id))
        else:
            if destination not in galaxy.systems:
                raise not_found('No such destination.')
            maintenance = {'ship': {'Repair Starship', 'Upgrade Starship'},
                           'regiment': {'Restore Regiment', 'Upgrade Regiment'}}[kind]
            if any(order.round == galaxy.currentRound and order.type in maintenance
                   and order.value.split('-')[0] in unit_ids
                   for order in galaxy.empires[empire_id].industryOrders.values()):
                raise conflict('production_pending', 'Cancel the unit production order before moving it.')
            if any(unit.fromSystem == destination for unit in units):
                raise bad_request('invalid_movement', 'Choose a destination other than the starting system.')
            if all(unit.toSystem == destination for unit in units):
                return
            moving = [unit.id for unit in units if unit.fromSystem != unit.toSystem]
            if moving:
                cancelled = (galaxy.cancelMoveShips(moving, empire_id) if kind == 'ship'
                             else galaxy.cancelMoveReg(moving, empire_id))
                if cancelled != 1:
                    raise bad_request('invalid_movement', str(cancelled))
            result = (galaxy.moveShips(unit_ids, empire_id, destination) if kind == 'ship'
                      else galaxy.moveReg(unit_ids, empire_id, destination))
        if result != 1:
            if destination and str(result).startswith('Not enough Warp Capacity Points'):
                origin = galaxy.systems[units[0].fromSystem]
                target = galaxy.systems[destination]
                required = len(unit_ids) if kind == 'ship' else (
                    galaxy.getRegWarpMoveCost(empire_id, len(unit_ids), origin.id, target.id) -
                    galaxy.getRegWarpMoveCost(empire_id, 0, origin.id, target.id))
                details = ['%d required' % required]
                # Only expose exact gate capacity on the player's own systems.
                if origin.myEmpireID == empire_id:
                    details.append('%s has %d available' % (origin.name, max(0, origin.availWGC - origin.usedWGC)))
                if target.myEmpireID == empire_id:
                    details.append('%s has %d available' % (target.name, max(0, target.availWGC - target.usedWGC)))
                result = '%s (%s). Connected planets do not require warp gates.' % (result, '; '.join(details))
            raise bad_request('invalid_movement', str(result))

    @staticmethod
    def _movement_options(snapshot, empire_id, kind, unit_ids):
        galaxy = pickle.loads(snapshot)
        if len(set(unit_ids)) != len(unit_ids):
            raise bad_request('invalid_movement', 'Select each unit only once.')
        collection = galaxy.ships if kind == 'ship' else galaxy.regiments
        units = [collection.get(unit_id) for unit_id in unit_ids]
        if any(unit is None or unit.empireID != empire_id for unit in units):
            raise not_found('One or more units are unavailable.')
        origin_id = units[0].fromSystem
        if any(unit.fromSystem != origin_id for unit in units):
            raise bad_request('invalid_movement', 'Select units from the same starting system.')
        origin = galaxy.systems[origin_id]
        options = []
        for target in galaxy.systems.values():
            connected = target.id in origin.connectedSystems
            row = {'id': target.id, 'status': 'invalid', 'reason': None, 'connected': connected,
                   'warp_cost': None, 'arrival_round': galaxy.currentRound + 1}
            if target.id == origin_id:
                row['reason'] = 'This is the starting system.'
            elif galaxy.empires[empire_id].roundComplete:
                row['reason'] = 'Take back your turn before changing orders.'
            elif not connected and (origin.myEmpireID != empire_id or target.myEmpireID != empire_id):
                # Gate capacity on another empire's planet is not visible to the player.
                row['status'] = 'unknown'
                row['reason'] = 'Gate capacity is unknown; attempt the order to check.'
                if kind == 'ship':
                    row['warp_cost'] = len(unit_ids)
                else:
                    from anw.func import funcs
                    selected = set(unit_ids)
                    existing = sum(1 for regiment in galaxy.regiments.values()
                                   if regiment.empireID == empire_id and regiment.fromSystem == origin_id
                                   and regiment.toSystem == target.id and regiment.id not in selected)
                    row['warp_cost'] = funcs.getTransportsRequired(existing + len(unit_ids)) - funcs.getTransportsRequired(existing)
            else:
                candidate = pickle.loads(snapshot)
                try:
                    moving = [unit.id for unit in units if unit.fromSystem != unit.toSystem]
                    if moving:
                        GameService._move_units(candidate, empire_id, kind, moving, None)
                    before = candidate.systems[origin_id].usedWGC
                    GameService._move_units(candidate, empire_id, kind, unit_ids, target.id)
                    row['status'] = 'valid'
                    row['warp_cost'] = max(0, int(candidate.systems[origin_id].usedWGC - before))
                except ApiError as error:
                    row['reason'] = error.message
            options.append(row)
        return options

    def movement_preview(self, account, game_id, kind, unit_ids):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            snapshot = pickle.dumps(self._galaxy(game))
            empire_id = member.empire_id
        return self._movement_options(snapshot, empire_id, kind, unit_ids)

    def demo_movement_preview(self, kind, unit_ids):
        with self.lock:
            snapshot = pickle.dumps(self._demo_galaxy())
        return self._movement_options(snapshot, '1', kind, unit_ids)

    def units(self, account, game_id, movement=None):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            galaxy = self._galaxy(game)
            if movement is None:
                return self._units_view(galaxy, member.empire_id)
            if galaxy.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            candidate = pickle.loads(pickle.dumps(galaxy))
            self._move_units(candidate, member.empire_id, movement['kind'], movement['unit_ids'], movement['destination'])
            galaxies.save_galaxy(candidate, self._galaxy_path(game_id))
            self._galaxies[game_id] = candidate
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._units_view(candidate, member.empire_id)

    def demo_units(self, movement=None):
        with self.lock:
            galaxy = self._demo_galaxy()
            if movement is not None:
                self._move_units(galaxy, '1', movement['kind'], movement['unit_ids'], movement['destination'])
                galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._units_view(galaxy, '1')

    @staticmethod
    def _mail_view(galaxy, empire_id):
        messages = []
        for mail in galaxy.empires[empire_id].mailBox.values():
            try:
                body = ast.literal_eval(mail.body)
            except (ValueError, SyntaxError):
                body = [mail.body]
            if not isinstance(body, list):
                body = [str(body)]
            messages.append({'id': mail.id, 'round': mail.round, 'sender_id': mail.fromEmpire,
                             'message_type': mail.messageType, 'subject': mail.subject,
                             'body': [str(line) for line in body]})
        return sorted(messages, key=lambda message: (message['round'], int(message['id'])), reverse=True)

    @staticmethod
    def _send_message(galaxy, empire_id, message):
        target_id = message['to_empire_id']
        sender = galaxy.empires[empire_id]
        target = galaxy.empires.get(target_id)
        text = message['message'].strip()
        if target is None or target_id in ('0', empire_id) or not target.alive:
            raise not_found('Empire is unavailable.')
        if not text:
            raise bad_request('invalid_message', 'Enter a message.')
        if not hasattr(galaxy, 'web_message_requests'):
            galaxy.web_message_requests = {}
        key = '%s:%s' % (empire_id, message['request_id'])
        if key in galaxy.web_message_requests:
            if galaxy.web_message_requests[key] != message:
                raise conflict('request_id_reused', 'This request ID was already used for a different message.')
            return
        for recipient, subject in ((target, 'PERSONAL MESSAGE FROM: %s' % sender.name),
                                   (sender, 'MESSAGE TO: %s' % target.name)):
            result = recipient.genMail({'fromEmpire': empire_id, 'round': galaxy.currentRound,
                                        'messageType': 'general', 'subject': subject, 'body': [text]})
            if result != 1:
                raise bad_request('message_failed', str(result))
        galaxy.web_message_requests[key] = dict(message)

    def send_message(self, account, game_id, message):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            original = self._galaxy(game)
            galaxy = pickle.loads(pickle.dumps(original))
            self._send_message(galaxy, member.empire_id, message)
            galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            self._galaxies[game_id] = galaxy
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._mail_view(galaxy, member.empire_id)

    def demo_send_message(self, message):
        with self.lock:
            galaxy = self._demo_galaxy()
            self._send_message(galaxy, '1', message)
            galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._mail_view(galaxy, '1')

    def mail(self, account, game_id):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state not in ('running', 'finished') or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not available.')
            return self._mail_view(self._galaxy(game), member.empire_id)

    def demo_mail(self):
        with self.lock:
            return self._mail_view(self._demo_galaxy(), '1')

    @staticmethod
    def _research_targets(empire):
        targets = getattr(empire, 'research_target_ids', None)
        if targets is None:
            legacy = getattr(empire, 'research_target_id', None)
            return [legacy] if legacy else []
        return list(dict.fromkeys(targets))

    @staticmethod
    def _research_view(galaxy, empire_id):
        empire = galaxy.empires[empire_id]
        orders = empire.getMyOrdersByRound('techOrders')
        points = {order['type']: int(order['value']) for order in orders.values()}
        return {'available_points': empire.rpAvail, 'used_points': empire.rpUsed,
                'target_id': next(iter(GameService._research_targets(empire)), None),
                'target_ids': GameService._research_targets(empire),
                'target_steps': {id: [tech.id for tech in GameService._research_frontier(empire, id)]
                                 for id in GameService._research_targets(empire)},
                'previous_allocations': getattr(empire, 'previous_research_allocations', {}),
                'technologies': [{'id': tech.id, 'completed': bool(tech.complete),
                                  'current_points': tech.currentPoints, 'ordered_points': points.get(tech.id, 0)}
                                 for tech in empire.techTree.values()]}

    @staticmethod
    def _research_frontier(empire, target_id):
        """Find currently available steps on a deterministic prerequisite path."""
        tree = empire.techTree
        def path(tech_id, visiting):
            tech = tree.get(tech_id)
            if tech is None or tech_id in visiting:
                return None
            if tech.complete:
                return set()
            remaining = max(0, tech.preTechNum - sum(bool(tree[p].complete) for p in tech.preTechs if p in tree))
            candidates = []
            for pre in tech.preTechs:
                if pre not in tree or tree[pre].complete:
                    continue
                branch = path(pre, visiting | {tech_id})
                if branch is not None:
                    candidates.append(branch)
            candidates.sort(key=lambda branch: (sum(max(0, tree[p].requiredPoints - tree[p].currentPoints) for p in branch), sorted(branch)))
            if len(candidates) < remaining:
                return None
            chosen = {tech_id}
            for branch in candidates[:remaining]:
                chosen.update(branch)
            return chosen
        selected = path(target_id, set())
        if selected is None:
            return []
        return sorted((tree[id] for id in selected if not tree[id].complete and
                       sum(bool(tree[p].complete) for p in tree[id].preTechs if p in tree) >= tree[id].preTechNum),
                      key=lambda tech: tech.id)

    @staticmethod
    def _auto_research(galaxy):
        for empire_id, empire in galaxy.empires.items():
            if empire_id == '0' or empire.ai or not empire.alive or empire.rpAvail <= 0:
                continue
            orders = empire.getMyOrdersByRound('techOrders')
            manual = any(int(order['value']) > 0 for order in orders.values())
            targets = GameService._research_targets(empire)
            by_id = {}
            if not manual:
                for target in targets:
                    for tech in GameService._research_frontier(empire, target):
                        by_id[tech.id] = tech
            candidates = [by_id[id] for id in sorted(by_id)]
            if not candidates:
                candidates = sorted((tech for tech in empire.techTree.values() if not tech.complete and
                    sum(bool(empire.techTree[p].complete) for p in tech.preTechs if p in empire.techTree) >= tech.preTechNum), key=lambda tech: tech.id)
            current = {order['type']: int(order['value']) for order in orders.values()}
            # calcResearch has 100 rolls; do not create more orders than it can resolve.
            slots = max(0, 100 - len(orders))
            limited = []
            for tech in candidates:
                if tech.id in current:
                    limited.append(tech)
                elif slots:
                    limited.append(tech)
                    slots -= 1
            candidates = limited
            room = {tech.id: max(0, tech.requiredPoints - tech.currentPoints - current.get(tech.id, 0)) for tech in candidates}
            planned = {tech.id: 0 for tech in candidates}
            points = empire.rpAvail
            while points > 0:
                active = [tech for tech in candidates if room[tech.id] > 0]
                if not active:
                    break
                share = max(1, points // len(active))
                for tech in active:
                    amount = min(share, room[tech.id], points)
                    room[tech.id] -= amount
                    planned[tech.id] += amount
                    points -= amount
            lines = []
            for tech in candidates:
                amount = planned[tech.id]
                if amount:
                    result = empire.genTechOrder({'type': tech.id, 'round': galaxy.currentRound, 'value': amount})
                    if result != 1:
                        raise ValueError('Automatic research for %s failed: %s' % (tech.name, result))
                    lines.append('%s: %s points' % (tech.name, amount))
            if empire.rpAvail:
                lines.append('%s points could not be allocated because no eligible technology has capacity.' % empire.rpAvail)
            if lines:
                empire.genMail({'fromEmpire': empire_id, 'round': galaxy.currentRound + 1,
                    'messageType': 'research', 'subject': 'Automatic research allocation, Round:%s' % galaxy.currentRound,
                    'body': lines})

    def research_target(self, account, game_id, target_ids, demo=False):
        with self.lock:
            if demo:
                galaxy = self._demo_galaxy()
                empire_id = '1'
                path = Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle'
            else:
                with self.db() as session:
                    game, member = self.member_game(session, account, game_id)
                    if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                        raise conflict('not_running', 'The galaxy game is not running.')
                    galaxy = self._galaxy(game)
                    empire_id = member.empire_id
                    path = self._galaxy_path(game_id)
            empire = galaxy.empires[empire_id]
            if not demo and empire.roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing research targets.')
            previous = set(self._research_targets(empire))
            target_ids = list(dict.fromkeys(target_ids))
            if any(id not in empire.techTree or (empire.techTree[id].complete and id not in previous) for id in target_ids):
                raise bad_request('invalid_research', 'Choose incomplete technologies as your targets.')
            empire.research_target_ids = target_ids
            empire.research_target_id = target_ids[0] if target_ids else None
            try:
                galaxies.save_galaxy(galaxy, path)
            except Exception:
                if not demo:
                    self._galaxies.pop(game_id, None)
                raise
            if not demo:
                with self.db() as session:
                    game = self._get(session, game_id)
                    self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._research_view(galaxy, empire_id)

    @staticmethod
    def _set_research(galaxy, empire_id, technology_id, points):
        empire = galaxy.empires[empire_id]
        technology = empire.techTree.get(technology_id)
        if technology is None:
            raise not_found('No such technology.')
        orders = empire.getMyOrdersByRound('techOrders')
        existing = next((int(order['value']) for order in orders.values() if order['type'] == technology_id), 0)
        if points > technology.requiredPoints - technology.currentPoints or points > empire.rpAvail + existing:
            raise bad_request('invalid_research', 'The allocation exceeds the available research points or technology cost.')
        change = points - existing
        if change:
            result = empire.genTechOrder({'type': technology_id, 'round': galaxy.currentRound, 'value': change})
            if result != 1:
                raise bad_request('invalid_research', str(result))
        return GameService._research_view(galaxy, empire_id)

    def research(self, account, game_id, technology_id=None, points=None):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            galaxy = self._galaxy(game)
            if technology_id is None:
                return self._research_view(galaxy, member.empire_id)
            if galaxy.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            result = self._set_research(galaxy, member.empire_id, technology_id, points)
            try:
                galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            except Exception:
                self._galaxies.pop(game_id, None)
                raise
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return result

    def demo_research(self, technology_id=None, points=None):
        with self.lock:
            galaxy = self._demo_galaxy()
            if technology_id is None:
                return self._research_view(galaxy, '1')
            result = self._set_research(galaxy, '1', technology_id, points)
            galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return result

    @staticmethod
    def _update_city_allocation(galaxy, empire_id, system_id, allocation):
        system = galaxy.systems.get(system_id)
        if system is None:
            raise not_found('No such system.')
        if len(allocation) != 3 or any(not isinstance(value, int) or value < 0 for value in allocation):
            raise bad_request('invalid_allocation', 'Enter a non-negative number of cities for each resource.')
        if system.myEmpireID != empire_id:
            raise bad_request('invalid_allocation', 'You are trying to update city production on a system not owned by you.')
        if sum(allocation) > system.cities:
            raise bad_request('invalid_allocation', 'Assigned cities cannot exceed the total number of cities.')
        if getattr(system, 'web_city_allocation_baseline_round', None) != galaxy.currentRound:
            system.web_city_allocation_baseline = list(system.cityIndustry)
            system.web_city_allocation_baseline_round = galaxy.currentRound
        system.web_city_allocation_draft = list(allocation)
        # An incomplete draft is persisted but never replaces a valid production allocation.
        if sum(allocation) == system.cities:
            result = system.updateCityIndustry(allocation)
            if result != 1:
                raise bad_request('invalid_allocation', str(result))

    def set_city_allocation(self, account, game_id, system_id, allocation):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.kind != 'galaxy' or game.state != 'running' or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not running.')
            galaxy = self._galaxy(game)
            if galaxy.empires[member.empire_id].roundComplete:
                raise conflict('turn_complete', 'Take back your turn before changing orders.')
            self._update_city_allocation(galaxy, member.empire_id, system_id, allocation)
            try:
                galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            except Exception:
                self._galaxies.pop(game_id, None)
                raise
            self.hub.publish({'type': 'game.updated', 'game_id': game_id}, {m.account_id for m in game.memberships})
            return self._map_view(galaxy, member.empire_id)

    def demo_city_allocation(self, system_id, allocation):
        with self.lock:
            galaxy = self._demo_galaxy()
            self._update_city_allocation(galaxy, '1', system_id, allocation)
            galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._map_view(galaxy, '1')

    def _demo_galaxy(self):
        """Load or create the shared sandbox while holding the game lock."""
        directory = Path(self.settings.data_dir) / 'demo-galaxy'
        initial = directory / 'initial.pickle'
        current = directory / 'galaxy.pickle'
        if not initial.exists():
            with self._gen_lock:
                galaxy = self.factory('2player-quickstart.map', 'COSMICA-DEMO', 1)
            galaxy.name = 'COSMICA-DEMO'
            galaxies.configure_empires(galaxy, {'1': 'demo'})
            galaxies.save_galaxy(galaxy, initial)
        if not current.exists():
            galaxies.save_galaxy(galaxies.load_galaxy(initial), current)
        return galaxies.load_galaxy(current)

    def demo_map(self):
        with self.lock:
            return self._map_view(self._demo_galaxy(), '1')

    def demo_reset(self):
        with self.lock:
            self._demo_galaxy()
            directory = Path(self.settings.data_dir) / 'demo-galaxy'
            galaxy = galaxies.load_galaxy(directory / 'initial.pickle')
            galaxies.save_galaxy(galaxy, directory / 'galaxy.pickle')
            shutil.rmtree(directory / 'battles', ignore_errors=True)
            return self._map_view(galaxy, '1')

    def demo_end_round(self):
        with self.lock:
            galaxy = self._demo_galaxy()
            result = self._recorded_galaxy_round(galaxy, Path(self.settings.data_dir) / 'demo-galaxy')
            if result != 1:
                raise conflict('round_failed', 'The demo round could not be completed: %s' % result)
            galaxies.save_galaxy(galaxy, Path(self.settings.data_dir) / 'demo-galaxy' / 'galaxy.pickle')
            return self._map_view(galaxy, '1')

    @staticmethod
    def _recorded_galaxy_round(galaxy, directory):
        """Stage recordings until the round succeeds; unpublished rounds stay inaccessible."""
        directory.mkdir(parents=True, exist_ok=True)
        round_number = galaxy.currentRound
        with tempfile.TemporaryDirectory(prefix='battle-stage-', dir=directory) as stage:
            from cosmica_server.multi_trade import process as process_multi_trade
            galaxy._web_battle_recording_dir = stage
            galaxy._web_multi_trade_process = process_multi_trade
            try:
                try:
                    GameService._auto_research(galaxy)
                    for empire_id, empire in galaxy.empires.items():
                        if empire_id != '0' and not empire.ai:
                            empire.previous_research_allocations = {
                                order['type']: int(order['value'])
                                for order in empire.getMyOrdersByRound('techOrders').values()
                                if int(order['value']) > 0}
                except Exception as exc:
                    log.exception('Automatic research failed in round %s', round_number)
                    return 'Automatic research failed: %s' % exc
                result = galaxy.endRound()
            finally:
                del galaxy._web_battle_recording_dir
                del galaxy._web_multi_trade_process
            if result == 1:
                root = directory / 'battles'
                root.mkdir(exist_ok=True)
                destination = root / str(round_number)
                if destination.exists():
                    shutil.rmtree(destination)
                # Move each finished battle, leaving the temporary directory itself for cleanup.
                destination.mkdir()
                for item in Path(stage).iterdir():
                    if (item / 'metadata.json').is_file():
                        shutil.move(str(item), str(destination / item.name))
            return result

    @staticmethod
    def _battle_history(galaxy, empire_id, directory):
        root = directory / 'battles'
        visible = set(galaxy.empires[empire_id].myShipBattles)
        battles = []
        if root.is_dir():
            for metadata_path in root.glob('*/*/metadata.json'):
                try:
                    with metadata_path.open() as source:
                        meta = json.load(source)
                    if (str(meta['id']) in visible and empire_id in meta['participants'] and
                            meta['round'] < galaxy.currentRound and (metadata_path.parent / 'recording.json.gz').is_file()):
                        battles.append(meta)
                except (OSError, ValueError, KeyError, TypeError):
                    log.warning('Skipping invalid battle metadata %s', metadata_path)
        return sorted(battles, key=lambda battle: (battle['round'], int(battle['id'])), reverse=True)

    def galaxy_battles(self, account, game_id, battle_id=None, file=None):
        with self.lock, self.db() as s:
            game, member = self.member_game(s, account, game_id)
            if game.kind != 'galaxy' or game.state not in ('running', 'finished') or member.empire_id is None:
                raise conflict('not_running', 'The galaxy game is not available.')
            return self._battle_access(self._galaxy(game), member.empire_id, self._game_dir(game_id), battle_id, file)

    def demo_battles(self, battle_id=None, file=None):
        with self.lock:
            return self._battle_access(self._demo_galaxy(), '1', Path(self.settings.data_dir) / 'demo-galaxy', battle_id, file)

    def _battle_access(self, galaxy, empire_id, directory, battle_id, file):
        battles = self._battle_history(galaxy, empire_id, directory)
        if battle_id is None:
            return battles
        battle = next((row for row in battles if row['id'] == battle_id), None)
        if battle is None:
            raise not_found('Battle is unavailable.')
        if file == 'recording':
            return directory / 'battles' / str(battle['round']) / battle['id'] / 'recording.json.gz'
        if file == 'rules':
            return self.arena.rules_file(battle['rules_version'])
        return battle

    def list_games(self, account, all_games=False):
        with self.db() as s:
            games = s.scalars(select(Game).order_by(Game.created_at.desc()).options(
                selectinload(Game.memberships).selectinload(Membership.account), selectinload(Game.codes))).all()
            out = []
            for g in games:
                mine = any(m.account_id == account.id for m in g.memberships)
                if all_games and account.is_admin or mine or g.state == 'open':
                    out.append(self.view(g, account))
            return out

    def view(self, game, account):
        """What `account` may see of a game. The code and the last error are for admins; nicknames only, no emails."""
        galaxy = self._galaxies.get(game.id) if game.state == 'running' and game.kind == 'galaxy' else None
        if game.state == 'running' and game.kind == 'galaxy' and galaxy is None:
            with self.lock:
                galaxy = self._galaxy(game)
        arena_ready = None
        if game.kind == 'arena' and game.state == 'running':
            with self.db() as s2:
                arena_ready = self.arena.ready_map(s2, game)
        players = []
        mine = None
        for m in game.memberships:
            ready = None
            if arena_ready is not None:
                ready = bool(arena_ready.get(m.account_id))
            elif galaxy is not None and m.empire_id in galaxy.empires:
                ready = galaxy.empires[m.empire_id].roundComplete == 1
            you = m.account_id == account.id
            if you:
                mine = m.empire_id
            players.append({'nickname': m.account.nickname, 'ready': ready, 'is_you': you,
                            'account_id': m.account_id if account.is_admin else None})
        return {
            'id': game.id, 'name': game.name, 'kind': game.kind, 'state': game.state, 'map': game.map_name,
            'max_players': game.max_players, 'player_count': len(game.memberships),
            'round': game.current_round, 'round_length_minutes': game.round_length_minutes,
            'round_ends_at': game.round_ends_at, 'created_at': game.created_at, 'started_at': game.started_at,
            'players': players, 'joined': any(p['is_you'] for p in players), 'my_empire_id': mine,
            'settings': json.loads(game.settings_json or '{}'),
            'code': self.active_code(game) if account.is_admin else None,
            'last_error': game.last_error if account.is_admin else None,
        }

    # ---- creating and joining -----------------------------------------------------------------------------------
    def create_game(self, account, name, kind, map_name, max_players, round_length_minutes, settings):
        name = (name or '').strip()
        if not 1 <= len(name) <= 60:
            raise bad_request('invalid_name', 'A game name has 1 to 60 characters.')
        if kind not in KINDS:
            raise bad_request('invalid_kind', 'The kind must be galaxy or arena.')
        if not 1 <= round_length_minutes <= 60 * 24 * 14:
            raise bad_request('invalid_round_length', 'A round lasts 1 minute to 14 days.')
        if kind == 'galaxy':
            found = [m for m in self._maps if m['file'] == map_name]
            if not found:
                raise bad_request('invalid_map', 'Unknown map.')
            max_players = found[0]['max_players']
        else:
            map_name = None
            if not 2 <= (max_players or 0) <= 8:
                raise bad_request('invalid_players', 'An Arena game has 2 to 8 players.')
            settings = normalize_settings(settings)
        with self.lock, self.db() as s:
            game_id = new_id()
            game = Game(id=game_id, name=name, kind=kind, map_name=map_name, max_players=max_players,
                        round_length_minutes=round_length_minutes, settings_json=json.dumps(settings or {}),
                        created_by=account.id, galaxy_name='COSMICA-' + game_id[:8])
            s.add(game)
            s.flush()
            self._make_code(s, game)
            s.commit()
            return self.view(self._get(s, game.id), account)

    def add_member(self, s, game, account):
        """Add `account` to an open game (used by join and by registering with a game code)."""
        if game.state != 'open':
            raise conflict('game_started', 'The game has already started.')
        if any(m.account_id == account.id for m in game.memberships):
            raise conflict('already_joined', 'You are already in this game.')
        if len(game.memberships) >= game.max_players:
            raise conflict('game_full', 'The game is full.')
        game.memberships.append(Membership(account_id=account.id, account=account))
        if len(game.memberships) >= game.max_players:
            for c in game.codes:                 # a full game takes no more codes
                if c.revoked_at is None:
                    c.revoked_at = utcnow()

    def join(self, account, game_id):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            if not self._visible(game, account):
                raise not_found('No such game.')
            self.add_member(s, game, account)
            s.commit()
            self.announce_players(game, 'player.joined')
            return self.view(game, account)

    def leave(self, account, game_id):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.state != 'open':
                raise conflict('game_started', 'You can only leave before the game starts.')
            audience = {m.account_id for m in game.memberships}
            game.memberships.remove(member)
            s.flush()
            s.commit()
            self.hub.publish({'type': 'player.left', 'game_id': game.id}, audience)
            return self.view(game, account)

    def announce_players(self, game, kind):
        """Tell the game's players (and the admins) that the player list changed."""
        self.hub.publish({'type': kind, 'game_id': game.id}, {m.account_id for m in game.memberships})

    # ---- starting a galaxy game ---------------------------------------------------------------------------------
    def start_game(self, game_id, background=True):
        """open -> starting -> running. The galaxy is generated in a thread; 'game.started' is sent when it is ready."""
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            if game.state != 'open':
                raise conflict('game_started', 'The game has already started.')
            if game.kind == 'arena':
                self.arena.start(s, game)
                for c in game.codes:
                    if c.revoked_at is None:
                        c.revoked_at = utcnow()
                s.commit()
                self.hub.publish({'type': 'game.started', 'game_id': game_id, 'round': 1},
                                 {m.account_id for m in game.memberships})
                return
            members = sorted(game.memberships, key=lambda m: m.joined_at)
            if not members:
                raise conflict('no_players', 'A game needs at least one player to start.')
            for i, m in enumerate(members, start=1):
                m.empire_id = str(i)
            game.state = 'starting'
            game.last_error = None
            for c in game.codes:
                if c.revoked_at is None:
                    c.revoked_at = utcnow()
            s.commit()
        if background:
            threading.Thread(target=self._generate, args=(game_id,), name='generate-' + game_id[:8], daemon=True).start()
        else:
            self._generate(game_id)

    def _generate(self, game_id):
        try:
            with self.db() as s:
                game = self._get(s, game_id)
                map_file, name = game.map_name, game.galaxy_name
                assignments = {m.empire_id: m.account_id for m in game.memberships}
                audience = set(assignments.values())
                minutes = game.round_length_minutes
            with self._gen_lock:
                galaxy = self.factory(map_file, name, len(assignments))
            galaxy.name = name
            galaxy.maxHoursLeft = galaxy.currentHoursLeft = max(1, minutes // 60)
            galaxies.configure_empires(galaxy, assignments)
            with self.lock, self.db() as s:
                game = self._get(s, game_id)
                galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
                self._galaxies[game_id] = galaxy
                game.state = 'running'
                game.started_at = utcnow()
                game.current_round = galaxy.currentRound
                game.round_ends_at = utcnow() + timedelta(minutes=minutes)
                s.commit()
            self.hub.publish({'type': 'game.started', 'game_id': game_id, 'round': galaxy.currentRound}, audience)
        except Exception as e:
            log.exception('starting game %s failed', game_id)
            with self.lock, self.db() as s:
                game = s.get(Game, game_id)
                if game is not None:
                    game.state = 'open'
                    game.last_error = 'Starting failed: %s' % e
                    for m in game.memberships:
                        m.empire_id = None
                    self._make_code(s, game)
                    s.commit()

    # ---- ending and deleting ------------------------------------------------------------------------------------
    def end_game(self, game_id):
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            if game.state not in ('open', 'running'):
                raise conflict('bad_state', 'The game is not open or running.')
            audience = {m.account_id for m in game.memberships}
            game.state = 'finished'
            game.finished_at = utcnow()
            game.round_ends_at = None
            for c in game.codes:
                if c.revoked_at is None:
                    c.revoked_at = utcnow()
            s.commit()
            self.hub.publish({'type': 'game.ended', 'game_id': game_id}, audience)

    def delete_game(self, game_id):
        """The galaxy folder is moved to data/trash, not deleted."""
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            if game.state == 'starting':
                raise conflict('bad_state', 'Wait until the game has finished starting.')
            s.delete(game)
            s.commit()
        self._galaxies.pop(game_id, None)
        folder = self._game_dir(game_id)
        if folder.exists():
            trash = Path(self.settings.data_dir) / 'trash'
            trash.mkdir(parents=True, exist_ok=True)
            folder.rename(trash / ('%s-%s' % (game_id, utcnow().strftime('%Y%m%d%H%M%S'))))

    # ---- rounds -------------------------------------------------------------------------------------------------
    def set_ready(self, account, game_id, ready=True):
        """The player's turn is done (or not done). The round ends when every living human is done."""
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            if member is None:
                raise not_found('You are not in this game.')
            if game.state != 'running':
                raise conflict('not_running', 'The game is not running.')
            if game.kind == 'arena':
                self.arena.set_ready(s, game, account, bool(ready))
                audience = {m.account_id for m in game.memberships}
                self.hub.publish({'type': 'player.ready', 'game_id': game_id, 'nickname': account.nickname, 'ready': bool(ready)},
                                 audience)
                s.commit()
                if ready and self.arena.everyone_ready(s, game):
                    self.end_round(game_id, 'everyone done')
                    s.refresh(game)
                return self.view(game, account)
            galaxy = self._galaxy(game)
            empire = galaxy.empires[member.empire_id]
            if empire.alive != 1:
                raise conflict('eliminated', 'Your empire is gone.')
            empire.roundComplete = 1 if ready else 0
            galaxies.save_galaxy(galaxy, self._galaxy_path(game_id))
            audience = {m.account_id for m in game.memberships}
            self.hub.publish({'type': 'player.ready', 'game_id': game_id, 'nickname': account.nickname, 'ready': bool(ready)},
                             audience)
            if ready and self._everyone_done(galaxy):
                self.end_round(game_id, 'everyone done')
                game = self._get(s, game_id)
                s.refresh(game)
            return self.view(game, account)

    @staticmethod
    def _everyone_done(galaxy):
        humans = [e for eid, e in galaxy.empires.items() if eid != '0' and e.ai == 0 and e.alive == 1]
        return bool(humans) and all(e.roundComplete == 1 for e in humans)

    def end_round(self, game_id, reason='forced'):
        """Process the round: save, back up, game rules and battles (in the Node engine), save, next deadline."""
        with self.lock, self.db() as s:
            game = self._get(s, game_id)
            if game.state != 'running':
                raise conflict('not_running', 'The game is not running.')
            if game.kind == 'arena':
                return self._end_arena_round(s, game, reason)
            galaxy = self._galaxy(game)
            path = self._galaxy_path(game_id)
            galaxies.save_galaxy(galaxy, path)
            old_round = galaxy.currentRound
            galaxies.copy_file(path, path.parent / 'backups' / ('round-%d.pickle' % old_round))
            self._prune(path.parent / 'backups', 'round-*.pickle')
            result = self._recorded_galaxy_round(galaxy, path.parent)
            now = utcnow()
            if result != 1:
                log.error('endRound failed in game %s: %s', game_id, result)
                self._galaxies.pop(game_id, None)           # the state in memory is half processed; use the saved one
                game.last_error = 'Round %d failed: %s' % (old_round, result)
                game.round_ends_at = now + timedelta(minutes=game.round_length_minutes)
                s.commit()
                return False
            galaxies.save_galaxy(galaxy, path)
            game.current_round = galaxy.currentRound
            game.round_ends_at = now + timedelta(minutes=game.round_length_minutes)
            game.last_error = None
            s.commit()
            self._backup_database(game.current_round)
            self.hub.publish({'type': 'round.ended', 'game_id': game_id, 'round': game.current_round, 'reason': reason,
                              'round_ends_at': game.round_ends_at.isoformat()}, {m.account_id for m in game.memberships})
            return True

    def _end_arena_round(self, s, game, reason):
        audience = {m.account_id for m in game.memberships}
        try:
            fought, finished = self.arena.fight_round(s, game)
        except Exception as e:
            log.exception('arena round failed in game %s', game.id)
            s.rollback()
            game = self._get(s, game.id)
            game.last_error = 'Round %d failed: %s' % (game.current_round, e)
            game.round_ends_at = utcnow() + timedelta(minutes=game.round_length_minutes)
            s.commit()
            return False
        s.commit()
        self._backup_database(fought)
        self.hub.publish({'type': 'round.ended', 'game_id': game.id, 'round': game.current_round, 'fought_round': fought,
                          'reason': reason, 'finished': finished,
                          'round_ends_at': game.round_ends_at.isoformat() if game.round_ends_at else None}, audience)
        if finished:
            self.hub.publish({'type': 'game.ended', 'game_id': game.id}, audience)
        return True

    def member_game(self, s, account, game_id):
        """The game, and `account`'s membership of it. 404 for a game the account is not in."""
        game = self._get(s, game_id)
        member = next((m for m in game.memberships if m.account_id == account.id), None)
        if member is None:
            raise not_found('You are not in this game.')
        return game, member

    def force_end_round(self, game_id):
        if not self.end_round(game_id, 'forced by an admin'):
            raise ApiError(500, 'round_failed', 'The round could not be processed; the game was left as it was.')

    def check_rounds(self, now=None):
        """Run every minute: end rounds past their deadline and send the deadline warnings."""
        now = now or utcnow()
        with self.db() as s:
            due = [(g.id, g.round_ends_at, g.current_round, g.warned_round) for g in
                   s.scalars(select(Game).where(Game.state == 'running'))]
        warn = timedelta(minutes=self.settings.warn_minutes)
        for game_id, ends, rnd, warned in due:
            if ends is None:
                continue
            try:
                if now >= ends:
                    self.end_round(game_id, 'deadline')
                elif ends - now <= warn and warned != rnd:
                    with self.lock, self.db() as s:
                        game = self._get(s, game_id)
                        game.warned_round = rnd
                        s.commit()
                        self.hub.publish({'type': 'round.deadline', 'game_id': game_id, 'round': rnd,
                                          'round_ends_at': ends.isoformat()}, {m.account_id for m in game.memberships})
            except Exception:
                log.exception('round check failed for game %s', game_id)

    # ---- backups ------------------------------------------------------------------------------------------------
    @staticmethod
    def _prune(folder, pattern):
        files = sorted(Path(folder).glob(pattern), key=lambda p: p.stat().st_mtime)
        for old in files[:-BACKUPS_KEPT]:
            old.unlink()

    def _backup_database(self, round_number):
        """SQLite's online backup at each round end (the galaxies are copied in end_round)."""
        if not str(self.sql_engine.url).startswith('sqlite'):
            return
        folder = Path(self.settings.data_dir) / 'backups'
        folder.mkdir(parents=True, exist_ok=True)
        try:
            backup_sqlite(self.sql_engine, folder / ('accounts-%s-r%d.sqlite3' % (utcnow().strftime('%Y%m%d%H%M%S'), round_number)))
            self._prune(folder, 'accounts-*.sqlite3')
        except Exception:
            log.exception('database backup failed')
