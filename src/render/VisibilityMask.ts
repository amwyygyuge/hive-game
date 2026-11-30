import {
  BufferAttribute, BufferGeometry, ClampToEdgeWrapping, Color, DoubleSide, DynamicDrawUsage, LinearFilter, Mesh, MeshBasicMaterial,
  OrthographicCamera, Scene, WebGLRenderTarget, type Texture, type WebGLRenderer,
} from 'three';
import type { BlockerView, Vec2 } from '../contracts';
import { Sight, type SightOccluder } from '../domain/Sight';

const MASK_RESOLUTION = 512;
// Sub-texel movement (0.156m/texel over the 80m map) would only re-rasterise identical shadows.
const RECOMPUTE_DISTANCE = 0.05;
const CAMERA_HEIGHT = 10;
const CAMERA_NEAR = 0.1;
const CAMERA_FAR = 40;
const MASK_CLEAR = 0x000000;

export interface VisibilityMaskUniforms { map: { value: Texture } }

/**
 * Draws the player's 2D visibility polygon into a world-XZ texture, white where visible and black elsewhere.
 * Floor and wall materials sample it with the same UV as the lamp lightmap, and per-object culls query `isVisible`.
 * Only re-rasterises when the player moves past a sub-texel threshold or a door changes state.
 */
export class VisibilityMask {
  readonly uniforms: VisibilityMaskUniforms;
  private readonly width: number;
  private readonly depth: number;
  private readonly target: WebGLRenderTarget;
  private readonly scene = new Scene();
  private readonly camera: OrthographicCamera;
  private readonly mesh: Mesh<BufferGeometry, MeshBasicMaterial>;
  private readonly player: Vec2 = { x: 0, z: 0 };
  private sight: Sight | null = null;
  private walls: readonly SightOccluder[] | null = null;
  private blockerKey = '';
  private hasPlayer = false;
  private positions: Float32Array = new Float32Array(0);
  private indices: Uint16Array = new Uint16Array(0);
  private positionAttribute: BufferAttribute | null = null;
  private indexAttribute: BufferAttribute | null = null;

  constructor(options: { width: number; depth: number }) {
    this.width = options.width;
    this.depth = options.depth;
    this.target = new WebGLRenderTarget(MASK_RESOLUTION, MASK_RESOLUTION, {
      depthBuffer: false,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
    });
    this.target.texture.name = 'hive.visibility';
    this.target.texture.wrapS = ClampToEdgeWrapping;
    this.target.texture.wrapT = ClampToEdgeWrapping;
    this.uniforms = { map: { value: this.target.texture } };
    this.scene.background = new Color(MASK_CLEAR);
    // Camera up is +Z and the horizontal frustum is mirrored so the texture UV matches the lamp lightmap:
    // u = (x + width / 2) / width, v = (z + depth / 2) / depth, both zero at the negative world edge.
    this.camera = new OrthographicCamera(this.width / 2, -this.width / 2, this.depth / 2, -this.depth / 2, CAMERA_NEAR, CAMERA_FAR);
    this.camera.position.set(0, CAMERA_HEIGHT, 0);
    this.camera.up.set(0, 0, 1);
    this.camera.lookAt(0, 0, 0);
    this.camera.updateMatrixWorld();
    this.mesh = new Mesh(new BufferGeometry(), new MeshBasicMaterial({ color: 0xffffff, side: DoubleSide, depthTest: false, depthWrite: false }));
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }

  update(options: { renderer: WebGLRenderer; player: Vec2; walls: readonly SightOccluder[]; blockers: readonly BlockerView[] }): void {
    const blockerKey = options.blockers.filter(blocker => blocker.active).map(blocker => `${blocker.x}:${blocker.z}:${blocker.width}:${blocker.depth}`).join('|');
    const isOccludersChanged = options.walls !== this.walls || blockerKey !== this.blockerKey;
    const isMoved = !this.hasPlayer || Math.hypot(options.player.x - this.player.x, options.player.z - this.player.z) > RECOMPUTE_DISTANCE;
    if (!isOccludersChanged && !isMoved) return;
    if (isOccludersChanged) this.rebuildOccluders(options, blockerKey);
    this.player.x = options.player.x;
    this.player.z = options.player.z;
    this.hasPlayer = true;
    this.renderMask(options.renderer);
  }

  isVisible(point: Vec2): boolean {
    return !this.sight || !this.hasPlayer || this.sight.isVisible(this.player, point);
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.scene.remove(this.mesh);
    this.target.dispose();
  }

  private rebuildOccluders(options: { walls: readonly SightOccluder[]; blockers: readonly BlockerView[] }, blockerKey: string): void {
    this.walls = options.walls;
    this.blockerKey = blockerKey;
    const activeBlockers = options.blockers.filter(blocker => blocker.active);
    this.sight = new Sight({ occluders: [...options.walls, ...activeBlockers], radius: Math.hypot(this.width, this.depth) });
    this.allocateGeometry(this.sight.maxVertices);
  }

  private allocateGeometry(maxVertices: number): void {
    const geometry = new BufferGeometry();
    const positions = new Float32Array((maxVertices + 1) * 3);
    const indices = new Uint16Array(maxVertices * 3);
    const position = new BufferAttribute(positions, 3);
    const index = new BufferAttribute(indices, 1);
    position.setUsage(DynamicDrawUsage);
    index.setUsage(DynamicDrawUsage);
    geometry.setAttribute('position', position);
    geometry.setIndex(index);
    geometry.setDrawRange(0, 0);
    this.mesh.geometry.dispose();
    this.mesh.geometry = geometry;
    this.positions = positions;
    this.indices = indices;
    this.positionAttribute = position;
    this.indexAttribute = index;
  }

  private renderMask(renderer: WebGLRenderer): void {
    const sight = this.sight;
    if (!sight || !this.positionAttribute || !this.indexAttribute) return;
    const polygon = sight.visibilityPolygon(this.player);
    const positions = this.positions;
    positions[0] = this.player.x; positions[1] = 0; positions[2] = this.player.z;
    for (const [index, point] of polygon.points.entries()) {
      if (index >= polygon.count) break;
      const base = (index + 1) * 3;
      positions[base] = point.x; positions[base + 1] = 0; positions[base + 2] = point.z;
    }
    const indices = this.indices;
    for (const [index] of polygon.points.entries()) {
      if (index >= polygon.count) break;
      const base = index * 3;
      indices[base] = 0;
      indices[base + 1] = index + 1;
      // The final triangle closes the fan back onto the first boundary vertex.
      indices[base + 2] = index + 1 === polygon.count ? 1 : index + 2;
    }
    this.positionAttribute.needsUpdate = true;
    this.indexAttribute.needsUpdate = true;
    this.mesh.geometry.setDrawRange(0, polygon.count * 3);
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(previous);
  }
}
