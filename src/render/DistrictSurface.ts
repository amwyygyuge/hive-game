import {
  CanvasTexture, CircleGeometry, ClampToEdgeWrapping, Group, Mesh, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SRGBColorSpace, Vector2,
} from 'three';
import type { BuildingView, StreetView, Vec2, ZoneView } from '../contracts';
import { indices, Random } from '../domain/math';
import { ZONE_THEMES, zoneGroundMaterial } from '../domain/ZoneThemes';
import { applyFloorLampLightmap, type LampLightmapUniforms, type VisibilityUniforms } from './MaterialEffects';
import type { ProceduralTextures } from './ProceduralTextures';

const TEXTURE_SIZE = 4096;
const FLOOR_TILES = 4;
const APRON_MARGIN = 1.7;
const CROSSWALK_STRIPES = 7;
const STAINS = 180;
const MOTTLES = 800;
const ZONE_SEGMENTS = 64;
const ZONE_FLOOR_LIFT = 0.015;
const ZONE_DETAIL_TILE = 6;
const DEFAULT_FLOOR_TINT = 0xffffff;
const METAL_ENV_MAP_INTENSITY = 1.15;
const DEFAULT_ENV_MAP_INTENSITY = 0.85;
const PALETTE = {
  ground: '#3a4240', pavement: '#535b57', sidewalk: '#646c66', curb: '#2a2f30',
  asphalt: '#3e4446', dirt: '#54493c', marking: 'rgba(220,225,210,0.48)',
  oil: 'rgba(9,11,10,0.28)', rust: 'rgba(112,70,42,0.24)', puddle: 'rgba(72,100,100,0.34)',
} as const;

/** Paints the district asphalt once; themed zones are separate Meshes with their own PBR material. */
export class DistrictSurface {
  readonly group = new Group();
  readonly texture: CanvasTexture;
  private readonly normalMap: CanvasTexture;
  private readonly roughnessMap: CanvasTexture;
  private readonly material: MeshStandardMaterial;
  private readonly backdropMaterial: MeshStandardMaterial;
  private readonly zoneMaterials: MeshStandardMaterial[] = [];
  private readonly worldSize: number;

  constructor(options: {
    streets: readonly StreetView[]; buildings: readonly BuildingView[]; zones: readonly ZoneView[]; width: number; depth: number;
    textures: ProceduralTextures; lamp: LampLightmapUniforms; visibility: VisibilityUniforms;
  }) {
    const canvas = document.createElement('canvas');
    canvas.width = TEXTURE_SIZE; canvas.height = TEXTURE_SIZE;
    this.worldSize = options.width;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('无法创建街区地面画布');
    this.paint(context, options.streets, options.buildings);
    this.texture = new CanvasTexture(canvas);
    this.texture.colorSpace = SRGBColorSpace;
    this.texture.wrapS = ClampToEdgeWrapping; this.texture.wrapT = ClampToEdgeWrapping;
    this.texture.anisotropy = 8;
    this.texture.needsUpdate = true;
    const normalMap = options.textures.floor.normalMap.clone();
    const roughnessMap = options.textures.floor.roughnessMap.clone();
    for (const map of [normalMap, roughnessMap]) {
      map.wrapS = RepeatWrapping; map.wrapT = RepeatWrapping;
      map.repeat.set(options.width / FLOOR_TILES, options.depth / FLOOR_TILES);
      map.needsUpdate = true;
    }
    this.normalMap = normalMap; this.roughnessMap = roughnessMap;
    this.material = new MeshStandardMaterial({
      map: this.texture, normalMap, roughnessMap, normalScale: new Vector2(0.6, 0.6),
      roughness: 1, metalness: 0.08, color: 0xffffff,
    });
    applyFloorLampLightmap(this.material, {
      lamp: options.lamp,
      visibility: options.visibility,
      macro: options.textures.floorMacro,
      detail: {
        normalMap: options.textures.asphaltDetail.normalMap,
        roughnessMap: options.textures.asphaltDetail.roughnessMap,
        albedoMap: options.textures.asphaltDetail.albedoMap,
        repeat: Math.max(options.width, options.depth) / ZONE_DETAIL_TILE,
        normalStrength: options.textures.asphaltDetail.normalStrength,
        roughnessStrength: options.textures.asphaltDetail.roughnessStrength,
        albedoStrength: options.textures.asphaltDetail.albedoStrength,
        aoStrength: options.textures.asphaltDetail.aoStrength,
      },
    });
    const floor = new Mesh(new PlaneGeometry(options.width, options.depth), this.material);
    floor.rotation.x = -Math.PI / 2;
    floor.receiveShadow = true;
    this.backdropMaterial = new MeshStandardMaterial({ color: 0x0b0f0e, roughness: 1, metalness: 0 });
    const backdrop = new Mesh(new PlaneGeometry(options.width * 2.6, options.depth * 2.6), this.backdropMaterial);
    backdrop.rotation.x = -Math.PI / 2;
    backdrop.position.y = -0.08;
    this.group.add(backdrop, floor);
    this.addZoneFloors(options.zones, options);
  }

  private addZoneFloors(zones: readonly ZoneView[], options: {
    textures: ProceduralTextures; lamp: LampLightmapUniforms; visibility: VisibilityUniforms;
  }): void {
    for (const zone of zones) {
      const groundMaterial = zoneGroundMaterial(zone.id);
      if (!groundMaterial) continue;
      const surface = options.textures.zoneFloor[groundMaterial];
      const profile = ZONE_THEMES[zone.id]?.floorProfile;
      const detailScale = profile?.detailScale ?? 1;
      const detailTileMeters = profile?.detailTileMeters ?? ZONE_DETAIL_TILE;
      const material = new MeshStandardMaterial({
        map: surface.map, normalMap: surface.normalMap, roughnessMap: surface.roughnessMap,
        alphaMap: surface.alphaMap, transparent: true, depthWrite: false,
        metalness: surface.metalness * (profile?.metalnessScale ?? 1),
        roughness: profile?.roughnessScale ?? 1, color: profile?.tint ?? DEFAULT_FLOOR_TINT,
        normalScale: new Vector2(surface.normalScale, surface.normalScale),
      });
      material.envMapIntensity = profile?.envMapIntensity
        ?? (groundMaterial === 'metal' ? METAL_ENV_MAP_INTENSITY : DEFAULT_ENV_MAP_INTENSITY);
      applyFloorLampLightmap(material, {
        lamp: options.lamp,
        visibility: options.visibility,
        macro: options.textures.floorMacro,
        wetness: profile?.wetnessScale ?? 1,
        detail: {
          normalMap: surface.detailNormalMap,
          roughnessMap: surface.detailRoughnessMap,
          albedoMap: surface.detailAlbedoMap,
          repeat: (zone.radius * 2) / detailTileMeters,
          normalStrength: surface.detailNormalStrength * detailScale,
          roughnessStrength: surface.detailRoughnessStrength * detailScale,
          albedoStrength: surface.detailAlbedoStrength * detailScale,
          aoStrength: surface.detailAOStrength,
        },
      });
      const mesh = new Mesh(new CircleGeometry(zone.radius, ZONE_SEGMENTS), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(zone.x, ZONE_FLOOR_LIFT, zone.z);
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      this.zoneMaterials.push(material);
      this.group.add(mesh);
    }
  }

  dispose(): void {
    this.texture.dispose(); this.normalMap.dispose(); this.roughnessMap.dispose();
    this.material.dispose(); this.backdropMaterial.dispose();
    for (const material of this.zoneMaterials) material.dispose();
    this.group.traverse(object => { if (object instanceof Mesh) object.geometry.dispose(); });
    this.group.removeFromParent();
  }

  private paint(context: CanvasRenderingContext2D, streets: readonly StreetView[], buildings: readonly BuildingView[]): void {
    const random = new Random(9137);
    context.fillStyle = PALETTE.ground;
    context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
    this.paintMottles(context, random);
    this.paintDirt(context, random);
    for (const street of streets) if (street.kind === 'plaza') this.paintPlaza(context, street);
    for (const street of streets) if (street.kind !== 'plaza') this.paintStreet(context, street);
    for (const building of buildings) this.paintApron(context, building);
    for (const street of streets) if (street.kind !== 'plaza' && street.kind !== 'alley') this.paintCenterLine(context, street);
    this.paintCrosswalks(context);
    this.paintStains(context, random);
    this.paintEdgeGrime(context);
  }

  private paintMottles(context: CanvasRenderingContext2D, random: Random): void {
    for (const index of indices(MOTTLES)) {
      const x = random.between(0, TEXTURE_SIZE), z = random.between(0, TEXTURE_SIZE);
      const radius = random.between(6, 70);
      context.globalAlpha = random.between(0.015, 0.05);
      context.fillStyle = index % 3 === 0 ? '#6a736d' : index % 3 === 1 ? '#171c1a' : '#4a4f47';
      context.beginPath(); context.ellipse(x, z, radius, radius * random.between(0.4, 1.2), random.between(0, Math.PI), 0, Math.PI * 2); context.fill();
    }
    context.globalAlpha = 1;
  }

  private paintDirt(context: CanvasRenderingContext2D, random: Random): void {
    context.fillStyle = PALETTE.dirt;
    context.globalAlpha = 0.9;
    context.beginPath(); context.ellipse(this.x(2), this.z(-33), this.px(17), this.px(7), 0, 0, Math.PI * 2); context.fill();
    context.globalAlpha = 1;
    for (const index of indices(120)) {
      const angle = random.between(0, Math.PI * 2), radius = Math.sqrt(random.next()) * 16;
      const x = this.x(2 + Math.sin(angle) * radius), z = this.z(-33 + Math.cos(angle) * radius * 0.4);
      context.fillStyle = index % 4 === 0 ? '#5b5143' : '#2a241d';
      context.globalAlpha = random.between(0.08, 0.28);
      context.beginPath(); context.arc(x, z, random.between(1, 5), 0, Math.PI * 2); context.fill();
    }
    context.globalAlpha = 1;
  }

  private paintStreet(context: CanvasRenderingContext2D, street: StreetView): void {
    this.stroke(context, street.points, street.width + 3.2, PALETTE.sidewalk);
    this.stroke(context, street.points, street.width + 0.6, PALETTE.curb);
    this.stroke(context, street.points, street.width, PALETTE.asphalt);
    this.stroke(context, street.points, street.width * 0.72, 'rgba(70,76,74,0.10)');
  }

  private paintPlaza(context: CanvasRenderingContext2D, street: StreetView): void {
    context.beginPath();
    for (const [index, point] of street.points.entries()) {
      if (index === 0) context.moveTo(this.x(point.x), this.z(point.z));
      else context.lineTo(this.x(point.x), this.z(point.z));
    }
    context.closePath();
    context.lineWidth = this.px(3.2); context.strokeStyle = PALETTE.sidewalk; context.stroke();
    context.fillStyle = PALETTE.pavement; context.fill();
    context.lineWidth = this.px(0.6); context.strokeStyle = PALETTE.curb; context.stroke();
  }

  private paintApron(context: CanvasRenderingContext2D, building: BuildingView): void {
    const width = this.px(building.width + APRON_MARGIN * 2), depth = this.px(building.depth + APRON_MARGIN * 2);
    const x = this.x(building.x) - width / 2, z = this.z(building.z) - depth / 2, radius = this.px(0.8);
    context.fillStyle = PALETTE.sidewalk;
    context.globalAlpha = 0.85;
    context.beginPath();
    context.moveTo(x + radius, z); context.lineTo(x + width - radius, z); context.quadraticCurveTo(x + width, z, x + width, z + radius);
    context.lineTo(x + width, z + depth - radius); context.quadraticCurveTo(x + width, z + depth, x + width - radius, z + depth);
    context.lineTo(x + radius, z + depth); context.quadraticCurveTo(x, z + depth, x, z + depth - radius);
    context.lineTo(x, z + radius); context.quadraticCurveTo(x, z, x + radius, z);
    context.closePath(); context.fill();
    context.globalAlpha = 1;
    context.lineWidth = this.px(0.35); context.strokeStyle = PALETTE.curb; context.stroke();
  }

  private paintCenterLine(context: CanvasRenderingContext2D, street: StreetView): void {
    context.save();
    context.strokeStyle = PALETTE.marking; context.lineWidth = this.px(0.18);
    context.setLineDash([this.px(1.2), this.px(1.6)]); context.lineCap = 'round';
    context.beginPath();
    for (const [index, point] of street.points.entries()) {
      if (index === 0) context.moveTo(this.x(point.x), this.z(point.z));
      else context.lineTo(this.x(point.x), this.z(point.z));
    }
    context.stroke(); context.restore();
  }

  private paintCrosswalks(context: CanvasRenderingContext2D): void {
    for (const z of [70, 55, 42, 25, 14, -6, -42]) this.crosswalk(context, { x: 0, z }, true);
    for (const x of [-9, 9]) this.crosswalk(context, { x, z: 0 }, false);
  }

  private crosswalk(context: CanvasRenderingContext2D, center: Vec2, isAlongX: boolean): void {
    context.save();
    context.fillStyle = PALETTE.marking;
    for (const stripe of indices(CROSSWALK_STRIPES)) {
      const offset = (stripe - (CROSSWALK_STRIPES - 1) / 2) * 1.05;
      const x = isAlongX ? center.x + offset : center.x;
      const z = isAlongX ? center.z : center.z + offset;
      const width = isAlongX ? 0.52 : 2.6, depth = isAlongX ? 2.6 : 0.52;
      context.fillRect(this.x(x) - this.px(width) / 2, this.z(z) - this.px(depth) / 2, this.px(width), this.px(depth));
    }
    context.restore();
  }

  private paintStains(context: CanvasRenderingContext2D, random: Random): void {
    for (const index of indices(STAINS)) {
      const x = random.between(-this.worldSize / 2 + 2, this.worldSize / 2 - 2), z = random.between(-this.worldSize / 2 + 2, this.worldSize / 2 - 2);
      context.fillStyle = index % 5 === 0 ? PALETTE.rust : PALETTE.oil;
      context.globalAlpha = random.between(0.06, 0.22);
      context.beginPath(); context.ellipse(this.x(x), this.z(z), this.px(random.between(0.4, 2.4)), this.px(random.between(0.3, 1.4)), random.between(0, Math.PI), 0, Math.PI * 2); context.fill();
    }
    for (const [x, z] of [[0, 4], [24, 8], [-30, -10], [0, 60], [-60, 30], [60, 30], [0, -60]] as const) {
      context.fillStyle = PALETTE.puddle; context.globalAlpha = 0.5;
      context.beginPath(); context.ellipse(this.x(x), this.z(z), this.px(3.4), this.px(2.1), 0.4, 0, Math.PI * 2); context.fill();
    }
    context.globalAlpha = 1;
  }

  private paintEdgeGrime(context: CanvasRenderingContext2D): void {
    const gradient = context.createRadialGradient(TEXTURE_SIZE / 2, TEXTURE_SIZE / 2, TEXTURE_SIZE * 0.3, TEXTURE_SIZE / 2, TEXTURE_SIZE / 2, TEXTURE_SIZE * 0.72);
    gradient.addColorStop(0, 'rgba(0,0,0,0)');
    gradient.addColorStop(1, 'rgba(4,6,6,0.5)');
    context.fillStyle = gradient; context.fillRect(0, 0, TEXTURE_SIZE, TEXTURE_SIZE);
  }

  private stroke(context: CanvasRenderingContext2D, points: readonly Vec2[], width: number, color: string): void {
    context.beginPath();
    for (const [index, point] of points.entries()) {
      if (index === 0) context.moveTo(this.x(point.x), this.z(point.z));
      else context.lineTo(this.x(point.x), this.z(point.z));
    }
    context.lineWidth = this.px(width); context.strokeStyle = color;
    context.lineCap = 'round'; context.lineJoin = 'round'; context.stroke();
  }

  private x(value: number): number { return ((value + this.worldSize / 2) / this.worldSize) * TEXTURE_SIZE; }
  private z(value: number): number { return ((value + this.worldSize / 2) / this.worldSize) * TEXTURE_SIZE; }
  private px(value: number): number { return (value / this.worldSize) * TEXTURE_SIZE; }
}