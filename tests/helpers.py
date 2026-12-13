"""Helpers that smooth over Python 2 and 3 differences in tests."""
from __future__ import print_function, division


def to_text(value):
    """Return value as a native text string (decodes bytes on Python 3)."""
    if isinstance(value, bytes) and not isinstance(value, str):
        return value.decode('utf-8')
    return value


def ready_tech(empire, min_points=100):
    """An unfinished tech whose prerequisites are done and which still needs at least `min_points`.
    Which techs are ready depends on the generated galaxy (random), so tests look one up."""
    for tech in sorted(empire.techTree.values(), key=lambda t: int(t.id)):
        done = sum(1 for p in tech.preTechs if empire.techTree[p].complete)
        if (not tech.complete and done >= tech.preTechNum
                and tech.requiredPoints - tech.currentPoints >= min_points):
            return tech
    raise AssertionError('no researchable tech found')
