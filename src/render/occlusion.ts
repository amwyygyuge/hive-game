import type { MeshStandardMaterial } from 'three';
import type { Vec2 } from '../contracts';
import { damp } from './config';

const FADE_OPACITY = 0.25;
const FADE_SPEED = 12;
const CAMERA_TAN = 0.7;
const SIDE_MARGIN = 0.6;
const CAMERA_CLEARANCE = 4;

export interface OcclusionItem {
  x: number; z: number; width: number; depth: number; height: number;
  opacity: number;
  materials: MeshStandardMaterial[];
  baseOpacity: number[];
  baseTransparent: boolean[];
  baseDepthWrite: boolean[];
}

export function createOcclusionItem(options: {
  x: number; z: number; width: number; depth: number; height: number; materials: MeshStandardMaterial[];
}): OcclusionItem {
  return {
    ...options, opacity: 1,
    baseOpacity: options.materials.map(material => material.opacity),
    baseTransparent: options.materials.map(material => material.transparent),
    baseDepthWrite: options.materials.map(material => material.depthWrite),
  };
}

/** Fades a whole structure when its footprint sits between the oblique camera and the player. */
export function fadeOccluder(item: OcclusionItem, player: Vec2, dt: number, camera?: Vec2): void {
  const isBehind = Math.abs(player.x - item.x) <= item.width / 2 + SIDE_MARGIN
    && player.z <= item.z + item.depth / 2
    && player.z >= item.z - item.depth / 2 - item.height * CAMERA_TAN;
  const isCameraNear = camera ? Math.hypot(
    Math.max(item.x - item.width / 2, Math.min(item.x + item.width / 2, camera.x)) - camera.x,
    Math.max(item.z - item.depth / 2, Math.min(item.z + item.depth / 2, camera.z)) - camera.z,
  ) < CAMERA_CLEARANCE : false;
  item.opacity = damp(item.opacity, { target: isBehind || isCameraNear ? FADE_OPACITY : 1, speed: FADE_SPEED, dt });
  const isFading = item.opacity < 0.995;
  for (const [index, material] of item.materials.entries()) {
    material.opacity = item.baseOpacity[index]! * item.opacity;
    material.transparent = isFading || item.baseTransparent[index]!;
    material.depthWrite = isFading ? false : item.baseDepthWrite[index]!;
  }
}
