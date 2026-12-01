const UNCOLLECTED_FLOOR = 0.3;
const STAGE_DIM = 0.08;

/** Community grid: removing a battery kills its own block; uncollected blocks only brown out with progress. */
export function zonePower(options: { isAlwaysLit:boolean; isCollected:boolean; stage:number }): number {
  if (options.isAlwaysLit) return 1;
  if (options.isCollected) return 0;
  return Math.max(UNCOLLECTED_FLOOR, 1 - options.stage * STAGE_DIM);
}
