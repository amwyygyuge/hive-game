const BANNER = { life: 2.4, fade: 0.45 } as const;
const BANNER_PRIORITY: Record<BannerTone, number> = { level:1, power:2, siege:3, boss:3 };

export type BannerTone = 'power' | 'level' | 'siege' | 'boss';

interface BannerContent { title:string; detail:string; tone:BannerTone }

/** One transient mission banner for run-level beats that must also read over the upgrade modal. */
export class HudBanner {
  private readonly node: HTMLDivElement;
  private readonly title: HTMLSpanElement;
  private readonly detail: HTMLSpanElement;
  private life = 0;
  private tone:BannerTone = 'level';
  private pending:BannerContent|null = null;

  constructor(container: HTMLElement) {
    this.node = document.createElement('div');
    this.node.className = 'event-banner';
    this.node.hidden = true;
    this.node.setAttribute('role', 'status');
    this.title = document.createElement('strong');
    this.detail = document.createElement('span');
    this.node.append(this.title, this.detail);
    container.append(this.node);
  }

  show(title: string, detail: string, tone: BannerTone): void {
    const next = { title, detail, tone };
    if (this.life > 0 && BANNER_PRIORITY[tone] < BANNER_PRIORITY[this.tone]) {
      if (!this.pending || BANNER_PRIORITY[tone] >= BANNER_PRIORITY[this.pending.tone]) this.pending = next;
      return;
    }
    this.display(next);
  }

  private display(content:BannerContent):void {
    this.title.textContent = content.title;
    this.detail.textContent = content.detail;
    this.tone = content.tone;
    this.node.className = `event-banner is-${content.tone}`;
    this.node.hidden = false;
    this.node.style.opacity = '1';
    this.life = BANNER.life;
  }

  update(dt: number): void {
    if (this.life <= 0) {
      this.advance();
      return;
    }
    this.life = Math.max(0, this.life - dt);
    this.node.style.opacity = String(Math.min(1, this.life / BANNER.fade));
    if (this.life > 0) return;
    this.node.hidden = true;
    this.advance();
  }

  private advance():void {
    const next = this.pending;
    this.pending = null;
    if (next) this.display(next);
  }

  dispose(): void { this.pending = null; this.node.remove(); }
}
