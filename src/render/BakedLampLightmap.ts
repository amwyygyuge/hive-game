import { ClampToEdgeWrapping, Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, Vector2 } from 'three';
import type { RegionView, WallView } from '../contracts';
import { LampOcclusion } from './LampOcclusion';
import type { LampLightmapUniforms } from './MaterialEffects';

const RESOLUTION = 256;
const CHANNELS = 3;
const LAMP_SPACING = 9;
const LAMP_HEIGHT = 3.2;
const LAMP_CUTOFF = 11;
const LAMP_DECAY = 1.6;
// Tuned so baked pools read against the hemisphere floor light; the retired 5.5 cd pooled lights were almost invisible.
const LAMP_INTENSITY = 22;
const COOL_COLOR = 0x9abcc1;
const ALARM_COLOR = 0xd25349;
// Red is a danger accent, not a room wash: only the hatchery, both queen chambers and the deep well stay red.
const ALARM_REGION_IDS = new Set([9, 11, 13, 15]);
const ALARM_GAIN = 0.45;
const DARK_STAGE = 5;
const DIMMED_STAGE = 3;
const DIMMED_POWER = 0.15;
const BASE_POWER_FLOOR = 0.25;
const BASE_POWER_STEP = 0.28;
// Tubes only visibly flicker while their room is browned out, like the retired pooled lights did.
const STEADY_FLICKER = 0.06;
const DIMMED_FLICKER = 0.7;

interface GridLamp { x: number; z: number; region: number; color: Color; gain: number }

/**
 * Bakes the static lamp grid into one HDR lightmap per darkness stage (battery count), replacing ten pooled
 * point lights. Texels store lamp irradiance in world XZ; the stage texture is swapped when a battery is pulled.
 */
export class BakedLampLightmap {
  readonly uniforms: LampLightmapUniforms;
  private readonly stageTextures: DataTexture[] = [];
  private readonly stageCount: number;
  private activeStage = 0;
  private flickerStrength = 0;

  constructor(options: { regions: readonly RegionView[]; walls: readonly WallView[]; width: number; depth: number; stageCount: number }) {
    this.stageCount = options.stageCount;
    const lamps = this.placeLamps(options);
    const occluders = new LampOcclusion({ walls: options.walls, width: options.width, depth: options.depth });
    const fields = this.accumulateRegionFields(lamps, occluders, options);
    const walkable = this.bakeWalkableMask(options);
    for (const stage of Array.from({ length: this.stageCount }, (_, value) => value)) {
      this.stageTextures.push(this.bakeStage(fields, walkable, stage, options.regions));
    }
    this.flickerStrength = BakedLampLightmap.flickerStrength(0);
    this.uniforms = {
      map: { value: this.stageTextures[0] },
      min: { value: new Vector2(-options.width / 2, -options.depth / 2) },
      size: { value: new Vector2(options.width, options.depth) },
      time: { value: 0 },
      flicker: { value: this.flickerStrength },
    };
  }

  setStage(batteriesCollected: number): void {
    const stage = Math.min(this.stageCount - 1, Math.max(0, batteriesCollected));
    if (stage === this.activeStage) return;
    this.activeStage = stage;
    this.uniforms.map.value = this.stageTextures[stage];
    this.flickerStrength = BakedLampLightmap.flickerStrength(stage);
    this.uniforms.flicker.value = this.flickerStrength;
  }

  dispose(): void { for (const texture of this.stageTextures) texture.dispose(); }

  private placeLamps(options: { regions: readonly RegionView[]; width: number; depth: number }): GridLamp[] {
    const columns = Math.max(1, Math.round(options.width / LAMP_SPACING));
    const rows = Math.max(1, Math.round(options.depth / LAMP_SPACING));
    const lamps: GridLamp[] = [];
    for (const row of Array.from({ length: rows }, (_, value) => value)) {
      for (const column of Array.from({ length: columns }, (_, value) => value)) {
        const x = -options.width / 2 + (column + 0.5) * (options.width / columns);
        const z = -options.depth / 2 + (row + 0.5) * (options.depth / rows);
        const region = options.regions.findIndex((candidate) =>
          Math.abs(candidate.x - x) < candidate.width / 2 && Math.abs(candidate.z - z) < candidate.depth / 2);
        if (region < 0) continue;
        const isAlarm = ALARM_REGION_IDS.has(options.regions[region].id);
        lamps.push({ x, z, region, color: new Color(isAlarm ? ALARM_COLOR : COOL_COLOR), gain: isAlarm ? ALARM_GAIN : 1 });
      }
    }
    return lamps;
  }

  /**
   * Each lamp only touches texels inside its cutoff, and contributes to its own region's field.
   * Splitting per region lets every stage reuse the same field instead of re-running the lamp loop.
   */
  private accumulateRegionFields(lamps: readonly GridLamp[], occluders: LampOcclusion, options: { regions: readonly RegionView[]; width: number; depth: number }): Float32Array {
    const texels = RESOLUTION * RESOLUTION;
    const field = new Float32Array(options.regions.length * texels * CHANNELS);
    const stepX = options.width / RESOLUTION;
    const stepZ = options.depth / RESOLUTION;
    for (const lamp of lamps) {
      const startX = Math.max(0, Math.floor((lamp.x - LAMP_CUTOFF + options.width / 2) / stepX));
      const endX = Math.min(RESOLUTION - 1, Math.ceil((lamp.x + LAMP_CUTOFF + options.width / 2) / stepX));
      const startZ = Math.max(0, Math.floor((lamp.z - LAMP_CUTOFF + options.depth / 2) / stepZ));
      const endZ = Math.min(RESOLUTION - 1, Math.ceil((lamp.z + LAMP_CUTOFF + options.depth / 2) / stepZ));
      for (const z of Array.from({ length: endZ - startZ + 1 }, (_, value) => startZ + value)) {
        for (const x of Array.from({ length: endX - startX + 1 }, (_, value) => startX + value)) {
          const worldX = -options.width / 2 + (x + 0.5) * stepX;
          const worldZ = -options.depth / 2 + (z + 0.5) * stepZ;
          const dx = worldX - lamp.x;
          const dz = worldZ - lamp.z;
          const distance = Math.sqrt(dx * dx + dz * dz + LAMP_HEIGHT * LAMP_HEIGHT);
          if (distance >= LAMP_CUTOFF) continue;
          if (!occluders.isClear({ fromX: lamp.x, fromZ: lamp.z, toX: worldX, toZ: worldZ })) continue;
          const window = Math.max(0, 1 - Math.pow(distance / LAMP_CUTOFF, 4));
          const attenuation = window * window / Math.max(Math.pow(distance, LAMP_DECAY), 0.01);
          const weight = attenuation * (LAMP_HEIGHT / distance) * LAMP_INTENSITY * lamp.gain;
          const base = (lamp.region * texels + z * RESOLUTION + x) * CHANNELS;
          field[base] += lamp.color.r * weight;
          field[base + 1] += lamp.color.g * weight;
          field[base + 2] += lamp.color.b * weight;
        }
      }
    }
    return field;
  }

  /** Alpha channel doubles as the walkable mask: solid rock must never show the tiled floor through a cut wall. */
  private bakeWalkableMask(options: { regions: readonly RegionView[]; width: number; depth: number }): Uint8Array {
    const texels = RESOLUTION * RESOLUTION;
    const mask = new Uint8Array(texels);
    const stepX = options.width / RESOLUTION;
    const stepZ = options.depth / RESOLUTION;
    for (const texel of Array.from({ length: texels }, (_, value) => value)) {
      const x = -options.width / 2 + ((texel % RESOLUTION) + 0.5) * stepX;
      const z = -options.depth / 2 + (Math.floor(texel / RESOLUTION) + 0.5) * stepZ;
      const isInside = options.regions.some(region =>
        Math.abs(x - region.x) <= region.width / 2 && Math.abs(z - region.z) <= region.depth / 2);
      mask[texel] = isInside ? 1 : 0;
    }
    return mask;
  }

  private bakeStage(fields: Float32Array, walkable: Uint8Array, stage: number, regions: readonly RegionView[]): DataTexture {
    const texels = RESOLUTION * RESOLUTION;
    const powers = regions.map(region => BakedLampLightmap.regionPower(region.id, stage));
    const data = new Uint16Array(texels * 4);
    for (const texel of Array.from({ length: texels }, (_, value) => value)) {
      let red = 0, green = 0, blue = 0;
      for (const [index, power] of powers.entries()) {
        if (power === 0) continue;
        const base = (index * texels + texel) * CHANNELS;
        red += fields[base] * power;
        green += fields[base + 1] * power;
        blue += fields[base + 2] * power;
      }
      const offset = texel * 4;
      data[offset] = DataUtils.toHalfFloat(red);
      data[offset + 1] = DataUtils.toHalfFloat(green);
      data[offset + 2] = DataUtils.toHalfFloat(blue);
      data[offset + 3] = DataUtils.toHalfFloat(walkable[texel]);
    }
    const texture = new DataTexture(data, RESOLUTION, RESOLUTION, RGBAFormat, HalfFloatType);
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.needsUpdate = true;
    return texture;
  }

  private static flickerStrength(stage: number): number {
    if (stage >= DARK_STAGE) return 0;
    return stage >= DIMMED_STAGE ? DIMMED_FLICKER : STEADY_FLICKER;
  }

  /** Same darkness curve the removed per-frame `power` array used: full until stage 3, alternating dim, then dark. */
  private static regionPower(regionId: number, stage: number): number {
    if (stage >= DARK_STAGE) return 0;
    if (stage >= DIMMED_STAGE) return regionId % 2 === 0 ? 0 : DIMMED_POWER;
    return Math.max(BASE_POWER_FLOOR, 1 - stage * BASE_POWER_STEP);
  }
}
