import { HalfFloatType, Vector2, WebGLRenderTarget, type Camera, type Scene, type WebGLRenderer } from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { Pass } from 'three/addons/postprocessing/Pass.js';
import { ColorGrade } from './ColorGrade';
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

export type RenderQuality = 'low' | 'high';

/**
 * Owns the HDR composer. High quality renders through an MSAA half-float target, bloom and OutputPass;
 * low quality renders straight to the canvas so the extra targets cost nothing.
 */
export class PostProcessingPipeline {
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private output: OutputPass | null = null;
  private grade: ColorGrade | null = null;
  private readonly size = { width: 1, height: 1 };
  private pixelRatio = 1;
  private readonly probe = new SceneStatsProbe();

  constructor(private readonly options: { renderer: WebGLRenderer; scene: Scene; camera: Camera; size: { width: number; height: number }; quality: RenderQuality }) {
    this.size.width = Math.max(1, options.size.width);
    this.size.height = Math.max(1, options.size.height);
    this.setQuality(options.quality);
  }

  get isBloomEnabled(): boolean { return this.composer !== null; }
  get sceneStats(): { calls: number; triangles: number } { return this.probe.stats; }

  setQuality(quality: RenderQuality): void {
    if (quality === 'high') this.ensureComposer();
    else this.releaseComposer();
  }

  setSize(options: { width: number; height: number; pixelRatio: number }): void {
    this.size.width = Math.max(1, options.width);
    this.size.height = Math.max(1, options.height);
    this.pixelRatio = options.pixelRatio;
    this.composer?.setPixelRatio(this.pixelRatio);
    this.composer?.setSize(this.size.width, this.size.height);
  }

  render(options: { elapsed: number }): void {
    if (this.composer) {
      this.grade?.update({ time: options.elapsed, width: this.size.width * this.pixelRatio, height: this.size.height * this.pixelRatio });
      this.composer.render();
    } else {
      this.options.renderer.render(this.options.scene, this.options.camera);
      this.probe.render(this.options.renderer);
    }
  }

  dispose(): void { this.releaseComposer(); }

  private ensureComposer(): void {
    if (this.composer) return;
    const samples = Math.min(MSAA_SAMPLES, this.options.renderer.capabilities.maxSamples);
    const target = new WebGLRenderTarget(this.size.width * this.pixelRatio, this.size.height * this.pixelRatio, { type: HalfFloatType, samples });
    target.texture.name = 'hive.hdr';
    const composer = new EffectComposer(this.options.renderer, target);
    composer.setPixelRatio(this.pixelRatio);
    composer.setSize(this.size.width, this.size.height);
    composer.addPass(new RenderPass(this.options.scene, this.options.camera));
    composer.addPass(this.probe);
    const bloom = new UnrealBloomPass(new Vector2(this.size.width, this.size.height), RENDER.bloom.strength, RENDER.bloom.radius, RENDER.bloom.threshold);
    composer.addPass(bloom);
    const output = new OutputPass();
    composer.addPass(output);
    const grade = new ColorGrade();
    composer.addPass(grade.pass);
    this.composer = composer;
    this.bloom = bloom;
    this.output = output;
    this.grade = grade;
  }

  private releaseComposer(): void {
    this.composer?.dispose();
    this.bloom?.dispose();
    this.output?.dispose();
    this.grade?.dispose();
    this.composer = null;
    this.bloom = null;
    this.output = null;
    this.grade = null;
  }
}
