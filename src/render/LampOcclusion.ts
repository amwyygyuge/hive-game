import type { SolidView } from '../contracts';

const CELL_SIZE = 0.5;
const CELL_MARGIN = 0.25;
const RAY_STEP_FACTOR = 0.5;
// Cached index ladder: building an array per ray dominated the bake when every lamp-texel pair marched one.
const STEP_INDICES = Array.from({ length: 64 }, (_, value) => value + 1);

interface Grid { columns: number; rows: number; solid: Uint8Array }

/**
 * Rasterises solid footprints into a coarse XZ grid and marches rays across it, so baked lamp light stops at walls
 * instead of pouring into sealed rock and adjacent rooms. Doorway gaps stay open because only wall cells are marked.
 */
export class LampOcclusion {
  private readonly grid: Grid;
  private readonly originX: number;
  private readonly originZ: number;

  constructor(options: { solids: readonly SolidView[]; width: number; depth: number }) {
    this.originX = -options.width / 2;
    this.originZ = -options.depth / 2;
    const columns = Math.ceil(options.width / CELL_SIZE);
    const rows = Math.ceil(options.depth / CELL_SIZE);
    const solid = new Uint8Array(columns * rows);
    for (const wall of options.solids) {
      const startColumn = Math.max(0, Math.floor((wall.x - wall.width / 2 - CELL_MARGIN - this.originX) / CELL_SIZE));
      const endColumn = Math.min(columns - 1, Math.floor((wall.x + wall.width / 2 + CELL_MARGIN - this.originX) / CELL_SIZE));
      const startRow = Math.max(0, Math.floor((wall.z - wall.depth / 2 - CELL_MARGIN - this.originZ) / CELL_SIZE));
      const endRow = Math.min(rows - 1, Math.floor((wall.z + wall.depth / 2 + CELL_MARGIN - this.originZ) / CELL_SIZE));
      for (const row of Array.from({ length: endRow - startRow + 1 }, (_, value) => startRow + value)) {
        for (const column of Array.from({ length: endColumn - startColumn + 1 }, (_, value) => startColumn + value)) {
          solid[row * columns + column] = 1;
        }
      }
    }
    this.grid = { columns, rows, solid };
  }

  /** Endpoints are skipped: a lamp stands in a walkable cell and the target texel may sit under a wall footprint. */
  isClear(options: { fromX: number; fromZ: number; toX: number; toZ: number }): boolean {
    const dx = options.toX - options.fromX;
    const dz = options.toZ - options.fromZ;
    const distance = Math.hypot(dx, dz);
    if (distance < CELL_SIZE) return true;
    const steps = Math.ceil(distance / (CELL_SIZE * RAY_STEP_FACTOR));
    for (const step of STEP_INDICES) {
      if (step >= steps) break;
      const t = step / steps;
      if (this.isSolid(options.fromX + dx * t, options.fromZ + dz * t)) return false;
    }
    return true;
  }

  private isSolid(x: number, z: number): boolean {
    const column = Math.floor((x - this.originX) / CELL_SIZE);
    const row = Math.floor((z - this.originZ) / CELL_SIZE);
    if (column < 0 || row < 0 || column >= this.grid.columns || row >= this.grid.rows) return true;
    return this.grid.solid[row * this.grid.columns + column] === 1;
  }
}
