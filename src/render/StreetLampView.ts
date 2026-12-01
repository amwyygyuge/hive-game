import { BoxGeometry, Color, CylinderGeometry, Group, InstancedMesh, Matrix4, MeshBasicMaterial, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import type { LampView, ZoneView } from '../contracts';
import { zonePower } from './zonePower';
import { ZONE_THEMES } from '../domain/ZoneThemes';

const POLE_HEIGHT = 3.3;
const POLE_RADIUS = 0.07;
const HEAD_SIZE = 0.34;
const COOL = 0x9abcc1;
const ALARM = 0xd25349;
const MAX_BRIGHTNESS = 1.6;

/** Street-lamp poles and glowing heads; brightness follows the same zone power the baked floor lightmap uses. */
export class StreetLampView {
  readonly group = new Group();
  private readonly lamps: readonly LampView[];
  private readonly zones = new Map<number, ZoneView>();
  private readonly heads: InstancedMesh;
  private readonly headColors: Color[];
  private readonly matrix = new Matrix4();
  private readonly identity = new Quaternion();
  private readonly position = new Vector3();
  private readonly scale = new Vector3(1, 1, 1);

  constructor(options: { lamps: readonly LampView[]; zones: readonly ZoneView[] }) {
    this.lamps = options.lamps;
    for (const zone of options.zones) this.zones.set(zone.id, zone);
    const poleGeometry = new CylinderGeometry(POLE_RADIUS, POLE_RADIUS * 1.35, POLE_HEIGHT, 6);
    const poleMaterial = new MeshStandardMaterial({ color: 0x3d4543, roughness: 0.8, metalness: 0.2 });
    const poles = new InstancedMesh(poleGeometry, poleMaterial, options.lamps.length);
    const headGeometry = new BoxGeometry(HEAD_SIZE, HEAD_SIZE * 0.4, HEAD_SIZE);
    this.heads = new InstancedMesh(headGeometry, new MeshBasicMaterial({ toneMapped: false }), options.lamps.length);
    this.headColors = options.lamps.map(lamp => new Color(ZONE_THEMES[lamp.zone]?.lampColor ?? (lamp.isAlarm ? ALARM : COOL)));
    for (const [index, lamp] of options.lamps.entries()) {
      this.position.set(lamp.x, POLE_HEIGHT / 2, lamp.z);
      this.matrix.compose(this.position, this.identity, this.scale);
      poles.setMatrixAt(index, this.matrix);
      this.position.set(lamp.x, POLE_HEIGHT + HEAD_SIZE * 0.2, lamp.z);
      this.matrix.compose(this.position, this.identity, this.scale);
      this.heads.setMatrixAt(index, this.matrix);
      this.heads.setColorAt(index, this.headColors[index]!);
    }
    poles.instanceMatrix.needsUpdate = true;
    this.heads.instanceMatrix.needsUpdate = true;
    if (this.heads.instanceColor) this.heads.instanceColor.needsUpdate = true;
    this.group.add(poles, this.heads);
  }

  setCollected(zones: readonly number[], batteriesCollected: number): void {
    const collected = new Set(zones);
    for (const [index, lamp] of this.lamps.entries()) {
      const zone = this.zones.get(lamp.zone);
      const power = zone ? zonePower({ isAlwaysLit: zone.isAlwaysLit, isCollected: collected.has(zone.id), stage: batteriesCollected }) : 1;
      const color = this.headColors[index]!;
      this.heads.setColorAt(index, new Color(color.r * MAX_BRIGHTNESS * power, color.g * MAX_BRIGHTNESS * power, color.b * MAX_BRIGHTNESS * power));
    }
    if (this.heads.instanceColor) this.heads.instanceColor.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of this.group.children) {
      if (!(mesh instanceof InstancedMesh)) continue;
      mesh.geometry.dispose();
      (mesh.material as MeshStandardMaterial | MeshBasicMaterial).dispose();
      mesh.dispose();
    }
    this.group.removeFromParent();
  }
}
