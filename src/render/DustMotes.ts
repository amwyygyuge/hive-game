import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, Points, ShaderMaterial, Vector2, Vector3,
  type PointLight, type SpotLight,
} from 'three';
import { POINT_ATTENUATION_GLSL, SPOT_ATTENUATION_GLSL, SpotLightSampler } from './LightSampling';
import type { LampLightmapUniforms } from './MaterialEffects';

const DUST_COUNT = 900;
const BASE_POINT_SIZE = 3.2;
const FLASH_GLOW = 0.45;
const MUZZLE_GLOW = 0.03;
const EXPLOSION_GLOW = 0.04;
const LAMP_STRENGTH = 0.15;
const LAMP_HEIGHT_FADE = 0.75;
const MIN_HEIGHT = 0.25;
const HEIGHT_SPAN = 3.1;
const MIN_SCALE = 0.65;
const MAX_SCALE = 1.45;

const VERTEX_SHADER = `uniform float time;
uniform float pixelRatio;
uniform float pointSize;
uniform vec2 worldMin;
uniform vec2 worldSize;
uniform vec3 flashPosition;
uniform vec3 flashDirection;
uniform float flashIntensity;
uniform float flashDistance;
uniform float flashCosInner;
uniform float flashCosOuter;
uniform float flashDecay;
uniform vec3 muzzlePosition;
uniform float muzzleIntensity;
uniform vec3 explosionPosition;
uniform float explosionIntensity;
uniform sampler2D lampMap;
uniform vec2 lampMin;
uniform vec2 lampSize;
uniform float lampStrength;
attribute float aSeed;
attribute float aScale;
varying float vGlow;

${SPOT_ATTENUATION_GLSL}
${POINT_ATTENUATION_GLSL}

void main() {
  float phase = time * 0.15 + aSeed * 6.2831853;
  vec3 point = position + vec3(sin(phase) * 0.22, sin(phase * 0.7 + 1.3) * 0.1, cos(phase * 0.83) * 0.22);
  vec2 wind = vec2(cos(time * 0.05), sin(time * 0.05)) * time * 0.12;
  point.xz = mod(point.xz + wind - worldMin, worldSize) + worldMin;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(point, 1.0);
  gl_PointSize = max(1.0, pixelRatio * pointSize * mix(${MIN_SCALE}, ${MAX_SCALE}, aScale));

  float flash = spotAttenuation(point, flashPosition, flashDirection, flashIntensity, flashDistance, flashDecay, flashCosInner, flashCosOuter);
  float muzzle = pointAttenuation(point, muzzlePosition, muzzleIntensity, 4.0);
  float explosion = pointAttenuation(point, explosionPosition, explosionIntensity, 3.0);
  vec3 lamp = texture2D(lampMap, (point.xz - lampMin) / lampSize).rgb;
  float lampHeight = 1.0 - smoothstep(0.6, 3.4, point.y) * ${LAMP_HEIGHT_FADE};
  vGlow = flash * ${FLASH_GLOW} + muzzle * ${MUZZLE_GLOW} + explosion * ${EXPLOSION_GLOW} + dot(lamp, vec3(0.3333)) * lampStrength * lampHeight;
  vGlow *= 0.65 + 0.35 * sin(time * 1.9 + aSeed * 37.0);
}`;

const FRAGMENT_SHADER = `uniform vec3 color;
varying float vGlow;

void main() {
  float radial = smoothstep(0.5, 0.08, length(gl_PointCoord - vec2(0.5)));
  float alpha = radial * clamp(vGlow, 0.0, 1.2);
  if (alpha < 0.004) discard;
  gl_FragColor = vec4(color, alpha);
}`;

/** Tileable deterministic hash so a reload reproduces the same dust field. */
function hash(index: number, salt: number): number {
  const value = Math.sin(index * 127.1 + salt * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

/**
 * Slow ambient motes that only become visible where the flashlight, muzzle flash, explosion or a lamp pool reaches
 * them. Points are batched in one draw call and shaded per vertex, so the field costs no extra render pass.
 */
export class DustMotes {
  readonly object: Points;
  private readonly material: ShaderMaterial;
  private readonly geometry: BufferGeometry;
  private readonly spotSampler = new SpotLightSampler();
  private readonly pointPosition = new Vector3();
  private readonly lamp: LampLightmapUniforms;

  constructor(options: { world: { width: number; depth: number }; lamp: LampLightmapUniforms }) {
    this.lamp = options.lamp;
    const positions = new Float32Array(DUST_COUNT * 3);
    const seeds = new Float32Array(DUST_COUNT);
    const scales = new Float32Array(DUST_COUNT);
    for (const index of Array.from({ length: DUST_COUNT }, (_, value) => value)) {
      positions[index * 3] = (hash(index, 1) - 0.5) * options.world.width;
      positions[index * 3 + 1] = MIN_HEIGHT + hash(index, 2) * HEIGHT_SPAN;
      positions[index * 3 + 2] = (hash(index, 3) - 0.5) * options.world.depth;
      seeds[index] = hash(index, 4);
      scales[index] = hash(index, 5);
    }
    this.geometry = new BufferGeometry();
    this.geometry.setAttribute('position', new BufferAttribute(positions, 3));
    this.geometry.setAttribute('aSeed', new BufferAttribute(seeds, 1));
    this.geometry.setAttribute('aScale', new BufferAttribute(scales, 1));
    this.material = new ShaderMaterial({
      uniforms: {
        time: { value: 0 },
        pixelRatio: { value: 1 },
        pointSize: { value: BASE_POINT_SIZE },
        worldMin: { value: new Vector2(-options.world.width / 2, -options.world.depth / 2) },
        worldSize: { value: new Vector2(options.world.width, options.world.depth) },
        color: { value: new Color(0xe8dcc0) },
        flashPosition: { value: new Vector3() },
        flashDirection: { value: new Vector3(0, 0, -1) },
        flashIntensity: { value: 0 },
        flashDistance: { value: 1 },
        flashCosInner: { value: 0 },
        flashCosOuter: { value: -1 },
        flashDecay: { value: 1 },
        muzzlePosition: { value: new Vector3() },
        muzzleIntensity: { value: 0 },
        explosionPosition: { value: new Vector3() },
        explosionIntensity: { value: 0 },
        lampMap: { value: options.lamp.map.value },
        lampMin: { value: options.lamp.min.value.clone() },
        lampSize: { value: options.lamp.size.value.clone() },
        lampStrength: { value: LAMP_STRENGTH },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: FRAGMENT_SHADER,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
    });
    this.object = new Points(this.geometry, this.material);
    this.object.frustumCulled = false;
    this.object.name = 'hive.dust';
  }

  setPixelRatio(pixelRatio: number): void { this.material.uniforms.pixelRatio.value = pixelRatio; }

  update(options: { elapsed: number; flashlight: SpotLight; muzzle: PointLight; explosion: PointLight }): void {
    const spot = this.spotSampler.update(options.flashlight);
    const uniforms = this.material.uniforms;
    uniforms.time.value = options.elapsed;
    uniforms.lampMap.value = this.lamp.map.value;
    uniforms.lampMin.value.copy(this.lamp.min.value);
    uniforms.lampSize.value.copy(this.lamp.size.value);
    uniforms.flashPosition.value.copy(spot.position);
    uniforms.flashDirection.value.copy(spot.direction);
    uniforms.flashIntensity.value = spot.intensity;
    uniforms.flashDistance.value = spot.distance;
    uniforms.flashCosInner.value = spot.cosInner;
    uniforms.flashCosOuter.value = spot.cosOuter;
    uniforms.flashDecay.value = spot.decay;
    uniforms.muzzlePosition.value.copy(options.muzzle.getWorldPosition(this.pointPosition));
    uniforms.muzzleIntensity.value = options.muzzle.intensity;
    uniforms.explosionPosition.value.copy(options.explosion.getWorldPosition(this.pointPosition));
    uniforms.explosionIntensity.value = options.explosion.intensity;
  }

  dispose(): void {
    this.object.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
  }
}
