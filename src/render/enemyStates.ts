import type { EnemyKind } from '../contracts';

const CLIP_PRIORITY: Record<EnemyKind, readonly string[]> = {
  bug: ['Run', 'Walk', 'Idle'], aphid: ['Run', 'Walk', 'Idle'], parasite: ['Run', 'Walk', 'Idle'],
  centipede: ['Crawl', 'Idle'], queen: ['Run', 'Walk', 'Idle'], cocoon: ['Idle'],
  spider: ['Run', 'Walk', 'Idle'], corpseSpider: ['Walk', 'Idle'], wasp: ['Fly fast', 'Fly', 'Idle'],
  bat: ['Fly', 'Run', 'Walk', 'Idle'], mantis: ['Run', 'Walk', 'Idle'], crab: ['Run', 'Walk', 'Idle'],
  beetle: ['Run', 'Walk', 'Idle'], raptor: ['Run', 'Walk', 'Idle'], moth: ['Fly fast', 'Fly', 'Idle'],
  ghoul: ['Run', 'Walk', 'Idle'], jellyfish: ['Swim fast', 'Swim', 'Idle'], mimic: ['Run', 'Walk', 'Idle'],
  eel: ['Swim fast', 'Swim', 'Idle'], worm: ['Crawl', 'Idle'], slug: ['Crawl', 'Idle'],
};
const RUN_SPEED = 3.6;
const IDLE_SPEED = 0.3;

/** Picks the preferred clip that exists on the loaded model: fastest clip above the run threshold, idle below the idle threshold, else the next slower clip in priority order. */
export function pickClipName(options: { kind: EnemyKind; available: readonly string[]; speed: number }): string | undefined {
  const priority = CLIP_PRIORITY[options.kind];
  const chain = options.speed > RUN_SPEED ? priority : options.speed < IDLE_SPEED ? [...priority].reverse() : priority.slice(1).concat(priority[0]);
  return chain.find((name) => options.available.includes(name));
}

