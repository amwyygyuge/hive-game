import type { AudioLevels } from '../contracts';

export const DEFAULT_BINDINGS={up:'KeyW',left:'KeyA',down:'KeyS',right:'KeyD',dash:'Space',reload:'KeyR',interact:'KeyE',execute:'KeyF',adrenaline:'KeyQ'} as const;
export type BindingAction=keyof typeof DEFAULT_BINDINGS;
export type KeyBindings=Record<BindingAction,string>;
export interface UserPreferences {audio:AudioLevels;quality:'low'|'high';screenShake:boolean;showWarnings:boolean;showSoundCues:boolean;reducedMotion:boolean;keys:KeyBindings}
const STORAGE_KEY='hive.preferences.v1';
const DEFAULT_AUDIO:AudioLevels={music:0.5,effects:0.7,ambience:0.45,isMuted:false};
const RESERVED=/^(Escape|Tab|Digit[1-5]|F[1-9][0-2]?)$/;

export class Preferences {
  readonly value:UserPreferences={audio:{...DEFAULT_AUDIO},quality:'high',screenShake:true,showWarnings:false,showSoundCues:false,reducedMotion:false,keys:{...DEFAULT_BINDINGS}};
  error='';
  constructor(private readonly storage:Pick<Storage,'getItem'|'setItem'>|null) {this.load();}

  setBinding(action:BindingAction,code:string):boolean {
    const isSupported=/^(Key[A-Z]|Arrow(Up|Down|Left|Right)|Space|ShiftLeft|ControlLeft)$/.test(code);
    if(!isSupported||RESERVED.test(code)||Object.entries(this.value.keys).some(([key,value])=>key!==action&&value===code)) {
      this.error='键位冲突或不支持；Esc、Tab、1–5 保留。';return false;
    }
    this.value.keys[action]=code;this.save();return true;
  }

  save():void {
    try {this.storage?.setItem(STORAGE_KEY,JSON.stringify(this.value));this.error='';}
    catch {this.error='浏览器禁止保存偏好，本次设置仍生效。';}
  }

  private load():void {
    try {
      const raw:unknown=JSON.parse(this.storage?.getItem(STORAGE_KEY)??'null');
      if(!raw||typeof raw!=='object') return;
      const value=raw as Record<string,unknown>;
      this.value.quality=value.quality==='low'?'low':'high';this.value.screenShake=value.screenShake!==false;this.value.showWarnings=value.showWarnings===true;this.value.showSoundCues=value.showSoundCues===true;this.value.reducedMotion=value.reducedMotion===true;
      this.loadAudio(value.audio);this.loadKeys(value.keys);
    } catch {this.error='保存的设置不可用，已使用默认值。';}
  }

  private loadAudio(raw:unknown):void {
    if(!raw||typeof raw!=='object') return;
    const value=raw as Record<string,unknown>;
    for(const channel of ['music','effects','ambience'] as const) {
      const number=value[channel];this.value.audio[channel]=typeof number==='number'&&Number.isFinite(number)?Math.max(0,Math.min(1,number)):DEFAULT_AUDIO[channel];
    }
    this.value.audio.isMuted=value.isMuted===true;
  }

  private loadKeys(raw:unknown):void {
    if(!raw||typeof raw!=='object') return;
    const value=raw as Record<string,unknown>,candidate={...DEFAULT_BINDINGS} as KeyBindings;
    for(const action of Object.keys(DEFAULT_BINDINGS) as BindingAction[]) {
      const code=value[action];
      if(typeof code!=='string'||!/^(Key[A-Z]|Arrow(Up|Down|Left|Right)|Space|ShiftLeft|ControlLeft)$/.test(code)) return;
      candidate[action]=code;
    }
    if(new Set(Object.values(candidate)).size===Object.keys(candidate).length) Object.assign(this.value.keys,candidate);
  }
}

export function getPreferenceStorage():Storage|null {
  try {return window.localStorage;} catch {return null;}
}
