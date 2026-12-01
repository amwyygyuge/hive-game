import type { GameEvent, Vec2 } from '../contracts';
import { screenEdgeAngle } from './screenEdge';

const INDICATOR = {
  transientSlots: 5,
  transientLife: 0.7,
  dotLife: 0.7,
  baseOpacity: 0.55,
  damageOpacity: 0.35,
  damageScale: 80,
  dotOpacity: 0.28,
  minimumDamage: 0.5,
  parasiteFlash: 0.2,
  flashLife: 0.45,
  flashHold: 0.12,
  flashBase: 0.5,
  flashDotBase: 0.26,
  flashScale: 70,
  flashMax: 1,
} as const;

interface Arc {
  node: HTMLSpanElement;
  life: number;
  lifetime: number;
  opacity: number;
}

/** Directional hurt arcs plus a screen-edge red flash; damage-over-time keeps one low, persistent arc. */
export class DamageIndicator {
  private readonly transient: Arc[];
  private readonly dot: Arc;
  private readonly arcs: Arc[];
  private readonly flash: HTMLSpanElement;
  private flashLife = 0;
  private flashHold = 0;
  private flashStrength = 0;
  private cursor = 0;

  constructor(container: HTMLElement) {
    this.transient = Array.from({ length: INDICATOR.transientSlots }, () => this.createArc(container));
    this.dot = this.createArc(container);
    this.dot.node.classList.add('is-dot');
    this.arcs = [...this.transient, this.dot];
    this.flash = document.createElement('span');
    this.flash.className = 'damage-flash';
    this.flash.setAttribute('aria-hidden', 'true');
    container.append(this.flash);
  }

  update(player: Vec2, events: readonly GameEvent[], dt: number): void {
    for (const event of events) this.consume(player, event);
    for (const arc of this.arcs) {
      arc.life = Math.max(0, arc.life - dt);
      arc.node.style.opacity = arc.life > 0 ? String(arc.opacity * (arc.life / arc.lifetime)) : '0';
    }
    this.flashHold = Math.max(0, this.flashHold - dt);
    this.flashLife = Math.max(0, this.flashLife - dt);
    const fade = this.flashHold > 0 ? 1 : this.flashLife / INDICATOR.flashLife;
    this.flash.style.opacity = String(this.flashStrength * fade * fade);
  }

  dispose(): void {
    for (const arc of this.arcs) arc.node.remove();
    this.flash.remove();
  }

  private createArc(container: HTMLElement): Arc {
    const node = document.createElement('span');
    node.className = 'damage-arc';
    node.setAttribute('aria-hidden', 'true');
    container.append(node);
    return { node, life: 0, lifetime: INDICATOR.transientLife, opacity: 0 };
  }

  private consume(player: Vec2, event: GameEvent): void {
    if (event.type === 'parasite') {
      this.flashHold = INDICATOR.flashHold;
      this.flashLife = INDICATOR.flashLife;
      this.flashStrength = INDICATOR.parasiteFlash;
      return;
    }
    if (event.type !== 'hurt' || (event.value ?? 0) < INDICATOR.minimumDamage) return;
    const isDot = event.damageType === 'acid' || event.damageType === 'fire';
    const amount = event.value ?? 0;
    this.flashHold = INDICATOR.flashHold;
    this.flashLife = INDICATOR.flashLife;
    this.flashStrength = Math.min(INDICATOR.flashMax, (isDot ? INDICATOR.flashDotBase : INDICATOR.flashBase) + amount / INDICATOR.flashScale);
    const arc = isDot ? this.dot : this.transient[this.cursor++ % this.transient.length];
    const angle = screenEdgeAngle(player,event);
    arc.life = arc.lifetime = isDot ? INDICATOR.dotLife : INDICATOR.transientLife;
    arc.opacity = isDot ? INDICATOR.dotOpacity : Math.min(1, INDICATOR.baseOpacity + amount / INDICATOR.damageScale * INDICATOR.damageOpacity);
    arc.node.style.transform = `rotate(${angle}rad)`;
  }
}
