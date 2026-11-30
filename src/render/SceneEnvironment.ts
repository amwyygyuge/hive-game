import { PMREMGenerator, type Scene, type Texture, type WebGLRenderer, type WebGLRenderTarget } from 'three';

/** Bakes the procedural equirect gradient into a PMREM probe so metal and glass pick up soft reflections instead of flat diffuse. */
export class SceneEnvironment {
  private readonly target: WebGLRenderTarget;
  private readonly scene: Scene;

  constructor(options: { renderer: WebGLRenderer; scene: Scene; texture: Texture; intensity: number }) {
    const generator = new PMREMGenerator(options.renderer);
    this.target = generator.fromEquirectangular(options.texture);
    generator.dispose();
    this.scene = options.scene;
    this.scene.environment = this.target.texture;
    this.scene.environmentIntensity = options.intensity;
  }

  dispose(): void {
    this.scene.environment = null;
    this.target.dispose();
  }
}
