import type { Vec2, ZoneView } from '../contracts';

export interface LandmarkTheme {
  readonly x: number;
  readonly z: number;
  readonly height: number;
  readonly color: number;
  readonly label: string;
}

export type GroundMaterial = 'biomass' | 'metal' | 'rock';

/** Shader-side motion families; numeric so the floor material can switch without a string uniform. */
export const FLOOR_MOTION = { none: 0, biomass: 1, metal: 2, rock: 3 } as const;
export type FloorMotion = typeof FLOOR_MOTION[keyof typeof FLOOR_MOTION];

/** Per-zone floor response; generic zones fall back to the material's shared profile in DistrictSurface. */
export interface ZoneFloorProfile {
  readonly tint: number;
  readonly detailTileMeters: number;
  readonly detailScale: number;
  readonly roughnessScale: number;
  readonly metalnessScale: number;
  readonly envMapIntensity: number;
  readonly wetnessScale: number;
  readonly motion: FloorMotion;
}

/** Authored visual identity for a district zone; the sample set covers west hive, east reactor and north mine. */
export interface ZoneTheme {
  readonly id: number;
  readonly label: string;
  readonly mapTint: string;
  readonly groundMaterial: GroundMaterial;
  readonly lampColor: number;
  readonly buildingTint: number;
  readonly floorProfile: ZoneFloorProfile;
  readonly landmark: LandmarkTheme;
}

export const ZONE_THEMES: Readonly<Record<number, ZoneTheme>> = {
  2: {
    id: 2,
    label: '西巢母丘',
    mapTint: '#4dff8c',
    groundMaterial: 'biomass',
    lampColor: 0xd8e6d0,
    buildingTint: 0xd0f4d8,
    floorProfile: {
      tint: 0xdff0d8, detailTileMeters: 4.5, detailScale: 1.3, roughnessScale: 1.02,
      metalnessScale: 1, envMapIntensity: 0.9, wetnessScale: 1.15, motion: FLOOR_MOTION.biomass,
    },
    landmark: { x: -36, z: -20, height: 7.07, color: 0x54ff8a, label: '巢母丘' },
  },
  3: {
    id: 3,
    label: '东反应堆',
    mapTint: '#ffa24a',
    groundMaterial: 'metal',
    lampColor: 0xffe6cc,
    buildingTint: 0xf6e0c6,
    floorProfile: {
      tint: 0xffe4cf, detailTileMeters: 8, detailScale: 1.7, roughnessScale: 0.88,
      metalnessScale: 1.3, envMapIntensity: 1.3, wetnessScale: 0.95, motion: FLOOR_MOTION.metal,
    },
    landmark: { x: 34, z: -6, height: 9.35, color: 0xff8440, label: '冷却塔' },
  },
  11: {
    id: 11,
    label: '北环井架',
    mapTint: '#ff5a3c',
    groundMaterial: 'rock',
    lampColor: 0xffd8cc,
    buildingTint: 0xf8d0c4,
    floorProfile: {
      tint: 0xd8d6d2, detailTileMeters: 5.2, detailScale: 1.2, roughnessScale: 1.04,
      metalnessScale: 1, envMapIntensity: 0.8, wetnessScale: 0.65, motion: FLOOR_MOTION.rock,
    },
    landmark: { x: -14, z: -70, height: 14.65, color: 0xff5a3c, label: '井架' },
  },
};

/** Smallest containing zone wins, matching SitePlan.zoneAt, then resolves its visual theme. */
export function zoneThemeAt(point: Vec2, zones: readonly ZoneView[]): ZoneTheme | undefined {
  const zone = zones
    .filter(candidate => Math.hypot(point.x - candidate.x, point.z - candidate.z) <= candidate.radius)
    .sort((first, second) => first.radius - second.radius)[0];
  return zone ? ZONE_THEMES[zone.id] : undefined;
}

/** Zones without a full visual theme still participate in the floor material pass. */
const EXTRA_GROUND_MATERIALS: Readonly<Partial<Record<number, GroundMaterial>>> = {
  0: 'metal',
  1: 'metal',
  4: 'biomass',
  5: 'rock',
  6: 'metal',
  7: 'metal',
  8: 'metal',
  9: 'rock',
  10: 'metal',
};

export function zoneGroundMaterial(zoneId: number): GroundMaterial | undefined {
  return ZONE_THEMES[zoneId]?.groundMaterial ?? EXTRA_GROUND_MATERIALS[zoneId];
}

/** Zones without a full theme still get a map tint that matches their floor material and lighting. */
const EXTRA_MAP_TINTS: Readonly<Partial<Record<number, string>>> = {
  0: '#e6c17a',
  1: '#9fb4c4',
  4: '#6fe08a',
  5: '#d68b5a',
  6: '#8fd3c0',
  7: '#8fa9b8',
  8: '#a0b6c6',
  9: '#b88a63',
  10: '#d0a46a',
};

export function zoneMapTint(zoneId: number): string | undefined {
  return ZONE_THEMES[zoneId]?.mapTint ?? EXTRA_MAP_TINTS[zoneId];
}