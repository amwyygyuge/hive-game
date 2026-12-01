import { DEFAULT_BINDINGS, type BindingAction, type Preferences } from '../app/Preferences';

const LABELS:Record<BindingAction,string>={up:'向上',down:'向下',left:'向左',right:'向右',dash:'冲刺',reload:'换弹',interact:'交互',execute:'处决',adrenaline:'肾上腺素'};

export class PreferencePanel {
  private readonly panel=document.createElement('section');
  private readonly button=document.createElement('button');
  private readonly lifecycle=new AbortController();
  constructor(private readonly options:{root:HTMLElement;preferences:Preferences;apply:()=>void;pause:()=>void}) {
    this.button.className='icon-button';this.button.textContent='设置';this.button.setAttribute('aria-expanded','false');
    options.root.querySelector('.header-actions')?.append(this.button);
    this.panel.className='preferences-panel';this.panel.hidden=true;this.panel.setAttribute('aria-label','游戏设置');
    this.panel.innerHTML=`<h2>画面与操作</h2><label>画质 <select name="quality"><option value="high">高 · 阴影 + 泛光 + 调色</option><option value="low">低 · 无动态阴影</option></select></label><label><input name="shake" type="checkbox"> 镜头震动与击杀停顿</label><label><input name="warnings" type="checkbox"> 攻击预警可视化</label><label><input name="sound-cues" type="checkbox"> 声音可视化</label><label><input name="reduced-motion" type="checkbox"> 减少动态效果</label><p>点击键位框，再按新键。Esc / Tab / 1–5 保留。</p><div class="bindings">${Object.keys(DEFAULT_BINDINGS).map(action=>`<label>${LABELS[action as BindingAction]}<input readonly data-binding="${action}" aria-label="${LABELS[action as BindingAction]}键位"></label>`).join('')}</div><p role="status"></p><button class="text-button" data-close>关闭设置</button>`;
    options.root.append(this.panel);this.sync();
    const signal=this.lifecycle.signal;
    this.button.addEventListener('click',()=>{this.panel.hidden=!this.panel.hidden;this.button.setAttribute('aria-expanded',String(!this.panel.hidden));if(!this.panel.hidden) options.pause();},{signal});
    this.panel.querySelector('[data-close]')?.addEventListener('click',()=>{this.panel.hidden=true;this.button.setAttribute('aria-expanded','false');},{signal});
    this.panel.addEventListener('change',this.change,{signal});this.panel.addEventListener('keydown',this.bind,{signal});
  }

  private sync():void {
    (this.panel.querySelector('[name="quality"]') as HTMLSelectElement).value=this.options.preferences.value.quality;
    (this.panel.querySelector('[name="shake"]') as HTMLInputElement).checked=this.options.preferences.value.screenShake;
    (this.panel.querySelector('[name="warnings"]') as HTMLInputElement).checked=this.options.preferences.value.showWarnings;
    (this.panel.querySelector('[name="reduced-motion"]') as HTMLInputElement).checked=this.options.preferences.value.reducedMotion;
    (this.panel.querySelector('[name="sound-cues"]') as HTMLInputElement).checked=this.options.preferences.value.showSoundCues;
    for(const input of this.panel.querySelectorAll<HTMLInputElement>('[data-binding]')) input.value=this.options.preferences.value.keys[input.dataset.binding as BindingAction];
    this.panel.querySelector('[role="status"]')!.textContent=this.options.preferences.error;
  }

  private readonly bind=(event:KeyboardEvent):void=>{
    const input=event.target;
    if(!(input instanceof HTMLInputElement)||!input.dataset.binding) return;
    event.preventDefault();event.stopPropagation();
    this.options.preferences.setBinding(input.dataset.binding as BindingAction,event.code);this.sync();this.options.apply();
  };

  private readonly change=():void=>{
    const quality=(this.panel.querySelector('[name="quality"]') as HTMLSelectElement).value;
    this.options.preferences.value.quality=quality==='low'?'low':'high';
    this.options.preferences.value.screenShake=(this.panel.querySelector('[name="shake"]') as HTMLInputElement).checked;
    this.options.preferences.value.showWarnings=(this.panel.querySelector('[name="warnings"]') as HTMLInputElement).checked;
    this.options.preferences.value.reducedMotion=(this.panel.querySelector('[name="reduced-motion"]') as HTMLInputElement).checked;
    this.options.preferences.value.showSoundCues=(this.panel.querySelector('[name="sound-cues"]') as HTMLInputElement).checked;
    this.options.preferences.save();this.options.apply();this.sync();
  };
  dispose():void {this.lifecycle.abort();this.panel.remove();this.button.remove();}
}
