import {
  Color, DataTexture, HalfFloatType, LinearFilter, Matrix4, RGBAFormat, RedFormat,
  RepeatWrapping, ShaderMaterial, SpotLight, UnsignedByteType, Vector2, Vector3, WebGLRenderTarget,
  type Camera, type PointLight, type Texture, type WebGLRenderer,
} from 'three';
import { FullScreenQuad, Pass } from 'three/addons/postprocessing/Pass.js';
import { POINT_ATTENUATION_GLSL, SPOT_ATTENUATION_GLSL, SpotLightSampler } from './LightSampling';
import type { LampLightmapUniforms, VisibilityUniforms } from './MaterialEffects';
import { RENDER } from './config';

const NOISE_SIZE = 256;
const BASE_CELLS = 32;
const DETAIL_CELLS = 96;
const BASE_WEIGHT = 0.65;
const DETAIL_WEIGHT = 1 - BASE_WEIGHT;
const SHADOW_BIAS = 0.0015;
const FALLBACK_WHITE = new Uint8Array([255, 255, 255, 255]);
const WHITE_PIXEL_SIZE = 1;
const START_DISTANCE = 0.35;

export interface VolumetricLightingSources {
  readonly flashlight: SpotLight;
  readonly muzzle: PointLight;
  readonly explosion: PointLight;
}

const MARCH_VERTEX = `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const MARCH_FRAGMENT = `uniform sampler2D tDepth;
uniform sampler2D fogNoise;
uniform sampler2DShadow shadowDepth;
uniform sampler2D cookie;
uniform sampler2D lampMap;
uniform sampler2D visibilityMap;
uniform mat4 inverseProjection;
uniform mat4 cameraWorld;
uniform mat4 shadowMatrix;
uniform vec3 worldCameraPosition;
uniform vec3 flashPosition;
uniform vec3 flashDirection;
uniform vec3 flashColor;
uniform float flashIntensity;
uniform float flashDistance;
uniform float flashCosInner;
uniform float flashCosOuter;
uniform float flashDecay;
uniform vec3 muzzlePosition;
uniform vec3 muzzleColor;
uniform float muzzleIntensity;
uniform vec3 explosionPosition;
uniform vec3 explosionColor;
uniform float explosionIntensity;
uniform vec2 lampMin;
uniform vec2 lampSize;
uniform float lampTime;
uniform float lampFlicker;
uniform float hasShadow;
uniform float time;
uniform float density;
uniform float heightFalloff;
uniform float noiseScale;
uniform float maxDistance;
uniform float ambientStrength;
varying vec2 vUv;

const int STEPS = 16;

${SPOT_ATTENUATION_GLSL}
${POINT_ATTENUATION_GLSL}

void main() {
  vec2 ndc = vUv * 2.0 - 1.0;
  float depth = texture2D(tDepth, vUv).x;
  vec4 view = inverseProjection * vec4(ndc, depth * 2.0 - 1.0, 1.0);
  vec3 viewPosition = view.xyz / view.w;
  vec3 worldPosition = (cameraWorld * vec4(viewPosition, 1.0)).xyz;
  vec3 segment = worldPosition - worldCameraPosition;
  float segmentLength = length(segment);
  vec3 rayDirection = segment / max(segmentLength, 0.0001);
  float endDistance = min(max(segmentLength, ${START_DISTANCE} + 0.1), maxDistance);
  // Rays that leave the carved floor continue into solid rock; stopping at the ground keeps the haze out of unseen space.
  if (rayDirection.y < -0.0001) endDistance = min(endDistance, (worldCameraPosition.y - 0.02) / -rayDirection.y);
  endDistance = max(endDistance, ${START_DISTANCE} + 0.1);
  float stepLength = (endDistance - ${START_DISTANCE}) / float(STEPS);
  float jitter = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  vec3 scatter = vec3(0.0);

  for (int i = 0; i < STEPS; i++) {
    float t = ${START_DISTANCE} + (float(i) + jitter) * stepLength;
    vec3 point = worldCameraPosition + rayDirection * t;
    float fog = exp(-max(point.y, 0.0) * heightFalloff);
    vec2 noiseUv = point.xz * noiseScale + vec2(time * 0.013, -time * 0.009) + vec2(0.0, point.y * 0.045);
    vec2 detailUv = point.xz * noiseScale * 2.7 + vec2(-time * 0.02, time * 0.017) + vec2(0.0, point.y * 0.08);
    float smoke = texture2D(fogNoise, noiseUv).r * 0.7 + texture2D(fogNoise, detailUv).r * 0.3;
    fog *= 0.3 + 0.7 * smoke;

    float attenuation = spotAttenuation(point, flashPosition, flashDirection, flashIntensity, flashDistance, flashDecay, flashCosInner, flashCosOuter);

    if (hasShadow > 0.5 && attenuation > 0.0) {
      vec4 shadowCoord = shadowMatrix * vec4(point, 1.0);
      vec3 projected = shadowCoord.xyz / shadowCoord.w;
      bool inside = projected.x >= 0.0 && projected.x <= 1.0 && projected.y >= 0.0 && projected.y <= 1.0 && projected.z >= 0.0 && projected.z <= 1.0;
      if (inside) {
        float cookieLight = texture2D(cookie, projected.xy).r;
        attenuation *= cookieLight * texture(shadowDepth, vec3(projected.xy, projected.z - ${SHADOW_BIAS}));
      } else {
        attenuation = 0.0;
      }
    }

    scatter += flashColor * attenuation * fog;
    scatter += muzzleColor * pointAttenuation(point, muzzlePosition, muzzleIntensity, 4.0) * fog;
    scatter += explosionColor * pointAttenuation(point, explosionPosition, explosionIntensity, 4.0) * fog;
    vec2 lampUv = (point.xz - lampMin) / lampSize;
    float flicker = 1.0 - lampFlicker * (0.5 + 0.5 * sin(lampUv.x * 37.0 + lampTime * 11.0) * sin(lampUv.y * 29.0 - lampTime * 8.0));
    vec3 lamp = texture2D(lampMap, lampUv).rgb * flicker;
    float lampHeight = exp(-max(point.y, 0.0) * 1.4);
    scatter += lamp * ambientStrength * lampHeight * fog * texture2D(visibilityMap, lampUv).r;
  }

  scatter *= stepLength * density;
  gl_FragColor = vec4(scatter, 1.0);
}`;

const COMPOSITE_FRAGMENT = `uniform sampler2D tDiffuse;
uniform sampler2D tScatter;
uniform sampler2D tDepth;
uniform vec2 pixelSize;
uniform float depthTolerance;
uniform float strength;
varying vec2 vUv;

void main() {
  float centerDepth = texture2D(tDepth, vUv).x;
  vec3 scatter = texture2D(tScatter, vUv).rgb;
  float weightSum = 1.0;
  vec2 offsets[4] = vec2[4](
    vec2(-pixelSize.x, -pixelSize.y),
    vec2(pixelSize.x, -pixelSize.y),
    vec2(-pixelSize.x, pixelSize.y),
    vec2(pixelSize.x, pixelSize.y)
  );
  for (int i = 0; i < 4; i++) {
    vec2 uv = vUv + offsets[i];
    float neighborDepth = texture2D(tDepth, uv).x;
    float weight = 1.0 - smoothstep(depthTolerance, depthTolerance * 3.0, abs(neighborDepth - centerDepth));
    scatter += texture2D(tScatter, uv).rgb * weight;
    weightSum += weight;
  }
  vec3 scene = texture2D(tDiffuse, vUv).rgb;
  gl_FragColor = vec4(scene + min(scatter / weightSum, vec3(8.0)) * strength, 1.0);
}`;

function hashLattice(x: number, y: number): number {
  const value = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return value - Math.floor(value);
}

function smoothstep01(value: number): number {
  return value * value * (3 - 2 * value);
}

/** Tileable value noise so the fog keeps detail without a texture asset or a 3D sampler. */
function createFogNoise(): DataTexture {
  const sample = (x: number, y: number, cells: number): number => {
    const scaledX = (x / NOISE_SIZE) * cells;
    const scaledY = (y / NOISE_SIZE) * cells;
    const x0 = Math.floor(scaledX);
    const y0 = Math.floor(scaledY);
    const tx = smoothstep01(scaledX - x0);
    const ty = smoothstep01(scaledY - y0);
    const cell = (ix: number, iy: number): number =>
      hashLattice(((ix % cells) + cells) % cells, ((iy % cells) + cells) % cells);
    const top = cell(x0, y0) * (1 - tx) + cell(x0 + 1, y0) * tx;
    const bottom = cell(x0, y0 + 1) * (1 - tx) + cell(x0 + 1, y0 + 1) * tx;
    return top * (1 - ty) + bottom * ty;
  };
  const values = Array.from({ length: NOISE_SIZE * NOISE_SIZE }, (_, index) => {
    const x = index % NOISE_SIZE;
    const y = Math.floor(index / NOISE_SIZE);
    const value = sample(x, y, BASE_CELLS) * BASE_WEIGHT + sample(x, y, DETAIL_CELLS) * DETAIL_WEIGHT;
    return Math.max(0, Math.min(255, Math.round(value * 255)));
  });
  const texture = new DataTexture(new Uint8Array(values), NOISE_SIZE, NOISE_SIZE, RedFormat, UnsignedByteType);
  texture.wrapS = RepeatWrapping;
  texture.wrapT = RepeatWrapping;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return texture;
}

function createWhitePixel(): DataTexture {
  const texture = new DataTexture(FALLBACK_WHITE, WHITE_PIXEL_SIZE, WHITE_PIXEL_SIZE, RGBAFormat, UnsignedByteType);
  texture.needsUpdate = true;
  return texture;
}

function createDepthPixel(): DataTexture {
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), WHITE_PIXEL_SIZE, WHITE_PIXEL_SIZE, RedFormat, UnsignedByteType);
  texture.needsUpdate = true;
  return texture;
}

/**
 * Half-res raymarched fog in the flashlight cone plus muzzle/explosion/ambient-lamp haze.
 * Depth comes from the composer target, so the march stops at geometry instead of glowing through walls.
 * Runs only on high quality: the fog is added before bloom so light shafts glow but stay orderly.
 */
export class VolumetricLight extends Pass {
  private readonly target: WebGLRenderTarget;
  private readonly noise = createFogNoise();
  private readonly whitePixel = createWhitePixel();
  private readonly depthPixel = createDepthPixel();
  private readonly march: ShaderMaterial;
  private readonly composite: ShaderMaterial;
  private readonly marchQuad: FullScreenQuad;
  private readonly compositeQuad: FullScreenQuad;
  private readonly spotSampler = new SpotLightSampler();
  private readonly pointPosition = new Vector3();
  private sources: VolumetricLightingSources | null = null;
  private lamp: LampLightmapUniforms | null = null;

  constructor(private readonly options: { camera: Camera; scale: number; strength: number }) {
    super();
    this.needsSwap = true;
    this.target = new WebGLRenderTarget(WHITE_PIXEL_SIZE, WHITE_PIXEL_SIZE, {
      type: HalfFloatType,
      depthBuffer: false,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
    });
    this.target.texture.name = 'hive.volumetric';
    this.march = new ShaderMaterial({
      uniforms: {
        tDepth: { value: this.depthPixel },
        fogNoise: { value: this.noise },
        shadowDepth: { value: this.depthPixel },
        cookie: { value: this.whitePixel },
        lampMap: { value: this.whitePixel },
        visibilityMap: { value: this.whitePixel },
        inverseProjection: { value: new Matrix4() },
        cameraWorld: { value: new Matrix4() },
        worldCameraPosition: { value: new Vector3() },
        shadowMatrix: { value: new Matrix4() },
        flashPosition: { value: new Vector3() },
        flashDirection: { value: new Vector3(0, 0, -1) },
        flashColor: { value: new Color(1, 1, 1) },
        flashIntensity: { value: 0 },
        flashDistance: { value: 1 },
        flashCosInner: { value: 0 },
        flashCosOuter: { value: -1 },
        flashDecay: { value: 1 },
        muzzlePosition: { value: new Vector3() },
        muzzleColor: { value: new Color(1, 1, 1) },
        muzzleIntensity: { value: 0 },
        explosionPosition: { value: new Vector3() },
        explosionColor: { value: new Color(1, 1, 1) },
        explosionIntensity: { value: 0 },
        lampMin: { value: new Vector2() },
        lampSize: { value: new Vector2(1, 1) },
        lampTime: { value: 0 },
        lampFlicker: { value: 0 },
        hasShadow: { value: 0 },
        time: { value: 0 },
        density: { value: RENDER.volumetric.density },
        heightFalloff: { value: RENDER.volumetric.heightFalloff },
        noiseScale: { value: RENDER.volumetric.noiseScale },
        maxDistance: { value: RENDER.volumetric.maxDistance },
        ambientStrength: { value: 0 },
      },
      vertexShader: MARCH_VERTEX,
      fragmentShader: MARCH_FRAGMENT,
      depthWrite: false,
      depthTest: false,
    });
    this.composite = new ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tScatter: { value: this.target.texture },
        tDepth: { value: this.depthPixel },
        pixelSize: { value: new Vector2(1, 1) },
        depthTolerance: { value: RENDER.volumetric.depthTolerance },
        strength: { value: options.strength },
      },
      vertexShader: MARCH_VERTEX,
      fragmentShader: COMPOSITE_FRAGMENT,
      depthWrite: false,
      depthTest: false,
    });
    this.marchQuad = new FullScreenQuad(this.march);
    this.compositeQuad = new FullScreenQuad(this.composite);
  }

  attachLighting(sources: VolumetricLightingSources): void { this.sources = sources; }
  attachLamp(lamp: LampLightmapUniforms): void {
    this.lamp = lamp;
    this.march.uniforms.ambientStrength.value = RENDER.volumetric.ambientStrength;
  }
  attachVisibility(visibility: VisibilityUniforms): void {
    this.march.uniforms.visibilityMap.value = visibility.map.value;
  }

  resize(options: { width: number; height: number }): void {
    this.target.setSize(
      Math.max(1, Math.ceil(options.width * this.options.scale)),
      Math.max(1, Math.ceil(options.height * this.options.scale)),
    );
    (this.composite.uniforms.pixelSize.value as Vector2).set(1 / Math.max(1, options.width), 1 / Math.max(1, options.height));
  }

  updateTime(elapsed: number): void { this.march.uniforms.time.value = elapsed; }

  dispose(): void {
    this.target.dispose();
    this.march.dispose();
    this.composite.dispose();
    this.marchQuad.dispose();
    this.compositeQuad.dispose();
    this.noise.dispose();
    this.whitePixel.dispose();
    this.depthPixel.dispose();
  }

  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget): void {
    const depth = readBuffer.depthTexture;
    if (!this.sources || !depth) return;
    this.updateLightUniforms();
    this.march.uniforms.inverseProjection.value.copy(this.options.camera.projectionMatrixInverse);
    this.march.uniforms.cameraWorld.value.copy(this.options.camera.matrixWorld);
    this.options.camera.getWorldPosition(this.march.uniforms.worldCameraPosition.value as Vector3);
    this.march.uniforms.tDepth.value = depth;
    renderer.setRenderTarget(this.target);
    this.marchQuad.render(renderer);
    this.composite.uniforms.tDiffuse.value = readBuffer.texture;
    this.composite.uniforms.tDepth.value = depth;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    this.compositeQuad.render(renderer);
  }

  private updateLightUniforms(): void {
    const sources = this.sources;
    if (!sources) return;
    const { flashlight, muzzle, explosion } = sources;
    const uniforms = this.march.uniforms;
    const spot = this.spotSampler.update(flashlight);
    uniforms.flashPosition.value.copy(spot.position);
    uniforms.flashDirection.value.copy(spot.direction);
    uniforms.flashColor.value.copy(spot.color);
    uniforms.flashIntensity.value = spot.intensity;
    uniforms.flashDistance.value = spot.distance;
    uniforms.flashCosInner.value = spot.cosInner;
    uniforms.flashCosOuter.value = spot.cosOuter;
    uniforms.flashDecay.value = spot.decay;
    uniforms.muzzlePosition.value.copy(muzzle.getWorldPosition(this.pointPosition));
    uniforms.muzzleColor.value.copy(muzzle.color);
    uniforms.muzzleIntensity.value = muzzle.intensity;
    uniforms.explosionPosition.value.copy(explosion.getWorldPosition(this.pointPosition));
    uniforms.explosionColor.value.copy(explosion.color);
    uniforms.explosionIntensity.value = explosion.intensity;
    const shadowMap = flashlight.shadow.map;
    uniforms.hasShadow.value = shadowMap?.depthTexture ? 1 : 0;
    if (shadowMap?.depthTexture) {
      uniforms.shadowDepth.value = shadowMap.depthTexture;
      uniforms.shadowMatrix.value.copy(flashlight.shadow.matrix);
      uniforms.cookie.value = flashlight.map ?? this.whitePixel;
    }
    if (this.lamp) {
      uniforms.lampMap.value = this.lamp.map.value as Texture;
      uniforms.lampMin.value.copy(this.lamp.min.value);
      uniforms.lampSize.value.copy(this.lamp.size.value);
      uniforms.lampTime.value = this.lamp.time.value;
      uniforms.lampFlicker.value = this.lamp.flicker.value;
    }
  }
}
