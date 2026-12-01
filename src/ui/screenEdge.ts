import type { Vec2 } from '../contracts';

/** Screen-edge rotation for a world point relative to the player in the fixed oblique camera. */
export function screenEdgeAngle(player:Vec2, source:Vec2):number {
  return Math.atan2(source.x - player.x, -(source.z - player.z));
}
