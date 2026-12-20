"""The Arena: design libraries, fleets, and the rounds. Called by GameService (which owns the lock, the database sessions and
the event hub); there is no web code in here and no galaxy: an Arena game is designs, fleets and one free-for-all battle per
round, fought by the battle engine.

Hidden information: a player's fleet is only ever returned to its owner until the round has been fought. The game keeps its own
copy of every design a fleet uses (taken when the fleet is saved), so editing the library afterwards changes nothing."""
import gzip
import json
import logging
import secrets
from datetime import timedelta
from pathlib import Path

from sqlalchemy import func, select

from anw.war import engineio

from . import arena_fight as fight
from .arena_lab import get_lab, normalize_quads
from .arena_stock import StockDesigns, is_stock
from .errors import ApiError, bad_request, conflict, not_found
from .models import ArenaFleet, ArenaRound, Design, new_id, utcnow

log = logging.getLogger('cosmica.arena')

DEFAULT_SETTINGS = {'budget': 1000, 'rounds': 3, 'captain_rank': 'Lieutenant', 'flagship_rank': 'Commander'}
MAX_LIBRARY = 100             # designs per account
MAX_SHIPS = 150               # ships in one fleet
ENGINE_TIMEOUT = 600
QUADS = ('fore', 'aft', 'port', 'star')


def normalize_settings(raw):
    """The Arena options of a new game, with defaults. Raises a 400 for anything out of range."""
    settings = dict(DEFAULT_SETTINGS)
    unknown = set(raw or {}) - set(DEFAULT_SETTINGS)
    if unknown:
        raise bad_request('invalid_settings', 'Unknown Arena option: %s.' % ', '.join(sorted(unknown)))
    settings.update(raw or {})
    budget, rounds = settings['budget'], settings['rounds']
    if isinstance(budget, bool) or not isinstance(budget, (int, float)) or not 10 <= budget <= 100000:
        raise bad_request('invalid_settings', 'The budget is a Battle Value from 10 to 100,000.')
    if isinstance(rounds, bool) or not isinstance(rounds, int) or not 1 <= rounds <= 30:
        raise bad_request('invalid_settings', 'An Arena game has 1 to 30 rounds.')
    for key in ('captain_rank', 'flagship_rank'):
        if settings[key] not in fight.RANK_EXPERIENCE:
            raise bad_request('invalid_settings', '%s must be one of %s.' % (key, ', '.join(fight.RANKS)))
    return settings


def _spec_json(quads):
    return json.dumps(quads, sort_keys=True, separators=(',', ':'))


_full_quads = normalize_quads


class ArenaService:
    def __init__(self, games):
        self.games = games
        self.settings = games.settings
        self.lab = get_lab(games.game_data_dir)
        self.stock = StockDesigns(games.game_data_dir, self.lab)
        self.rules = engineio.build_rules(self.lab.galaxy)
        self._captain_names = None
        self._checks = {}               # spec json -> check result (a cache)

    @property
    def db(self):
        return self.games.db

    @property
    def lock(self):
        return self.games.lock

    @property
    def rules_dir(self):
        return Path(self.settings.data_dir).resolve() / 'rules'

    def startup(self):
        engineio.write_rules(self.rules, str(self.rules_dir))

    def captain_names(self):
        if self._captain_names is None:
            text = (Path(self.games.game_data_dir) / 'captain_names.txt').read_text(errors='replace')
            self._captain_names = sorted(set(text.split())) or ['smith']
        return self._captain_names

    # ---- checking and describing designs --------------------------------------------------------------------------
    def check(self, spec):
        key = json.dumps(spec, sort_keys=True)
        hit = self._checks.get(key)
        if hit is None:
            hit = self.lab.check(spec)
            if len(self._checks) > 3000:
                self._checks.clear()
            self._checks[key] = hit
        return hit

    def _spec(self, kind, name, hull, quads):
        return {'kind': kind, 'name': name, 'hull': hull, 'quads': _full_quads(quads)}

    def _hull_info(self, kind, hull_id):
        hull = self.lab.hull(kind, hull_id)
        return (hull.name, hull.abr) if hull is not None else ('?', '?')

    def _design_out(self, ref, spec, stock=None, with_stats=False):
        result = self.check(spec)
        hull_name, hull_abr = self._hull_info(spec['kind'], spec['hull'])
        out = {'id': ref, 'name': spec['name'], 'kind': spec['kind'], 'hull': spec['hull'], 'hull_name': hull_name,
               'hull_abr': hull_abr, 'stock': stock is not None, 'quads': spec['quads'],
               'role': stock['role'] if stock else None, 'description': stock['description'] if stock else None,
               'battle_value': result['stats']['battle_value'] if result['ok'] else None,
               'ok': result['ok'], 'errors': result['errors'], 'warnings': result['warnings'],
               'stats': result['stats'] if with_stats else None}
        return out

    def _row_spec(self, row):
        return {'kind': row.kind, 'name': row.name, 'hull': row.hull, 'quads': _full_quads(json.loads(row.quads_json))}

    # ---- the library ------------------------------------------------------------------------------------------------
    def catalog(self):
        if not hasattr(self, '_catalog'):
            self._catalog = self.lab.catalog()
        return self._catalog

    def list_designs(self, account):
        out = [self._design_out(d['id'], d['spec'], stock=d, with_stats=True) for d in self.stock.all()]
        with self.db() as s:
            rows = s.scalars(select(Design).where(Design.account_id == account.id).order_by(Design.name, Design.created_at)).all()
            out += [self._design_out(r.id, self._row_spec(r), with_stats=True) for r in rows]
        return out

    def get_design(self, account, ref):
        spec, stock = self._lookup(account.id, ref)
        return self._design_out(ref, spec, stock=stock, with_stats=True)

    def _lookup(self, account_id, ref, s=None):
        """(spec, stock record or None) of a design the account may use. Raises 404."""
        if is_stock(ref):
            d = self.stock.get(ref)
            if d is None:
                raise not_found('No such design.')
            return d['spec'], d
        own = s is not None
        s = s or self.db()
        try:
            row = s.get(Design, ref)
            if row is None or row.account_id != account_id:
                raise not_found('No such design.')
            return self._row_spec(row), None
        finally:
            if not own:
                s.close()

    def _fix_up(self, account_id, spec, s):
        """Check a spec for saving: the game's rules, and that every launcher's drone is a drone design the account can use."""
        result = self.check(spec)
        errors = list(result['errors'])
        for q in spec['quads'].values():
            for w in q['weapons']:
                ref = w.get('drone')
                if ref:
                    try:
                        drone_spec, _ = self._lookup(account_id, ref, s)
                    except ApiError:
                        errors.append('The drone design %s does not exist.' % ref)
                        continue
                    if drone_spec['kind'] != 'drone':
                        errors.append('The launcher needs a drone design; %s is a ship.' % drone_spec['name'])
                    elif not self.check(drone_spec)['ok']:
                        errors.append('The drone design %s is not valid.' % drone_spec['name'])
        if errors:
            raise ApiError(422, 'invalid_design', ' '.join(errors))
        return result

    def check_spec(self, account, spec):
        """The live check of the designer: errors and warnings, price and numbers, without saving anything."""
        spec = self._spec(spec['kind'], spec['name'], spec['hull'], spec['quads'])
        result = dict(self.check(spec))
        errors = list(result['errors'])
        with self.db() as s:
            for q in spec['quads'].values():
                for w in q['weapons']:
                    ref = w.get('drone')
                    if ref:
                        try:
                            drone_spec, _ = self._lookup(account.id, ref, s)
                            if drone_spec['kind'] != 'drone':
                                errors.append('The launcher needs a drone design; %s is a ship.' % drone_spec['name'])
                        except ApiError:
                            errors.append('The drone design %s does not exist.' % ref)
        result['errors'] = errors
        result['ok'] = result['ok'] and not errors
        return result

    def create_design(self, account, body):
        spec = self._spec(body['kind'], body['name'].strip(), body['hull'], body['quads'])
        if not spec['name']:
            raise bad_request('invalid_name', 'A design needs a name.')
        with self.lock, self.db() as s:
            count = s.scalar(select(func.count()).select_from(Design).where(Design.account_id == account.id))
            if count >= MAX_LIBRARY:
                raise conflict('library_full', 'Your library holds %d designs; delete some first.' % MAX_LIBRARY)
            self._fix_up(account.id, spec, s)
            row = Design(account_id=account.id, name=spec['name'], kind=spec['kind'], hull=spec['hull'],
                         quads_json=_spec_json(spec['quads']))
            s.add(row)
            s.commit()
            return self._design_out(row.id, spec, with_stats=True)

    def update_design(self, account, ref, body):
        if is_stock(ref):
            raise ApiError(403, 'stock_design', 'A stock design cannot be changed; copy it first.')
        spec = self._spec(body['kind'], body['name'].strip(), body['hull'], body['quads'])
        with self.lock, self.db() as s:
            row = s.get(Design, ref)
            if row is None or row.account_id != account.id:
                raise not_found('No such design.')
            if row.kind != spec['kind']:
                raise bad_request('invalid_kind', 'A ship design cannot become a drone design.')
            self._fix_up(account.id, spec, s)
            row.name, row.hull, row.quads_json, row.updated_at = spec['name'], spec['hull'], _spec_json(spec['quads']), utcnow()
            s.commit()
            return self._design_out(row.id, spec, with_stats=True)

    def duplicate_design(self, account, ref):
        spec, _ = self._lookup(account.id, ref)
        with self.lock, self.db() as s:
            count = s.scalar(select(func.count()).select_from(Design).where(Design.account_id == account.id))
            if count >= MAX_LIBRARY:
                raise conflict('library_full', 'Your library holds %d designs; delete some first.' % MAX_LIBRARY)
            copy = dict(spec, name=('Copy of ' + spec['name'])[:40])
            row = Design(account_id=account.id, name=copy['name'], kind=copy['kind'], hull=copy['hull'],
                         quads_json=_spec_json(copy['quads']))
            s.add(row)
            s.commit()
            return self._design_out(row.id, copy, with_stats=True)

    def delete_design(self, account, ref):
        if is_stock(ref):
            raise ApiError(403, 'stock_design', 'A stock design cannot be deleted.')
        with self.lock, self.db() as s:
            row = s.get(Design, ref)
            if row is None or row.account_id != account.id:
                raise not_found('No such design.')
            if row.kind == 'drone':
                users = [r.name for r in s.scalars(select(Design).where(Design.account_id == account.id, Design.kind == 'ship'))
                         if ref in _spec_json(json.loads(r.quads_json))]
                if users:
                    raise conflict('design_in_use', 'Launchers on %s use this drone design.' % ', '.join(sorted(users)))
            s.delete(row)
            s.commit()

    # ---- export and import ------------------------------------------------------------------------------------------
    def export_designs(self, account, refs=None):
        """Own designs (all of them, or the named ones) plus the own drone designs their launchers use, in a file that does
        not depend on this server's ids: designs refer to their drones by a key in the file. Stock drones are kept as stock:XXX."""
        with self.db() as s:
            rows = {r.id: r for r in s.scalars(select(Design).where(Design.account_id == account.id))}
            wanted = list(rows) if not refs else refs
            for ref in wanted:
                if ref not in rows:
                    raise not_found('No such design: %s.' % ref)
            ordered = []

            def add(ref):
                if ref in rows and ref not in ordered:
                    for q in json.loads(rows[ref].quads_json).values():
                        for w in q['weapons']:
                            if w.get('drone'):
                                add(w['drone'])
                    ordered.append(ref)

            for ref in wanted:
                add(ref)
            keys = {ref: 'd%d' % i for i, ref in enumerate(ordered, start=1)}
            designs = []
            for ref in ordered:
                spec = self._row_spec(rows[ref])
                for q in spec['quads'].values():
                    for w in q['weapons']:
                        if w['drone'] and w['drone'] in keys:
                            w['drone'] = keys[w['drone']]
                designs.append({'key': keys[ref], 'kind': spec['kind'], 'name': spec['name'], 'hull': spec['hull'], 'quads': spec['quads']})
        return {'format': 'cosmica-designs', 'version': 1, 'designs': designs}

    def import_designs(self, account, body):
        """Every design in the file is checked by the game's rules first; one bad design rejects the whole file with the reasons."""
        from .schemas import DesignIn
        from pydantic import ValidationError
        entries = body['designs']
        problems = []
        parsed = []
        seen = set()
        for i, raw in enumerate(entries, start=1):
            try:
                key = raw.get('key')
                if not isinstance(key, str) or not key or len(key) > 20 or key in seen or is_stock(key):
                    raise ValueError('needs its own short "key"')
                seen.add(key)
                model = DesignIn.model_validate({k: v for k, v in raw.items() if k != 'key'})
            except (ValidationError, ValueError, AttributeError) as e:
                first = e.errors()[0] if isinstance(e, ValidationError) and e.errors() else None
                reason = ('%s: %s' % ('.'.join(str(p) for p in first['loc']), first['msg'])) if first else str(e)
                problems.append('Design %d: %s' % (i, reason))
                continue
            parsed.append((key, model.model_dump()))
        for key, d in parsed:
            for q in d['quads'].values():
                for w in q['weapons']:
                    ref = w.get('drone')
                    if ref and not is_stock(ref) and ref not in seen:
                        problems.append('Design "%s": the drone "%s" is not in the file.' % (d['name'], ref))
        if not problems:
            for key, d in parsed:
                spec = self._spec(d['kind'], d['name'].strip(), d['hull'], d['quads'])
                result = self.check(spec)
                if not result['ok']:
                    problems.append('Design "%s": %s' % (d['name'], ' '.join(result['errors'])))
        kinds = {key: d['kind'] for key, d in parsed}
        for key, d in parsed:
            for q in d['quads'].values():
                for w in q['weapons']:
                    ref = w.get('drone')
                    if ref and ref in kinds and kinds[ref] != 'drone':
                        problems.append('Design "%s": "%s" is not a drone design.' % (d['name'], ref))
                    if ref and is_stock(ref) and (self.stock.get(ref) is None or self.stock.get(ref)['kind'] != 'drone'):
                        problems.append('Design "%s": %s is not a stock drone.' % (d['name'], ref))
        if problems:
            raise ApiError(422, 'invalid_import', ' '.join(problems[:8]))
        with self.lock, self.db() as s:
            count = s.scalar(select(func.count()).select_from(Design).where(Design.account_id == account.id))
            if count + len(parsed) > MAX_LIBRARY:
                raise conflict('library_full', 'Importing %d designs would pass the limit of %d.' % (len(parsed), MAX_LIBRARY))
            made = {}
            rows = []
            order = sorted(parsed, key=lambda p: p[1]['kind'] != 'drone')          # drones first: ships point at them
            for key, d in order:
                quads = _full_quads(d['quads'])
                for q in quads.values():
                    for w in q['weapons']:
                        if w['drone'] and w['drone'] in made:
                            w['drone'] = made[w['drone']]
                row = Design(account_id=account.id, name=d['name'].strip(), kind=d['kind'], hull=d['hull'], quads_json=_spec_json(quads))
                s.add(row)
                s.flush()
                made[key] = row.id
                rows.append(row)
            s.commit()
            return [self._design_out(r.id, self._row_spec(r), with_stats=False) for r in rows]

    # ---- fleets -----------------------------------------------------------------------------------------------------
    def _snapshot(self, account_id, ref, s, kind=None):
        """The game's copy of a design (and the drone designs it launches, one level)."""
        spec, stock = self._lookup(account_id, ref, s)
        result = self.check(spec)
        if not result['ok']:
            raise ApiError(422, 'invalid_design', '%s is not a valid design: %s' % (spec['name'], ' '.join(result['errors'])))
        if kind and spec['kind'] != kind:
            raise ApiError(422, 'invalid_design', '%s is a %s design.' % (spec['name'], spec['kind']))
        stats = result['stats']
        return {'name': spec['name'], 'kind': spec['kind'], 'hull': spec['hull'], 'hull_abr': self._hull_info(spec['kind'], spec['hull'])[1],
                'quads': spec['quads'], 'bv': stats['battle_value'], 'comps': stats['comps'], 'max_hp': stats['max_hp']}

    def _get_fleet_row(self, s, game_id, account_id, round_number):
        return s.get(ArenaFleet, (game_id, account_id, round_number))

    def save_fleet(self, account, game_id, body):
        with self.lock, self.db() as s:
            game, member = self.games.member_game(s, account, game_id)
            self._require_running_arena(game)
            row = self._get_fleet_row(s, game.id, account.id, game.current_round)
            if row is not None and row.ready:
                raise conflict('fleet_locked', 'Your fleet is ready. Take Ready back to change it.')
            merged = {}
            for e in body['entries']:
                merged[e['design_id']] = merged.get(e['design_id'], 0) + e['count']
            entries = [{'ref': ref, 'count': count} for ref, count in merged.items()]
            if body.get('flagship') and body['flagship'] not in merged:
                raise bad_request('invalid_flagship', 'The flagship must be one of the designs in the fleet.')
            designs = {}
            for entry in entries:
                designs[entry['ref']] = self._snapshot(account.id, entry['ref'], s, kind='ship')
                for q in designs[entry['ref']]['quads'].values():
                    for w in q['weapons']:
                        if w.get('drone') and w['drone'] not in designs:
                            designs[w['drone']] = self._snapshot(account.id, w['drone'], s, kind='drone')
            ships = sum(e['count'] for e in entries)
            if ships > MAX_SHIPS:
                raise bad_request('too_many_ships', 'A fleet has at most %d ships.' % MAX_SHIPS)
            budget = normalize_settings(json.loads(game.settings_json))['budget']
            total = round(sum(e['count'] * designs[e['ref']]['bv'] for e in entries), 1)
            if total > budget + 1e-9:
                raise bad_request('over_budget', 'The fleet is worth %.1f; the limit is %g.' % (total, budget))
            if row is None:
                row = ArenaFleet(game_id=game.id, account_id=account.id, round=game.current_round)
                s.add(row)
            row.entries_json = json.dumps(entries)
            row.flagship = body.get('flagship') or None
            row.designs_json = json.dumps(designs)
            row.ready = False
            row.updated_at = utcnow()
            s.commit()
            return self._fleet_out(row, account.id, s)

    def _fleet_out(self, row, account_id, s):
        designs = json.loads(row.designs_json)
        entries = json.loads(row.entries_json)
        out = []
        for e in entries:
            d = designs[e['ref']]
            try:
                current, _ = self._lookup(account_id, e['ref'], s)
                stale = _spec_json(current['quads']) != _spec_json(d['quads']) or current['name'] != d['name']
            except ApiError:
                stale = True
            out.append({'design_id': e['ref'], 'name': d['name'], 'hull_abr': d['hull_abr'], 'count': e['count'],
                        'battle_value': d['bv'], 'stale': stale})
        return {'entries': out, 'flagship': row.flagship, 'ready': bool(row.ready),
                'total_value': round(sum(e['count'] * designs[e['ref']]['bv'] for e in entries), 1),
                'ships': sum(e['count'] for e in entries)}

    @staticmethod
    def _require_running_arena(game):
        if game.kind != 'arena':
            raise bad_request('not_arena', 'This is not an Arena game.')
        if game.state != 'running':
            raise conflict('not_running', 'The game is not running.')

    # ---- starting, ready, rounds -------------------------------------------------------------------------------------
    def start(self, s, game):
        """Called by GameService.start_game with the lock held and the game open: the empires are numbered in join order."""
        members = sorted(game.memberships, key=lambda m: m.joined_at)
        if len(members) < 2:
            raise conflict('no_players', 'An Arena game needs at least two players.')
        game.settings_json = json.dumps(normalize_settings(json.loads(game.settings_json or '{}')))
        for i, m in enumerate(members, start=1):
            m.empire_id = str(i)
        game.state = 'running'
        game.started_at = utcnow()
        game.current_round = 1
        game.round_ends_at = utcnow() + timedelta(minutes=game.round_length_minutes)
        game.last_error = None

    def ready_map(self, s, game):
        """account id -> fleet is ready, for the players of a running game (a fleet's contents are never exposed here)."""
        rows = s.scalars(select(ArenaFleet).where(ArenaFleet.game_id == game.id, ArenaFleet.round == game.current_round))
        return {r.account_id: bool(r.ready) for r in rows}

    def set_ready(self, s, game, account, ready):
        self._require_running_arena(game)
        row = self._get_fleet_row(s, game.id, account.id, game.current_round)
        if ready:
            if row is None or sum(e['count'] for e in json.loads(row.entries_json)) == 0:
                raise conflict('no_fleet', 'Save a fleet with at least one ship first.')
            designs = json.loads(row.designs_json)
            budget = normalize_settings(json.loads(game.settings_json))['budget']
            total = sum(e['count'] * designs[e['ref']]['bv'] for e in json.loads(row.entries_json))
            if total > budget + 1e-9:
                raise bad_request('over_budget', 'The fleet is over the limit of %g.' % budget)
        elif row is None:
            return False
        row.ready = bool(ready)
        row.updated_at = utcnow()
        s.flush()
        return True

    def everyone_ready(self, s, game):
        rows = self.ready_map(s, game)
        return bool(game.memberships) and all(rows.get(m.account_id) for m in game.memberships)

    def fight_round(self, s, game):
        """Fight the current round with the fleets that were saved (ready or not), store the outcome, move on.
        Called by GameService.end_round with the lock held. Returns the stored round's number and whether the game ended."""
        settings = normalize_settings(json.loads(game.settings_json))
        round_number = game.current_round
        members = sorted(game.memberships, key=lambda m: int(m.empire_id))
        by_account = {m.account_id: m for m in members}
        fleets = []
        for row in s.scalars(select(ArenaFleet).where(ArenaFleet.game_id == game.id, ArenaFleet.round == round_number)):
            m = by_account.get(row.account_id)
            entries = json.loads(row.entries_json)
            if m is None or sum(e['count'] for e in entries) == 0:
                continue
            fleets.append({'empire_id': m.empire_id, 'account_id': m.account_id, 'nickname': m.account.nickname, 'entries': entries,
                           'flagship': row.flagship, 'designs': json.loads(row.designs_json)})
        fleets.sort(key=lambda f: int(f['empire_id']))
        all_empires = [(m.empire_id, 0) for m in members]
        seed = secrets.randbits(32)
        folder = self.games._game_dir(game.id) / 'arena' / ('round-%d' % round_number)
        ticks, ended_by = 0, 'noBattle'
        if len(fleets) >= 2:
            weapon_slots = {wid: w.numComps for wid, w in self.lab.galaxy.weapondata.items()}
            prepared = fight.build_request(round_number=round_number, seed=seed, fleets=fleets, rules_version=self.rules['version'],
                                           weapon_slots=weapon_slots, captain_names=self.captain_names(),
                                           captain_rank=settings['captain_rank'], flagship_rank=settings['flagship_rank'])
            folder.mkdir(parents=True, exist_ok=True)
            recording_path = folder / 'recording.json.gz'
            command = list(self.settings.engine_command) + ['--rules-dir', str(self.rules_dir), '--recording-file', str(recording_path)]
            try:
                result, _stats = engineio.run_engine(prepared.request, command, timeout=ENGINE_TIMEOUT)
            except engineio.EngineFailed as e:
                raise ApiError(500, 'engine_failed', 'The battle engine failed: %s' % e)
            with gzip.open(recording_path, 'rt') as f:
                recording = json.load(f)
            (folder / 'request.json').write_text(json.dumps(prepared.request, separators=(',', ':')))
            (folder / 'result.json').write_text(json.dumps(result, separators=(',', ':')))
            rows = fight.place(prepared, result, recording, all_empires)
            ticks, ended_by = result['ticks'], result['endedBy']
        else:
            rows = fight.place_without_battle(fleets, all_empires)
        fight.points_for(rows)
        by_empire = {m.empire_id: m for m in members}
        fleet_by_empire = {f['empire_id']: f for f in fleets}
        places = []
        for r in rows:
            m = by_empire[r['empire']]
            f = fleet_by_empire.get(r['empire'])
            places.append({'account_id': m.account_id, 'nickname': m.account.nickname, 'empire_id': r['empire'], 'place': r['place'],
                           'points': r['points'], 'value_left': r['value_left'], 'ships_left': r['ships_left'],
                           'value_start': fight.fleet_value(f) if f else 0.0, 'ships_start': fight.fleet_ship_count(f) if f else 0,
                           'out_at': r['out_at']})
        summary = {'battle': len(fleets) >= 2, 'places': places,
                   'fleets': [{'account_id': f['account_id'], 'nickname': f['nickname'], 'flagship': f['flagship'],
                               'entries': f['entries'], 'designs': f['designs']} for f in fleets]}
        s.add(ArenaRound(game_id=game.id, round=round_number, seed=seed, ticks=ticks, ended_by=ended_by,
                         rules_version=self.rules['version'], summary_json=json.dumps(summary)))
        finished = round_number >= settings['rounds']
        if finished:
            game.state = 'finished'
            game.finished_at = utcnow()
            game.round_ends_at = None
        else:
            game.current_round = round_number + 1
            game.round_ends_at = utcnow() + timedelta(minutes=game.round_length_minutes)
        game.last_error = None
        return round_number, finished

    # ---- reading ----------------------------------------------------------------------------------------------------
    def _round_out(self, rnd, account_id, include_fleets=True):
        summary = json.loads(rnd.summary_json)
        places = [{k: v for k, v in p.items() if k not in ('account_id', 'empire_id')} | {'is_you': p['account_id'] == account_id}
                  for p in summary['places']]
        fleets = []
        if include_fleets:
            request = result = None
            if summary['battle']:
                folder = self.games._game_dir(rnd.game_id) / 'arena' / ('round-%d' % rnd.round)
                try:
                    request = json.loads((folder / 'request.json').read_text())
                    result = json.loads((folder / 'result.json').read_text())
                except FileNotFoundError:
                    log.warning('Arena battle files are missing for game %s round %s', rnd.game_id, rnd.round)
            empire_ids = {p['account_id']: p['empire_id'] for p in summary['places']}
            empire_names = {p['empire_id']: p['nickname'] for p in summary['places']}
            for fleet in summary['fleets']:
                entries = fleet['entries']
                if not summary['battle'] or (request is not None and result is not None):
                    entries = fight.ship_outcomes(fleet, empire_ids[fleet['account_id']], empire_names, request, result)
                fleets.append({'nickname': fleet['nickname'], 'flagship': fleet['flagship'],
                               'entries': entries, 'designs': fleet['designs']})
        return {'round': rnd.round, 'seed': rnd.seed, 'ticks': rnd.ticks, 'ended_by': rnd.ended_by, 'battle': summary['battle'],
                'places': places, 'fleets': fleets, 'rules_version': rnd.rules_version}

    def _standings(self, game, rounds, account_id):
        players = [(m.account_id, m.account.nickname) for m in game.memberships]
        per_round = [json.loads(r.summary_json)['places'] for r in rounds]
        table = fight.standings(per_round, players)
        return [{'rank': t['rank'], 'nickname': t['nickname'], 'is_you': t['account_id'] == account_id, 'points': t['points'],
                 'firsts': t['firsts'], 'value_left': t['value_left'], 'rounds': t['rounds']} for t in table]

    def arena_state(self, account, game_id):
        with self.db() as s:
            game = self.games._get(s, game_id)
            if not self.games._visible(game, account):
                raise not_found('No such game.')
            if game.kind != 'arena':
                raise bad_request('not_arena', 'This is not an Arena game.')
            settings = normalize_settings(json.loads(game.settings_json or '{}'))
            member = next((m for m in game.memberships if m.account_id == account.id), None)
            rounds = s.scalars(select(ArenaRound).where(ArenaRound.game_id == game.id).order_by(ArenaRound.round)).all()
            ready = self.ready_map(s, game) if game.state == 'running' else {}
            my_fleet = None
            last_fleet = None
            if member is not None and game.state == 'running':
                row = self._get_fleet_row(s, game.id, account.id, game.current_round)
                my_fleet = self._fleet_out(row, account.id, s) if row is not None else None
                previous = s.scalars(select(ArenaFleet).where(ArenaFleet.game_id == game.id, ArenaFleet.account_id == account.id,
                                                              ArenaFleet.round < game.current_round)
                                     .order_by(ArenaFleet.round.desc())).first()
                if previous is not None:
                    keep = []
                    for e in json.loads(previous.entries_json):
                        try:
                            self._lookup(account.id, e['ref'], s)
                        except ApiError:
                            continue
                        keep.append({'design_id': e['ref'], 'count': e['count']})
                    last_fleet = keep or None
            standings = self._standings(game, rounds, account.id) if game.state != 'open' else []
            return {
                'settings': settings, 'budget': settings['budget'], 'rounds_total': settings['rounds'], 'round': game.current_round,
                'state': game.state, 'round_ends_at': game.round_ends_at,
                'players': [{'nickname': m.account.nickname, 'ready': bool(ready.get(m.account_id)), 'is_you': m.account_id == account.id}
                            for m in game.memberships],
                'my_fleet': my_fleet, 'last_fleet': last_fleet,
                'rounds': [self._round_out(r, account.id, include_fleets=False) for r in rounds],
                'standings': standings,
                'podium': standings[:3] if game.state == 'finished' else None,
            }

    def round_state(self, account, game_id, round_number):
        with self.db() as s:
            game = self.games._get(s, game_id)
            if not self.games._visible(game, account) or game.kind != 'arena':
                raise not_found('No such game.')
            rnd = s.get(ArenaRound, (game.id, round_number))
            if rnd is None:
                raise not_found('That round has not been fought.')
            return self._round_out(rnd, account.id)

    def round_file(self, account, game_id, round_number, name):
        """Path of a stored file of a fought round: recording.json.gz, request.json or result.json."""
        with self.db() as s:
            game = self.games._get(s, game_id)
            if not self.games._visible(game, account) or game.kind != 'arena':
                raise not_found('No such game.')
            if s.get(ArenaRound, (game.id, round_number)) is None:
                raise not_found('That round has not been fought.')
        path = self.games._game_dir(game_id) / 'arena' / ('round-%d' % round_number) / name
        if not path.is_file():
            raise not_found('That round had no battle.')
        return path

    def rules_file(self, version):
        if not version.isalnum():
            raise not_found('No such rules.')
        path = self.rules_dir / ('%s.json' % version)
        if not path.is_file():
            raise not_found('No such rules.')
        return path
