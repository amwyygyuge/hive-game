import { DoubleSide, Group, Mesh, MeshStandardMaterial, RingGeometry, type Scene, type Vector3 } from 'three';
import type { BlockerView, GameSnapshot, GatePhase, Vec2 } from '../contracts';
import { BLOCKER_IDS } from '../domain/config';
import { ZONE_THEMES } from '../domain/ZoneThemes';
import type { AssetLibrary, ModelInstance } from './AssetLibrary';
import { BakedLampLightmap } from './BakedLampLightmap';
import { BarrierSet } from './BarrierSet';
import { BuildingSet } from './BuildingSet';
import { LandmarkSet } from './LandmarkSet';
import { MODEL } from './config';
import { DistrictSurface } from './DistrictSurface';
import type { VisibilityUniforms } from './MaterialEffects';
import type { ProceduralTextures } from './ProceduralTextures';
import { StreetLampView } from './StreetLampView';
import { createOcclusionItem, fadeOccluder, type OcclusionItem } from './occlusion';

const SHOP_RING_INTENSITY = 0.95;
const SHOP_RING_INNER = 1.5;
const SHOP_RING_OUTER = 1.54;
const GATE_BEACON_GLOW = 0.35;
const GATE_BEACON_OFFSET = 2.4;
const GATE_PANEL_OFFSET = 2.2;
const ARENA_PANEL_OFFSET = 1.8;
const GATE_RAISE = 5;

/** Owns the static street scenery: painted ground, building masses, checkpoint barriers, lamps, shop and gates. */
export class World {
  readonly group = new Group();
  readonly lampLightmap: BakedLampLightmap;
  private readonly gatePanels: Group[] = [];
  private readonly arenaPanels: Group[] = [];
  private readonly alwaysVisible = new Set<Group>();
  private readonly models: ModelInstance[] = [];
  private readonly surface: DistrictSurface;
  private readonly buildings: BuildingSet;
  private readonly barriers: BarrierSet;
  private readonly lamps: StreetLampView;
  private readonly landmarks: LandmarkSet;
  private readonly panelFades: OcclusionItem[] = [];
  private shopRing: Mesh | null = null;
  private lightingKey = '';

  constructor(options: { scene: Scene; snapshot: GameSnapshot; textures: ProceduralTextures; assets: AssetLibrary; visibility: VisibilityUniforms }) {
    const { scene, snapshot, textures, assets } = options;
    scene.add(this.group);
    this.lampLightmap = new BakedLampLightmap({
      lamps: snapshot.world.lamps, zones: snapshot.world.zones, solids: snapshot.world.solids,
      width: snapshot.world.width, depth: snapshot.world.depth,
    });
    this.surface = new DistrictSurface({
      streets: snapshot.world.streets, buildings: snapshot.world.buildings, zones: snapshot.world.zones,
      width: snapshot.world.width, depth: snapshot.world.depth,
      textures, lamp: this.lampLightmap.uniforms, visibility: options.visibility,
    });
    this.buildings = new BuildingSet({ assets, buildings: snapshot.world.buildings, zones: snapshot.world.zones, lamp: this.lampLightmap.uniforms, visibility: options.visibility });
    this.barriers = new BarrierSet({ assets, solids: snapshot.world.solids });
    this.lamps = new StreetLampView({ lamps: snapshot.world.lamps, zones: snapshot.world.zones });
    this.landmarks = new LandmarkSet({ parent: this.group, themes: Object.values(ZONE_THEMES) });
    this.group.add(this.surface.group, this.buildings.group, this.barriers.group, this.lamps.group);
    this.buildShop(snapshot, assets);
    this.buildGate(snapshot, assets);
    this.buildArenaGate(snapshot, assets);
  }

  private buildShop(snapshot: GameSnapshot, assets: AssetLibrary): void {
    const console = assets.create(MODEL.shop);
    this.models.push(console);
    console.root.position.set(snapshot.world.shop.x, 0, snapshot.world.shop.z);
    console.root.scale.setScalar(1.3);
    this.group.add(console.root);
    const ring = new Mesh(
      new RingGeometry(SHOP_RING_INNER, SHOP_RING_OUTER, 40),
      new MeshStandardMaterial({ color: 0xb0a274, emissive: 0xb0a274, emissiveIntensity: SHOP_RING_INTENSITY, side: DoubleSide }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(snapshot.world.shop.x, 0.03, snapshot.world.shop.z);
    this.shopRing = ring;
    this.group.add(ring);
  }

  private buildGate(snapshot: GameSnapshot, assets: AssetLibrary): void {
    for (const side of [-1, 1]) {
      const panel = assets.create(MODEL.gate);
      this.models.push(panel);
      panel.root.scale.set(3, 1.3, 1.3);
      panel.root.position.set(snapshot.world.gate.x + side * GATE_PANEL_OFFSET, 0, snapshot.world.gate.z);
      this.group.add(panel.root);
      this.gatePanels.push(panel.root);
      this.alwaysVisible.add(panel.root);
      this.panelFades.push(createOcclusionItem({ x: panel.root.position.x, z: panel.root.position.z, width: 6, depth: 1.3, height: 3.5, materials: panel.materials }));
    }
    const beacon = assets.create(MODEL.battery);
    this.models.push(beacon);
    beacon.root.scale.setScalar(0.55);
    beacon.root.position.set(snapshot.world.gate.x, 0, snapshot.world.gate.z - GATE_BEACON_OFFSET);
    for (const material of beacon.materials) material.emissiveIntensity = GATE_BEACON_GLOW;
    this.group.add(beacon.root);
    this.alwaysVisible.add(beacon.root);
  }

  private buildArenaGate(snapshot: GameSnapshot, assets: AssetLibrary): void {
    const arena = snapshot.world.blockers.find(blocker => blocker.id === BLOCKER_IDS.arena);
    if (!arena) return;
    for (const side of [-1, 1]) {
      const panel = assets.create(MODEL.gate);
      this.models.push(panel);
      panel.root.scale.set(2.2, 0.8, 0.8);
      panel.root.position.set(arena.x + side * ARENA_PANEL_OFFSET, arena.active ? 0 : GATE_RAISE, arena.z);
      this.group.add(panel.root);
      this.arenaPanels.push(panel.root);
      this.alwaysVisible.add(panel.root);
      this.panelFades.push(createOcclusionItem({ x: panel.root.position.x, z: panel.root.position.z, width: 4.4, depth: 0.9, height: 2.2, materials: panel.materials }));
    }
  }

  updateGates(gatePhase: GatePhase, blockers: readonly BlockerView[]): void {
    for (const panel of this.gatePanels) panel.position.y = gatePhase === 'open' ? GATE_RAISE : 0;
    const arena = blockers.some(blocker => blocker.id === BLOCKER_IDS.arena && blocker.active);
    for (const panel of this.arenaPanels) panel.position.y = arena ? 0 : GATE_RAISE;
  }

  updateFacade(player: Vec2, camera: Vector3, dt: number): void {
    this.buildings.update({ player, camera, dt });
    this.barriers.update({ player, camera, dt });
    for (const item of this.panelFades) fadeOccluder(item, player, dt, camera);
  }

  /** Buildings, barriers and lamps stay resident; only props and the shop console are point-culled. */
  updateVisibility(isVisible: (point: Vec2) => boolean): void {
    for (const model of this.models) model.root.visible = this.alwaysVisible.has(model.root) || isVisible(model.root.position);
    if (this.shopRing) this.shopRing.visible = isVisible(this.shopRing.position);
  }

  setLighting(zones: readonly number[], batteriesCollected: number): void {
    const key = `${batteriesCollected}:${[...zones].sort((first, second) => first - second).join(',')}`;
    if (key === this.lightingKey) return;
    this.lightingKey = key;
    this.lampLightmap.setCollectedZones(zones, batteriesCollected);
    this.lamps.setCollected(zones, batteriesCollected);
  }

  dispose(): void {
    for (const model of this.models) model.dispose();
    this.models.length = 0;
    this.panelFades.length = 0;
    this.shopRing?.geometry.dispose();
    if (this.shopRing) (this.shopRing.material as MeshStandardMaterial).dispose();
    this.surface.dispose(); this.buildings.dispose(); this.barriers.dispose(); this.lamps.dispose(); this.landmarks.dispose();
    this.lampLightmap.dispose();
    this.group.removeFromParent();
  }
}
