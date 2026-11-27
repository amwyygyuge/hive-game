import type { InputFrame, Vec2, WeaponId } from '../contracts';
import { DEFAULT_BINDINGS, type KeyBindings } from './Preferences';

const KEY = {...DEFAULT_BINDINGS,pause:'Escape',map:'Tab'} as const;
const WEAPON_KEYS: Record<string, WeaponId> = {
  Digit1: 'pistol', Digit2: 'smg', Digit3: 'shotgun', Digit4: 'pulse', Digit5: 'rocket',
};
const PRIMARY_BUTTON = 0;

interface InputCallbacks {
  pause: () => void;
  toggleMap: () => void;
  equip: (id: WeaponId) => void;
  blur: () => void;
}

export class InputController {
  private readonly held = new Set<string>();
  private readonly pressed = new Set<string>();
  private readonly pointer = { x: window.innerWidth / 2, y: window.innerHeight / 2 };
  private readonly lifecycle = new AbortController();
  private isFiring = false;
  private readonly keys:KeyBindings & {pause:string;map:string}={...KEY};

  constructor(private readonly canvas: HTMLElement, private readonly callbacks: InputCallbacks) {
    const options = { signal: this.lifecycle.signal };
    window.addEventListener('keydown', this.pressKey, options);
    window.addEventListener('keyup', this.releaseKey, options);
    window.addEventListener('pointermove', this.movePointer, options);
    canvas.addEventListener('pointerdown', this.pressPointer, options);
    window.addEventListener('pointerup', this.releasePointer, options);
    window.addEventListener('blur', this.loseFocus, options);
    document.addEventListener('visibilitychange', this.changeVisibility, options);
    canvas.addEventListener('contextmenu', (event) => event.preventDefault(), options);
  }

  setBindings(bindings:KeyBindings):void {this.clear();Object.assign(this.keys,bindings);}

  readFrame(aimFromScreen: (x: number, y: number) => Vec2): InputFrame {
    const frame: InputFrame = {
      moveX: Number(this.held.has(this.keys.right)) - Number(this.held.has(this.keys.left)),
      moveZ: Number(this.held.has(this.keys.down)) - Number(this.held.has(this.keys.up)),
      aim: aimFromScreen(this.pointer.x, this.pointer.y), isFiring: this.isFiring,
      dash: this.pressed.has(this.keys.dash), reload: this.pressed.has(this.keys.reload),
      interact: this.pressed.has(this.keys.interact), execute: this.pressed.has(this.keys.execute),
      adrenaline: this.pressed.has(this.keys.adrenaline),
    };
    this.pressed.clear();
    return frame;
  }

  clear(): void {
    this.held.clear();
    this.pressed.clear();
    this.isFiring = false;
  }

  dispose(): void {
    this.lifecycle.abort();
    this.clear();
  }

  private readonly pressKey = (event: KeyboardEvent): void => {
    const target = event.target;
    const isFormControl = target instanceof HTMLInputElement || target instanceof HTMLSelectElement;
    const isButtonActivation = target instanceof HTMLButtonElement && event.code === 'Space';
    if (isFormControl || isButtonActivation || (!Object.values(this.keys).includes(event.code)&&!WEAPON_KEYS[event.code])) return;
    event.preventDefault();
    if (event.repeat) return;
    switch (event.code) {
      case KEY.pause: this.callbacks.pause(); return;
      case KEY.map: this.callbacks.toggleMap(); return;
      default: this.pressGameplayKey(event.code);
    }
  };

  private pressGameplayKey(code: string): void {
    const weapon = WEAPON_KEYS[code];
    if (weapon) {
      this.callbacks.equip(weapon);
      return;
    }
    this.held.add(code);
    this.pressed.add(code);
  }

  private readonly releaseKey = (event: KeyboardEvent): void => {
    this.held.delete(event.code);
  };

  private readonly movePointer = (event: PointerEvent): void => {
    this.pointer.x = event.clientX;
    this.pointer.y = event.clientY;
  };

  private readonly pressPointer = (event: PointerEvent): void => {
    if (event.button !== PRIMARY_BUTTON) return;
    this.isFiring = true;
    this.canvas.focus({ preventScroll: true });
  };

  private readonly releasePointer = (): void => { this.isFiring = false; };

  private readonly loseFocus = (): void => {
    this.clear();
    this.callbacks.blur();
  };

  private readonly changeVisibility = (): void => {
    if (document.hidden) this.loseFocus();
  };
}
