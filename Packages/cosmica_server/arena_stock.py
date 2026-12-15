"""The stock designs of the Arena: Data/arena_designs.json, one design per hull (21 ships, 9 drones). They cannot be deleted
or edited; a player copies one to change it."""
import json
from pathlib import Path

from .arena_lab import normalize_quads

STOCK_PREFIX = 'stock:'


def is_stock(ref):
    return isinstance(ref, str) and ref.startswith(STOCK_PREFIX)


class StockDesigns:
    def __init__(self, data_dir, lab):
        raw = json.loads((Path(data_dir) / 'arena_designs.json').read_text())
        self.version = raw['version']
        self.designs = {}
        for d in raw['designs']:
            spec = {'kind': d['kind'], 'name': d['name'], 'hull': d['hull'], 'quads': normalize_quads(d['quads'])}
            checked = lab.check(spec)
            if not checked['ok']:
                raise RuntimeError('stock design %s is invalid: %s' % (d['id'], '; '.join(checked['errors'])))
            self.designs[d['id']] = dict(d, spec=spec, stats=checked['stats'], warnings=checked['warnings'])
        for d in self.designs.values():
            for q in d['spec']['quads'].values():
                for w in q['weapons']:
                    if w['drone'] and (w['drone'] not in self.designs or self.designs[w['drone']]['kind'] != 'drone'):
                        raise RuntimeError('stock design %s launches %s, which is not a stock drone' % (d['id'], w['drone']))

    def get(self, ref):
        return self.designs.get(ref)

    def all(self):
        return list(self.designs.values())
