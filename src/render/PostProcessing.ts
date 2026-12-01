import { DepthTexture, HalfFloatType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { ColorGrade } from './ColorGrade';
import { GroundAmbientOcclusion } from './GroundAmbientOcclusion';
import { GpuProfiler, type GpuStats } from './GpuProfiler';
import { VolumetricLight, type VolumetricLightingSources } from './VolumetricLight';
import type { LampLightmapUniforms, VisibilityUniforms } from './MaterialEffects';
import { RENDER } from './config';

const MSAA_SAMPLES = 4;

/** Draws nothing; sits right after RenderPass to read the scene's draw stats before bloom quads overwrite them. */
class SceneStatsProbe extends Pass {
  readonly stats = { calls: 0, triangles: 0 };
  constructor() { super(); this.needsSwap = false; }
  render(renderer: WebGLRenderer): void {
    this.stats.calls = renderer.info.render.calls;
    this.stats.triangles = renderer.info.render.triangles;
  }
}

/** Draws nothing; ends the current GPU timer section and starts the named one. */
class GpuTimerMark extends Pass {
  constructor(private readonly profiler: GpuProfiler, private readonly nextLabel: string) { super(); this.needsSwap = false; }
  render(): void { this.profiler.begin(this.nextLabel); }
}

export type RenderQuality = 'low' | 'high';

/**
 * Owns the HDR composer. High quality renders through an MSAA half-float target with a depth texture, adds
 * raymarched flashlight fog, bloom, tone mapping and grade; low quality renders straight to the canvas.
 * The depth attachment forces a full composer rebuild on resize because three does not resize attached depth textures.
 */
export class PostProcessingPipeline {
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private output: OutputPass | null = null;
  private grade: ColorGrade | null = null;
  private ssao: GroundAmbientOcclusion | null = null;
  private readonly size = { width: 1, height: 1 };
  private pixelRatio = 1;
  private readonly probe = new SceneStatsProbe();
  private readonly profiler: GpuProfiler;
  private readonly volumetric: VolumetricLight;

  constructor(private readonly options: { renderer: WebGLRenderer; scene: Scene; camera: Camera; size: { width: number; height: number }; quality: RenderQuality }) {
    this.size.width = Math.max(1, options.size.width);
    this.size.height = Math.max(1, options.size.height);
    this.profiler = new GpuProfiler(options.renderer);
    this.volumetric = new VolumetricLight({ camera: options.camera, scale: RENDER.volumetric.scale, strength: RENDER.volumetric.strength });
    this.setQuality(options.quality);
  }

  get isBloomEnabled(): boolean { return this.composer !== null; }
  get isVolumetricEnabled(): boolean { return this.composer !== null; }
  get sceneStats(): { calls: number; triangles: number } { return this.probe.stats; }
  get gpuStats(): GpuStats { return this.profiler.getStats(); }

  attachVolumetricSources(sources: VolumetricLightingSources): void { this.volumetric.attachLighting(sources); }
  attachLampLightmap(lamp: LampLightmapUniforms): void { this.volumetric.attachLamp(lamp); }
  attachVisibility(visibility: VisibilityUniforms): void { this.volumetric.attachVisibility(visibility); }

  setQuality(quality: RenderQuality): void {
    if (quality === 'high') this.ensureComposer();
    else this.releaseComposer();
  }

  setSize(options: { width: number; height: number; pixelRatio: number }): void {
    const width = Math.max(1, options.width);
    const height = Math.max(1, options.height);
    const isChanged = width !== this.size.width || height !== this.size.height || options.pixelRatio !== this.pixelRatio;
    this.size.width = width;
    this.size.height = height;
    this.pixelRatio = options.pixelRatio;
    if (!isChanged) return;
    this.volumetric.resize({ width: width * this.pixelRatio, height: height * this.pixelRatio });
    if (this.composer) {
      this.releaseComposer();
      this.ensureComposer();
    }
  }

  render(options: { elapsed: number }): void {
    this.profiler.begin('scene');
    if (this.composer) {
      this.grade?.update({ time: options.elapsed, width: this.size.width * this.pixelRatio, height: this.size.height * this.pixelRatio });
      this.volumetric.updateTime(options.elapsed);
      this.composer.render();
    } else {
      this.options.renderer.render(this.options.scene, this.options.camera);
      this.probe.render(this.options.renderer);
    }
    this.profiler.end();
  }

  dispose(): void {
    this.releaseComposer();
    this.volumetric.dispose();
  }

  private ensureComposer(): void {
    if (this.composer) return;
    const width = this.size.width * this.pixelRatio;
    const height = this.size.height * this.pixelRatio;
    const samples = Math.min(MSAA_SAMPLES, this.options.renderer.capabilities.maxSamples);
    const depthTexture = new DepthTexture(width, height);
    depthTexture.name = 'hive.depth';
    const target = new WebGLRenderTarget(width, height, { type: HalfFloatType, samples, depthTexture });
    target.texture.name = 'hive.hdr';
    const composer = new EffectComposer(this.options.renderer, target);
    composer.setPixelRatio(this.pixelRatio);
    composer.setSize(this.size.width, this.size.height);
    composer.addPass(new RenderPass(this.options.scene, this.options.camera));
    composer.addPass(this.probe);
    composer.addPass(new GpuTimerMark(this.profiler, 'volumetric'));
    this.volumetric.resize({ width, height });
    composer.addPass(this.volumetric);
    composer.addPass(new GpuTimerMark(this.profiler, 'ssao'));
    const ssao = new GroundAmbientOcclusion(this.options.scene, this.options.camera, width, height);
    composer.addPass(ssao);
    composer.addPass(new GpuTimerMark(this.profiler, 'bloom'));
    const bloom = new UnrealBloomPass(new Vector2(this.size.width, this.size.height), RENDER.bloom.strength, RENDER.bloom.radius, RENDER.bloom.threshold);
    composer.addPass(bloom);
    composer.addPass(new GpuTimerMark(this.profiler, 'output'));
    const output = new OutputPass();
    composer.addPass(output);
    composer.addPass(new GpuTimerMark(this.profiler, 'grade'));
    const grade = new ColorGrade();
    composer.addPass(grade.pass);
    this.composer = composer;
    this.bloom = bloom;
    this.output = output;
    this.grade = grade;
    this.ssao = ssao;
  }

  private releaseComposer(): void {
    this.composer?.dispose();
    this.bloom?.dispose();
    this.output?.dispose();
    this.grade?.dispose();
    this.ssao?.dispose();
    this.composer = null;
    this.bloom = null;
    this.output = null;
    this.grade = null;
    this.ssao = null;
  }
}
