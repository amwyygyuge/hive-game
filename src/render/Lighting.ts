import { Fog, HemisphereLight, PointLight, Scene, SpotLight, Texture, Vector3 } from 'three';
import type { Vec2 } from '../contracts';
import { damp, RENDER } from './config';

const MUZZLE_DECAY = 9;
const FOG_NEAR_FACTOR = 0.6;
const FOG_FAR_BASE = 40;
const FOG_FAR_SPAN = 25;
const FOG_FAR = RENDER.fill.map(fill => FOG_FAR_BASE + fill * FOG_FAR_SPAN);
const FLASHLIGHT_SHADOW_NEAR = 0.3;
const FLASHLIGHT_SHADOW_FAR = 26;
// A light at the player's own origin blasts the character model at point-blank range (vertex colors wash to white).
// The handheld beam starts at the weapon, ahead of the body.
const FLASHLIGHT_FORWARD_OFFSET = 0.7;

/** Drives the darkness level (ambient/fill/fog) from the battery count, and carries the flashlight, muzzle and glow lights. */
export class Lighting {
  readonly hemisphere = new HemisphereLight(0x9fb4c2, 0x14100d, RENDER.ambient[0]);
  readonly flashlight = new SpotLight(0xf3ead0, RENDER.flashlightIntensity, 26, RENDER.flashlightAngle, 0.42, RENDER.flashlightDecay);
  readonly muzzleLight = new PointLight(0xffb15c, 0, 7, 1.4);
  readonly explosionLight = new PointLight(0xff8a3c, 0, 12, 1.2);
  private readonly scene: Scene;
  private muzzleRemaining = 0;
  private explosionRemaining = 0;
  private outageRemaining = 0;
  muzzleScale = 1;

  constructor(options: { scene: Scene; flashlightCookie: Texture }) {
    this.scene = options.scene;
    this.flashlight.castShadow = true;
    this.flashlight.map = options.flashlightCookie;
    this.flashlight.shadow.mapSize.set(RENDER.shadowSize, RENDER.shadowSize);
    this.flashlight.shadow.bias = -0.0015;
    this.flashlight.shadow.radius = 3;
    this.flashlight.shadow.camera.near = FLASHLIGHT_SHADOW_NEAR;
    this.flashlight.shadow.camera.far = FLASHLIGHT_SHADOW_FAR;
    this.scene.add(this.hemisphere, this.flashlight, this.flashlight.target, this.muzzleLight, this.explosionLight);
    this.scene.fog = new Fog(RENDER.background, FOG_FAR[0] * FOG_NEAR_FACTOR, FOG_FAR[0]);
  }

  /** `batteriesCollected` in 0..6 maps to a darkness stage; values beyond the table clamp to the deepest stage. */
  update(options: { batteriesCollected: number; player: Vec2; aim: Vec2; elapsed: number; dt: number }): void {
    this.outageRemaining = Math.max(0, this.outageRemaining - options.dt);
    const isOutage = this.outageRemaining > 0;
    const outageScale = isOutage ? 0.25 + 0.75 * Math.abs(Math.sin(options.elapsed * 46)) : 1;
    const stage = Math.min(RENDER.ambient.length - 1, options.batteriesCollected);
    this.hemisphere.intensity = damp(this.hemisphere.intensity, { target: RENDER.ambient[stage] * outageScale, speed: isOutage ? 18 : 1.4, dt: options.dt });
    this.hemisphere.groundColor.set(stage > 3 ? 0x070605 : 0x14100d);
    const fogFar = FOG_FAR[stage];
    if (this.scene.fog instanceof Fog) { this.scene.fog.near = fogFar * FOG_NEAR_FACTOR; this.scene.fog.far = fogFar; }
    const dx = options.aim.x - options.player.x;
    const dz = options.aim.z - options.player.z;
    const length = Math.max(0.001, Math.hypot(dx, dz));
    this.flashlight.position.set(options.player.x + (dx / length) * FLASHLIGHT_FORWARD_OFFSET, RENDER.flashlightHeight, options.player.z + (dz / length) * FLASHLIGHT_FORWARD_OFFSET);
    // Handheld sway and breathing: a few tenths of a degree plus a couple percent intensity, enough to feel alive.
    const sway = Math.sin(options.elapsed * 1.7) * 0.09 + Math.sin(options.elapsed * 4.3 + 0.7) * 0.04;
    const handheld = 1 + Math.sin(options.elapsed * 2.3) * 0.018 + Math.sin(options.elapsed * 7.7 + 1.3) * 0.03;
    this.flashlight.target.position.set(
      options.player.x + (dx / length) * 6 + (-dz / length) * sway,
      RENDER.flashlightHeight * 0.6,
      options.player.z + (dz / length) * 6 + (dx / length) * sway,
    );
    this.flashlight.target.updateMatrixWorld();
    this.flashlight.intensity = damp(this.flashlight.intensity, { target: RENDER.flashlightIntensity * (0.55 + RENDER.fill[stage] * 0.6) * handheld * outageScale, speed: isOutage ? 18 : 3, dt: options.dt });
    this.muzzleRemaining = Math.max(0, this.muzzleRemaining - options.dt);
    this.muzzleLight.intensity = this.muzzleRemaining > 0 ? (this.muzzleRemaining / 0.08) * 26 * this.muzzleScale : damp(this.muzzleLight.intensity, { target: 0, speed: MUZZLE_DECAY, dt: options.dt });
    this.explosionRemaining = Math.max(0, this.explosionRemaining - options.dt);
    this.explosionLight.intensity = this.explosionRemaining > 0 ? (this.explosionRemaining / 0.4) * 60 : damp(this.explosionLight.intensity, { target: 0, speed: MUZZLE_DECAY, dt: options.dt });
  }

  flashMuzzle(position: Vector3): void { this.muzzleRemaining = 0.08; this.muzzleLight.position.copy(position); }
  flashExplosion(position: Vector3): void { this.explosionRemaining = 0.4; this.explosionLight.position.copy(position); }
  flickerPower(): void { this.outageRemaining = 0.6; }
  dispose(): void {
    this.flashlight.shadow.map?.dispose();
    for (const light of [this.hemisphere, this.flashlight, this.muzzleLight, this.explosionLight]) { light.removeFromParent(); light.dispose(); }
    this.flashlight.target.removeFromParent();
  }
}
