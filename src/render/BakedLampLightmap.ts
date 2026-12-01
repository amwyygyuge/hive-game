import { ClampToEdgeWrapping, Color, DataTexture, DataUtils, HalfFloatType, LinearFilter, RGBAFormat, Vector2 } from 'three';
import type { LampView, SolidView, ZoneView } from '../contracts';
import { LampOcclusion } from './LampOcclusion';
import type { LampLightmapUniforms } from './MaterialEffects';
import { zonePower } from './zonePower';
import { ZONE_THEMES } from '../domain/ZoneThemes';

const RESOLUTION = 512;
const CHANNELS = 3;
const LAMP_HEIGHT = 3.4;
const LAMP_CUTOFF = 14;
const LAMP_DECAY = 1.6;
const LAMP_INTENSITY = 30;
const COOL_COLOR = 0x9abcc1;
const ALARM_COLOR = 0xd25349;
// Unthemed zones fall back to COOL_COLOR; at full gain they flatten most of the map into one grey wash.
const COOL_GAIN = 0.35;
const DARK_STAGE = 5;
const DIMMED_STAGE = 3;
const STEADY_FLICKER = 0.06;
const DIMMED_FLICKER = 0.7;
const BUILDING_HEIGHT = 2.5;
const TEXEL_INDICES = Array.from({ length: RESOLUTION * RESOLUTION }, (_, value) => value);

/** Bakes each zone's street-lamp field once, then composes the active lightmap when the collected set changes. */
export class BakedLampLightmap {
  readonly uniforms: LampLightmapUniforms;
  private readonly zones: readonly ZoneView[];
  private readonly zoneFields: Float32Array;
  private readonly walkable: Uint8Array;
  private readonly data: Uint16Array;
  private readonly texture: DataTexture;
  private readonly width: number;
  private readonly depth: number;
  private readonly composeTotals = new Float32Array(3);

  constructor(options: { lamps:readonly LampView[]; zones:readonly ZoneView[]; solids:readonly SolidView[]; width:number; depth:number }) {
    this.zones = options.zones;
    this.width = options.width;
    this.depth = options.depth;
    const occluders = new LampOcclusion({
      solids: options.solids.filter(solid => solid.kind === 'building' && solid.height >= BUILDING_HEIGHT),
      width: options.width, depth: options.depth,
    });
    this.zoneFields = this.accumulate(options.lamps, occluders);
    this.walkable = this.bakeWalkableMask(options.solids);
    this.data = new Uint16Array(RESOLUTION * RESOLUTION * 4);
    this.texture = new DataTexture(this.data, RESOLUTION, RESOLUTION, RGBAFormat, HalfFloatType);
    this.texture.minFilter = LinearFilter;
    this.texture.magFilter = LinearFilter;
    this.texture.wrapS = ClampToEdgeWrapping;
    this.texture.wrapT = ClampToEdgeWrapping;
    this.uniforms = {
      map: { value: this.texture },
      min: { value: new Vector2(-options.width / 2, -options.depth / 2) },
      size: { value: new Vector2(options.width, options.depth) },
      time: { value: 0 },
      flicker: { value: BakedLampLightmap.flickerStrength(0) },
    };
    this.compose([], 0);
  }

  setCollectedZones(zones: readonly number[], batteriesCollected: number): void {
    this.compose(zones, batteriesCollected);
    this.uniforms.flicker.value = BakedLampLightmap.flickerStrength(batteriesCollected);
  }

  dispose(): void { this.texture.dispose(); }

  private compose(collectedZones: readonly number[], stage: number): void {
    const collected = new Set(collectedZones);
    const powers = this.zones.map(zone => zonePower({ isAlwaysLit:zone.isAlwaysLit, isCollected:collected.has(zone.id), stage }));
    const texels = RESOLUTION * RESOLUTION;
    const totals = this.composeTotals;
    for (const texel of TEXEL_INDICES) {
      totals[0] = 0; totals[1] = 0; totals[2] = 0;
      for (const [index, power] of powers.entries()) {
        if (power === 0) continue;
        const base = (index * texels + texel) * CHANNELS;
        totals[0] += this.zoneFields[base]! * power;
        totals[1] += this.zoneFields[base + 1]! * power;
        totals[2] += this.zoneFields[base + 2]! * power;
      }
      const offset = texel * 4;
      this.data[offset] = DataUtils.toHalfFloat(totals[0]!);
      this.data[offset + 1] = DataUtils.toHalfFloat(totals[1]!);
      this.data[offset + 2] = DataUtils.toHalfFloat(totals[2]!);
      this.data[offset + 3] = DataUtils.toHalfFloat(this.walkable[texel]!);
    }
    this.texture.needsUpdate = true;
  }

  private accumulate(lamps: readonly LampView[], occluders: LampOcclusion): Float32Array {
    const texels = RESOLUTION * RESOLUTION;
    const field = new Float32Array(this.zones.length * texels * CHANNELS);
    const stepX = this.width / RESOLUTION;
    const stepZ = this.depth / RESOLUTION;
    for (const lamp of lamps) {
      const themeColor = ZONE_THEMES[lamp.zone]?.lampColor;
      const isCoolFallback = themeColor === undefined && !lamp.isAlarm;
      const color = new Color(themeColor ?? (lamp.isAlarm ? ALARM_COLOR : COOL_COLOR));
      const gain = lamp.gain * (isCoolFallback ? COOL_GAIN : 1);
      const startX = Math.max(0, Math.floor((lamp.x - LAMP_CUTOFF + this.width / 2) / stepX));
      const endX = Math.min(RESOLUTION - 1, Math.ceil((lamp.x + LAMP_CUTOFF + this.width / 2) / stepX));
      const startZ = Math.max(0, Math.floor((lamp.z - LAMP_CUTOFF + this.depth / 2) / stepZ));
      const endZ = Math.min(RESOLUTION - 1, Math.ceil((lamp.z + LAMP_CUTOFF + this.depth / 2) / stepZ));
      for (const z of Array.from({ length: endZ - startZ + 1 }, (_, value) => startZ + value)) {
        for (const x of Array.from({ length: endX - startX + 1 }, (_, value) => startX + value)) {
          const worldX = -this.width / 2 + (x + 0.5) * stepX;
          const worldZ = -this.depth / 2 + (z + 0.5) * stepZ;
          const dx = worldX - lamp.x;
          const dz = worldZ - lamp.z;
          const distance = Math.sqrt(dx * dx + dz * dz + LAMP_HEIGHT * LAMP_HEIGHT);
          if (distance >= LAMP_CUTOFF) continue;
          if (!occluders.isClear({ fromX: lamp.x, fromZ: lamp.z, toX: worldX, toZ: worldZ })) continue;
          const window = Math.max(0, 1 - Math.pow(distance / LAMP_CUTOFF, 4));
          const attenuation = window * window / Math.max(Math.pow(distance, LAMP_DECAY), 0.01);
          const weight = attenuation * (LAMP_HEIGHT / distance) * LAMP_INTENSITY * gain;
          const base = (lamp.zone * texels + z * RESOLUTION + x) * CHANNELS;
          field[base] += color.r * weight;
          field[base + 1] += color.g * weight;
          field[base + 2] += color.b * weight;
        }
      }
    }
    return field;
  }

  /** Floor exists outside building/barrier footprints; the alpha is sampled as a discard mask by the floor shader. */
  private bakeWalkableMask(solids: readonly SolidView[]): Uint8Array {
    const texels = RESOLUTION * RESOLUTION;
    const mask = new Uint8Array(texels);
    const stepX = this.width / RESOLUTION;
    const stepZ = this.depth / RESOLUTION;
    for (const texel of Array.from({ length: texels }, (_, value) => value)) {
      const x = -this.width / 2 + ((texel % RESOLUTION) + 0.5) * stepX;
      const z = -this.depth / 2 + (Math.floor(texel / RESOLUTION) + 0.5) * stepZ;
      const isInside = solids.some(solid =>
        Math.abs(x - solid.x) <= solid.width / 2 && Math.abs(z - solid.z) <= solid.depth / 2);
      mask[texel] = isInside ? 0 : 1;
    }
    return mask;
  }

  private static flickerStrength(stage: number): number {
    if (stage >= DARK_STAGE) return 0;
    return stage >= DIMMED_STAGE ? DIMMED_FLICKER : STEADY_FLICKER;
  }
}
