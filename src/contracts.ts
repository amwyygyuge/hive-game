export type Vec2 = { x: number; z: number };
export type WeaponId = 'pistol' | 'smg' | 'shotgun' | 'pulse' | 'rocket';
export type EnemyKind = 'bug' | 'aphid' | 'parasite' | 'centipede' | 'queen' | 'cocoon' | 'spider' | 'corpseSpider' | 'wasp' | 'bat' | 'mantis' | 'crab' | 'beetle' | 'raptor' | 'moth' | 'ghoul' | 'jellyfish' | 'mimic' | 'eel' | 'worm' | 'slug';
export type EnemyState = 'idle' | 'chase' | 'underground' | 'hidden' | 'feigning' | 'dormant' | 'revealed' | 'disguised' | 'severed' | 'dead' | 'swelling' | 'latched' | 'hatching' | 'hatched' | 'leapWarning' | 'leaping' | 'chargeWarning' | 'charging' | 'stunned' | 'diving' | 'circling' | 'eelWarning' | 'striking' | 'retracting' | 'warning' | 'exposed';
export type DeepReadonly<T> = T extends readonly (infer U)[] ? readonly DeepReadonly<U>[] : T extends object ? {readonly [K in keyof T]:DeepReadonly<T[K]>} : T;
export interface Pose extends Vec2 {angle:number}
export interface TimeView {tick:number;worldElapsed:number;worldScale:number;playerDelta:number;worldDelta:number}
export interface FrameTiming {realDelta:number;playerDelta:number;worldDelta:number;alpha:number;isPaused:boolean}
export type RunPhase = 'ready' | 'playing' | 'upgrade' | 'paused' | 'won' | 'lost';
export type GatePhase = 'locked' | 'opening' | 'open';
export type DamageType = 'contact' | 'projectile' | 'acid' | 'fire' | 'explosion';
export type InteractionKind = 'execute' | 'battery' | 'shop' | 'gate' | 'door';
export interface InteractionTarget extends Vec2 { kind: InteractionKind; id?: number }
export type UpgradeId = 'health' | 'damage' | 'fireRate' | 'speed' | 'reload' | 'critical' | 'dash' | 'pickup' | 'regeneration' | 'flashlight' | 'nightVision' | 'quiet' | 'heartbeat' | 'greed' | 'learning' | 'trialWeapon';
export interface UpgradeOption { id: UpgradeId; name: string; description: string; line: 'combat' | 'dark' | 'economy'; stacks: number; maxStacks: number; preview?: string; weapon?: WeaponId }
export interface WeaponSpec { id: WeaponId; name: string; price: number; damage: number; rate: number; magazine: number; reload: number; noise: number; pellets: number; reserve: number; model: string }
export interface PlayerView extends Vec2 {
  angle: number; hp: number; maxHp: number; level: number; xp: number; nextXp: number;
  coins: number; kills: number; weapon: WeaponId; ammo: number; reserve: number;
  reloadRemaining: number; reloadTotal: number; dashRemaining: number; invulnerable: number;
  combo: number; comboRemaining: number; multiplier: number; adrenaline: number; slowRemaining: number;
  flashlightRange: number; nightVision: boolean; heartbeat: boolean; silenced: boolean;
  isMoving: boolean; isParasitized: boolean; ownedWeapons: readonly WeaponId[]; trialWeapon: WeaponId | null; trialRemaining: number; previous:Pose; stacks: Readonly<Record<UpgradeId,number>>;
}
export interface EnemyView extends Vec2 {
  id: number; kind: EnemyKind; angle: number; hp: number; maxHp: number; radius: number;
  state: EnemyState; stateTime: number; isElite: boolean; isDead: boolean; isVulnerable: boolean;
  isExecutable: boolean; isSevered: boolean; partHp: number; target: Vec2; previous:Pose;
}
export interface ProjectileView extends Vec2 { id: number; previous: Vec2; angle: number; radius: number; isEnemy: boolean; isRocket: boolean; life: number }
export interface PickupView extends Vec2 { id: number; kind: 'coin' | 'ammo' | 'health'; value: number }
export interface BatteryView extends Vec2 { id: number; isCollected: boolean; isAvailable: boolean; guardianId: number | null; label: string; zoneId: number }
export interface HazardView extends Vec2 { id: number; kind: 'acid' | 'fire' | 'slime' | 'water' | 'warning'; radius: number; remaining: number }
export interface PropView extends Vec2 { id: number; kind: 'barrel' | 'electric' | 'door' | 'crate'; hp: number; maxHp: number; isActive: boolean; angle: number }
export interface SolidView extends Vec2 { width: number; depth: number; height: number; kind: 'building' | 'barrier' }
export interface BuildingView extends Vec2 {
  model: string; width: number; depth: number; height: number; quarterTurns: 0 | 1 | 2 | 3; role: string; scaleY?: number;
}
export type StreetKind = 'avenue' | 'cross' | 'alley' | 'spur' | 'fork' | 'plaza';
export interface StreetView { points: readonly Vec2[]; width: number; kind: StreetKind }
export interface ZoneView extends Vec2 {
  id: number; name: string; subtitle: string; tier: number; radius: number; isAlwaysLit: boolean;
}
export interface LampView extends Vec2 { zone: number; isAlarm: boolean; gain: number }
export interface Decoration extends Vec2 { model: string; angle: number; scale: number }
export interface BlockerView extends Vec2 { id: number; width: number; depth: number; active: boolean }
export interface WorldLayout {
  width: number; depth: number; spawn: Vec2; shop: Vec2; gate: Vec2; exit: Vec2;
  streets: StreetView[]; buildings: BuildingView[]; zones: ZoneView[]; lamps: LampView[];
  solids: SolidView[]; blockers: BlockerView[]; decorations: Decoration[];
}
export interface RunStatsView {
  shotsFired: number; shotsHit: number; damageDealt: number; damageTaken: number;
  maxCombo: number; lastCause: string;
}
export interface GameState {
  phase: RunPhase; elapsed: number; seed: number; player: PlayerView; runId:number; time:TimeView;
  enemies: EnemyView[]; projectiles: ProjectileView[]; pickups: PickupView[];
  batteries: BatteryView[]; hazards: HazardView[]; props: PropView[];
  batteriesCollected: number; gatePhase: GatePhase; gateRemaining: number;
  upgradeOptions: UpgradeOption[]; isShopOpen: boolean; message: string;
  regionName: string; world: WorldLayout; interaction?: InteractionTarget | null; stats?: RunStatsView;
}
export type GameSnapshot = DeepReadonly<GameState>;
export interface InputFrame { moveX: number; moveZ: number; aim: Vec2; isFiring: boolean; dash: boolean; reload: boolean; interact: boolean; execute: boolean; adrenaline: boolean }
export type GameAction =
  | { type: 'start' | 'restart' | 'pause' | 'resume' | 'closeShop' }
  | { type: 'upgrade'; id: UpgradeId }
  | { type: 'buy'; id: WeaponId | 'silencer' | 'ammo' | 'health' }
  | { type: 'equip'; id: WeaponId };
export type GameEventType = 'shot' | 'hit' | 'kill' | 'hurt' | 'reload' | 'empty' | 'pickup' | 'battery' | 'gate' | 'gateWave' | 'win' | 'death' | 'upgrade' | 'purchase' | 'dash' | 'execute' | 'adrenaline' | 'explosion' | 'sever' | 'enemyCue' | 'enemyWarning' | 'enemyAttack' | 'step' | 'combo' | 'comboBreak' | 'power' | 'levelUp' | 'xp' | 'propHit' | 'parasite' | 'bossPhase';
export type HitPart = 'body' | 'segment' | 'leg' | 'abdomen' | 'horn' | 'wing' | 'arm';
export interface AttackIdentity {sourceId:number;shotId:number;weapon?:WeaponId;isCritical:boolean}
export interface HitResult extends AttackIdentity {targetId:number;part:HitPart;isArmored:boolean;isLethal:boolean;damage:number}
export interface GameEvent extends Vec2 { type: GameEventType; kind?: EnemyKind; weapon?: WeaponId; value?: number; angle?: number; silenced?: boolean; sourceId?:number;targetId?:number;shotId?:number;hit?:Readonly<HitResult>;state?:EnemyState;damageType?:DamageType;propKind?:PropView['kind'];part?:HitPart;isElite?:boolean }
export interface AudioLevels { music: number; effects: number; ambience: number; isMuted: boolean }
