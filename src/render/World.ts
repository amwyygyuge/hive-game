import {
  BoxGeometry, DoubleSide, Group, InstancedMesh, Matrix4, Mesh, MeshStandardMaterial,
  PlaneGeometry, Quaternion, RingGeometry, Scene, Texture, Vector2, Vector3,
} from 'three';
import type { GameSnapshot, GatePhase, Vec2, WallView } from '../contracts';
import type { AssetLibrary, ModelInstance } from './AssetLibrary';
import { BakedLampLightmap } from './BakedLampLightmap';
import { MODEL, RENDER } from './config';
import { applyFloorLampLightmap, applyVisibilityFade, applyWallMaterial, type VisibilityUniforms, type WallFxUniforms } from './MaterialEffects';
import type { ProceduralTextures } from './ProceduralTextures';

const WALL_CUT_HEIGHT = 1.6;
const FLOOR_TILE_METERS = 4;
const WALL_TEXTURE_SCALE = 0.28;
// HDR emissive above the bloom threshold (1.0) so signal lights glow instead of reading as flat paint.
// Kept close to the threshold: the first pass at 1.6 clipped the ring and the gate beacon to white.
const SHOP_RING_INTENSITY = 0.95;
const SHOP_RING_INNER = 1.5;
const SHOP_RING_OUTER = 1.54;
const GATE_BEACON_GLOW = 0.35;
const GATE_BEACON_OFFSET = 2.4;
const TIER_TINT = [0x6b7a80, 0x6d6a78, 0x7a6060];

/** Builds the static industrial scenery: floor, cutaway walls, wall-mounted lamps, shop pad and gate frame. */
export class World {
  readonly group = new Group();
  readonly wallUniforms: WallFxUniforms;
  readonly lampLightmap: BakedLampLightmap;
  private readonly gatePanels:Group[]=[];
  private readonly gateRoots=new Set<Group>();
  private readonly models:ModelInstance[]=[];
  private readonly floorTextures:Texture[]=[];
  private readonly regionPlates:Mesh[]=[];
  private readonly visibility:VisibilityUniforms;
  private shopRing:Mesh|null=null;

  constructor(options: { scene: Scene; snapshot: GameSnapshot; textures: ProceduralTextures; assets: AssetLibrary; visibility: VisibilityUniforms }) {
    const { scene, snapshot, textures, assets } = options;
    this.visibility = options.visibility;
    scene.add(this.group);
    this.lampLightmap = new BakedLampLightmap({ regions: snapshot.world.regions, walls: snapshot.world.walls, width: snapshot.world.width, depth: snapshot.world.depth, stageCount: RENDER.ambient.length });
    this.buildFloor(snapshot, textures);
    this.wallUniforms = this.buildWalls(snapshot.world.walls, textures);
    this.buildShop(snapshot, assets);
    this.buildGate(snapshot, assets);
  }

  private buildFloor(snapshot: GameSnapshot, textures: ProceduralTextures): void {
    const maps = textures.floor;
    const map = maps.map.clone(), normalMap = maps.normalMap.clone(), roughnessMap = maps.roughnessMap.clone();
    this.floorTextures.push(map, normalMap, roughnessMap);
    for (const texture of this.floorTextures) {
      texture.repeat.set(snapshot.world.width / FLOOR_TILE_METERS, snapshot.world.depth / FLOOR_TILE_METERS);
      texture.needsUpdate = true;
    }
    const material = new MeshStandardMaterial({ map, normalMap, roughnessMap, normalScale: new Vector2(0.6, 0.6), roughness: 1, metalness: 0.08, color: 0x9aa3a6 });
    applyFloorLampLightmap(material, { lamp: this.lampLightmap.uniforms, visibility: this.visibility, macro: textures.floorMacro });
    const floor = new Mesh(new PlaneGeometry(snapshot.world.width, snapshot.world.depth), material);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.group.add(floor);
    for (const region of snapshot.world.regions) {
      const plateMaterial = new MeshStandardMaterial({ color: TIER_TINT[Math.min(region.tier, TIER_TINT.length - 1)], roughness: 0.92, transparent: true, opacity: 0.22 });
      applyVisibilityFade(plateMaterial, { visibility: this.visibility, mask: this.lampLightmap.uniforms, channel: 'alpha' });
      const plate = new Mesh(new PlaneGeometry(region.width, region.depth), plateMaterial);
      plate.rotation.x = -Math.PI / 2;
      plate.position.set(region.x, 0.02, region.z);
      this.regionPlates.push(plate);
      this.group.add(plate);
    }
  }

  private buildWalls(walls: readonly WallView[], textures: ProceduralTextures): WallFxUniforms {
    const material = new MeshStandardMaterial({ map: textures.wall.map, roughness: 0.72, metalness: 0.18, color: 0xaab0b2 });
    const uniforms = applyWallMaterial(material, { cutHeight: WALL_CUT_HEIGHT, textureScale: WALL_TEXTURE_SCALE, lamp: this.lampLightmap.uniforms, visibility: this.visibility, macro: textures.floorMacro });
    const instanced = new InstancedMesh(new BoxGeometry(1, 1, 1), material, walls.length);
    instanced.castShadow = true;
    instanced.receiveShadow = true;
    const identity = new Quaternion();
    walls.forEach((wall, index) => {
      const matrix = new Matrix4().compose(
        new Vector3(wall.x, wall.height / 2, wall.z),
        identity,
        new Vector3(wall.width, wall.height, wall.depth),
      );
      instanced.setMatrixAt(index, matrix);
    });
    instanced.instanceMatrix.needsUpdate = true;
    this.group.add(instanced);
    return uniforms;
  }

  private buildShop(snapshot: GameSnapshot, assets: AssetLibrary): void {
    const console = assets.create(MODEL.shop);
    this.models.push(console);
    console.root.position.set(snapshot.world.shop.x, 0, snapshot.world.shop.z);
    console.root.scale.setScalar(1.3);
    this.group.add(console.root);
    const ring = new Mesh(new RingGeometry(SHOP_RING_INNER, SHOP_RING_OUTER, 40), new MeshStandardMaterial({ color: 0xb0a274, emissive: 0xb0a274, emissiveIntensity: SHOP_RING_INTENSITY, side: DoubleSide }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(snapshot.world.shop.x, 0.03, snapshot.world.shop.z);
    this.shopRing = ring;
    this.group.add(ring);
  }

  private buildGate(snapshot: GameSnapshot, assets: AssetLibrary): void {
    for (const side of [-1.4, 1.4]) {
      const panel = assets.create(MODEL.gate);
      this.models.push(panel);
      panel.root.scale.set(2.8, 1.3, 1.3);
      panel.root.position.set(snapshot.world.gate.x + side,0,snapshot.world.gate.z);
      this.group.add(panel.root);
      this.gatePanels.push(panel.root);
      this.gateRoots.add(panel.root);
    }
    const beacon = assets.create(MODEL.battery);
    this.models.push(beacon);
    beacon.root.scale.setScalar(0.55);
    beacon.root.position.set(snapshot.world.gate.x, 0, snapshot.world.gate.z - GATE_BEACON_OFFSET);
    for (const material of beacon.materials) material.emissiveIntensity = GATE_BEACON_GLOW;
    this.group.add(beacon.root);
  }

  updateGate(phase:GatePhase):void {
    for(const panel of this.gatePanels) panel.position.y=phase==='open'?5:0;
  }

  /** Hides scenery meshes the player has no line of sight to; the sampler mask only covers floor and wall surfaces. */
  updateVisibility(isVisible:(point:Vec2)=>boolean):void {
    for(const model of this.models) model.root.visible=this.gateRoots.has(model.root)||isVisible(model.root.position);
    for(const plate of this.regionPlates) plate.visible=isVisible(plate.position);
    if(this.shopRing) this.shopRing.visible=isVisible(this.shopRing.position);
  }

  /** Swaps the prebaked stage texture; the bake owns lamp placement, so no per-frame light polling remains. */
  setLightStage(batteriesCollected: number): void { this.lampLightmap.setStage(batteriesCollected); }

  dispose():void {
    for(const model of this.models) model.dispose();
    this.group.traverse(object=>{
      if(!(object instanceof Mesh)) return;
      object.geometry.dispose();
      for(const material of Array.isArray(object.material)?object.material:[object.material]) material.dispose();
      if(object instanceof InstancedMesh) object.dispose();
    });
    this.floorTextures.forEach(texture=>texture.dispose());this.lampLightmap.dispose();this.group.removeFromParent();
  }
}
