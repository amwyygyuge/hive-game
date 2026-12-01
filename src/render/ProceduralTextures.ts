import {
  CanvasTexture, ClampToEdgeWrapping, DataTexture, EquirectangularReflectionMapping, LinearFilter, RepeatWrapping, RGBAFormat,
  SRGBColorSpace, UnsignedByteType, type Texture,
} from 'three';
import type { GroundMaterial } from '../domain/ZoneThemes';

const TEXTURE_SIZE = 512;
const ZONE_TEXTURE_SIZE = 2048;
const DETAIL_TEXTURE_SIZE = 512;
const TILE_COUNT = 4;
const TILE_GRID = TEXTURE_SIZE / TILE_COUNT;
const NOISE_COUNT = 6400;
const NOISE_GRID = 80;
const NOISE_CELL = TEXTURE_SIZE / NOISE_GRID;
const NORMAL_STRENGTH = 2.4;
const ROUGHNESS_BASE = 0.95;
const ROUGHNESS_CONTRAST = 0.28;
const MIN_ROUGHNESS = 0.45;
const PARTICLE_SIZE = 64;
const COOKIE_SIZE = 512;
const ENVIRONMENT_SIZE = { width: 256, height: 128 } as const;
const MACRO_SIZE = 256;
const MACRO_FREQUENCY = 3.4;
const MACRO_OCTAVES = [1, 0.5, 0.25, 0.125] as const;
const MACRO_OCTAVE_SCALE = 2;
const MACRO_WEIGHT = MACRO_OCTAVES.reduce((sum, amplitude) => sum + amplitude, 0);
const MACRO_GRIME_BASE = 0.42;
const MACRO_GRIME_SPAN = 0.5;
const MACRO_WET_LOW = 0.56;
const MACRO_WET_HIGH = 0.72;
const MACRO_WET_SCALE = 1.7;
const MACRO_WET_OFFSET = 3.1;
const CONTACT_SIZE = 128;
const CONTACT_INNER_ALPHA = 0.95;
const CONTACT_MID_ALPHA = 0.42;
const CONTACT_MID_STOP = 0.52;

export interface SurfaceMaps {
  readonly map: CanvasTexture;
  readonly normalMap: CanvasTexture;
  readonly roughnessMap: CanvasTexture;
}

export interface ZoneSurface extends SurfaceMaps {
  readonly alphaMap: CanvasTexture;
  readonly detailNormalMap: CanvasTexture;
  readonly detailRoughnessMap: CanvasTexture;
  readonly detailAlbedoMap: CanvasTexture;
  readonly detailNormalStrength: number;
  readonly detailRoughnessStrength: number;
  readonly detailAlbedoStrength: number;
  readonly detailAOStrength: number;
  readonly metalness: number;
  readonly normalScale: number;
}

export interface FloorDetailMaps {
  readonly normalMap: CanvasTexture;
  readonly roughnessMap: CanvasTexture;
  readonly albedoMap: CanvasTexture;
  readonly normalStrength: number;
  readonly roughnessStrength: number;
  readonly albedoStrength: number;
  readonly aoStrength: number;
}

interface SurfaceProfile {
  readonly normalStrength: number;
  readonly roughnessBase: number;
  readonly roughnessContrast: number;
  readonly minRoughness: number;
  readonly aoStrength: number;
  readonly aoFloor: number;
}

const SURFACE_PROFILES = {
  default: {
    normalStrength: NORMAL_STRENGTH, roughnessBase: ROUGHNESS_BASE,
    roughnessContrast: ROUGHNESS_CONTRAST, minRoughness: MIN_ROUGHNESS,
    aoStrength: 1.8, aoFloor: 0.65,
  },
  biomass: { normalStrength: 2.2, roughnessBase: 0.54, roughnessContrast: 0.38, minRoughness: 0.22, aoStrength: 3.2, aoFloor: 0.4 },
  metal: { normalStrength: 3.2, roughnessBase: 0.48, roughnessContrast: 0.38, minRoughness: 0.16, aoStrength: 2.4, aoFloor: 0.52 },
  rock: { normalStrength: 3.6, roughnessBase: 0.9, roughnessContrast: 0.16, minRoughness: 0.65, aoStrength: 3.6, aoFloor: 0.32 },
} as const satisfies Record<'default' | GroundMaterial, SurfaceProfile>;

interface DetailProfile {
  readonly surface: SurfaceProfile;
  readonly normalStrength: number;
  readonly roughnessStrength: number;
  readonly albedoStrength: number;
  readonly aoStrength: number;
  readonly octaves: readonly { readonly grid: number; readonly amplitude: number }[];
}

const DETAIL_PROFILES = {
  biomass: {
    surface: { normalStrength: 1.8, roughnessBase: 0.55, roughnessContrast: 0.22, minRoughness: 0.32, aoStrength: 2.0, aoFloor: 0.6 },
    normalStrength: 0.35, roughnessStrength: 0.18, albedoStrength: 0.2, aoStrength: 0.6,
    octaves: [{ grid: 8, amplitude: 0.3 }, { grid: 16, amplitude: 0.28 }, { grid: 32, amplitude: 0.24 }, { grid: 64, amplitude: 0.18 }],
  },
  metal: {
    surface: { normalStrength: 2.2, roughnessBase: 0.46, roughnessContrast: 0.2, minRoughness: 0.18, aoStrength: 1.8, aoFloor: 0.62 },
    normalStrength: 0.45, roughnessStrength: 0.24, albedoStrength: 0.16, aoStrength: 0.5,
    octaves: [{ grid: 16, amplitude: 0.28 }, { grid: 32, amplitude: 0.28 }, { grid: 64, amplitude: 0.24 }, { grid: 128, amplitude: 0.2 }],
  },
  rock: {
    surface: { normalStrength: 2.6, roughnessBase: 0.9, roughnessContrast: 0.15, minRoughness: 0.66, aoStrength: 2.4, aoFloor: 0.5 },
    normalStrength: 0.5, roughnessStrength: 0.28, albedoStrength: 0.22, aoStrength: 0.65,
    octaves: [{ grid: 16, amplitude: 0.28 }, { grid: 32, amplitude: 0.28 }, { grid: 64, amplitude: 0.24 }, { grid: 128, amplitude: 0.2 }],
  },
  asphalt: {
    surface: { normalStrength: 1.2, roughnessBase: 0.78, roughnessContrast: 0.18, minRoughness: 0.42, aoStrength: 1.6, aoFloor: 0.6 },
    normalStrength: 0.22, roughnessStrength: 0.2, albedoStrength: 0.14, aoStrength: 0.45,
    octaves: [{ grid: 8, amplitude: 0.3 }, { grid: 16, amplitude: 0.28 }, { grid: 32, amplitude: 0.24 }, { grid: 64, amplitude: 0.18 }],
  },
} as const satisfies Record<GroundMaterial | 'asphalt', DetailProfile>;

const ZONE_ALPHA_HOLD = 0.62;
const ZONE_FLOOR_METALNESS = { biomass: 0, metal: 0.4, rock: 0.02 } as const satisfies Record<GroundMaterial, number>;

type WrapMode = 'repeat' | 'clamp';
interface CanvasPoint { readonly x: number; readonly y: number; }
interface ZonePaint { readonly albedo: HTMLCanvasElement; readonly height: HTMLCanvasElement; }
const HEX_CORNERS = [0, 1, 2, 3, 4, 5] as const;
const ZONE_HEIGHT_BASE = 0.46;
const ZONE_HEIGHT_CREVICE = 0.22;
const ZONE_HEIGHT_RAISED = 0.68;
const ZONE_HEIGHT_RIM = 0.58;
const heightFill = (value: number): string => {
  const shade = Math.round(Math.min(1, Math.max(0, value)) * 255);
  return `rgb(${shade},${shade},${shade})`;
};

/** All runtime-painted textures: tiled floor/wall PBR sets, map-wide grime/wetness, decals, particle sprite, flashlight cookie and the reflection probe source. */
export class ProceduralTextures {
  private seed = 28741;
  readonly floor: SurfaceMaps;
  readonly wall: SurfaceMaps;
  readonly zoneFloor: Readonly<Record<GroundMaterial, ZoneSurface>>;
  readonly asphaltDetail: FloorDetailMaps;
  readonly blood: CanvasTexture;
  readonly scorch: CanvasTexture;
  readonly oil: CanvasTexture;
  readonly particle: CanvasTexture;
  readonly flashlightCookie: CanvasTexture;
  readonly environment: CanvasTexture;
  readonly floorMacro: DataTexture;
  readonly contactShadow: CanvasTexture;
  private readonly textures: Texture[] = [];

  constructor(private readonly options: { anisotropy: number }) {
    this.floor = this.makeSurface(this.paintFloor());
    this.wall = this.makeSurface(this.paintWall());
    const biomassDetail = this.makeDetailMaps('biomass');
    const metalDetail = this.makeDetailMaps('metal');
    const rockDetail = this.makeDetailMaps('rock');
    this.asphaltDetail = this.makeDetailMaps('asphalt');
    this.zoneFloor = {
      biomass: this.makeZoneSurface(this.paintBiomassFloor(), SURFACE_PROFILES.biomass, ZONE_FLOOR_METALNESS.biomass, biomassDetail),
      metal: this.makeZoneSurface(this.paintMetalFloor(), SURFACE_PROFILES.metal, ZONE_FLOOR_METALNESS.metal, metalDetail),
      rock: this.makeZoneSurface(this.paintRockFloor(), SURFACE_PROFILES.rock, ZONE_FLOOR_METALNESS.rock, rockDetail),
    };
    this.blood = this.makeBlood();
    this.scorch = this.makeScorch();
    this.oil = this.makeOil();
    this.particle = this.makeParticle();
    this.flashlightCookie = this.makeFlashlightCookie();
    this.environment = this.makeEnvironment();
    this.floorMacro = this.makeFloorMacro();
    this.contactShadow = this.makeContactShadow();
    for (const maps of [this.floor, this.wall]) this.textures.push(maps.map, maps.normalMap, maps.roughnessMap);
    for (const surface of Object.values(this.zoneFloor)) this.textures.push(
      surface.map, surface.normalMap, surface.roughnessMap, surface.alphaMap,
      surface.detailNormalMap, surface.detailRoughnessMap, surface.detailAlbedoMap,
    );
    this.textures.push(
      this.asphaltDetail.normalMap, this.asphaltDetail.roughnessMap, this.asphaltDetail.albedoMap,
      this.blood, this.scorch, this.oil, this.particle, this.flashlightCookie, this.environment, this.floorMacro, this.contactShadow,
    );
    for (const texture of this.textures) texture.anisotropy = this.options.anisotropy;
  }

  private random(): number {
    this.seed = (this.seed * 1664525 + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private canvas(width = TEXTURE_SIZE, height = TEXTURE_SIZE): { canvas: HTMLCanvasElement; context: CanvasRenderingContext2D } {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建程序化纹理');
    return { canvas, context };
  }

  private colorTexture(canvas: HTMLCanvasElement, wrap: WrapMode): CanvasTexture {
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = wrap === 'repeat' ? RepeatWrapping : ClampToEdgeWrapping;
    texture.wrapT = texture.wrapS;
    return texture;
  }

  private dataTexture(canvas: HTMLCanvasElement): CanvasTexture {
    const texture = new CanvasTexture(canvas);
    texture.wrapS = RepeatWrapping;
    texture.wrapT = RepeatWrapping;
    return texture;
  }

  private makeSurface(albedo: HTMLCanvasElement): SurfaceMaps {
    const { normalMap, roughnessMap } = this.deriveSurface(albedo);
    return { map: this.colorTexture(albedo, 'repeat'), normalMap, roughnessMap };
  }

  private makeZoneSurface(paint: ZonePaint, profile: SurfaceProfile, metalness: number, detail: FloorDetailMaps): ZoneSurface {
    const { normalMap, roughnessMap } = this.deriveSurface(paint.height, profile);
    for (const map of [normalMap, roughnessMap]) {
      map.wrapS = ClampToEdgeWrapping;
      map.wrapT = ClampToEdgeWrapping;
    }
    const albedoContext = paint.albedo.getContext('2d');
    if (!albedoContext) throw new Error('无法写入程序化地面反照率');
    albedoContext.globalCompositeOperation = 'destination-in';
    albedoContext.drawImage(paint.height, 0, 0);
    albedoContext.globalCompositeOperation = 'source-over';
    return {
      map: this.colorTexture(paint.albedo, 'clamp'),
      normalMap,
      roughnessMap,
      alphaMap: this.makeZoneAlpha(paint.albedo.width),
      detailNormalMap: detail.normalMap,
      detailRoughnessMap: detail.roughnessMap,
      detailAlbedoMap: detail.albedoMap,
      detailNormalStrength: detail.normalStrength,
      detailRoughnessStrength: detail.roughnessStrength,
      detailAlbedoStrength: detail.albedoStrength,
      detailAOStrength: detail.aoStrength,
      metalness,
      normalScale: 1,
    };
  }

  private makeDetailMaps(material: GroundMaterial | 'asphalt'): FloorDetailMaps {
    const profile = DETAIL_PROFILES[material];
    const height = this.paintDetailHeight(material);
    const { normalMap, roughnessMap } = this.deriveSurface(height, profile.surface);
    return {
      normalMap,
      roughnessMap,
      albedoMap: this.dataTexture(height),
      normalStrength: profile.normalStrength,
      roughnessStrength: profile.roughnessStrength,
      albedoStrength: profile.albedoStrength,
      aoStrength: profile.aoStrength,
    };
  }

  /** Tileable fractal height for the 4 m detail layer; keeps the normal and roughness independent of albedo. */
  private paintDetailHeight(material: GroundMaterial | 'asphalt'): HTMLCanvasElement {
    const size = DETAIL_TEXTURE_SIZE;
    const profile = DETAIL_PROFILES[material];
    const { canvas, context } = this.canvas(size, size);
    const values = new Float32Array(size * size);
    for (const octave of profile.octaves) {
      const grid = octave.grid;
      const lattice = Array.from({ length: grid * grid }, () => this.random());
      for (const y of Array.from({ length: size }, (_, value) => value)) {
        for (const x of Array.from({ length: size }, (_, value) => value)) {
          const u = (x / size) * grid;
          const v = (y / size) * grid;
          const x0 = Math.floor(u) % grid;
          const y0 = Math.floor(v) % grid;
          const x1 = (x0 + 1) % grid;
          const y1 = (y0 + 1) % grid;
          const tx = u - Math.floor(u);
          const ty = v - Math.floor(v);
          const sx = tx * tx * (3 - 2 * tx);
          const sy = ty * ty * (3 - 2 * ty);
          const top = lattice[y0 * grid + x0]! + (lattice[y0 * grid + x1]! - lattice[y0 * grid + x0]!) * sx;
          const bottom = lattice[y1 * grid + x0]! + (lattice[y1 * grid + x1]! - lattice[y1 * grid + x0]!) * sx;
          values[y * size + x]! += (top + (bottom - top) * sy) * octave.amplitude;
        }
      }
    }
    const image = context.createImageData(size, size);
    for (const index of Array.from({ length: size * size }, (_, value) => value)) {
      const base = values[index]!;
      const brushed = material === 'metal'
        ? 0.18 * (0.5 + 0.5 * Math.sin((Math.floor(index / size) / size) * Math.PI * 2 * 96 + base * 2.5))
        : 0;
      const shade = Math.min(1, Math.max(0, base + brushed));
      image.data[index * 4] = shade * 255;
      image.data[index * 4 + 1] = shade * 255;
      image.data[index * 4 + 2] = shade * 255;
      image.data[index * 4 + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    return canvas;
  }

  private makeZoneAlpha(size: number): CanvasTexture {
    const { canvas, context } = this.canvas(size, size);
    const center = size / 2;
    const gradient = context.createRadialGradient(center, center, 0, center, center, center);
    gradient.addColorStop(0, '#ffffff');
    gradient.addColorStop(ZONE_ALPHA_HOLD, '#ffffff');
    gradient.addColorStop(1, '#000000');
    context.fillStyle = gradient;
    context.fillRect(0, 0, size, size);
    const texture = new CanvasTexture(canvas);
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    return texture;
  }

  /** One luminance pass feeds both maps: slopes become the normal map, brightness becomes roughness variation. */
  private deriveSurface(albedo: HTMLCanvasElement, profile: SurfaceProfile = SURFACE_PROFILES.default): { normalMap: CanvasTexture; roughnessMap: CanvasTexture } {
    const size = albedo.width;
    const surfaceContext = albedo.getContext('2d');
    const sourceImage = surfaceContext?.getImageData(0, 0, size, size);
    if (!surfaceContext || !sourceImage) throw new Error('无法读取程序化纹理像素');
    const source = sourceImage.data;
    const normal = this.canvas(size, size);
    const roughness = this.canvas(size, size);
    const normalImage = normal.context.createImageData(size, size);
    const roughnessImage = roughness.context.createImageData(size, size);
    const luminance = (x: number, y: number): number => {
      const index = (((y + size) % size) * size + ((x + size) % size)) * 4;
      return (source[index] * 0.2126 + source[index + 1] * 0.7152 + source[index + 2] * 0.0722) / 255;
    };
    for (const y of Array.from({ length: size }, (_, value) => value)) {
      for (const x of Array.from({ length: size }, (_, value) => value)) {
        const index = (y * size + x) * 4;
        const left = luminance(x - 1, y), right = luminance(x + 1, y);
        const up = luminance(x, y - 1), down = luminance(x, y + 1);
        const center = luminance(x, y);
        const dx = (right - left) * profile.normalStrength;
        const dy = (down - up) * profile.normalStrength;
        const length = Math.hypot(dx, dy, 1);
        normalImage.data[index] = (-dx / length * 0.5 + 0.5) * 255;
        normalImage.data[index + 1] = (dy / length * 0.5 + 0.5) * 255;
        normalImage.data[index + 2] = (1 / length * 0.5 + 0.5) * 255;
        normalImage.data[index + 3] = 255;
        const value = Math.min(1, Math.max(profile.minRoughness, profile.roughnessBase - center * profile.roughnessContrast)) * 255;
        roughnessImage.data[index] = value;
        roughnessImage.data[index + 1] = value;
        roughnessImage.data[index + 2] = value;
        roughnessImage.data[index + 3] = 255;
        // Cavity: a pixel lower than its neighbours is a groove; reuse the four cardinal samples already read above.
        const neighborAverage = (left + right + up + down) * 0.25;
        const cavity = Math.max(0, neighborAverage - center);
        const ao = Math.min(1, Math.max(profile.aoFloor, 1 - cavity * profile.aoStrength));
        source[index + 3] = Math.round(ao * 255);
      }
    }
    surfaceContext.putImageData(sourceImage, 0, 0);
    normal.context.putImageData(normalImage, 0, 0);
    roughness.context.putImageData(roughnessImage, 0, 0);
    return { normalMap: this.dataTexture(normal.canvas), roughnessMap: this.dataTexture(roughness.canvas) };
  }

  private noise(context: CanvasRenderingContext2D): void {
    for (const index of Array.from({ length: NOISE_COUNT }, (_, value) => value)) {
      const shade = 25 + Math.floor(this.random() * 45);
      context.fillStyle = `rgba(${shade},${shade + 6},${shade + 8},.26)`;
      context.fillRect((index % NOISE_GRID) * NOISE_CELL, Math.floor(index / NOISE_GRID) * NOISE_CELL, 4, 4);
    }
  }

  private paintFloor(): HTMLCanvasElement {
    const { canvas, context } = this.canvas();
    context.fillStyle = '#526066';
    context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    this.noise(context);
    for (const row of Array.from({ length: TILE_COUNT }, (_, value) => value)) {
      for (const column of Array.from({ length: TILE_COUNT }, (_, value) => value)) {
        const x = row * TILE_GRID;
        const y = column * TILE_GRID;
        context.strokeStyle = '#1b292e';
        context.lineWidth = 4;
        context.strokeRect(x + 2, y + 2, TILE_GRID - 4, TILE_GRID - 4);
        context.strokeStyle = '#758081';
        context.lineWidth = 1.4;
        context.strokeRect(x + 8, y + 8, TILE_GRID - 16, TILE_GRID - 16);
        context.fillStyle = '#182328';
        for (const corner of [[14, 14], [TILE_GRID - 18, 14], [14, TILE_GRID - 18], [TILE_GRID - 18, TILE_GRID - 18]]) {
          context.fillRect(x + corner[0], y + corner[1], 4, 4);
        }
        // Per-tile wear breaks the stamped look without adding a second tiling layer.
        const wear = this.random();
        context.fillStyle = wear > 0.55 ? 'rgba(198,212,214,0.03)' : 'rgba(4,10,12,0.05)';
        context.fillRect(x + 6, y + 6, TILE_GRID - 12, TILE_GRID - 12);
        if (wear > 0.84) {
          context.strokeStyle = 'rgba(8,14,16,0.32)';
          context.lineWidth = 1.2;
          context.beginPath();
          const startX = x + 18 + this.random() * (TILE_GRID - 36);
          context.moveTo(startX, y + 18);
          context.lineTo(startX + (this.random() - 0.5) * 26, y + TILE_GRID - 18);
          context.stroke();
        }
        if (wear < 0.1) {
          const stainX = x + TILE_GRID * (0.3 + this.random() * 0.4);
          const stainZ = y + TILE_GRID * (0.3 + this.random() * 0.4);
          const stain = context.createRadialGradient(stainX, stainZ, 0, stainX, stainZ, TILE_GRID * 0.28);
          stain.addColorStop(0, 'rgba(10,16,18,0.22)');
          stain.addColorStop(1, 'rgba(10,16,18,0)');
          context.fillStyle = stain;
          context.fillRect(x, y, TILE_GRID, TILE_GRID);
        }
      }
    }
    for (const _index of Array.from({ length: 50 }, (_, value) => value)) {
      void _index;
      context.strokeStyle = 'rgba(10,18,20,.22)';
      context.beginPath();
      context.moveTo(this.random() * TEXTURE_SIZE, this.random() * TEXTURE_SIZE);
      context.lineTo(this.random() * TEXTURE_SIZE, this.random() * TEXTURE_SIZE);
      context.stroke();
    }
    return canvas;
  }

  private paintWall(): HTMLCanvasElement {
    const { canvas, context } = this.canvas();
    context.fillStyle = '#586065';
    context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    this.noise(context);
    const skirt = TEXTURE_SIZE * 0.7;
    context.fillStyle = '#26343a';
    context.fillRect(0, skirt, TEXTURE_SIZE, TEXTURE_SIZE - skirt);
    context.fillStyle = '#928057';
    context.fillRect(0, skirt, TEXTURE_SIZE, 28);
    const teeth = 24;
    for (const index of Array.from({ length: teeth }, (_, value) => value)) {
      const step = TEXTURE_SIZE / teeth;
      context.fillStyle = '#273034';
      context.beginPath();
      context.moveTo(index * step, skirt);
      context.lineTo(index * step + step * 0.48, skirt);
      context.lineTo(index * step - step * 0.08, skirt + 28);
      context.lineTo(index * step - step * 0.56, skirt + 28);
      context.fill();
    }
    // Direction-agnostic grime: the wall shader samples this texture triplanar, so streaks would bend per face.
    for (const _stain of Array.from({ length: 16 }, (_, value) => value)) {
      const stainX = this.random() * TEXTURE_SIZE;
      const stainY = this.random() * TEXTURE_SIZE;
      const radius = 20 + this.random() * 64;
      const grime = context.createRadialGradient(stainX, stainY, 0, stainX, stainY, radius);
      grime.addColorStop(0, 'rgba(10,16,18,0.17)');
      grime.addColorStop(1, 'rgba(10,16,18,0)');
      context.fillStyle = grime;
      context.fillRect(stainX - radius, stainY - radius, radius * 2, radius * 2);
    }
    for (const _scuff of Array.from({ length: 10 }, (_, value) => value)) {
      const scuffX = this.random() * TEXTURE_SIZE;
      const scuffY = this.random() * TEXTURE_SIZE;
      context.strokeStyle = 'rgba(168,178,176,0.09)';
      context.lineWidth = 1.6;
      context.beginPath();
      context.moveTo(scuffX, scuffY);
      context.lineTo(scuffX + (this.random() - 0.5) * 46, scuffY + (this.random() - 0.5) * 46);
      context.stroke();
    }
    context.strokeStyle = '#202c32';
    context.lineWidth = 6;
    context.strokeRect(4, 4, TEXTURE_SIZE - 8, TEXTURE_SIZE - 8);
    return canvas;
  }

  private softBlob(context: CanvasRenderingContext2D, x: number, y: number, radius: number, inner: string, outer: string): void {
    const gradient = context.createRadialGradient(x, y, 0, x, y, radius);
    gradient.addColorStop(0, inner);
    gradient.addColorStop(1, outer);
    context.fillStyle = gradient;
    context.beginPath(); context.arc(x, y, radius, 0, Math.PI * 2); context.fill();
  }

  private softEllipse(context: CanvasRenderingContext2D, x: number, y: number, radiusX: number, radiusY: number, angle: number, inner: string, outer: string): void {
    context.save();
    context.translate(x, y);
    context.rotate(angle);
    context.scale(1, radiusY / radiusX);
    this.softBlob(context, 0, 0, radiusX, inner, outer);
    context.restore();
  }

  /** Wet organic tissue: mottled membranes, pores and slime rather than a tiled grid. */
  private paintBiomassFloor(): ZonePaint {
    const { canvas, context } = this.canvas(ZONE_TEXTURE_SIZE);
    const { canvas: heightCanvas, context: heightContext } = this.canvas(ZONE_TEXTURE_SIZE);
    const size = ZONE_TEXTURE_SIZE;
    const tissue = ['rgba(96,104,62,0.38)', 'rgba(62,66,40,0.44)', 'rgba(132,138,80,0.3)'] as const;
    context.fillStyle = '#3a3524';
    context.fillRect(0, 0, size, size);
    heightContext.fillStyle = heightFill(ZONE_HEIGHT_BASE);
    heightContext.fillRect(0, 0, size, size);
    for (const index of Array.from({ length: 120 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radius = size * (0.015 + this.random() * 0.1);
      this.softBlob(context, x, y, radius, tissue[index % tissue.length], 'rgba(20,34,24,0)');
    }
    for (const index of Array.from({ length: 70 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radiusX = size * (0.02 + this.random() * 0.09);
      const inner = index % 2 === 0 ? 'rgba(14,26,18,0.32)' : 'rgba(22,36,24,0.28)';
      this.softEllipse(context, x, y, radiusX, radiusX * (0.25 + this.random() * 0.5), this.random() * Math.PI * 2, inner, 'rgba(14,26,18,0)');
    }
    const cellColors = ['rgba(42,58,34,0.72)', 'rgba(62,78,42,0.7)', 'rgba(86,98,54,0.62)', 'rgba(28,42,26,0.76)', 'rgba(112,124,72,0.52)'] as const;
    const cellRadius = size * 0.022;
    const columnStep = cellRadius * 1.5;
    const rowStep = cellRadius * Math.sqrt(3);
    const columns = Math.ceil(size / columnStep) + 2;
    const rows = Math.ceil(size / rowStep) + 2;
    for (const column of Array.from({ length: columns }, (_, value) => value)) {
      const x = -cellRadius + column * columnStep;
      const rowOffset = column % 2 === 0 ? 0 : rowStep / 2;
      for (const row of Array.from({ length: rows }, (_, value) => value)) {
        const y = -cellRadius + row * rowStep + rowOffset;
        const color = cellColors[Math.floor(this.random() * cellColors.length)]!;
        context.fillStyle = 'rgba(10,16,9,0.66)';
        context.beginPath(); appendHexagon(context, x, y, cellRadius); context.fill();
        context.fillStyle = color;
        context.beginPath(); appendHexagon(context, x, y, cellRadius * 0.79); context.fill();
        heightContext.fillStyle = heightFill(ZONE_HEIGHT_CREVICE);
        heightContext.beginPath(); appendHexagon(heightContext, x, y, cellRadius); heightContext.fill();
        heightContext.fillStyle = heightFill(ZONE_HEIGHT_RAISED);
        heightContext.beginPath(); appendHexagon(heightContext, x, y, cellRadius * 0.79); heightContext.fill();
      }
    }
    for (const index of Array.from({ length: 42 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radius = size * (0.02 + this.random() * 0.07);
      const inner = index % 3 === 0 ? 'rgba(168,184,104,0.14)' : 'rgba(148,164,88,0.08)';
      this.softBlob(context, x, y, radius, inner, 'rgba(120,168,96,0)');
    }
    for (const index of Array.from({ length: 280 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radius = 1.5 + this.random() * (index % 5 === 0 ? 14 : 9);
      this.softBlob(context, x, y, radius, 'rgba(6,14,8,0.58)', 'rgba(6,14,8,0)');
      this.softBlob(context, x - radius * 0.22, y - radius * 0.22, radius * 0.5, 'rgba(112,168,104,0.1)', 'rgba(112,168,104,0)');
    }
    for (const index of Array.from({ length: 520 }, (_, value) => value)) {
      context.fillStyle = index % 2 === 0 ? 'rgba(10,20,12,0.16)' : 'rgba(122,160,108,0.07)';
      context.fillRect(this.random() * size, this.random() * size, 1 + this.random() * 2, 1 + this.random() * 2);
    }
    return { albedo: canvas, height: heightCanvas };
  }

  /** Worn steel deck: filled plates with bevels and rivets, then rust, oil and scratches as material wear. */
  private paintMetalFloor(): ZonePaint {
    const { canvas, context } = this.canvas(ZONE_TEXTURE_SIZE);
    const { canvas: heightCanvas, context: heightContext } = this.canvas(ZONE_TEXTURE_SIZE);
    const size = ZONE_TEXTURE_SIZE;
    const plates = 10;
    const gap = size * 0.008;
    const plate = (size - gap * (plates + 1)) / plates;
    context.fillStyle = '#211e18';
    context.fillRect(0, 0, size, size);
    heightContext.fillStyle = heightFill(ZONE_HEIGHT_BASE);
    heightContext.fillRect(0, 0, size, size);
    for (const row of Array.from({ length: plates }, (_, value) => value)) {
      for (const column of Array.from({ length: plates }, (_, value) => value)) {
        const x = gap + column * (plate + gap), y = gap + row * (plate + gap);
        const shade = 0.9 + this.random() * 0.2;
        context.fillStyle = `rgb(${Math.round(86 * shade)},${Math.round(83 * shade)},${Math.round(78 * shade)})`;
        context.fillRect(x, y, plate, plate);
        heightContext.fillStyle = heightFill(ZONE_HEIGHT_RAISED);
        heightContext.fillRect(x, y, plate, plate);
        const bevel = context.createLinearGradient(x, y, x + plate, y + plate);
        bevel.addColorStop(0, 'rgba(255,244,218,0.18)');
        bevel.addColorStop(0.45, 'rgba(255,255,255,0)');
        bevel.addColorStop(1, 'rgba(0,0,0,0.34)');
        context.fillStyle = bevel;
        context.fillRect(x, y, plate, plate);
        const brushed = context.createLinearGradient(x, y, x, y + plate);
        brushed.addColorStop(0, 'rgba(255,255,255,0.04)');
        brushed.addColorStop(0.5, 'rgba(0,0,0,0.04)');
        brushed.addColorStop(1, 'rgba(255,255,255,0.02)');
        context.fillStyle = brushed;
        context.fillRect(x, y, plate, plate);
        for (const [cornerX, cornerY] of [[0.08, 0.08], [0.92, 0.08], [0.08, 0.92], [0.92, 0.92]] as const) {
          const rivetX = x + plate * cornerX, rivetY = y + plate * cornerY;
          this.softBlob(context, rivetX, rivetY, plate * 0.022, 'rgba(20,18,14,0.55)', 'rgba(20,18,14,0)');
          this.softBlob(context, rivetX - plate * 0.006, rivetY - plate * 0.006, plate * 0.012, 'rgba(210,190,150,0.3)', 'rgba(210,190,150,0)');
          heightContext.fillStyle = heightFill(ZONE_HEIGHT_RIM);
          heightContext.beginPath(); heightContext.arc(rivetX, rivetY, plate * 0.018, 0, Math.PI * 2); heightContext.fill();
        }
      }
    }
    for (const index of Array.from({ length: 30 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radius = size * (0.012 + this.random() * (index % 4 === 0 ? 0.07 : 0.045));
      this.softBlob(context, x, y, radius, 'rgba(122,62,30,0.3)', 'rgba(80,40,20,0)');
    }
    for (const index of Array.from({ length: 18 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radius = size * (0.015 + this.random() * 0.04) * (index % 3 === 0 ? 1.3 : 1);
      this.softBlob(context, x, y, radius, 'rgba(6,7,6,0.35)', 'rgba(6,7,6,0)');
    }
    for (const index of Array.from({ length: 34 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      context.strokeStyle = index % 3 === 0 ? 'rgba(214,202,170,0.16)' : 'rgba(214,202,170,0.08)';
      context.lineWidth = 1;
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(x + (this.random() - 0.5) * 42, y + (this.random() - 0.5) * 42);
      context.stroke();
    }
    for (const index of Array.from({ length: 3 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const width = size * 0.2, height = size * 0.032;
      context.save();
      context.translate(x, y);
      context.rotate(this.random() * Math.PI * 2 + index * 0.37);
      for (const stripe of Array.from({ length: 6 }, (_, value) => value)) {
        context.fillStyle = stripe % 2 === 0 ? 'rgba(214,166,70,0.34)' : 'rgba(24,20,14,0.46)';
        context.fillRect(-width / 2 + stripe * (width / 6), -height / 2, width / 6 + 1, height);
      }
      context.restore();
    }
    for (const index of Array.from({ length: 2 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const width = size * 0.16, height = size * 0.1;
      const rotation = this.random() * 0.7 + index * 0.3;
      context.save();
      context.translate(x, y);
      context.rotate(rotation);
      context.fillStyle = 'rgba(8,8,7,0.58)';
      context.fillRect(-width / 2, -height / 2, width, height);
      context.fillStyle = 'rgba(148,140,126,0.32)';
      heightContext.fillStyle = heightFill(ZONE_HEIGHT_CREVICE);
      heightContext.fillRect(x - width / 2, y - height / 2, width, height);
      for (const slot of Array.from({ length: 5 }, (_, value) => value)) {
        context.fillRect(-width / 2 + slot * (width / 5) + width * 0.035, -height / 2 + height * 0.14, width * 0.06, height * 0.72);
      }
      context.restore();
      heightContext.save();
      heightContext.translate(x, y);
      heightContext.rotate(rotation);
      heightContext.fillStyle = heightFill(ZONE_HEIGHT_RIM);
      for (const slot of Array.from({ length: 5 }, (_, value) => value)) {
        heightContext.fillRect(-width / 2 + slot * (width / 5) + width * 0.035, -height / 2 + height * 0.14, width * 0.06, height * 0.72);
      }
      heightContext.restore();
    }
    return { albedo: canvas, height: heightCanvas };
  }

  /** Broken ground: rock patches, gravel and soft dark crevices, with red dust settling in the low spots. */
  private paintRockFloor(): ZonePaint {
    const { canvas, context } = this.canvas(ZONE_TEXTURE_SIZE);
    const { canvas: heightCanvas, context: heightContext } = this.canvas(ZONE_TEXTURE_SIZE);
    const size = ZONE_TEXTURE_SIZE;
    const rocks = ['rgba(150,140,124,0.6)', 'rgba(104,94,82,0.55)', 'rgba(176,164,144,0.45)'] as const;
    context.fillStyle = '#5a5148';
    context.fillRect(0, 0, size, size);
    heightContext.fillStyle = heightFill(ZONE_HEIGHT_BASE);
    heightContext.fillRect(0, 0, size, size);
    for (const index of Array.from({ length: 90 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radius = size * (0.015 + this.random() * 0.09);
      this.softBlob(context, x, y, radius, rocks[index % rocks.length], 'rgba(24,18,14,0)');
    }
    for (const index of Array.from({ length: 260 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radiusX = size * (0.002 + this.random() * 0.012);
      const radiusY = radiusX * (0.5 + this.random() * 0.9);
      context.fillStyle = index % 4 === 0 ? 'rgba(196,184,164,0.4)' : 'rgba(52,46,40,0.4)';
      context.beginPath();
      context.ellipse(x, y, radiusX, radiusY, this.random() * Math.PI * 2, 0, Math.PI * 2);
      context.fill();
    }
    const slabColors = ['rgba(108,100,90,0.94)', 'rgba(78,72,64,0.94)', 'rgba(132,122,108,0.9)', 'rgba(62,56,50,0.94)'] as const;
    for (const index of Array.from({ length: 44 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radius = size * (0.018 + this.random() * 0.055);
      const startAngle = this.random() * Math.PI * 2;
      const outer = Array.from({ length: 7 }, (_, vertex) => {
        const angle = startAngle + (vertex / 7) * Math.PI * 2 + this.random() * 0.16;
        const distance = radius * (0.72 + this.random() * 0.4);
        return { x: x + Math.cos(angle) * distance, y: y + Math.sin(angle) * distance };
      });
      context.fillStyle = 'rgba(8,7,6,0.62)';
      tracePolygon(context, outer); context.fill();
      const inner = outer.map(point => ({ x: x + (point.x - x) * 0.84, y: y + (point.y - y) * 0.84 }));
      context.fillStyle = slabColors[index % slabColors.length]!;
      tracePolygon(context, inner); context.fill();
      heightContext.fillStyle = heightFill(ZONE_HEIGHT_CREVICE);
      tracePolygon(heightContext, outer); heightContext.fill();
      heightContext.fillStyle = heightFill(ZONE_HEIGHT_RAISED);
      tracePolygon(heightContext, inner); heightContext.fill();
      this.softBlob(context, x - radius * 0.12, y - radius * 0.16, radius * 0.7, 'rgba(210,196,172,0.09)', 'rgba(210,196,172,0)');
    }
    for (const index of Array.from({ length: 24 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radiusX = size * (0.02 + this.random() * 0.08) * (index % 3 === 0 ? 1.35 : 1);
      const radiusY = radiusX * (0.12 + this.random() * 0.22);
      const angle = this.random() * Math.PI * 2;
      this.softEllipse(context, x, y, radiusX, radiusY, angle, 'rgba(8,6,5,0.5)', 'rgba(8,6,5,0)');
      heightContext.fillStyle = heightFill(ZONE_HEIGHT_CREVICE);
      heightContext.beginPath(); heightContext.ellipse(x, y, radiusX, radiusY, angle, 0, Math.PI * 2); heightContext.fill();
    }
    for (const index of Array.from({ length: 26 }, (_, value) => value)) {
      const x = this.random() * size, y = this.random() * size;
      const radius = size * (0.02 + this.random() * 0.06) * (index % 3 === 0 ? 1.4 : 1);
      this.softBlob(context, x, y, radius, 'rgba(210,120,80,0.06)', 'rgba(210,120,80,0)');
    }
    for (const index of Array.from({ length: 700 }, (_, value) => value)) {
      context.fillStyle = index % 3 === 0 ? 'rgba(200,166,124,0.24)' : 'rgba(22,16,12,0.28)';
      context.fillRect(this.random() * size, this.random() * size, 1 + this.random() * 2.5, 1 + this.random() * 2.5);
    }
    return { albedo: canvas, height: heightCanvas };
  }

  private makeBlood(): CanvasTexture {
    const { canvas, context } = this.canvas();
    for (const index of Array.from({ length: 85 }, (_, value) => value)) {
      const angle = this.random() * Math.PI * 2;
      const distance = Math.pow(this.random(), 1.5) * (TEXTURE_SIZE * 0.41);
      const radius = index < 12 ? TEXTURE_SIZE * 0.094 : 2 + this.random() * (TEXTURE_SIZE * 0.05);
      context.fillStyle = `rgba(255,255,255,${0.35 + this.random() * 0.6})`;
      context.beginPath();
      context.ellipse(TEXTURE_SIZE / 2 + Math.cos(angle) * distance, TEXTURE_SIZE / 2 + Math.sin(angle) * distance,
        radius, radius * 0.6, angle, 0, Math.PI * 2);
      context.fill();
    }
    return this.colorTexture(canvas, 'clamp');
  }

  /** Soot ring with a hot core and irregular spokes; alpha keeps the edge broken instead of a stamped disc. */
  private makeScorch(): CanvasTexture {
    const { canvas, context } = this.canvas();
    const center = TEXTURE_SIZE / 2;
    for (const index of Array.from({ length: 54 }, (_, value) => value)) {
      const angle = this.random() * Math.PI * 2 + index * 0.19;
      const distance = Math.pow(this.random(), 1.4) * TEXTURE_SIZE * 0.38;
      const radius = TEXTURE_SIZE * (0.02 + this.random() * 0.1);
      const gradient = context.createRadialGradient(
        center + Math.cos(angle) * distance, center + Math.sin(angle) * distance, 0,
        center + Math.cos(angle) * distance, center + Math.sin(angle) * distance, radius,
      );
      gradient.addColorStop(0, `rgba(10,9,8,${0.35 + this.random() * 0.45})`);
      gradient.addColorStop(0.7, `rgba(20,16,13,${0.12 + this.random() * 0.2})`);
      gradient.addColorStop(1, 'rgba(20,16,13,0)');
      context.fillStyle = gradient;
      context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    }
    for (const index of Array.from({ length: 18 }, (_, value) => value)) {
      const angle = (index / 18) * Math.PI * 2 + this.random() * 0.18;
      context.strokeStyle = `rgba(8,7,6,${0.12 + this.random() * 0.16})`;
      context.lineWidth = 2 + this.random() * 5;
      context.beginPath();
      context.moveTo(center + Math.cos(angle) * TEXTURE_SIZE * 0.12, center + Math.sin(angle) * TEXTURE_SIZE * 0.12);
      context.lineTo(center + Math.cos(angle) * TEXTURE_SIZE * (0.26 + this.random() * 0.16), center + Math.sin(angle) * TEXTURE_SIZE * (0.26 + this.random() * 0.16));
      context.stroke();
    }
    return this.colorTexture(canvas, 'clamp');
  }

  /** Dark oil pool with a wet highlight; the material instance colour tints it per surface. */
  private makeOil(): CanvasTexture {
    const { canvas, context } = this.canvas();
    const center = TEXTURE_SIZE / 2;
    for (const index of Array.from({ length: 34 }, (_, value) => value)) {
      const angle = this.random() * Math.PI * 2 + index * 0.17;
      const distance = Math.pow(this.random(), 1.7) * TEXTURE_SIZE * 0.3;
      const radius = TEXTURE_SIZE * (0.035 + this.random() * 0.13);
      const gradient = context.createRadialGradient(
        center + Math.cos(angle) * distance, center + Math.sin(angle) * distance, 0,
        center + Math.cos(angle) * distance, center + Math.sin(angle) * distance, radius,
      );
      gradient.addColorStop(0, `rgba(18,14,9,${0.55 + this.random() * 0.35})`);
      gradient.addColorStop(0.75, 'rgba(28,22,14,0.28)');
      gradient.addColorStop(1, 'rgba(28,22,14,0)');
      context.fillStyle = gradient;
      context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    }
    context.strokeStyle = 'rgba(180,166,138,0.16)';
    context.lineWidth = 2;
    context.beginPath();
    context.arc(center, center, TEXTURE_SIZE * 0.22, Math.PI * 0.15, Math.PI * 0.95);
    context.stroke();
    return this.colorTexture(canvas, 'clamp');
  }

  private makeParticle(): CanvasTexture {
    const { canvas, context } = this.canvas(PARTICLE_SIZE, PARTICLE_SIZE);
    const center = PARTICLE_SIZE / 2;
    const gradient = context.createRadialGradient(center, center, 0, center, center, center);
    gradient.addColorStop(0, 'rgba(255,255,255,1)');
    gradient.addColorStop(0.45, 'rgba(255,255,255,.85)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, PARTICLE_SIZE, PARTICLE_SIZE);
    return this.colorTexture(canvas, 'clamp');
  }

  /** Soft-edged beam with a slightly off-centre hotspot. No stamped blotches: dark discs project as obvious circles on the floor. */
  private makeFlashlightCookie(): CanvasTexture {
    const { canvas, context } = this.canvas(COOKIE_SIZE, COOKIE_SIZE);
    const center = COOKIE_SIZE / 2;
    const gradient = context.createRadialGradient(center * 0.97, center * 0.95, 0, center, center, center);
    gradient.addColorStop(0, 'rgba(255,252,240,1)');
    gradient.addColorStop(0.34, 'rgba(255,250,232,.92)');
    gradient.addColorStop(0.62, 'rgba(245,238,220,.55)');
    gradient.addColorStop(0.84, 'rgba(220,214,198,.16)');
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, COOKIE_SIZE, COOKIE_SIZE);
    return this.colorTexture(canvas, 'clamp');
  }

  private makeEnvironment(): CanvasTexture {
    const { canvas, context } = this.canvas(ENVIRONMENT_SIZE.width, ENVIRONMENT_SIZE.height);
    const sky = context.createLinearGradient(0, 0, 0, ENVIRONMENT_SIZE.height);
    sky.addColorStop(0, '#22333c');
    sky.addColorStop(0.46, '#33404a');
    sky.addColorStop(0.62, '#3a2f26');
    sky.addColorStop(1, '#050708');
    context.fillStyle = sky;
    context.fillRect(0, 0, ENVIRONMENT_SIZE.width, ENVIRONMENT_SIZE.height);
    // Overhead strips: PMREM keeps these low-frequency, but metal now gets a directional highlight instead of a dome.
    context.fillStyle = 'rgba(205,222,228,0.20)';
    context.fillRect(0, ENVIRONMENT_SIZE.height * 0.12, ENVIRONMENT_SIZE.width, ENVIRONMENT_SIZE.height * 0.018);
    context.fillStyle = 'rgba(255,206,150,0.11)';
    context.fillRect(0, ENVIRONMENT_SIZE.height * 0.36, ENVIRONMENT_SIZE.width, ENVIRONMENT_SIZE.height * 0.012);
    for (const [x, y, radius, color] of [[0.24, 0.55, 0.16, 'rgba(255,214,160,.5)'], [0.71, 0.5, 0.11, 'rgba(150,220,225,.35)']] as const) {
      const glow = context.createRadialGradient(x * ENVIRONMENT_SIZE.width, y * ENVIRONMENT_SIZE.height, 0, x * ENVIRONMENT_SIZE.width, y * ENVIRONMENT_SIZE.height, radius * ENVIRONMENT_SIZE.width);
      glow.addColorStop(0, color);
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      context.fillStyle = glow;
      context.fillRect(0, 0, ENVIRONMENT_SIZE.width, ENVIRONMENT_SIZE.height);
    }
    const texture = this.colorTexture(canvas, 'clamp');
    texture.mapping = EquirectangularReflectionMapping;
    return texture;
  }

  /** Map-wide grime (R) and wetness (G); sampled at the lamp UV so it never repeats with the 4 m floor pattern. */
  private makeFloorMacro(): DataTexture {
    const data = new Uint8Array(MACRO_SIZE * MACRO_SIZE * 4);
    for (const y of Array.from({ length: MACRO_SIZE }, (_, value) => value)) {
      for (const x of Array.from({ length: MACRO_SIZE }, (_, value) => value)) {
        const u = (x + 0.5) / MACRO_SIZE;
        const v = (y + 0.5) / MACRO_SIZE;
        const grime = MACRO_GRIME_BASE + MACRO_GRIME_SPAN * this.macroField(u, v);
        const wetField = this.macroField(u * MACRO_WET_SCALE + MACRO_WET_OFFSET, v * MACRO_WET_SCALE - MACRO_WET_OFFSET);
        const wet = ProceduralTextures.smoothstep(MACRO_WET_LOW, MACRO_WET_HIGH, wetField);
        const offset = (y * MACRO_SIZE + x) * 4;
        data[offset] = Math.round(grime * 255);
        data[offset + 1] = Math.round(wet * 255);
        data[offset + 2] = 0;
        data[offset + 3] = 255;
      }
    }
    const texture = new DataTexture(data, MACRO_SIZE, MACRO_SIZE, RGBAFormat, UnsignedByteType);
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    texture.minFilter = LinearFilter;
    texture.magFilter = LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  private macroField(u: number, v: number): number {
    const total = MACRO_OCTAVES.reduce((sum, amplitude, index) => {
      const frequency = MACRO_FREQUENCY * MACRO_OCTAVE_SCALE ** index;
      return sum + this.macroNoise(u * frequency, v * frequency) * amplitude;
    }, 0);
    return total / MACRO_WEIGHT;
  }

  private macroNoise(u: number, v: number): number {
    const x0 = Math.floor(u);
    const y0 = Math.floor(v);
    const fx = ProceduralTextures.smoothstep(0, 1, u - x0);
    const fy = ProceduralTextures.smoothstep(0, 1, v - y0);
    const top = this.lattice(x0, y0) + (this.lattice(x0 + 1, y0) - this.lattice(x0, y0)) * fx;
    const bottom = this.lattice(x0, y0 + 1) + (this.lattice(x0 + 1, y0 + 1) - this.lattice(x0, y0 + 1)) * fx;
    return top + (bottom - top) * fy;
  }

  private lattice(x: number, y: number): number {
    const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return value - Math.floor(value);
  }

  private static smoothstep(low: number, high: number, value: number): number {
    const t = Math.min(1, Math.max(0, (value - low) / (high - low)));
    return t * t * (3 - 2 * t);
  }

  /** White radial alpha mask; the material tints it black and the instance scale gives the footprint. */
  private makeContactShadow(): CanvasTexture {
    const { canvas, context } = this.canvas(CONTACT_SIZE, CONTACT_SIZE);
    const center = CONTACT_SIZE / 2;
    const gradient = context.createRadialGradient(center, center, 0, center, center, center);
    gradient.addColorStop(0, `rgba(255,255,255,${CONTACT_INNER_ALPHA})`);
    gradient.addColorStop(CONTACT_MID_STOP, `rgba(255,255,255,${CONTACT_MID_ALPHA})`);
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, CONTACT_SIZE, CONTACT_SIZE);
    const texture = new CanvasTexture(canvas);
    texture.wrapS = ClampToEdgeWrapping;
    texture.wrapT = ClampToEdgeWrapping;
    return texture;
  }

  dispose(): void { for (const texture of this.textures) texture.dispose(); }
}

function appendHexagon(context: CanvasRenderingContext2D, x: number, y: number, radius: number): void {
  for (const corner of HEX_CORNERS) {
    const angle = (corner * Math.PI) / 3;
    const pointX = x + Math.cos(angle) * radius;
    const pointY = y + Math.sin(angle) * radius;
    if (corner === 0) {
      context.moveTo(pointX, pointY);
      continue;
    }
    context.lineTo(pointX, pointY);
  }
  context.closePath();
}

function tracePolygon(context: CanvasRenderingContext2D, points: readonly CanvasPoint[]): void {
  context.beginPath();
  for (const [index, point] of points.entries()) {
    if (index === 0) context.moveTo(point.x, point.y);
    else context.lineTo(point.x, point.y);
  }
  context.closePath();
}
