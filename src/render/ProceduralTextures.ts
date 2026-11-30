import {
  CanvasTexture, ClampToEdgeWrapping, DataTexture, EquirectangularReflectionMapping, LinearFilter, RepeatWrapping, RGBAFormat,
  SRGBColorSpace, UnsignedByteType, type Texture,
} from 'three';

const TEXTURE_SIZE = 512;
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

type WrapMode = 'repeat' | 'clamp';

/** All runtime-painted textures: tiled floor/wall PBR sets, map-wide grime/wetness, decals, particle sprite, flashlight cookie and the reflection probe source. */
export class ProceduralTextures {
  private seed = 28741;
  readonly floor: SurfaceMaps;
  readonly wall: SurfaceMaps;
  readonly blood: CanvasTexture;
  readonly particle: CanvasTexture;
  readonly flashlightCookie: CanvasTexture;
  readonly environment: CanvasTexture;
  readonly floorMacro: DataTexture;
  readonly contactShadow: CanvasTexture;
  private readonly textures: Texture[] = [];

  constructor(private readonly options: { anisotropy: number }) {
    this.floor = this.makeSurface(this.paintFloor());
    this.wall = this.makeSurface(this.paintWall());
    this.blood = this.makeBlood();
    this.particle = this.makeParticle();
    this.flashlightCookie = this.makeFlashlightCookie();
    this.environment = this.makeEnvironment();
    this.floorMacro = this.makeFloorMacro();
    this.contactShadow = this.makeContactShadow();
    for (const maps of [this.floor, this.wall]) this.textures.push(maps.map, maps.normalMap, maps.roughnessMap);
    this.textures.push(this.blood, this.particle, this.flashlightCookie, this.environment, this.floorMacro, this.contactShadow);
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

  /** One luminance pass feeds both maps: slopes become the normal map, brightness becomes roughness variation. */
  private deriveSurface(albedo: HTMLCanvasElement): { normalMap: CanvasTexture; roughnessMap: CanvasTexture } {
    const size = albedo.width;
    const source = albedo.getContext('2d')?.getImageData(0, 0, size, size).data;
    if (!source) throw new Error('无法读取程序化纹理像素');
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
        const dx = (luminance(x + 1, y) - luminance(x - 1, y)) * NORMAL_STRENGTH;
        const dy = (luminance(x, y + 1) - luminance(x, y - 1)) * NORMAL_STRENGTH;
        const length = Math.hypot(dx, dy, 1);
        normalImage.data[index] = (-dx / length * 0.5 + 0.5) * 255;
        normalImage.data[index + 1] = (dy / length * 0.5 + 0.5) * 255;
        normalImage.data[index + 2] = (1 / length * 0.5 + 0.5) * 255;
        normalImage.data[index + 3] = 255;
        const value = Math.min(1, Math.max(MIN_ROUGHNESS, ROUGHNESS_BASE - luminance(x, y) * ROUGHNESS_CONTRAST)) * 255;
        roughnessImage.data[index] = value;
        roughnessImage.data[index + 1] = value;
        roughnessImage.data[index + 2] = value;
        roughnessImage.data[index + 3] = 255;
      }
    }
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
