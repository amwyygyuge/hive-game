import type {
  BlockerView, BuildingView, Decoration, LampView, SolidView, StreetView, Vec2, WorldLayout, ZoneView,
} from '../contracts';
import { RULES } from './config';
import { RING_BUILDINGS, RING_DECORATIONS, RING_LAMPS, RING_STREETS, RING_ZONES } from './RingDistrict';

const HALF = RULES.worldSize / 2;
const GATE_Z = 84;
export const ARENA_Z = -82;
export const GATE_WIDTH = 9;
// Only the central 9 m gate is open; the ring and the outer belt cannot be bypassed.
const GATE_SPANS: readonly [number, number][] = [[-HALF, -4.5], [4.5, HALF]];
const ARENA_SPANS: readonly [number, number][] = [[-HALF, -4.5], [4.5, HALF]];
const BARRIER_HEIGHT = 1.4;
const BARRIER_DEPTH = 0.8;

/** Authored district data: streets are paint, buildings are the only large solids, barriers seal the two gates. */
const STREETS: StreetView[] = [
  { kind: 'avenue', width: 8.5, points: [{ x: 0, z: 41 }, { x: 0, z: 24 }, { x: -1, z: 19 }, { x: 0, z: 13 }, { x: 0, z: -8 }] },
  { kind: 'cross', width: 7.5, points: [{ x: -40, z: 1 }, { x: -20, z: 0 }, { x: 0, z: 0 }, { x: 20, z: 0 }, { x: 40, z: -1 }] },
  { kind: 'alley', width: 5, points: [{ x: -40, z: 16 }, { x: -32, z: 17 }, { x: -26, z: 16 }, { x: -16, z: 16 }, { x: -6, z: 16 }] },
  { kind: 'alley', width: 5, points: [{ x: 6, z: 16 }, { x: 16, z: 16 }, { x: 26, z: 16 }, { x: 33, z: 17 }, { x: 40, z: 16 }] },
  { kind: 'spur', width: 6.5, points: [{ x: -24, z: 0 }, { x: -26, z: -5 }, { x: -26, z: -12 }] },
  { kind: 'spur', width: 6.5, points: [{ x: 24, z: 0 }, { x: 26, z: -5 }, { x: 26, z: -12 }] },
  { kind: 'fork', width: 6.5, points: [{ x: 0, z: -8 }, { x: -10, z: -12 }, { x: -10, z: -19 }, { x: -9, z: -27 }] },
  { kind: 'fork', width: 6.5, points: [{ x: 0, z: -8 }, { x: 10, z: -12 }, { x: 10, z: -19 }, { x: 9, z: -27 }] },
  { kind: 'plaza', width: 22, points: [
    { x: -11, z: 2 }, { x: -11, z: -3 }, { x: -6, z: -7 }, { x: 0, z: -7 }, { x: 4, z: -7 },
    { x: 10, z: -7 }, { x: 11, z: -3 }, { x: 11, z: 2 }, { x: 11, z: 6 }, { x: 7, z: 10 },
    { x: 3, z: 11 }, { x: -4, z: 11 }, { x: -9, z: 11 }, { x: -11, z: 6 },
  ] },
  { kind: 'plaza', width: 28, points: [{ x: -14, z: 24 }, { x: 14, z: 24 }, { x: 14, z: 36 }, { x: -14, z: 36 }] },
  ...RING_STREETS,
];

const BUILDINGS: BuildingView[] = [
  { model: 'command-center-e65850', x: -36, z: -32, width: 8, depth: 8, height: 7.72, quarterTurns: 0, role: '指挥楼' },
  { model: 'habitat-dome-8d3499', x: -36, z: -20, width: 8, depth: 8, height: 7.07, quarterTurns: 0, role: '居住穹顶' },
  { model: 'maintenance-hangar-6fab99', x: -22, z: -32.5, width: 16.8, depth: 14.4, height: 7.5, quarterTurns: 0, role: '维修库' },
  { model: 'vehicle-depot-hangar-6adb80', x: 26, z: -30, width: 16, depth: 16, height: 12.98, quarterTurns: 0, role: '车库' },
  { model: 'observation-tower-69b692', x: 37, z: -35, width: 4, depth: 4, height: 12.21, quarterTurns: 0, role: '瞭望塔' },
  { model: 'shuttle-hangar-8ff9a3', x: 31, z: 28, width: 12, depth: 12, height: 6, quarterTurns: 0, role: '机库' },
  { model: 'reactor-block-13fe72', x: 34, z: 10, width: 8, depth: 8, height: 6, quarterTurns: 0, role: '反应堆' },
  { model: 'rolled-plate-silo-42304a', x: 34, z: -6, width: 4, depth: 4, height: 9.35, quarterTurns: 0, role: '筒仓' },
  { model: 'brick-depot-warehouse-3dd642', x: -33, z: 25, width: 12, depth: 8, height: 7.23, quarterTurns: 0, role: '砖仓' },
  { model: 'dock-warehouse-bf0967', x: -36, z: 8, width: 6, depth: 8, height: 5.23, quarterTurns: 0, role: '码头仓' },
  { model: 'concrete-pillbox-ea855a', x: -10, z: 33, width: 4, depth: 4, height: 2.17, quarterTurns: 0, role: '碉堡' },
  { model: 'standby-generator-enclosure-9d48f6', x: 10, z: 33, width: 4, depth: 2, height: 3.55, quarterTurns: 0, role: '发电机房' },
  { model: 'ant-nest-chamber-6b786b', x: 0, z: -19, width: 8, depth: 8, height: 2.6, quarterTurns: 0, role: '孵化丘', scaleY: 0.53 },
  // 街区填充：沿十字路口、后巷与南广场压缩空地，形成连续街墙；主街与所有路口保持净空。
  { model: 'reactor-block-13fe72', x: -22, z: 9, width: 8, depth: 8, height: 6, quarterTurns: 0, role: '西区变电站' },
  { model: 'habitat-dome-8d3499', x: 22, z: 8.5, width: 8, depth: 8, height: 7.07, quarterTurns: 0, role: '东区穹顶' },
  { model: 'rolled-plate-silo-42304a', x: -11, z: 21, width: 4, depth: 4, height: 9.35, quarterTurns: 0, role: '西筒仓' },
  { model: 'rolled-plate-silo-42304a', x: 11, z: 21, width: 4, depth: 4, height: 9.35, quarterTurns: 0, role: '东筒仓' },
  { model: 'dock-warehouse-bf0967', x: -34, z: -10, width: 6, depth: 8, height: 5.23, quarterTurns: 0, role: '西码头仓' },
  { model: 'dock-warehouse-bf0967', x: 34, z: -14, width: 6, depth: 8, height: 5.23, quarterTurns: 0, role: '东码头仓' },
  { model: 'observation-tower-69b692', x: -18, z: -12, width: 4, depth: 4, height: 12.21, quarterTurns: 0, role: '西瞭望塔' },
  { model: 'observation-tower-69b692', x: 18, z: -12, width: 4, depth: 4, height: 12.21, quarterTurns: 0, role: '东瞭望塔' },
  ...RING_BUILDINGS,
];

const ZONES: ZoneView[] = [
  { id: 0, name: '旧城补给区', subtitle: '最后的灯光', x: 0, z: 28, radius: 16, tier: 1, isAlwaysLit: true },
  { id: 1, name: '中央广场', subtitle: '十字路口', x: 0, z: 2, radius: 16, tier: 1, isAlwaysLit: false },
  { id: 2, name: '西侧巢母场', subtitle: '巢母在西院', x: -26, z: -6, radius: 20, tier: 2, isAlwaysLit: false },
  { id: 3, name: '东侧反应堆', subtitle: '反应堆仍在供电', x: 26, z: -6, radius: 20, tier: 2, isAlwaysLit: false },
  { id: 4, name: '中央巢母场', subtitle: '孵化丘', x: 0, z: -14, radius: 14, tier: 3, isAlwaysLit: false },
  { id: 5, name: '北侧挖掘场', subtitle: '沙虫在下面', x: 0, z: -33, radius: 16, tier: 3, isAlwaysLit: false },
  ...RING_ZONES,
];

const LAMPS: LampView[] = [
  { x: -6, z: 31, zone: 0, isAlarm: false, gain: 1 },
  { x: 6, z: 31, zone: 0, isAlarm: false, gain: 1 },
  { x: -14, z: 24, zone: 0, isAlarm: false, gain: 1 },
  { x: 14, z: 24, zone: 0, isAlarm: false, gain: 1 },
  { x: -6, z: 20, zone: 1, isAlarm: false, gain: 1 },
  { x: 6, z: 20, zone: 1, isAlarm: false, gain: 1 },
  { x: -6, z: 9, zone: 1, isAlarm: false, gain: 1 },
  { x: 6, z: 9, zone: 1, isAlarm: false, gain: 1 },
  { x: -14, z: 4, zone: 2, isAlarm: false, gain: 1 },
  { x: -26, z: 4, zone: 2, isAlarm: false, gain: 1 },
  { x: 14, z: 4, zone: 3, isAlarm: false, gain: 1 },
  { x: 26, z: 4, zone: 3, isAlarm: false, gain: 1 },
  { x: -18, z: -2, zone: 2, isAlarm: false, gain: 1 },
  { x: 18, z: -2, zone: 3, isAlarm: false, gain: 1 },
  { x: -14, z: 12, zone: 2, isAlarm: false, gain: 1 },
  { x: 14, z: 12, zone: 3, isAlarm: false, gain: 1 },
  { x: -14, z: -8, zone: 2, isAlarm: false, gain: 1 },
  { x: 14, z: -8, zone: 3, isAlarm: false, gain: 1 },
  { x: -34, z: 13, zone: 2, isAlarm: false, gain: 1 },
  { x: -20, z: 19, zone: 2, isAlarm: false, gain: 1 },
  { x: 32, z: 19, zone: 3, isAlarm: false, gain: 1 },
  { x: 24, z: 13, zone: 3, isAlarm: false, gain: 1 },
  { x: -22, z: -8, zone: 2, isAlarm: true, gain: 0.7 },
  { x: 22, z: -8, zone: 3, isAlarm: true, gain: 0.7 },
  { x: -6, z: -14, zone: 4, isAlarm: true, gain: 0.8 },
  { x: 6, z: -14, zone: 4, isAlarm: true, gain: 0.8 },
  { x: -8, z: -32, zone: 5, isAlarm: true, gain: 0.8 },
  { x: 8, z: -32, zone: 5, isAlarm: true, gain: 0.8 },
  ...RING_LAMPS,
];

const DECORATIONS: Decoration[] = [
  { model: 'wild-honeycomb-panel-877542', x: -6.5, z: -19, angle: Math.PI / 2, scale: 0.9 },
  { model: 'wild-honeycomb-panel-877542', x: 6.5, z: -19, angle: -Math.PI / 2, scale: 0.9 },
  { model: 'wild-honeycomb-panel-877542', x: 0, z: -14.5, angle: 0, scale: 0.8 },
  { model: 'wild-honeycomb-panel-877542', x: -12, z: -28, angle: Math.PI / 2, scale: 0.4 },
  { model: 'wild-honeycomb-panel-877542', x: 12, z: -28, angle: -Math.PI / 2, scale: 0.4 },
  { model: 'skull-and-bone-scatter-3dea4c', x: -6, z: -30, angle: 0, scale: 1 },
  { model: 'skull-and-bone-scatter-3dea4c', x: 5, z: -36, angle: 1.2, scale: 0.8 },
  { model: 'obsidian-fang-rock-67e326', x: -12, z: -37, angle: 0, scale: 0.8 },
  { model: 'red-scoria-rock-35bb9c', x: 12, z: -36, angle: 0.6, scale: 0.9 },
  { model: 'orb-web-133aba', x: -11, z: -36, angle: 0, scale: 0.5 },
  { model: 'cobweb-drape-f65d43', x: 16, z: -25, angle: 0, scale: 1 },
  { model: 'concrete-full-pipe-section-00e1b6', x: -39, z: 13, angle: Math.PI / 2, scale: 1 },
  { model: 'pipe-junction-5b146a', x: -36, z: 15, angle: 0, scale: 1 },
  { model: 'orb-web-133aba', x: -31, z: 10, angle: 0, scale: 0.4 },
  { model: 'pipe-run-280a0d', x: 39, z: 8, angle: Math.PI / 2, scale: 1 },
  { model: 'pipe-junction-5b146a', x: 36, z: 4, angle: 0, scale: 1 },
  { model: 'ammo-crate-ee3ec0', x: 7, z: 26, angle: 0.4, scale: 1 },
  { model: 'oil-drum-386c30', x: -8, z: 26, angle: 0, scale: 1 },
  { model: 'site-generator-298792', x: 30, z: 0, angle: 0, scale: 1 },
  { model: 'concrete-full-pipe-section-00e1b6', x: -12, z: -27, angle: Math.PI / 2, scale: 1 },
  { model: 'ant-pupa-cocoon-3e6ebd', x: -30, z: -14, angle: 0.4, scale: 0.8 },
  { model: 'ant-pupa-cocoon-3e6ebd', x: -24, z: -20, angle: 1.2, scale: 0.6 },
  { model: 'pipe-run-280a0d', x: 30, z: 6, angle: Math.PI / 2, scale: 0.8 },
  { model: 'pipe-junction-5b146a', x: 36, z: 2, angle: 0, scale: 0.8 },
  { model: 'concrete-full-pipe-section-00e1b6', x: 12, z: -66, angle: Math.PI / 2, scale: 0.9 },
  { model: 'skull-and-bone-scatter-3dea4c', x: 10, z: -74, angle: 0.4, scale: 0.8 },
  { model: 'obsidian-fang-rock-67e326', x: -10, z: -74, angle: 0, scale: 0.7 },
  ...RING_DECORATIONS,
];

function barrier(x1: number, x2: number, z: number): SolidView {
  return { x: (x1 + x2) / 2, z, width: x2 - x1, depth: BARRIER_DEPTH, height: BARRIER_HEIGHT, kind: 'barrier' };
}

export class BuildingLot {
  readonly solid: SolidView;
  constructor(readonly view: BuildingView) {
    this.solid = { x: view.x, z: view.z, width: view.width, depth: view.depth, height: view.height, kind: 'building' };
  }
}

/** Aggregate of the authored street district; collision only needs the lots and the two gate lines. */
export class SitePlan {
  readonly streets = STREETS;
  readonly buildings = BUILDINGS;
  readonly zones = ZONES;
  readonly lamps = LAMPS;
  readonly decorations = DECORATIONS;
  readonly lots = BUILDINGS.map(view => new BuildingLot(view));
  readonly solids: readonly SolidView[];

  constructor() {
    const gateBarriers = GATE_SPANS.map(([x1, x2]) => barrier(x1, x2, GATE_Z));
    const arenaBarriers = ARENA_SPANS.map(([x1, x2]) => barrier(x1, x2, ARENA_Z));
    this.solids = [...this.lots.map(lot => lot.solid), ...gateBarriers, ...arenaBarriers];
  }

  layout(blockers: BlockerView[]): WorldLayout {
    return {
      width: RULES.worldSize, depth: RULES.worldSize,
      spawn: { x: 0, z: 78 }, shop: { x: 6, z: 78 }, gate: { x: 0, z: GATE_Z }, exit: { x: 0, z: 88 },
      streets: this.streets, buildings: this.buildings, zones: this.zones, lamps: this.lamps,
      solids: [...this.solids], blockers, decorations: this.decorations,
    };
  }

  zoneAt(point: Vec2): ZoneView {
    const containing = this.zones
      .filter(zone => Math.hypot(point.x - zone.x, point.z - zone.z) <= zone.radius)
      .sort((first, second) => first.radius - second.radius)[0];
    if (containing) return containing;
    return this.zones.reduce((nearest, zone) =>
      Math.hypot(point.x - zone.x, point.z - zone.z) < Math.hypot(point.x - nearest.x, point.z - nearest.z) ? zone : nearest,
      this.zones[0]!);
  }

  isBlocked(point: Vec2, radius: number): boolean {
    if (point.x < -HALF || point.x >= HALF || point.z < -HALF || point.z >= HALF) return true;
    for (const solid of this.solids) {
      const x = Math.max(solid.x - solid.width / 2, Math.min(solid.x + solid.width / 2, point.x));
      const z = Math.max(solid.z - solid.depth / 2, Math.min(solid.z + solid.depth / 2, point.z));
      if (Math.hypot(x - point.x, z - point.z) < radius) return true;
    }
    return false;
  }
}
