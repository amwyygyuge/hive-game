const BANNER = { life: 2.4, fade: 0.45 } as const;

export type BannerTone = 'power' | 'level' | 'boss';

/** One transient mission banner for run-level beats that must also read over the upgrade modal. */
export class HudBanner {
  private readonly node: HTMLDivElement;
  private readonly title: HTMLSpanElement;
  private readonly detail: HTMLSpanElement;
  private life = 0;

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
    this.title.textContent = title;
    this.detail.textContent = detail;
    this.node.className = `event-banner is-${tone}`;
    this.node.hidden = false;
    this.node.style.opacity = '1';
    this.life = BANNER.life;
  }

  update(dt: number): void {
    if (this.life <= 0) return;
    this.life = Math.max(0, this.life - dt);
    this.node.style.opacity = String(Math.min(1, this.life / BANNER.fade));
    this.node.hidden = this.life === 0;
  }

  dispose(): void { this.node.remove(); }
}
