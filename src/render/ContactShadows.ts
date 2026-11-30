import { DynamicDrawUsage, InstancedMesh, Matrix4, MeshBasicMaterial, PlaneGeometry, Quaternion, Scene, Texture, Vector3 } from 'three';
import type { GameSnapshot, PropView, Vec2 } from '../contracts';
import { FLYING } from './config';
import { applyVisibilityFade, type LampLightmapUniforms, type VisibilityUniforms } from './MaterialEffects';

const CAPACITY = 160;
const GROUND_HEIGHT = 0.026;
const OPACITY = 0.6;
const RENDER_ORDER = -1;
const PLAYER_RADIUS = 0.55;
const ENEMY_RADIUS_SCALE = 1.15;
const BATTERY_RADIUS = 0.42;
const PICKUP_RADIUS = 0.24;
const DECORATION_RADIUS = 1.1;
// Doors sit on the wall line; a blob under them would bleed across the opening.
const PROP_RADIUS: Record<PropView['kind'], number> = { barrel: 0.5, crate: 0.55, electric: 0.95, door: 0 };

/**
 * A single instanced quad batch of soft ground-contact shadows. The hemisphere light casts nothing, so without this
 * every actor and prop reads as a decal on the floor; one draw call grounds them all at negligible cost.
 */
export class ContactShadows {
  private readonly mesh: InstancedMesh;
  private readonly matrix = new Matrix4();
  private readonly identity = new Quaternion();
  private readonly position = new Vector3();
  private readonly scale = new Vector3();
  private count = 0;

  constructor(private readonly scene: Scene, options: { texture: Texture; visibility: VisibilityUniforms; mask: LampLightmapUniforms }) {
    const geometry = new PlaneGeometry(1, 1);
    geometry.rotateX(-Math.PI / 2);
    const material = new MeshBasicMaterial({
      map: options.texture, color: 0x000000, transparent: true, opacity: OPACITY,
      depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
    });
    applyVisibilityFade(material, { visibility: options.visibility, mask: options.mask, channel: 'alpha' });
    this.mesh = new InstancedMesh(geometry, material, CAPACITY);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.name = 'hive.contactShadows';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = RENDER_ORDER;
    this.scene.add(this.mesh);
  }

  get activeCount(): number { return this.count; }

  update(options: { player: Vec2; snapshot: GameSnapshot; isVisible: (point: Vec2) => boolean }): void {
    this.count = 0;
    this.add(options.player.x, options.player.z, PLAYER_RADIUS);
    for (const enemy of options.snapshot.enemies) {
      if (!this.isGrounded(enemy)) continue;
      this.add(enemy.x, enemy.z, enemy.radius * ENEMY_RADIUS_SCALE);
    }
    for (const prop of options.snapshot.props) {
      const radius = PROP_RADIUS[prop.kind];
      if (prop.hp <= 0 || radius <= 0 || !options.isVisible(prop)) continue;
      this.add(prop.x, prop.z, radius);
    }
    for (const battery of options.snapshot.batteries) {
      if (battery.isCollected || !options.isVisible(battery)) continue;
      this.add(battery.x, battery.z, BATTERY_RADIUS);
    }
    for (const pickup of options.snapshot.pickups) {
      if (!options.isVisible(pickup)) continue;
      this.add(pickup.x, pickup.z, PICKUP_RADIUS);
    }
    for (const decoration of options.snapshot.world.decorations) {
      if (!options.isVisible(decoration)) continue;
      this.add(decoration.x, decoration.z, DECORATION_RADIUS * decoration.scale);
    }
    this.mesh.count = this.count;
    if (this.count > 0) this.mesh.instanceMatrix.needsUpdate = true;
  }

  private isGrounded(enemy: GameSnapshot['enemies'][number]): boolean {
    const isHidden = enemy.state === 'underground' || enemy.state === 'hidden' || enemy.state === 'warning';
    if (isHidden) return false;
    return !FLYING.has(enemy.kind) || enemy.isSevered || enemy.isDead;
  }

  private add(x: number, z: number, radius: number): void {
    if (this.count >= CAPACITY) return;
    const size = radius * 2;
    this.position.set(x, GROUND_HEIGHT, z);
    this.scale.set(size, 1, size);
    this.matrix.compose(this.position, this.identity, this.scale);
    this.mesh.setMatrixAt(this.count++, this.matrix);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as MeshBasicMaterial).dispose();
    this.mesh.dispose();
    this.mesh.removeFromParent();
  }
}