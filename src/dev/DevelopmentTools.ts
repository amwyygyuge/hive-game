import type { GameAction, GameEvent, GameSnapshot } from '../contracts';
import { ENEMY_SPECS, WEAPONS } from '../domain/config';
import type { Run } from '../domain/Run';
import type { GameRenderer } from '../render/GameRenderer';
import type { ReplayRecorder, ReplayTape } from '../app/ReplayRecorder';
import { configureBattle, type BattleScenario } from './BattleScenario';
import { DebugOverlay } from './DebugOverlay';

export class DevelopmentTools {
  private readonly panel=document.createElement('details');
  private readonly overlay:DebugOverlay;
  private readonly lifecycle=new AbortController();
  private lastTape:ReplayTape|null=null;
  private readonly baselines:object[]=[];
  private lastDisplay=0;
  private readonly recentHits:GameEvent[]=[];
  constructor(private readonly options:{root:HTMLElement;renderer:GameRenderer;recorder:ReplayRecorder;paths:()=>{id:number;points:{x:number;z:number}[]}[];reset:(options:{seed:number;configure?:(run:Run)=>void;record?:ReplayTape['scenario']})=>Promise<void>;replay:(tape:ReplayTape,configure?:(run:Run)=>void)=>Promise<void>;action:(action:GameAction)=>void;diagnostics:()=>object}) {
    this.overlay=new DebugOverlay(options.renderer.scene,options.paths);options.renderer.attachDebug(this.overlay);
    this.panel.className='dev-panel';
    this.panel.innerHTML=`<summary>开发工具 · F2</summary><label>种子 <input name="seed" type="number" value="123"></label><label>敌人 <select name="enemy">${Object.keys(ENEMY_SPECS).map(id=>`<option>${id}</option>`).join('')}</select></label><label>武器 <select name="weapon">${Object.values(WEAPONS).map(w=>`<option value="${w.id}">${w.name}</option>`).join('')}</select></label><label>数量 <input name="count" type="number" min="1" max="50" value="1"></label><div class="dev-actions"><button data-dev="battle">载入并录制战斗场</button><button data-dev="record">录制标准新局</button><button data-dev="stop">停止录制 / 暂停</button><button data-dev="replay">重放上次录制</button><button data-dev="export">导出录制 JSON</button><button data-dev="overlay">碰撞 / 目标 / 噪音</button><button data-dev="baseline">记录资源基线</button></div><p role="status"></p><pre></pre>`;
    options.root.append(this.panel);
    const fault=document.createElement('button');fault.dataset.dev='context';fault.textContent='测试图形上下文丢失';this.panel.querySelector('.dev-actions')!.append(fault);
    this.panel.addEventListener('click',this.click,{signal:this.lifecycle.signal});
    window.addEventListener('keydown',event=>{if(event.code==='F2') {event.preventDefault();this.panel.open=!this.panel.open;}},{signal:this.lifecycle.signal});
  }

  update(snapshot:GameSnapshot,events:readonly GameEvent[]):void {
    for(const event of events) {if(event.hit) this.recentHits.push(event);}
    if(this.recentHits.length>8) this.recentHits.splice(0,this.recentHits.length-8);
    this.overlay.record(events);
    if(!this.panel.open||performance.now()-this.lastDisplay<500) return;
    this.lastDisplay=performance.now();
    this.panel.querySelector('pre')!.textContent=JSON.stringify({tick:snapshot.time.tick,phase:snapshot.phase,recordedSteps:this.options.recorder.length,hits:this.recentHits.map(event=>event.hit),diagnostics:this.options.diagnostics(),baselines:this.baselines},null,2);
  }

  private scenario():BattleScenario {
    const enemy=(this.panel.querySelector('[name="enemy"]') as HTMLSelectElement).value as BattleScenario['enemy'];
    const weapon=(this.panel.querySelector('[name="weapon"]') as HTMLSelectElement).value as BattleScenario['weapon'];
    const count=Number((this.panel.querySelector('[name="count"]') as HTMLInputElement).value);
    return {enemy,weapon,count:Number.isFinite(count)?count:1};
  }

  private readonly click=(event:MouseEvent):void=>{
    const button=event.target instanceof Element?event.target.closest<HTMLButtonElement>('[data-dev]'):null;
    if(!button) return;
    const seed=Number((this.panel.querySelector('[name="seed"]') as HTMLInputElement).value)>>>0;
    this.panel.querySelector('[role="status"]')!.textContent='';
    void this.execute(button.dataset.dev!,seed).catch(error=>{this.panel.querySelector('[role="status"]')!.textContent=String(error);});
  };

  private async execute(action:string,seed:number):Promise<void> {
    switch(action) {
      case 'battle': {
        const scenario=this.scenario();await this.options.reset({seed,configure:run=>configureBattle(run,scenario),record:scenario});break;
      }
      case 'record':await this.options.reset({seed});break;
      case 'stop':this.lastTape=this.options.recorder.export();this.options.recorder.stop();this.options.action({type:'pause'});break;
      case 'replay':await this.replay();break;
      case 'export':this.exportTape();break;
      case 'overlay':this.overlay.toggle();break;
      case 'baseline':this.baselines.push(this.options.diagnostics());break;
      case 'context':this.options.renderer.simulateContextLoss();break;
      default:break;
    }
  }

  private async replay():Promise<void> {
    const tape=this.lastTape??this.options.recorder.export();
    if(!tape) throw new Error('请先录制一局。');
    this.lastTape=tape;
    const scenario=tape.scenario as BattleScenario|undefined;
    await this.options.replay(tape,scenario?run=>configureBattle(run,scenario):undefined);
  }

  private exportTape():void {
    const tape=this.lastTape??this.options.recorder.export();
    if(!tape) throw new Error('没有可导出的录制。');
    const url=URL.createObjectURL(new Blob([JSON.stringify(tape)],{type:'application/json'}));
    const link=document.createElement('a');link.href=url;link.download=`hive-replay-${tape.seed}.json`;link.click();URL.revokeObjectURL(url);
  }
  dispose():void {this.lifecycle.abort();this.panel.remove();}
}
