import { Group, type Vector3 } from 'three';
import type { SolidView, Vec2 } from '../contracts';
import type { AssetLibrary, ModelInstance } from './AssetLibrary';
import { MODEL } from './config';
import { createOcclusionItem, fadeOccluder, type OcclusionItem } from './occlusion';

const PANEL_SPAN = 4;
const PANEL_HEIGHT = 3.78;

/** Repeats the formwork panel along every barrier span: low checkpoint walls instead of a continuous box ring. */
export class BarrierSet {
  readonly group = new Group();
  private readonly instances: ModelInstance[] = [];
  private readonly fades: OcclusionItem[] = [];

  constructor(options: { assets: AssetLibrary; solids: readonly SolidView[] }) {
    for (const solid of options.solids) {
      if (solid.kind !== 'barrier' || solid.width < 0.2) continue;
      const count = Math.max(1, Math.ceil(solid.width / PANEL_SPAN));
      const panelWidth = solid.width / count;
      for (const index of Array.from({ length: count }, (_, value) => value)) {
        const instance = options.assets.create(MODEL.barrier);
        instance.root.position.set(solid.x - solid.width / 2 + panelWidth * (index + 0.5), 0, solid.z);
        instance.root.scale.set(panelWidth / PANEL_SPAN, solid.height / PANEL_HEIGHT, 0.9);
        this.instances.push(instance);
        this.fades.push(createOcclusionItem({
          x: instance.root.position.x, z: solid.z, width: panelWidth, depth: 0.9, height: solid.height, materials: instance.materials,
        }));
        this.group.add(instance.root);
      }
    }
  }

  update(options: { player: Vec2; camera: Vector3; dt: number }): void {
    for (const item of this.fades) fadeOccluder(item, options.player, options.dt, options.camera);
  }

  dispose(): void {
    for (const instance of this.instances) instance.dispose();
    this.instances.length = 0;
    this.fades.length = 0;
    this.group.removeFromParent();
  }
}
