import type { Vec2 } from '../contracts';
import { boxHitInto, type BoxClip } from './math';

export interface SightOccluder { readonly x: number; readonly z: number; readonly width: number; readonly depth: number }
export interface VisibilityPolygon { readonly points: readonly Vec2[]; readonly count: number }

interface Sample { angle: number; x: number; z: number }
interface HitArgs { from: Vec2; to: Vec2; x: number; z: number; width: number; depth: number }

const CORNER_SIGNS = [[-1, -1], [-1, 1], [1, -1], [1, 1]] as const;
// A corner is captured by an exact ray plus one ray on each adjacent face; corners are the only places where the
// boundary changes direction, so sampling them keeps the polygon exact instead of stepped.
const RAY_ANGLE_DELTAS = [-0.0005, 0, 0.0005] as const;
// Rays that start inside a footprint (the player squeezing into a doorway) would collapse the whole polygon to a point.
const MIN_HIT_PARAMETER = 0;

const byAngle = (a: Sample, b: Sample): number => a.angle - b.angle;

/**
 * 2D sight model of the player: wall footprints stop horizontal rays. Both the rendered visibility mask and the
 * per-object culls query it, so "what is lit" and "what is shown" cannot disagree.
 */
export class Sight {
  private readonly occluders: readonly SightOccluder[];
  private readonly radius: number;
  private readonly corners: readonly Vec2[];
  private readonly pool: Sample[];
  private readonly work: Sample[] = [];
  private readonly points: Vec2[];
  private readonly rayArgs: HitArgs;
  private readonly queryArgs: HitArgs;
  private readonly rayTo: Vec2 = { x: 0, z: 0 };
  private readonly clip: BoxClip = { near: 0, far: 1 };
  private readonly nearest = { value: Infinity };
  private readonly cursor = { value: 0 };

  constructor(options: { occluders: readonly SightOccluder[]; radius: number }) {
    this.occluders = options.occluders;
    this.radius = options.radius;
    this.corners = options.occluders.flatMap(occluder => CORNER_SIGNS.map(([signX, signZ]) => ({
      x: occluder.x + (signX * occluder.width) / 2,
      z: occluder.z + (signZ * occluder.depth) / 2,
    })));
    const capacity = this.corners.length * RAY_ANGLE_DELTAS.length;
    this.pool = Array.from({ length: capacity }, () => ({ angle: 0, x: 0, z: 0 }));
    this.points = Array.from({ length: capacity }, () => ({ x: 0, z: 0 }));
    this.rayArgs = { from: { x: 0, z: 0 }, to: this.rayTo, x: 0, z: 0, width: 0, depth: 0 };
    this.queryArgs = { from: { x: 0, z: 0 }, to: { x: 0, z: 0 }, x: 0, z: 0, width: 0, depth: 0 };
  }

  get maxVertices(): number { return this.pool.length; }

  /** True when the segment does not cross a wall or closed door footprint. */
  isVisible(from: Vec2, to: Vec2): boolean {
    const args = this.queryArgs;
    args.from = from; args.to = to;
    const clip = this.clip;
    for (const occluder of this.occluders) {
      args.x = occluder.x; args.z = occluder.z; args.width = occluder.width; args.depth = occluder.depth;
      const hit = boxHitInto(args, clip);
      if (hit > MIN_HIT_PARAMETER && hit < 1) return false;
    }
    return true;
  }

  /**
   * Boundary of the visible region around `from`, ordered by angle. Points are reused between calls: consume them
   * before the next query. The fan is completed by the caller with `from` as the centre vertex.
   */
  visibilityPolygon(from: Vec2): VisibilityPolygon {
    const work = this.work;
    work.length = 0;
    this.cursor.value = 0;
    const args = this.rayArgs;
    const clip = this.clip;
    args.from = from;
    for (const corner of this.corners) {
      const cornerAngle = Math.atan2(corner.z - from.z, corner.x - from.x);
      for (const delta of RAY_ANGLE_DELTAS) {
        const angle = cornerAngle + delta;
        const toX = from.x + Math.cos(angle) * this.radius;
        const toZ = from.z + Math.sin(angle) * this.radius;
        args.to.x = toX; args.to.z = toZ;
        this.nearest.value = Infinity;
        for (const occluder of this.occluders) {
          args.x = occluder.x; args.z = occluder.z; args.width = occluder.width; args.depth = occluder.depth;
          const hit = boxHitInto(args, clip);
          if (hit > MIN_HIT_PARAMETER && hit < this.nearest.value) this.nearest.value = hit;
        }
        const parameter = Math.min(1, this.nearest.value);
        const sample = this.pool[this.cursor.value++]!;
        sample.angle = angle;
        sample.x = from.x + (toX - from.x) * parameter;
        sample.z = from.z + (toZ - from.z) * parameter;
        work.push(sample);
      }
    }
    work.sort(byAngle);
    for (const [index, sample] of work.entries()) {
      const point = this.points[index]!;
      point.x = sample.x;
      point.z = sample.z;
    }
    return { points: this.points, count: work.length };
  }
}
