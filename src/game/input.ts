import { ControlInput } from '../physics/types';

export interface InputActions {
  toggleHeadlights: boolean;
  toggleDayNight: boolean;
  cycleCamera: boolean;
  toggleTelemetry: boolean;
  toggleTuning: boolean;
  resetStart: boolean;
  resetOnTrack: boolean;
  shiftUp: boolean;
  shiftDown: boolean;
  toggleMute: boolean;
}

export class InputManager {
  private keys = new Set<string>();
  private queuedActions: InputActions = this.emptyActions();
  private prevGamepadButtons: boolean[] = [];
  public gamepadConnected = false;

  constructor(onAnyInteraction?: () => void) {
    window.addEventListener('keydown', (e) => {
      // Allow typing cleanly inside Tuning Panel number / JSON inputs without triggering driving controls!
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'SELECT' || target.tagName === 'TEXTAREA' ||
          (target.tagName === 'INPUT' && (target as HTMLInputElement).type !== 'range'))
      ) {
        return;
      }
      if (onAnyInteraction) onAnyInteraction();
      const code = e.code;
      if (
        ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)
      ) {
        e.preventDefault();
      }
      if (!this.keys.has(code)) {
        if (code === 'KeyH') this.queuedActions.toggleHeadlights = true;
        if (code === 'KeyL') this.queuedActions.toggleDayNight = true;
        if (code === 'KeyC') this.queuedActions.cycleCamera = true;
        if (code === 'KeyT') this.queuedActions.toggleTelemetry = true;
        if (code === 'KeyP') this.queuedActions.toggleTuning = true;
        if (code === 'KeyR') this.queuedActions.resetStart = true;
        if (code === 'Backspace') this.queuedActions.resetOnTrack = true;
        if (code === 'KeyE') this.queuedActions.shiftUp = true;
        if (code === 'KeyQ') this.queuedActions.shiftDown = true;
        if (code === 'KeyM') this.queuedActions.toggleMute = true;
      }
      this.keys.add(code);
    });

    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });

    window.addEventListener('blur', () => {
      this.keys.clear();
    });

    window.addEventListener('gamepadconnected', () => {
      this.gamepadConnected = true;
    });
    window.addEventListener('gamepaddisconnected', () => {
      this.gamepadConnected = false;
    });
  }

  private emptyActions(): InputActions {
    return {
      toggleHeadlights: false,
      toggleDayNight: false,
      cycleCamera: false,
      toggleTelemetry: false,
      toggleTuning: false,
      resetStart: false,
      resetOnTrack: false,
      shiftUp: false,
      shiftDown: false,
      toggleMute: false,
    };
  }

  public consumeActions(): InputActions {
    const out = { ...this.queuedActions };
    this.queuedActions = this.emptyActions();
    return out;
  }

  public readControls(): ControlInput {
    let throttle = this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0;
    let brake = this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0;
    let steerLeft = this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0;
    let steerRight = this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0;
    let steer = steerRight - steerLeft;
    let handbrake = this.keys.has('Space') ? 1 : 0;
    let clutch = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 1 : 0;

    // Poll Gamepad API for smooth analog triggers & steering!
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    const pad = pads[0];
    if (pad) {
      this.gamepadConnected = true;
      const deadzone = (v: number, dz = 0.08) =>
        Math.abs(v) < dz ? 0 : (Math.sign(v) * (Math.abs(v) - dz)) / (1 - dz);

      const stickX = deadzone(pad.axes[0] ?? 0);
      if (Math.abs(stickX) > 0.01) steer = stickX;

      const rt = pad.buttons[7]?.value ?? 0;
      const lt = pad.buttons[6]?.value ?? 0;
      if (rt > 0.05) throttle = Math.max(throttle, rt);
      if (lt > 0.05) brake = Math.max(brake, lt);

      if (pad.buttons[0]?.pressed || pad.buttons[2]?.pressed) handbrake = 1; // A / X
      if (pad.buttons[1]?.pressed) clutch = 1; // B = Clutch kick

      const edgePressed = (idx: number) => {
        const now = Boolean(pad.buttons[idx]?.pressed);
        const prev = Boolean(this.prevGamepadButtons[idx]);
        return now && !prev;
      };
      if (edgePressed(5)) this.queuedActions.shiftUp = true;     // RB
      if (edgePressed(4)) this.queuedActions.shiftDown = true;   // LB
      if (edgePressed(3)) this.queuedActions.cycleCamera = true; // Y
      if (edgePressed(8)) this.queuedActions.toggleHeadlights = true; // Select/Share

      this.prevGamepadButtons = pad.buttons.map((b) => b.pressed);
    }

    return { throttle, brake, steer, handbrake, clutch };
  }
}
