import { BufferAttribute, BufferGeometry, DynamicDrawUsage, Group, LineBasicMaterial, LineSegments, Scene } from 'three';
import type { EnemyState, GameSnapshot, Vec2 } from '../contracts';

const WARNING = { capacity:32, y:0.08, color:0xe05a4a, opacity:0.62 } as const;
const WARNING_STATES: Partial<Record<EnemyState, true>> = {
  chargeWarning:true, leapWarning:true, eelWarning:true, swelling:true, warning:true,
};
const DEFERRED_STATES: Partial<Record<EnemyState, true>> = {
  chargeWarning:true, eelWarning:true, warning:true,
};

/** Ground telegraph lines for enemies whose attack commits before it lands. */
export class WarningMarkers {
  readonly group = new Group();
  private readonly geometry = new BufferGeometry();
  private readonly positions = new Float32Array(WARNING.capacity * 2 * 3);
  private readonly line: LineSegments;
  private isEnabled = false;

  constructor(scene: Scene) {
    const attribute = new BufferAttribute(this.positions, 3);
    attribute.setUsage(DynamicDrawUsage);
    this.geometry.setAttribute('position', attribute);
    this.geometry.setDrawRange(0, 0);
    this.line = new LineSegments(this.geometry, new LineBasicMaterial({
      color: WARNING.color, transparent: true, opacity: WARNING.opacity, depthWrite: false,
    }));
    this.line.frustumCulled = false;
    this.line.visible = false;
    this.group.add(this.line);
    scene.add(this.group);
  }

  setEnabled(isEnabled:boolean): void {
    this.isEnabled = isEnabled;
    if (!isEnabled) this.line.visible = false;
  }

  update(snapshot:GameSnapshot, isVisible:(point:Vec2)=>boolean): void {
    if (!this.isEnabled) return;
    const positions = this.positions;
    const count = snapshot.enemies.reduce((active, enemy) => {
      if (active >= WARNING.capacity) return active;
      if (enemy.isDead || WARNING_STATES[enemy.state] !== true || !isVisible(enemy)) return active;
      const target = DEFERRED_STATES[enemy.state] === true ? enemy.target : snapshot.player;
      const offset = active * 6;
      positions[offset] = enemy.x;positions[offset + 1] = WARNING.y;positions[offset + 2] = enemy.z;
      positions[offset + 3] = target.x;positions[offset + 4] = WARNING.y;positions[offset + 5] = target.z;
      return active + 1;
    }, 0);
    this.geometry.setDrawRange(0, count * 2);
    const attribute = this.geometry.getAttribute('position') as BufferAttribute;
    attribute.needsUpdate = true;
    this.line.visible = count > 0;
  }

  reset(): void {
    this.geometry.setDrawRange(0, 0);
    this.line.visible = false;
  }

  dispose(): void {
    this.geometry.dispose();
    (this.line.material as LineBasicMaterial).dispose();
    this.group.removeFromParent();
  }
}
