import type { SolidView, Vec2, WorldLayout, ZoneView } from '../contracts';
import { boxHit, distance, indices } from './math';
import { SpatialIndex } from './SpatialIndex';
import { NavigationService } from './NavigationService';
import { SitePlan } from './SitePlan';

export interface Blocker { id:number; x:number; z:number; width:number; depth:number; active:boolean }
type IndexedSolid = SolidView & { id:number };

/** Domain facade: collision, line of sight and flow-field steering over the authored street district. */
export class World {
  readonly plan = new SitePlan();
  readonly layout: WorldLayout;
  readonly blockers: Blocker[] = [];
  readonly navigation = new NavigationService(this);
  navigationRevision = 0;
  private blockerSignature = '';
  private readonly solidIndex = new SpatialIndex<IndexedSolid>();
  private readonly rayCandidates: IndexedSolid[] = [];

  constructor() {
    this.layout = this.plan.layout(this.blockers);
    for (const [id, solid] of this.plan.solids.entries()) {
      this.solidIndex.upsert({ ...solid, id }, {
        minX: solid.x - solid.width / 2, maxX: solid.x + solid.width / 2,
        minZ: solid.z - solid.depth / 2, maxZ: solid.z + solid.depth / 2,
      });
    }
  }

  collision(point: Vec2, radius: number): number|null {
    if (this.plan.isBlocked(point, radius)) return -1;
    for (const block of this.blockers) {
      const x = Math.max(block.x - block.width / 2, Math.min(block.x + block.width / 2, point.x));
      const z = Math.max(block.z - block.depth / 2, Math.min(block.z + block.depth / 2, point.z));
      if (block.active && Math.hypot(x - point.x, z - point.z) < radius) return block.id;
    }
    return null;
  }

  move(args: { body: Vec2; delta: Vec2; radius: number }): number|null {
    const { body, delta, radius } = args;
    const steps = Math.max(1, Math.ceil(Math.hypot(delta.x, delta.z) / 0.18));
    const cursor = { index: 0, blocked: null as number|null };
    while (cursor.index++ < steps) {
      const x = body.x + delta.x / steps;
      const bx = this.collision({ x, z: body.z }, radius);
      if (bx === null) body.x = x; else cursor.blocked = bx;
      const z = body.z + delta.z / steps;
      const bz = this.collision({ x: body.x, z }, radius);
      if (bz === null) body.z = z; else cursor.blocked = bz;
    }
    return cursor.blocked;
  }

  ray(from: Vec2, to: Vec2): { t:number; id:number|null } {
    const result = { t: Infinity, id: null as number|null };
    this.solidIndex.query({ minX: Math.min(from.x, to.x), maxX: Math.max(from.x, to.x), minZ: Math.min(from.z, to.z), maxZ: Math.max(from.z, to.z) }, this.rayCandidates);
    for (const solid of this.rayCandidates) {
      const t = boxHit({ from, to, ...solid });
      if (t < result.t) { result.t = t; result.id = -1; }
    }
    for (const block of this.blockers) {
      const t = block.active ? boxHit({ from, to, ...block }) : Infinity;
      if (t < result.t) { result.t = t; result.id = block.id; }
    }
    return result;
  }

  visible(from: Vec2, to: Vec2): boolean { return this.ray(from, to).t >= 1; }

  region(point: Vec2): ZoneView { return this.plan.zoneAt(point); }
  zoneAt(point: Vec2): ZoneView { return this.plan.zoneAt(point); }

  steer(from: Vec2, options: { to: Vec2; radius: number }): Vec2 {
    return this.navigation.steer(from, options);
  }

  syncBlockers(): void {
    const signature = this.blockers.map(block => `${block.id}:${block.active}:${block.x}:${block.z}:${block.width}:${block.depth}`).join('|');
    if (signature === this.blockerSignature) return;
    this.blockerSignature = signature; this.navigationRevision++;
  }

  canTraverse(from: Vec2, options: { to: Vec2; radius: number }): boolean {
    const length = distance(from, options.to), steps = Math.max(1, Math.ceil(length / 0.4));
    const cursor = { index: 1 };
    while (cursor.index <= steps) {
      const alpha = cursor.index++ / steps;
      if (this.collision({ x: from.x + (options.to.x - from.x) * alpha, z: from.z + (options.to.z - from.z) * alpha }, options.radius) !== null) return false;
    }
    return true;
  }

  nearestFree(point: Vec2, radius = 0.5): Vec2 {
    if (this.collision(point, radius) === null) return { ...point };
    const cursor = { ring: 1 };
    while (cursor.ring < 80) {
      for (const index of indices(24)) {
        const angle = index * Math.PI / 12, candidate = { x: point.x + Math.sin(angle) * cursor.ring, z: point.z + Math.cos(angle) * cursor.ring };
        if (this.collision(candidate, radius) === null) return candidate;
      }
      cursor.ring++;
    }
    return { ...this.layout.spawn };
  }

  pathDistance(from: Vec2, to: Vec2): number {
    this.syncBlockers();
    return this.navigation.distance(from, { to, radius: 0.4 });
  }

  withinExit(point: Vec2): boolean { return distance(point, this.layout.exit) < 1.6; }
}
