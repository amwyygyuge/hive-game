import {
  DepthTexture, HalfFloatType, Mesh, MeshDepthMaterial, BasicDepthPacking, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, Vector3,
  WebGLRenderTarget, type Camera, type WebGLRenderer,
} from 'three';
import { Pass } from 'three/addons/postprocessing/Pass.js';

const SAMPLE_COUNT = 8;
const AO_STRENGTH = 1.0;
const AO_RADIUS = 2.2;
const AO_BIAS = 0.025;
const SCREEN_SCALE = 0.5;
const GOLDEN_ANGLE = 2.399963;
const KERNEL_MIN_RADIUS = 0.2;
const KERNEL_MAX_RADIUS = 1;
const KERNEL_Z_SCALE = 0.8;

const SAMPLE_KERNEL = Array.from({ length: SAMPLE_COUNT }, (_, index) => {
  const angle = index * GOLDEN_ANGLE + 0.5;
  const radius = KERNEL_MIN_RADIUS + (KERNEL_MAX_RADIUS - KERNEL_MIN_RADIUS) * (index / (SAMPLE_COUNT - 1));
  return new Vector3(
    Math.cos(angle) * radius,
    Math.sin(angle) * radius,
    Math.sqrt(1 - radius * radius) * KERNEL_Z_SCALE,
  );
});

const VERTEX_SHADER = `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const AO_FRAGMENT = `uniform sampler2D tDepth;
uniform mat4 projectionInverse;
uniform mat4 projectionMatrix;
uniform vec3 samples[${SAMPLE_COUNT}];
varying vec2 vUv;

const float RADIUS = ${AO_RADIUS.toFixed(2)};
const float BIAS = ${AO_BIAS.toFixed(3)};

float readDepth(vec2 uv) { return texture2D(tDepth, uv).x; }

vec3 viewPosition(vec2 uv) {
  float depth = readDepth(uv);
  vec4 clip = vec4(uv * 2.0 - 1.0, depth * 2.0 - 1.0, 1.0);
  vec4 view = projectionInverse * clip;
  return view.xyz / view.w;
}

void main() {
  float depth = readDepth(vUv);
  if (depth >= 0.99999) { gl_FragColor = vec4(1.0); return; }
  vec3 position = viewPosition(vUv);
  vec3 normal = normalize(cross(dFdx(position), dFdy(position)));
  if (normal.z < 0.0) normal = -normal;
  vec3 random = normalize(vec3(sin(vUv.y * 413.0), cos(vUv.x * 271.0), 0.0));
  vec3 tangent = normalize(random - normal * dot(random, normal));
  vec3 bitangent = cross(normal, tangent);
  mat3 tbn = mat3(tangent, bitangent, normal);
  float occlusion = 0.0;
  for (int index = 0; index < ${SAMPLE_COUNT}; index++) {
    vec3 samplePosition = position + tbn * samples[index] * RADIUS;
    vec4 offset = projectionMatrix * vec4(samplePosition, 1.0);
    vec2 sampleUv = offset.xy / offset.w * 0.5 + 0.5;
    if (sampleUv.x < 0.0 || sampleUv.x > 1.0 || sampleUv.y < 0.0 || sampleUv.y > 1.0) continue;
    float sampleZ = viewPosition(sampleUv).z;
    float range = smoothstep(0.0, 1.0, RADIUS / max(0.0001, abs(position.z - sampleZ)));
    occlusion += sampleZ >= samplePosition.z + BIAS ? range : 0.0;
  }
  float ao = clamp(1.0 - occlusion / ${SAMPLE_COUNT.toFixed(1)}, 0.0, 1.0);
  gl_FragColor = vec4(vec3(ao), 1.0);
}`;

const COMPOSITE_FRAGMENT = `uniform sampler2D tDiffuse;
uniform sampler2D tAo;
uniform float strength;
varying vec2 vUv;
void main() {
  vec4 color = texture2D(tDiffuse, vUv);
  float ao = texture2D(tAo, vUv).r;
  color.rgb *= mix(1.0, ao, strength);
  gl_FragColor = color;
}`;

/** Half-resolution depth-only SSAO; composites after volumetric light and before bloom. */
export class GroundAmbientOcclusion extends Pass {
  private readonly target: WebGLRenderTarget;
  private readonly depthTarget: WebGLRenderTarget;
  private readonly depthMaterial: MeshDepthMaterial;
  private readonly aoMaterial: ShaderMaterial;
  private readonly compositeMaterial: ShaderMaterial;
  private readonly quadScene = new Scene();
  private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly quad: Mesh;

  constructor(private readonly sourceScene: Scene, private readonly sourceCamera: Camera, width: number, height: number) {
    super();
    const halfWidth = Math.max(1, Math.ceil(width * SCREEN_SCALE));
    const halfHeight = Math.max(1, Math.ceil(height * SCREEN_SCALE));
    this.target = new WebGLRenderTarget(halfWidth, halfHeight, { type: HalfFloatType, depthBuffer: false });
    this.depthTarget = new WebGLRenderTarget(halfWidth, halfHeight, { depthBuffer: true, depthTexture: new DepthTexture(halfWidth, halfHeight) });
    this.depthMaterial = new MeshDepthMaterial({ depthPacking: BasicDepthPacking });
    this.aoMaterial = new ShaderMaterial({
      uniforms: {
        tDepth: { value: this.depthTarget.depthTexture },
        projectionInverse: { value: sourceCamera.projectionMatrixInverse },
        projectionMatrix: { value: sourceCamera.projectionMatrix },
        samples: { value: SAMPLE_KERNEL },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: AO_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.compositeMaterial = new ShaderMaterial({
      uniforms: {
        tDiffuse: { value: null },
        tAo: { value: this.target.texture },
        strength: { value: AO_STRENGTH },
      },
      vertexShader: VERTEX_SHADER,
      fragmentShader: COMPOSITE_FRAGMENT,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.aoMaterial);
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
    this.setSize(width, height);
  }

  override setSize(width: number, height: number): void {
    const halfWidth = Math.max(1, Math.ceil(width * SCREEN_SCALE));
    const halfHeight = Math.max(1, Math.ceil(height * SCREEN_SCALE));
    this.target.setSize(halfWidth, halfHeight);
    this.depthTarget.setSize(halfWidth, halfHeight);
  }

  override render(renderer: WebGLRenderer, writeBuffer: WebGLRenderTarget, readBuffer: WebGLRenderTarget): void {
    const previousOverride = this.sourceScene.overrideMaterial;
    this.sourceScene.overrideMaterial = this.depthMaterial;
    renderer.setRenderTarget(this.depthTarget);
    renderer.clear();
    renderer.render(this.sourceScene, this.sourceCamera);
    this.sourceScene.overrideMaterial = previousOverride;
    this.aoMaterial.uniforms.projectionInverse.value.copy(this.sourceCamera.projectionMatrixInverse);
    this.aoMaterial.uniforms.projectionMatrix.value.copy(this.sourceCamera.projectionMatrix);
    this.quad.material = this.aoMaterial;
    renderer.setRenderTarget(this.target);
    renderer.clear();
    renderer.render(this.quadScene, this.camera);
    this.compositeMaterial.uniforms.tDiffuse.value = readBuffer.texture;
    this.quad.material = this.compositeMaterial;
    renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
    renderer.render(this.quadScene, this.camera);
  }

  dispose(): void {
    this.target.dispose();
    this.depthTarget.dispose();
    this.depthMaterial.dispose();
    this.aoMaterial.dispose();
    this.compositeMaterial.dispose();
    this.quad.geometry.dispose();
  }
}