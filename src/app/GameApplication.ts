import type { GameAction, InputFrame } from '../contracts';
import { GameSession } from '../domain/GameSession';
import { GameRenderer } from '../render/GameRenderer';
import { AudioDirector } from '../audio/AudioDirector';
import { GameHud } from '../ui/GameHud';
import { InputController } from './InputController';
import { GameClock, SIMULATION_STEP } from './GameClock';
import { PerformanceMonitor } from './PerformanceMonitor';
import { Preferences, getPreferenceStorage } from './Preferences';
import { PreferencePanel } from '../ui/PreferencePanel';
import { RuntimeOverlay } from '../ui/RuntimeOverlay';
import { ReplayRecorder, type ReplayTape } from './ReplayRecorder';
import type { Run } from '../domain/Run';
import { DevelopmentTools } from '../dev/DevelopmentTools';

const PASSIVE_KEYS = { dash: false, reload: false, interact: false, execute: false, adrenaline: false } as const;
const Development=import.meta.env.DEV?DevelopmentTools:null;

export class GameApplication {
  private readonly session=new GameSession();
  private readonly audio=new AudioDirector();
  private readonly clock=new GameClock();
  private readonly performance=new PerformanceMonitor();
  private readonly preferences=new Preferences(getPreferenceStorage());
  private readonly recorder=new ReplayRecorder();
  private readonly hud:GameHud;
  private readonly renderer:GameRenderer;
  private readonly input:InputController;
  private readonly settings:PreferencePanel;
  private readonly recovery:RuntimeOverlay;
  private readonly lifecycle=new AbortController();
  private development:DevelopmentTools|null=null;
  private pendingInput:InputFrame|null=null;
  private request=0;
  private isReady=false;
  private isDisposed=false;
  private isLoading=false;
  private isContextLost=false;
  private isStarting=false;
  private isReplayPaused=false;

  constructor(private readonly root:HTMLElement) {
    this.hud=new GameHud(root,{initialLevels:this.preferences.value.audio,action:action=>this.dispatch(action),levels:levels=>{
      this.audio.setLevels(levels);this.preferences.value.audio={...levels};this.preferences.save();
    }});
    this.recovery=new RuntimeOverlay(root);
    this.renderer=new GameRenderer(this.hud.viewport,{lost:()=>this.onContextLost(),restored:()=>this.onContextRestored(),failed:error=>this.showFailure(error,()=>this.renderer.requestContextRestore())});
    this.input=new InputController(this.hud.viewport,{pause:()=>this.togglePause(),toggleMap:()=>this.hud.toggleMap(),equip:id=>this.dispatch({type:'equip',id}),blur:()=>this.pauseForFocus()});
    this.settings=new PreferencePanel({root,preferences:this.preferences,apply:()=>this.applyPreferences(),pause:()=>this.pauseForFocus()});
    this.applyPreferences();
    window.addEventListener('resize',()=>this.renderer.resize(),{signal:this.lifecycle.signal});
    window.addEventListener('pagehide',()=>this.dispose(),{signal:this.lifecycle.signal});
    this.hud.update(this.session.getSnapshot(),{dt:SIMULATION_STEP});
  }

  async initialize():Promise<void> {
    if(this.isLoading||this.isDisposed) return;
    this.isLoading=true;
    try {
      await this.renderer.initialize(this.session.getSnapshot(),message=>this.hud.setLoading(message));
      if(this.isDisposed) return;
      this.renderer.render(this.session.getSnapshot(),{timing:this.clock.frame(this.session.getSnapshot()),events:[]});
      this.isReady=true;this.recovery.hide();this.hud.setReady();this.clock.reset();
      if(!this.request) this.request=requestAnimationFrame(this.tick);
      if(Development&&!this.development) this.initializeDevelopment();
    } catch(error:unknown) {this.hud.setError(error);this.showFailure(error,()=>{void this.initialize();});}
    finally {this.isLoading=false;}
  }

  private initializeDevelopment():void {
    if(this.isDisposed||!Development) return;
    this.development=new Development({root:this.root,renderer:this.renderer,recorder:this.recorder,paths:()=>this.session.getNavigationPaths(),reset:options=>this.resetDevelopment(options),replay:(tape,configure)=>this.playReplay(tape,configure),action:action=>this.dispatch(action),diagnostics:()=>this.getDiagnostics()});
  }

  getDiagnostics():object {
    const snapshot=this.session.getSnapshot();
    return {phase:snapshot.phase,elapsed:snapshot.elapsed,batteries:snapshot.batteriesCollected,runId:snapshot.runId,
      player:{x:snapshot.player.x,z:snapshot.player.z,hp:snapshot.player.hp,ammo:snapshot.player.ammo,weapon:snapshot.player.weapon,kills:snapshot.player.kills},
      enemies:snapshot.enemies.reduce((sum,enemy)=>sum+Number(!enemy.isDead),0),isShopOpen:snapshot.isShopOpen,
      audio:this.audio.getDiagnostics(),renderer:this.renderer.getDiagnostics(),simulation:this.session.getDiagnostics(),performance:this.performance.getDiagnostics(),droppedSeconds:this.clock.droppedSeconds,
      replay:{isPlaying:this.recorder.isPlaying,steps:this.recorder.length}};
  }

  private applyPreferences():void {
    const {quality,screenShake,showWarnings,showSoundCues,reducedMotion}=this.preferences.value;
    this.root.classList.toggle('reduced-motion',reducedMotion);
    this.renderer.setPreferences({quality,screenShake,showWarnings,reducedMotion});this.hud.setSoundCues(showSoundCues);
    this.input.setBindings(this.preferences.value.keys);this.hud.setBindings(this.preferences.value.keys);
  }

  private dispatch(action:GameAction):void {
    if(!this.isReady||this.isLoading||this.isContextLost) return;
    if(action.type==='start'||action.type==='restart') {void this.startRun(action.type);return;}
    this.input.clear();this.pendingInput=null;this.recorder.action(action);this.session.dispatch(action);this.clock.reset();
    this.isReplayPaused=action.type==='pause';
    if(action.type==='pause') this.audio.suspend();
    else void this.audio.unlock().catch(error=>this.hud.reportAudioError(error));
    this.hud.update(this.session.getSnapshot(),{dt:SIMULATION_STEP});
  }

  private async startRun(type:'start'|'restart'):Promise<void> {
    if(this.isStarting) return;
    this.isStarting=true;this.hud.showAudioLoading();
    try {
      await this.audio.unlock();
      if(this.isDisposed) return;
      this.input.clear();this.pendingInput=null;this.recorder.stop();
      this.session.dispatch({type});this.session.dispatch({type:'start'});this.isReplayPaused=false;
      this.recovery.hide();this.clock.reset();
      if(document.hidden||this.isContextLost) this.pauseForFocus();
      this.hud.update(this.session.getSnapshot(),{dt:SIMULATION_STEP});
    } catch(error:unknown) {this.showFailure(error,()=>{void this.startRun(type);});}
    finally {this.isStarting=false;}
  }

  private togglePause():void {
    const snapshot=this.session.getSnapshot();
    if(snapshot.isShopOpen) {this.dispatch({type:'closeShop'});return;}
    switch(snapshot.phase) {case 'playing':this.dispatch({type:'pause'});break;case 'paused':this.dispatch({type:'resume'});break;default:break;}
  }
  private pauseForFocus():void {
    this.pendingInput=null;this.input.clear();this.clock.reset();this.isReplayPaused=true;
    this.session.dispatch({type:'pause'});this.audio.suspend();this.hud.update(this.session.getSnapshot(),{dt:SIMULATION_STEP});
  }

  private readonly tick=(now:number):void=>{
    if(this.isDisposed) return;
    const started=performance.now(),snapshot=this.session.getSnapshot();
    const canStep=!this.isLoading&&!this.isContextLost&&(snapshot.phase==='playing'||(this.recorder.isPlaying&&!this.isReplayPaused));
    const steps=this.clock.begin(now,canStep);
    this.mergeInput(this.input.readFrame((x,y)=>this.renderer.aimFromScreen(x,y)));
    if(canStep&&!this.renderer.isSceneReady(snapshot)) void this.loadNearby();
    else if(canStep) this.advanceSimulation(steps);
    const simulated=performance.now(),current=this.session.getSnapshot(),events=this.session.drainEvents();
    const timing=this.clock.frame(current);
    if(this.isLoading||this.isContextLost) {timing.playerDelta=0;timing.worldDelta=0;timing.isPaused=true;}
    this.renderer.render(current,{timing,events});const rendered=performance.now();
    this.audio.update(current,events);const audible=performance.now();
    this.hud.update(current,{dt:timing.realDelta,events});this.development?.update(current,events);
    this.performance.record({simulation:simulated-started,render:rendered-simulated,audio:audible-rendered,frame:performance.now()-started});
    this.request=requestAnimationFrame(this.tick);
  };

  private mergeInput(frame:InputFrame):void {
    const previous=this.pendingInput;
    this.pendingInput={...frame,dash:frame.dash||Boolean(previous?.dash),reload:frame.reload||Boolean(previous?.reload),interact:frame.interact||Boolean(previous?.interact),execute:frame.execute||Boolean(previous?.execute),adrenaline:frame.adrenaline||Boolean(previous?.adrenaline)};
  }
  private advanceSimulation(steps:number):void {
    if(!this.pendingInput) return;
    for(const _ of Array.from({length:steps})) {
      if(this.recorder.isPlaying) {this.advanceReplay();continue;}
      if(this.session.getSnapshot().phase!=='playing') break;
      this.recorder.step(this.pendingInput);this.session.step(SIMULATION_STEP,this.pendingInput);
      this.pendingInput={...this.pendingInput,...PASSIVE_KEYS};
    }
  }
  private advanceReplay():void {
    const entry=this.recorder.take();
    if(!entry) {for(const action of this.recorder.finish()) this.session.dispatch(action);this.session.dispatch({type:'pause'});return;}
    for(const action of entry.actions) this.session.dispatch(action);
    this.session.step(SIMULATION_STEP,entry.input);
  }

  private async loadNearby():Promise<void> {
    if(this.isLoading||this.isContextLost) return;
    this.isLoading=true;this.input.clear();this.pendingInput=null;this.audio.suspend();this.clock.reset();
    try {
      await this.renderer.ensureScene(this.session.getSnapshot(),message=>this.recovery.show(message));
      if(this.isDisposed) return;
      this.recovery.hide();await this.audio.unlock();
    } catch(error:unknown) {this.session.dispatch({type:'pause'});this.showFailure(error,()=>{void this.loadNearby();});}
    finally {this.isLoading=false;this.clock.reset();}
  }
  private showFailure(error:unknown,retry:()=>void):void {
    this.recovery.show(error instanceof Error?error.message:String(error),[{label:'重试连接',run:retry}]);
  }
  private onContextLost():void {
    this.isContextLost=true;this.pauseForFocus();this.recovery.show('图形上下文丢失。游戏已暂停，可尝试恢复；恢复后由你继续。',[{label:'恢复图形',run:()=>this.renderer.requestContextRestore()}]);
  }
  private onContextRestored():void {
    this.isContextLost=false;this.clock.reset();this.recovery.show('图形已恢复，当前进度保留。',[{label:'返回游戏菜单',run:()=>this.recovery.hide()}]);
  }

  private async resetDevelopment(options:{seed:number;configure?:(run:Run)=>void;record?:ReplayTape['scenario']}):Promise<void> {
    this.pauseForFocus();this.recorder.stop();this.session.reset(options);await this.loadNearby();await this.audio.unlock();
    this.session.dispatch({type:'start'});this.recorder.start(options.seed,options.record);this.isReplayPaused=false;this.clock.reset();
  }
  private async playReplay(tape:ReplayTape,configure?:(run:Run)=>void):Promise<void> {
    await this.resetDevelopment({seed:tape.seed,configure});this.recorder.play(tape);this.isReplayPaused=false;
  }
  dispose():void {
    if(this.isDisposed) return;
    this.isDisposed=true;cancelAnimationFrame(this.request);this.lifecycle.abort();this.development?.dispose();
    this.input.dispose();this.settings.dispose();this.recovery.dispose();this.hud.dispose();this.renderer.dispose();this.audio.dispose();
  }
}
