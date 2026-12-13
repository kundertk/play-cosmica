// A uniform grid over the battle area, so that "which objects are near this one" does not have to
// look at every pair. It stores points (object centers); the caller applies the exact test.
//
// Results come back in ascending index order, which is the same order a loop over all objects
// would visit them in. The order matters: it decides which enemy is noticed first, so replacing
// the all-pairs loop with the grid must not change it (tests compare the two).

const OFFSET = 32768;

export class SpatialGrid {
  private readonly cells = new Map<number, number[]>();
  private xs: ArrayLike<number> = [];
  private ys: ArrayLike<number> = [];

  /** @param cellSize about as large as a typical query box; any size works */
  constructor(private readonly cellSize: number) {
    if (!(cellSize > 0)) throw new RangeError('cell size must be positive');
  }

  private coordinate(v: number): number {
    const c = Math.floor(v / this.cellSize);
    return Math.max(-OFFSET + 1, Math.min(OFFSET - 1, c)) + OFFSET;
  }

  private key(cx: number, cy: number): number {
    return cx * 65536 + cy;
  }

  /** Put objects 0..n-1 at their positions. Objects for which `include` returns false are left out. */
  rebuild(xs: ArrayLike<number>, ys: ArrayLike<number>, include?: (index: number) => boolean): void {
    this.cells.clear();
    this.xs = xs;
    this.ys = ys;
    for (let i = 0; i < xs.length; i++) {
      if (include !== undefined && !include(i)) continue;
      const key = this.key(this.coordinate(xs[i]!), this.coordinate(ys[i]!));
      const cell = this.cells.get(key);
      if (cell === undefined) this.cells.set(key, [i]);
      else cell.push(i);
    }
  }

  /** Indexes of the objects whose center lies within `half` of (x, y) in both x and y (touching counts), ascending. */
  query(x: number, y: number, half: number): number[] {
    const found: number[] = [];
    const cx0 = this.coordinate(x - half);
    const cx1 = this.coordinate(x + half);
    const cy0 = this.coordinate(y - half);
    const cy1 = this.coordinate(y + half);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const cell = this.cells.get(this.key(cx, cy));
        if (cell === undefined) continue;
        for (const i of cell) {
          if (Math.abs(this.xs[i]! - x) <= half && Math.abs(this.ys[i]! - y) <= half) found.push(i);
        }
      }
    }
    return found.sort((a, b) => a - b);
  }
}
