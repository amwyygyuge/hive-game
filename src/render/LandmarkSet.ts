import { Color, Group, Mesh, MeshBasicMaterial, PointLight, SphereGeometry } from 'three';
import type { ZoneTheme } from '../domain/ZoneThemes';

const BEACON_RADIUS = 0.62;
const BEACON_OVERDRIVE = 2.0;
const BEACON_LIFT = 0.8;
const LIGHT_LIFT = 1.4;
const LIGHT_INTENSITY = 10;
const LIGHT_DISTANCE = 20;
const LIGHT_DECAY = 1.6;

/** A glowing cap and point light on each themed landmark, visible above the street walls from across the district. */
export class LandmarkSet {
  readonly group = new Group();
  private readonly geometries: SphereGeometry[] = [];
  private readonly materials: MeshBasicMaterial[] = [];
  private readonly lights: PointLight[] = [];

  constructor(options: { parent: Group; themes: readonly ZoneTheme[] }) {
    for (const theme of options.themes) {
      const geometry = new SphereGeometry(BEACON_RADIUS, 12, 8);
      const material = new MeshBasicMaterial({ color: new Color(theme.landmark.color).multiplyScalar(BEACON_OVERDRIVE) });
      const beacon = new Mesh(geometry, material);
      beacon.position.set(theme.landmark.x, theme.landmark.height + BEACON_LIFT, theme.landmark.z);
      const light = new PointLight(theme.landmark.color, LIGHT_INTENSITY, LIGHT_DISTANCE, LIGHT_DECAY);
      light.position.set(theme.landmark.x, theme.landmark.height + LIGHT_LIFT, theme.landmark.z);
      this.geometries.push(geometry);
      this.materials.push(material);
      this.lights.push(light);
      this.group.add(beacon, light);
    }
    options.parent.add(this.group);
  }

  dispose(): void {
    this.geometries.forEach(geometry => geometry.dispose());
    this.materials.forEach(material => material.dispose());
    this.lights.forEach(light => light.dispose());
    this.geometries.length = 0;
    this.materials.length = 0;
    this.lights.length = 0;
    this.group.removeFromParent();
  }
}