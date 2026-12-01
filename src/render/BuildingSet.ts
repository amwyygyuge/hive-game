import { Group, type Vector3 } from 'three';
import type { BuildingView, Vec2, ZoneView } from '../contracts';
import { zoneThemeAt } from '../domain/ZoneThemes';
import type { AssetLibrary, ModelInstance } from './AssetLibrary';
import {
  applyFacadeLampLightmap, createFacadeFxUniforms, type FacadeFxUniforms, type LampLightmapUniforms, type VisibilityUniforms,
} from './MaterialEffects';
import { createOcclusionItem, fadeOccluder, type OcclusionItem } from './occlusion';

const LANDMARK_EMISSIVE = 0.06;
const LANDMARK_MATCH_RADIUS = 1;

interface Item extends OcclusionItem { view: BuildingView; instance: ModelInstance }

/** Whole-building models with per-building occlusion fade and world-space street-lamp lighting. */
export class BuildingSet {
  readonly group = new Group();
  readonly facade: FacadeFxUniforms;
  private readonly items: Item[] = [];

  constructor(options: { assets: AssetLibrary; buildings: readonly BuildingView[]; zones: readonly ZoneView[]; lamp: LampLightmapUniforms; visibility: VisibilityUniforms }) {
    this.facade = createFacadeFxUniforms();
    for (const view of options.buildings) {
      const instance = options.assets.create(view.model);
      instance.root.position.set(view.x, 0, view.z);
      instance.root.rotation.y = view.quarterTurns * Math.PI / 2;
      const scaleY = view.scaleY ?? 1;
      if (scaleY !== 1) instance.root.scale.y *= scaleY;
      const height = instance.asset.size.y * scaleY;
      const theme = zoneThemeAt(view, options.zones);
      const isLandmark = theme !== undefined && Math.hypot(view.x - theme.landmark.x, view.z - theme.landmark.z) < LANDMARK_MATCH_RADIUS;
      for (const material of instance.materials) {
        applyFacadeLampLightmap(material, { lamp: options.lamp, visibility: options.visibility, uniforms: this.facade });
        if (!theme) continue;
        material.color.setHex(theme.buildingTint);
        if (!isLandmark) continue;
        material.emissive.setHex(theme.landmark.color);
        material.emissiveIntensity = LANDMARK_EMISSIVE;
      }
      this.items.push({
        ...createOcclusionItem({ x: view.x, z: view.z, width: view.width, depth: view.depth, height, materials: instance.materials }),
        view, instance,
      });
      this.group.add(instance.root);
    }
  }

  update(options: { player: Vec2; camera: Vector3; dt: number }): void {
    this.facade.player.value.set(options.player.x, 0, options.player.z);
    this.facade.camera.value.copy(options.camera);
    for (const item of this.items) fadeOccluder(item, options.player, options.dt, options.camera);
  }

  dispose(): void {
    for (const item of this.items) item.instance.dispose();
    this.items.length = 0;
    this.group.removeFromParent();
  }
}
