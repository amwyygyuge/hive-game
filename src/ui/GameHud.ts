import type { AudioLevels, GameAction, GameEvent, GameSnapshot, InteractionKind, PlayerView, UpgradeId, WeaponId } from '../contracts';
import { RULES, SHOP_ITEMS, UPGRADES, WEAPONS } from '../domain/config';
import { powerStage } from '../domain/PowerGrid';
import { BOSS_PHASE_EVENTS, bossPhase, bossPhaseBanner, isBossKind } from '../domain/BossPhases';
import { TacticalMap } from './TacticalMap';
import { DamageIndicator } from './DamageIndicator';
import { SoundCueIndicator } from './SoundCueIndicator';
import { HudBanner } from './HudBanner';
import { formatTime, percent, renderIntro, renderPause, renderResult, renderShop, renderUpgrade } from './templates';
import { DEFAULT_BINDINGS, type KeyBindings } from '../app/Preferences';

const HUD_INTERVAL = 0.1;
const NO_EVENTS: readonly GameEvent[] = [];
const ADRENALINE_MAX = RULES.adrenalineKills;
const PARASITE_HINT = '寄生中！按空格冲刺甩掉寄生虫';
const BOSS_HUD_RANGE = 34;
const GATE_HINTS = { locked: '[E] 安装六块电池，开启大门', opening: '守住大门 · 开门倒计时中', open: '大门已开 · 向南穿过出口' } as const;
type HintResolver = (snapshot: GameSnapshot) => string;
const INTERACTION_HINTS: Record<InteractionKind, HintResolver> = {
  execute: () => '[F] 处决 · 回血 + 弹药',
  battery: () => '[E] 拔出电池',
  shop: () => '[E] 补给终端 · 这里并不安全',
  gate: (snapshot) => snapshot.batteriesCollected < RULES.batteries ? `大门需要 ${RULES.batteries} 块电池` : GATE_HINTS[snapshot.gatePhase],
  door: (snapshot) => {
    const door = snapshot.props.find((prop) => prop.id === snapshot.interaction?.id);
    if (!door) return '[E] 开关防火门';
    return `${door.isActive ? '[E] 打开防火门' : '[E] 关闭防火门'} · 耐久 ${Math.ceil(door.hp / door.maxHp * 100)}%`;
  },
};
const HEALTH_WARNING = 0.3;
const DEATH_HOLD = 0.9;
const GATE_WARNING = 10;
const LOW_AMMO_RATIO = 0.25;
const COMBO_WARNING = 0.75;
const DEFAULT_LEVELS: AudioLevels = { music: 0.5, effects: 0.7, ambience: 0.45, isMuted: false };
const WEAPON_IDS: Readonly<Record<string, boolean>> = Object.fromEntries(Object.keys(WEAPONS).map(id => [id, true]));
const UPGRADE_IDS: Readonly<Record<string, boolean>> = Object.fromEntries(Object.keys(UPGRADES).map(id => [id, true]));
const SUPPLY_IDS: Readonly<Record<string, boolean>> = Object.fromEntries(Object.keys(SHOP_ITEMS).map(id => [id, true]));
const AUDIO_STATUS_SELECTOR = '.audio-panel p';
const FOCUSABLE = 'button:not(:disabled), input, [tabindex="0"]';

interface HudCallbacks { action: (action: GameAction) => void; levels: (levels: AudioLevels) => void;initialLevels?:AudioLevels }

function requireElement<T extends HTMLElement>(root: ParentNode, selector: string): T {
  const element = root.querySelector<T>(selector);
  if (!element) throw new Error(`界面节点缺失: ${selector}`);
  return element;
}

export class GameHud {
  readonly viewport: HTMLElement;
  private readonly overlay: HTMLElement;
  private readonly hud: HTMLElement;
  private readonly map: TacticalMap;
  private readonly damage: DamageIndicator;
  private readonly soundCues: SoundCueIndicator;
  private readonly banner: HudBanner;
  private readonly elements: Record<string, HTMLElement>;
  private readonly lifecycle = new AbortController();
  private readonly levels: AudioLevels = { ...DEFAULT_LEVELS };
  private overlayKey = '';
  private elapsed = 0;
  private isLoaded = false;
  private displayedBatteries = -1;
  private displayedBossPhase = 0;
  private lastPhase: GameSnapshot['phase'] = 'ready';
  private deathHold = 0;
  private waveNumber = 0;
  private isEliteWave = false;
  private keyHints:Record<string,string>={};
  private previousRunId = -1;
  private previousDash = 0;
  private previousAdrenaline = 0;
  private previousCoins = 0;

  constructor(private readonly root: HTMLElement, private readonly callbacks: HudCallbacks) {
    Object.assign(this.levels,callbacks.initialLevels??DEFAULT_LEVELS);
    root.innerHTML = this.renderShell();
    this.viewport = requireElement(root, '#viewport');
    this.overlay = requireElement(root, '#overlay');
    this.hud = requireElement(root, '#hud');
    this.map = new TacticalMap(requireElement<HTMLCanvasElement>(root, '#tactical-map'));
    this.damage = new DamageIndicator(this.hud);
    this.soundCues = new SoundCueIndicator(this.hud);
    this.banner = new HudBanner(root);
    this.elements = Object.fromEntries(Array.from(root.querySelectorAll<HTMLElement>('[data-hud]')).map((element) => [element.dataset.hud ?? '', element]));
    const options = { signal: this.lifecycle.signal };
    root.addEventListener('click', this.click, options);
    root.addEventListener('input', this.changeLevel, options);
    root.addEventListener('keydown', this.trapFocus, options);
    this.callbacks.levels(this.levels);
  }

  setLoading(message: string): void {
    const status = this.overlay.querySelector('.load-status');
    if (status) status.textContent = message;
  }

  showAudioLoading():void {
    this.setLoading('正在合成配乐与枪声，首次进入稍候…');
    const button=this.overlay.querySelector<HTMLButtonElement>('[data-action="start"]');
    if(button) {button.disabled=true;button.innerHTML='<span>连接声音系统</span><b>↗</b>';}
  }

  setReady(): void {
    this.isLoaded = true;
    const button = this.overlay.querySelector<HTMLButtonElement>('[data-action="start"]');
    if (!button) return;
    button.disabled = false;
    button.innerHTML = '<span>进入街区</span><b>↗</b>';
    this.setLoading('设施已接入 · 点击开始并启用声音');
  }

  setError(error: unknown): void {
    this.setLoading(`接入失败：${error instanceof Error ? error.message : String(error)}。请检查本地资源后刷新。`);
    this.root.classList.add('has-error');
  }

  toggleMap(): void { this.map.toggle(); }

  update(snapshot: GameSnapshot, frame: { dt: number; events?: readonly GameEvent[] }): void {
    this.updateDeathHold(snapshot, frame.dt);
    this.updateOverlay(snapshot);
    const events = frame.events ?? NO_EVENTS;
    this.damage.update(snapshot.player, events, frame.dt);this.soundCues.update(snapshot.player, events, frame.dt);
    this.showBanners(events);
    this.banner.update(frame.dt);
    this.elapsed += frame.dt;
    if (this.elapsed < HUD_INTERVAL) return;
    this.elapsed = 0;
    this.updateVitals(snapshot);
    this.updateObjective(snapshot);
    this.updateShop(snapshot);
    this.updateBoss(snapshot);
    this.map.draw(snapshot);
  }

  setSoundCues(isEnabled:boolean):void {this.soundCues.setEnabled(isEnabled);}

  dispose(): void { this.lifecycle.abort(); this.damage.dispose(); this.soundCues.dispose(); this.banner.dispose(); }

  private showBanners(events: readonly GameEvent[]): void {
    for (const event of events) {
      switch (event.type) {
        case 'power': {
          const count = event.value ?? 0;
          this.banner.show(`街区断电 · ${count} / ${RULES.batteries}`, powerStage(count).detail, 'power');
          break;
        }
        case 'levelUp':
          this.banner.show(`适应等级提升 · LV ${event.value ?? 1}`, '选择一项强化', 'level');
          break;
        case 'gateWave':
          this.waveNumber=event.value??0;this.isEliteWave=event.isElite===true;
          if(event.isElite) this.banner.show('精英虫潮正在突破','守住大门 · 优先清理精英','siege');
          break;
        case 'gate':
          this.waveNumber=0;this.isEliteWave=false;
          break;
        case 'bossPhase':
          this.banner.show(bossPhaseBanner(event.kind ?? 'worm', event.value ?? 1), '保留火力 · 阶段转换', 'boss');
          break;
        default:
          break;
      }
    }
  }

  private renderShell(): string {
    return `<div id="viewport" tabindex="0" aria-label="游戏场景：WASD 移动，鼠标瞄准射击"></div>
      <div class="screen-grain" aria-hidden="true"></div><div class="damage-vignette" aria-hidden="true"></div>
      <header class="brand-bar"><a href="./" aria-label="封锁街区首页">HIVE<span>/</span>BELOW</a><span class="build-label">地表封锁区 · 生存协议</span>
      <div class="header-actions"><button class="icon-button" data-action="pause" aria-label="暂停游戏">Ⅱ</button><button class="icon-button" data-ui="audio" aria-label="声音设置" aria-expanded="false">声音</button></div></header>
      <section class="audio-panel" hidden aria-label="声音设置"><h2>声音控制</h2>${(['music', 'effects', 'ambience'] as const).map((channel) => `<label>${{ music: '配乐', effects: '音效', ambience: '环境' }[channel]}<input type="range" min="0" max="1" step="0.05" value="${this.levels[channel]}" data-channel="${channel}" aria-label="${channel}" /></label>`).join('')}<label class="mute-control"><input type="checkbox" data-channel="isMuted" ${this.levels.isMuted?'checked':''}/> 总静音</label><p>首次点击进入后启用声音。</p></section>
      <div id="hud" hidden>
        <section class="objective"><p class="eyebrow">PRIMARY OBJECTIVE</p><h2 data-hud="objective">回收供能电池</h2><div class="battery-track" data-hud="batteries"></div><p class="power-stage" data-hud="power"></p><p data-hud="gate">六块电池，一条生路。</p></section>
        <section class="run-info"><span data-hud="region"></span><b data-hud="time">00:00</b><span data-hud="kills">0 击杀</span></section>
        <section class="map-panel"><div class="map-heading"><span>街区平面图</span><button data-ui="map" aria-label="展开战术地图">TAB ↗</button></div><canvas id="tactical-map" aria-label="街区地图：绿色电池，金色补给，白色玩家"></canvas><div class="map-legend"><span>● 电池</span><span>● 补给</span><span>▲ 你</span></div></section>
        <section class="vitals"><div class="health-line"><span>生命体征</span><strong data-hud="health"></strong></div><div class="meter health-meter"><i data-hud="health-bar"></i></div><div class="xp-line"><span data-hud="level"></span><div class="meter xp-meter"><i data-hud="xp-bar"></i></div><span data-hud="xp"></span></div><div class="ability-line"><span data-hud="dash"></span><span data-hud="adrenaline"></span></div></section>
        <section class="weapon-hud" data-hud="weapon-panel"><p data-hud="weapon"></p><div><strong data-hud="ammo"></strong><span data-hud="reserve"></span></div><div class="reload-meter" data-hud="reload-meter" hidden><i data-hud="reload-bar"></i></div><small data-hud="reload"></small><small data-hud="trial" hidden></small><span class="wallet" data-hud="coins"></span></section>
        <section class="combo-hud" data-hud="combo" hidden><span data-hud="combo-text"></span><div class="meter combo-meter"><i data-hud="combo-bar"></i></div></section>
        <section class="countdown-hud" data-hud="countdown" hidden><span data-hud="countdown-number">30</span><em data-hud="countdown-wave"></em><small>SECONDS TO EXTRACTION</small><div class="meter"><i data-hud="countdown-bar"></i></div></section>
        <p class="interaction-hint" data-hud="hint"></p><p class="game-message" data-hud="message" role="status"></p>
        <footer class="key-strip"><span><kbd>WASD</kbd> 移动</span><span><kbd>R</kbd> 换弹</span><span><kbd>空格</kbd> 冲刺</span><span><kbd>E</kbd> 交互</span><span><kbd>F</kbd> 处决</span><span><kbd>Q</kbd> 慢动作</span><span><kbd>Esc</kbd> 暂停</span></footer>
      </div><section class="boss-hud" data-hud="boss" hidden><strong data-hud="boss-name"></strong><span data-hud="boss-state"></span><div class="meter"><i data-hud="boss-bar"></i></div></section><div id="overlay"></div>`;
  }

  reportAudioError(error: unknown): void {
    const status = requireElement(this.root, AUDIO_STATUS_SELECTOR);
    status.textContent = `声音启用失败：${error instanceof Error ? error.message : String(error)}。可继续游玩，点击继续时重试。`;
  }

  setBindings(bindings:KeyBindings):void {
    const label=(code:string):string=>code.replace('Key','').replace('Space','空格');
    this.keyHints=Object.fromEntries(Object.entries(DEFAULT_BINDINGS).map(([action,code])=>[label(code),label(bindings[action as keyof KeyBindings])]));
    const movement=[bindings.up,bindings.left,bindings.down,bindings.right].map(label).join(' ');
    this.keyHints.WASD=movement;this.keyHints['W A S D']=movement;this.applyKeyLabels();
  }

  private applyKeyLabels():void {
    for(const key of this.root.querySelectorAll<HTMLElement>('kbd')) {
      key.dataset.original??=key.textContent??'';key.textContent=this.keyHints[key.dataset.original]??key.dataset.original;
    }
  }

  private formatHint(text:string):string {return text.replace(/\b[REFQ]\b|空格/g,key=>this.keyHints[key]??key);}

  private updateOverlay(snapshot: GameSnapshot): void {
    const isHoldingDeath = snapshot.phase === 'lost' && this.deathHold > 0;
    const key = `${snapshot.phase}:${snapshot.isShopOpen}:${snapshot.player.level}:${snapshot.player.ownedWeapons.join(',')}:${snapshot.player.silenced}:${isHoldingDeath ? 'hold' : 'show'}`;
    if (key === this.overlayKey) return;
    this.overlayKey = key;
    this.hud.hidden = snapshot.phase === 'ready';
    const content = isHoldingDeath ? '' : this.getOverlayContent(snapshot);
    this.overlay.innerHTML = content;
    this.overlay.className = `overlay ${snapshot.phase === 'ready' ? 'intro-overlay' : 'modal-overlay'} ${snapshot.isShopOpen ? 'is-shop' : ''}`;
    this.overlay.hidden = !content;
    this.overlay.setAttribute('role', snapshot.phase === 'ready' ? 'region' : 'dialog');
    this.overlay.setAttribute('aria-modal', String(!snapshot.isShopOpen && snapshot.phase !== 'ready'));
    this.overlay.setAttribute('aria-label', snapshot.isShopOpen ? '补给终端' : '游戏菜单');
    this.root.dataset.phase = snapshot.phase;
    this.applyOverlayFocus(snapshot);
    this.applyKeyLabels();
  }

  private updateDeathHold(snapshot:GameSnapshot,dt:number):void {
    if (snapshot.phase === 'lost' && this.lastPhase !== 'lost') this.deathHold=DEATH_HOLD;
    else if (snapshot.phase !== 'lost') this.deathHold=0;
    else this.deathHold=Math.max(0,this.deathHold-dt);
    this.lastPhase=snapshot.phase;
  }

  private applyOverlayFocus(snapshot: GameSnapshot): void {
    if (snapshot.phase === 'ready') {
      if (this.isLoaded) this.setReady();
      return;
    }
    if (this.overlay.hidden || snapshot.isShopOpen) {
      this.viewport.focus({ preventScroll: true });
      return;
    }
    this.overlay.querySelector<HTMLButtonElement>('button')?.focus({ preventScroll: true });
  }

  private getOverlayContent(snapshot: GameSnapshot): string {
    switch (snapshot.phase) {
      case 'ready': return renderIntro();
      case 'upgrade': return renderUpgrade(snapshot);
      case 'paused': return renderPause();
      case 'won': case 'lost': return renderResult(snapshot);
      default: return snapshot.isShopOpen ? renderShop(snapshot) : '';
    }
  }

  private updateVitals(snapshot: GameSnapshot): void {
    const player = snapshot.player;
    this.updateReadiness(snapshot);
    const values: Record<string, string> = {
      health: `${Math.ceil(player.hp)} / ${player.maxHp}`, level: `LV ${player.level.toString().padStart(2, '0')}`,
      xp: `${Math.floor(player.xp)} / ${player.nextXp}`,
      weapon: player.trialWeapon === player.weapon ? `${WEAPONS[player.weapon].name} · 限时` : WEAPONS[player.weapon].name,
      ammo: player.ammo.toString().padStart(2, '0'), reserve: `/ ${Number.isFinite(player.reserve) ? player.reserve : '∞'}`,
      reload: this.getReloadText(player),
      trial: player.trialWeapon ? `${WEAPONS[player.trialWeapon].name} ${player.trialRemaining.toFixed(1)}s` : '',
      coins: `${player.coins} G`, dash: player.dashRemaining > 0 ? `冲刺 ${player.dashRemaining.toFixed(1)}s` : '空格 · 冲刺就绪',
      adrenaline: player.adrenaline >= 1 ? 'Q · 肾上腺素就绪' : `肾上腺素 ${Math.floor(player.adrenaline * ADRENALINE_MAX)} / ${ADRENALINE_MAX}`,
      time: formatTime(snapshot.elapsed), kills: `${player.kills} 击杀`, region: snapshot.regionName,
      message: snapshot.message,
    };
    for (const [key, value] of Object.entries(values)) {
      const formatted=this.formatHint(value);
      if (this.elements[key].textContent !== formatted) this.elements[key].textContent = formatted;
    }
    this.elements['health-bar'].style.width = percent(player.hp, player.maxHp);
    this.elements['xp-bar'].style.width = percent(player.xp, player.nextXp);
    const magazine = WEAPONS[player.weapon].magazine;
    const isEmpty = player.ammo === 0;
    const weaponPanel = this.elements['weapon-panel'];
    weaponPanel.classList.toggle('is-empty', isEmpty);
    weaponPanel.classList.toggle('is-low-ammo', !isEmpty && player.ammo <= Math.max(1, Math.ceil(magazine * LOW_AMMO_RATIO)));
    weaponPanel.classList.toggle('is-reloading', player.reloadRemaining > 0);
    this.elements['reload-meter'].hidden = player.reloadRemaining <= 0;
    this.elements['reload-bar'].style.width = player.reloadTotal > 0 ? percent(player.reloadTotal - player.reloadRemaining, player.reloadTotal) : '0%';
    this.elements.trial.hidden = player.trialRemaining <= 0;
    const hasCombo = player.combo > 1;
    this.elements.combo.hidden = !hasCombo;
    if (hasCombo) {
      this.elements['combo-text'].textContent = `${player.combo} 连杀 / ×${player.multiplier}`;
      this.elements['combo-bar'].style.width = percent(player.comboRemaining, RULES.comboWindow);
      this.elements.combo.classList.toggle('is-tier', player.multiplier > 1);
      this.elements.combo.classList.toggle('is-expiring', player.comboRemaining <= COMBO_WARNING);
    }
    this.root.classList.toggle('low-health', player.hp / player.maxHp <= HEALTH_WARNING);
    this.root.classList.toggle('parasitized', player.isParasitized);
    this.root.classList.toggle('slow-motion', player.slowRemaining > 0);
  }

  private updateReadiness(snapshot:GameSnapshot):void {
    const player=snapshot.player;
    if (snapshot.runId !== this.previousRunId) {
      this.previousRunId=snapshot.runId;
      this.previousDash=player.dashRemaining;
      this.previousAdrenaline=player.adrenaline;
      this.previousCoins=player.coins;
    }
    this.updateDashReadiness(player);
    this.updateAdrenalineReadiness(player);
    this.updateWallet(player.coins);
  }

  private updateDashReadiness(player:PlayerView):void {
    const isReady=player.dashRemaining<=0;
    this.elements.dash.classList.toggle('is-ready',isReady);
    if (isReady && this.previousDash>0) this.pulse(this.elements.dash);
    this.previousDash=player.dashRemaining;
  }

  private updateAdrenalineReadiness(player:PlayerView):void {
    const isReady=player.adrenaline>=1;
    this.elements.adrenaline.classList.toggle('is-ready',isReady);
    if (isReady && this.previousAdrenaline<1) this.pulse(this.elements.adrenaline);
    this.previousAdrenaline=player.adrenaline;
  }

  private updateWallet(coins:number):void {
    if (coins === this.previousCoins) return;
    const className = coins > this.previousCoins ? 'is-gain' : 'is-spend';
    this.elements.coins.classList.remove('is-gain','is-spend');
    this.pulse(this.elements.coins,className);
    this.previousCoins=coins;
  }

  private pulse(element:HTMLElement,className='is-pulse'):void {
    element.classList.remove(className);
    void element.offsetWidth;
    element.classList.add(className);
  }

  private getReloadText(player: PlayerView): string {
    if (player.reloadRemaining > 0) return `${player.ammo === 0 ? '空仓 · ' : ''}换弹中 ${player.reloadRemaining.toFixed(1)}s`;
    if (player.ammo > 0) return 'R 换弹 / 1–5 切换';
    return player.reserve === 0 ? '备弹耗尽' : '弹匣已空';
  }

  private updateObjective(snapshot: GameSnapshot): void {
    this.updateBatteryTrack(snapshot);
    this.elements.power.textContent = `${powerStage(snapshot.batteriesCollected).name} · ${snapshot.batteriesCollected} / ${RULES.batteries}`;
    this.elements.objective.textContent = snapshot.gatePhase === 'locked' ? '回收供能电池' : '返回大门 · 准备撤离';
    const gateText = { locked: '拔出电池会让街区断电。', opening: `虫群狂暴 · 开门剩余 ${Math.ceil(snapshot.gateRemaining)} 秒`, open: '大门已开！穿过南侧出口。' };
    const isOpening = snapshot.gatePhase === 'opening';
    this.elements.countdown.hidden = !isOpening;
    if (isOpening) {
      this.elements.countdown.dataset.danger = String(snapshot.gateRemaining <= GATE_WARNING);
      this.elements['countdown-number'].textContent = Math.ceil(snapshot.gateRemaining).toString();
      this.elements['countdown-wave'].textContent=`WAVE ${this.waveNumber+1} · ${this.isEliteWave?'精英':'虫潮'}`;
      this.elements['countdown-bar'].style.width = percent(snapshot.gateRemaining, RULES.gateDuration);
    }
    this.elements.gate.textContent = this.formatHint(snapshot.batteriesCollected === 6 && snapshot.gatePhase === 'locked' ? '六块已齐，返回南侧大门按 E 安装。' : gateText[snapshot.gatePhase]);
    this.elements.hint.textContent = this.formatHint(this.getInteractionHint(snapshot));
  }

  private updateBoss(snapshot:GameSnapshot):void {
    const boss=snapshot.phase==='playing'?snapshot.enemies.find(enemy=>!enemy.isDead&&isBossKind(enemy.kind)&&Math.hypot(enemy.x-snapshot.player.x,enemy.z-snapshot.player.z)<BOSS_HUD_RANGE):undefined;
    if(!boss) {this.elements.boss.hidden=true;this.displayedBossPhase=0;return;}
    this.elements.boss.hidden=false;
    this.elements['boss-name'].textContent=BOSS_PHASE_EVENTS[boss.kind]??'首领';
    const states:Record<string,string>={underground:'潜伏 · 等待震动预警',warning:'地面隆起 · 立即离开标记',exposed:'出土窗口 · 现在开火'};
    const stateText=boss.kind==='worm'?(states[boss.state]??'锁定目标'):'黏液减速 · 不受硬直影响';
    const phase=bossPhase(boss.hp,boss.maxHp);
    this.elements.boss.dataset.phase=String(phase);
    this.elements['boss-state'].textContent=`阶段 ${phase}/3 · ${stateText}`;
    this.elements['boss-bar'].style.width=percent(boss.hp,boss.maxHp);
    if(this.displayedBossPhase!==0&&this.displayedBossPhase!==phase) this.pulse(this.elements.boss,'is-phase-shift');
    this.displayedBossPhase=phase;
  }

  private updateBatteryTrack(snapshot: GameSnapshot): void {
    if (snapshot.batteriesCollected === this.displayedBatteries) return;
    this.displayedBatteries = snapshot.batteriesCollected;
    this.elements.batteries.innerHTML = snapshot.batteries.map((_, index) => `<i class="${index < snapshot.batteriesCollected ? 'collected' : ''}"></i>`).join('') + `<b>${snapshot.batteriesCollected} / ${snapshot.batteries.length}</b>`;
  }

  private getInteractionHint(snapshot: GameSnapshot): string {
    const target = snapshot.interaction;
    if (target) return INTERACTION_HINTS[target.kind](snapshot);
    return snapshot.player.isParasitized ? PARASITE_HINT : '';
  }

  private updateShop(snapshot: GameSnapshot): void {
    if (!snapshot.isShopOpen) return;
    for (const button of this.overlay.querySelectorAll<HTMLButtonElement>('[data-price]')) {
      button.disabled = button.dataset.owned === 'true' || Number(button.dataset.price) > snapshot.player.coins;
    }
  }

  private readonly click = (event: MouseEvent): void => {
    const button = event.target instanceof Element ? event.target.closest<HTMLButtonElement>('button') : null;
    if (!button || button.disabled) return;
    switch (button.dataset.ui) {
      case 'map': this.toggleMap(); return;
      case 'audio': this.toggleAudio(button); return;
      default: this.dispatchButton(button);
    }
  };

  private toggleAudio(button: HTMLButtonElement): void {
    const panel = requireElement(this.root, '.audio-panel');
    panel.hidden = !panel.hidden;
    button.setAttribute('aria-expanded', String(!panel.hidden));
  }

  private dispatchButton(button: HTMLButtonElement): void {
    const { action, id = '' } = button.dataset;
    switch (action) {
      case 'start': case 'restart': case 'pause': case 'resume': case 'closeShop': this.callbacks.action({ type: action }); return;
      case 'equip': if (WEAPON_IDS[id]) this.callbacks.action({ type: 'equip', id: id as WeaponId }); return;
      case 'upgrade': if (UPGRADE_IDS[id]) this.callbacks.action({ type: 'upgrade', id: id as UpgradeId }); return;
      case 'buy': if (WEAPON_IDS[id] || SUPPLY_IDS[id]) this.callbacks.action({ type: 'buy', id: id as WeaponId | 'silencer' | 'ammo' | 'health' });
    }
  }

  private readonly changeLevel = (event: Event): void => {
    const input = event.target;
    if (!(input instanceof HTMLInputElement)) return;
    switch (input.dataset.channel) {
      case 'music': case 'effects': case 'ambience': this.levels[input.dataset.channel] = Number(input.value); break;
      case 'isMuted': this.levels.isMuted = input.checked; break;
      default: return;
    }
    this.callbacks.levels({ ...this.levels });
  };

  private readonly trapFocus = (event: KeyboardEvent): void => {
    if (event.key !== 'Tab' || this.overlay.hidden || !this.overlay.contains(document.activeElement)) return;
    const items = Array.from(this.overlay.querySelectorAll<HTMLElement>(FOCUSABLE));
    const index = items.indexOf(document.activeElement as HTMLElement);
    const next = (index + (event.shiftKey ? -1 : 1) + items.length) % items.length;
    event.preventDefault();
    event.stopPropagation();
    items[next]?.focus();
  };
}
