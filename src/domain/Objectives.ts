import type { BatteryView, InteractionTarget, Vec2 } from '../contracts';
import type { Run } from './Run';
import { BLOCKER_IDS, RULES } from './config';
import { distance } from './math';
import { isPowerThreshold, powerStage } from './PowerGrid';
import { ARENA_Z, GATE_WIDTH } from './SitePlan';

const FREE_BATTERIES: {point:Vec2;zone:number}[] = [
  { point: { x: -60, z: 30 }, zone: 9 },
  { point: { x: 60, z: 30 }, zone: 10 },
];
const GUARDIANS: {point:Vec2;battery:Vec2;zone:number}[] = [
  { point: { x: -28, z: -17 }, battery: { x: -26, z: -17 }, zone: 2 },
  { point: { x: 28, z: -17 }, battery: { x: 30, z: -17 }, zone: 3 },
  { point: { x: -2, z: -13 }, battery: { x: 0, z: -11 }, zone: 4 },
];
const GATE = { width: GATE_WIDTH, depth: 0.8, arenaZ: ARENA_Z } as const;

export class Objectives {
  private waveTime = 0;
  private waveCount = 0;
  private hasSpawnedElite = false;
  constructor(private readonly run: Run) {}

  populate(): void {
    for (const entry of FREE_BATTERIES) this.addBattery({ ...entry.point, guardianId: null, isAvailable: true, zone: entry.zone });
    for (const entry of GUARDIANS) {
      const guardian = this.run.creatures.spawn({ ...entry.point, kind: 'queen', elite: true, tier: this.run.world.region(entry.point).tier });
      if (!guardian) throw new Error('无法生成电池守卫');
      this.addBattery({ ...entry.battery, guardianId: guardian.id, isAvailable: false, zone: entry.zone });
      for (const side of [-1, 1]) this.run.creatures.spawn({ x: entry.point.x + side * 2, z: entry.point.z + 2, kind: 'cocoon', owner: guardian.id, tier: guardian.tier });
    }
    const worm = this.run.enemies.find(enemy => enemy.kind === 'worm');
    if (!worm) throw new Error('缺少沙虫目标');
    this.addBattery({ x: worm.x, z: worm.z, guardianId: worm.id, isAvailable: false, zone: 11 });
    this.run.world.blockers.push({ id: BLOCKER_IDS.gate, ...this.run.world.layout.gate, width: GATE.width, depth: GATE.depth, active: true });
    this.run.world.blockers.push({ id: BLOCKER_IDS.arena, x: 0, z: GATE.arenaZ, width: GATE.width, depth: GATE.depth, active: true });
  }

  private addBattery(args: Vec2 & { guardianId:number|null; isAvailable:boolean; zone:number }): void {
    const battery: BatteryView = { ...args, id: this.run.nextId(), isCollected: false, label: `供能电池 ${this.run.batteries.length + 1}`, zoneId: args.zone };
    this.run.batteries.push(battery);
  }

  step(dt: number): void {
    this.unlockGuardians();
    if (this.run.snapshot.phase !== 'playing') return;
    switch (this.run.snapshot.gatePhase) {
      case 'opening': this.advanceGate(dt); break;
      case 'open': this.checkExit(); break;
      default: break;
    }
  }

  private unlockGuardians(): void {
    const slug = this.run.enemies.find(enemy => enemy.kind === 'slug');
    const barrier = this.run.world.blockers.find(block => block.id === BLOCKER_IDS.arena);
    if (barrier) barrier.active = !slug?.isDead;
    for (const battery of this.run.batteries) {
      const guardian = this.run.enemies.find(enemy => enemy.id === battery.guardianId);
      if (!guardian?.isDead || battery.isAvailable) continue;
      const isBoss = guardian.kind === 'worm';
      battery.isAvailable = !isBoss || Boolean(slug?.isDead);
      if (!isBoss) continue;
      const point = this.run.world.nearestFree(guardian);
      battery.x = point.x; battery.z = point.z;
    }
  }

  queryInteraction(): InteractionTarget | null {
    const p = this.run.player;
    const battery = this.run.batteries.find(item => !item.isCollected && item.isAvailable && distance(item, p) <= RULES.interactionRange);
    if (battery) return { kind: 'battery', x: battery.x, z: battery.z, id: battery.id };
    const shop = this.run.world.layout.shop;
    if (distance(p, shop) <= RULES.shopRange) return { kind: 'shop', x: shop.x, z: shop.z };
    const gate = this.run.world.layout.gate;
    if (distance(p, gate) <= RULES.shopRange) return { kind: 'gate', x: gate.x, z: gate.z };
    const door = this.run.props.find(item => item.kind === 'door' && item.hp > 0 && distance(item, p) <= RULES.doorRange);
    if (door) return { kind: 'door', x: door.x, z: door.z, id: door.id };
    return null;
  }

  interact(): void {
    if (this.run.creatures.revealMimic()) return;
    const target = this.queryInteraction();
    if (!target) return;
    switch (target.kind) {
      case 'battery': {
        const battery = this.run.batteries.find(item => item.id === target.id);
        if (battery) this.collect(battery);
        return;
      }
      case 'shop':
        this.run.snapshot.isShopOpen = !this.run.snapshot.isShopOpen;
        this.run.shopDismissed = !this.run.snapshot.isShopOpen;
        return;
      case 'gate':
        this.install();
        return;
      case 'door': {
        const door = this.run.props.find(item => item.id === target.id);
        if (door) this.run.environment.interactDoor(door);
        return;
      }
      default:
        return;
    }
  }

  private collect(battery: BatteryView): void {
    battery.isCollected = true; this.run.snapshot.batteriesCollected++;
    const count = this.run.snapshot.batteriesCollected;
    this.run.emit({ type: 'battery', x: battery.x, z: battery.z, value: count });
    if (isPowerThreshold(count)) this.run.emit({ type: 'power', x: battery.x, z: battery.z, value: count });
    this.run.message(`已回收 ${count} / ${RULES.batteries} 电池。${powerStage(count).detail}`);
  }

  private install(): void {
    const snapshot = this.run.snapshot;
    if (snapshot.batteriesCollected < RULES.batteries) { this.run.message('需要六块供能电池才能打开大门。'); return; }
    if (snapshot.gatePhase !== 'locked') return;
    snapshot.gatePhase = 'opening'; snapshot.gateRemaining = RULES.gateDuration;
    snapshot.isShopOpen = false; this.waveTime = 0; this.waveCount = 0;
    this.run.message('电池已安装！守住最后三十秒，再穿过南侧出口。');
    this.run.emit({ type: 'gate', ...this.run.world.layout.gate, value: RULES.gateDuration });
  }

  private advanceGate(dt: number): void {
    const snapshot = this.run.snapshot;
    snapshot.gateRemaining = Math.max(0, snapshot.gateRemaining - dt); this.waveTime -= dt;
    if (this.waveTime <= 0) {
      const isElite = !this.hasSpawnedElite && snapshot.gateRemaining <= RULES.waveEliteAt;
      const sequence = this.waveCount++;
      this.run.director.gateWave({ isElite, sequence });
      this.run.emit({ type:'gateWave', ...this.run.world.layout.gate, value:sequence, isElite });
      this.hasSpawnedElite = this.hasSpawnedElite || isElite; this.waveTime = RULES.waveInterval;
    }
    if (snapshot.gateRemaining > 0) return;
    snapshot.gatePhase = 'open';
    const blocker = this.run.world.blockers.find(item => item.id === BLOCKER_IDS.gate);
    if (blocker) blocker.active = false;
    this.run.message('大门已开启！向南穿过气闸出口。');
    this.run.emit({ type: 'gate', ...this.run.world.layout.gate, value: 0 });
  }

  private checkExit(): void {
    if (!this.run.world.withinExit(this.run.player)) return;
    this.run.snapshot.phase = 'won'; this.run.snapshot.isShopOpen = false;
    this.run.emit({ type: 'win', x: this.run.player.x, z: this.run.player.z, value: this.run.snapshot.elapsed });
  }
}
