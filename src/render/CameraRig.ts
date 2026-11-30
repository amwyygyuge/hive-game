import { OrthographicCamera, Raycaster, Vector2, Vector3 } from 'three';
import type { Vec2 } from '../contracts';
import { damp, RENDER } from './config';

const PITCH = Math.PI / 180 * 55;
const AIM_PLANE_HEIGHT = 0.45;
// Fraction of the player→aim offset the view leads by; the lead itself eases so flicks do not snap the frame.
// Preserves the shipped lead magnitude (~2% of the aim offset) while making it frame-rate independent.
const LEAD_FRACTION = 0.02;
const LEAD_SPEED = 6;

/** Oblique cinematic top-down follow camera: orthographic, fixed ~55° pitch, smoothed lead toward the aim point. */
export class CameraRig {
  readonly camera = new OrthographicCamera();
  private readonly target = new Vector3();
  private readonly lead = { x: 0, z: 0 };
  private readonly raycaster = new Raycaster();
  private readonly ndc = new Vector2();
  private aspect = 1;

  constructor(private readonly container: HTMLElement) {
    this.camera.near = 0.1;
    this.camera.far = RENDER.far;
    this.resize();
  }

  resize(): void {
    const width = Math.max(1, this.container.clientWidth);
    const height = Math.max(1, this.container.clientHeight);
    this.aspect = width / height;
    const viewHeight = Math.max(RENDER.viewHeight, RENDER.minViewWidth / this.aspect);
    this.camera.left = (-viewHeight * this.aspect) / 2;
    this.camera.right = (viewHeight * this.aspect) / 2;
    this.camera.top = viewHeight / 2;
    this.camera.bottom = -viewHeight / 2;
    this.camera.updateProjectionMatrix();
  }

  update(options: { player: Vec2; aim: Vec2; dt: number }): void {
    this.lead.x = damp(this.lead.x, { target: (options.aim.x - options.player.x) * LEAD_FRACTION, speed: LEAD_SPEED, dt: options.dt });
    this.lead.z = damp(this.lead.z, { target: (options.aim.z - options.player.z) * LEAD_FRACTION, speed: LEAD_SPEED, dt: options.dt });
    const leadX = this.lead.x;
    const leadZ = this.lead.z;
    this.target.set(
      damp(this.target.x, { target: options.player.x + leadX, speed: RENDER.cameraFollow, dt: options.dt }),
      0,
      damp(this.target.z, { target: options.player.z + leadZ, speed: RENDER.cameraFollow, dt: options.dt }),
    );
    this.camera.position.set(this.target.x, RENDER.cameraHeight, this.target.z + RENDER.cameraBack);
    this.camera.lookAt(this.target.x, 0, this.target.z);
    this.camera.rotation.x = -PITCH;
  }

  aimFromScreen(clientX: number, clientY: number): Vec2 {
    const rect = this.container.getBoundingClientRect();
    this.ndc.set(((clientX - rect.left) / rect.width) * 2 - 1, -((clientY - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const origin = this.raycaster.ray.origin;
    const direction = this.raycaster.ray.direction;
    const travel = direction.y === 0 ? 0 : (AIM_PLANE_HEIGHT - origin.y) / direction.y;
    return { x: origin.x + direction.x * travel, z: origin.z + direction.z * travel };
  }
}
