"""Reference results of the Python geometry helpers (anw.func.funcs) on random inputs, for engine/src/geometry.ts.

Run inside the py3 container:   scripts/py3 run python scripts/make_geometry_vectors.py
Writes engine/test/vectors/geometry.json. The TypeScript versions must give the same answers: exactly for
whole-number results (rotate direction, hit quadrant, collision yes/no, in-arc yes/no) and within 1e-9 for
the others (the two sides use different sine and arctangent code, so the last digits differ).
"""
import json
import os
import random
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, 'Packages'))
from anw.func import funcs  # noqa: E402

r = random.Random(20240601)


def pt(limit=100.0):
    return round(r.uniform(-limit, limit), 6)


def main():
    out = {}
    out['relativeAngle'] = [{'in': a, 'out': funcs.getRelativeAngle(*a)}
                            for a in ([pt(), pt(), pt(), pt()] for _ in range(400))]
    axes = [[0, 0, 0, 5], [0, 0, 5, 0], [0, 0, 0, -5], [0, 0, -5, 0], [0, 0, 5, 5], [0, 0, 5, -5], [0, 0, -5, -5], [0, 0, -5, 5], [3, 3, 3, 3]]
    out['relativeAngleAxes'] = [{'in': a, 'out': funcs.getRelativeAngle(*a)} for a in axes]
    out['angleOffset'] = [{'in': a, 'out': funcs.getAngleOffset(*a)}
                          for a in ([round(r.uniform(-720, 720), 5), round(r.uniform(-720, 720), 5)] for _ in range(300))]
    out['targetRotate'] = [{'in': a, 'out': funcs.getTargetRotate(*a)}
                           for a in ([pt(), pt(), pt(), pt(), round(r.uniform(-720, 720), 5)] for _ in range(400))]
    out['targetRange'] = [{'in': a, 'out': funcs.getTargetRange(*a)} for a in ([pt(), pt(), pt(), pt()] for _ in range(100))]
    arcs = [30, 45, 90, 180, 270, 360]
    out['inRangeArc'] = [{'in': a, 'out': funcs.targetInRangeArc(*a)}
                         for a in ([round(r.uniform(-720, 720), 5), pt(30), pt(30), pt(30), pt(30), round(r.uniform(5, 60), 3), r.choice(arcs)]
                                   for _ in range(500))]
    out['hitPosition'] = [{'in': a, 'out': funcs.getHitPosition(*a)}
                          for a in ([pt(), pt(), pt(), pt(), round(r.uniform(-720, 720), 5)] for _ in range(400))]
    out['xyFromAngle'] = [{'in': a, 'out': list(funcs.getXYfromAngle(*a))}
                          for a in ([pt(), pt(), round(r.uniform(0, 50), 4), round(r.uniform(-720, 720), 4)] for _ in range(200))]
    out['findOffset'] = [{'in': a, 'out': list(funcs.findOffset(*a))}
                         for a in ([pt(), pt(), round(r.uniform(-720, 720), 4), round(r.uniform(0, 50), 4)] for _ in range(200))]
    out['collide'] = [{'in': a, 'out': funcs.doWeCollide(*a)}
                      for a in ([pt(20), pt(20), round(r.uniform(0.3, 6), 3), pt(20), pt(20), round(r.uniform(0.3, 6), 3)] for _ in range(400))]
    path = os.path.join(ROOT, 'engine', 'test', 'vectors', 'geometry.json')
    with open(path, 'w') as f:
        json.dump(out, f, indent=0)
        f.write('\n')
    print('wrote', path, os.path.getsize(path), 'bytes', dict((k, len(v)) for k, v in out.items()))


if __name__ == '__main__':
    main()
