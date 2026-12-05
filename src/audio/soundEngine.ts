import { CarTelemetry } from '../physics/carPhysics';

/**
 * Procedural Web Audio Engine for Initial D AE86:
 * - Multi-harmonic 4A-GE 4-cylinder twin-cam intake & exhaust synth (7.8k / 11k RPM)
 * - Slip-driven tire screech synthesizer
 * - Iconic AE86 105 km/h over-speed warning chime
 * - Exhaust backfire pops & guardrail scrape impact
 * - Optional toggleable 148 BPM Touge synth pulse
 */
export class TougeSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // 4A-GE Engine voices
  private osc1: OscillatorNode | null = null;
  private osc2: OscillatorNode | null = null;
  private oscSub: OscillatorNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private engineGain: GainNode | null = null;

  // Tire screech noise + resonant peak
  private screechFilter: BiquadFilterNode | null = null;
  private screechGain: GainNode | null = null;

  // State
  public enabled = true;
  public eurobeatEnabled = false;
  private initialized = false;
  private chimeTimer = 0;
  private lastBackfire = 0;
  private lastImpact = 0;
  private beatAccum = 0;
  private beatStep = 0;

  public unlock() {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    const master = ctx.createGain();
    master.gain.value = this.enabled ? 0.36 : 0.0;
    master.connect(ctx.destination);
    this.masterGain = master;

    // 1. 4A-GE Engine Synth (sawtooth + harmonic + sub through resonant exhaust filter)
    const engFilter = ctx.createBiquadFilter();
    engFilter.type = 'lowpass';
    engFilter.frequency.value = 380;
    engFilter.Q.value = 2.6;

    const engGain = ctx.createGain();
    engGain.gain.value = 0.22;

    const osc1 = ctx.createOscillator();
    osc1.type = 'sawtooth';
    osc1.frequency.value = 40;

    const osc2 = ctx.createOscillator();
    osc2.type = 'triangle';
    osc2.frequency.value = 80;

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.value = 20;

    const g1 = ctx.createGain();
    g1.gain.value = 0.55;
    const g2 = ctx.createGain();
    g2.gain.value = 0.32;
    const gSub = ctx.createGain();
    gSub.gain.value = 0.45;

    osc1.connect(g1).connect(engFilter);
    osc2.connect(g2).connect(engFilter);
    oscSub.connect(gSub).connect(engFilter);
    engFilter.connect(engGain).connect(master);

    osc1.start();
    osc2.start();
    oscSub.start();

    this.osc1 = osc1;
    this.osc2 = osc2;
    this.oscSub = oscSub;
    this.engineFilter = engFilter;
    this.engineGain = engGain;

    // 2. Tire Screech Synth (looped noise buffer -> narrow resonant bandpass)
    const bufLen = ctx.sampleRate * 2;
    const noiseBuf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
    const data = noiseBuf.getChannelData(0);
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    const scFilter = ctx.createBiquadFilter();
    scFilter.type = 'bandpass';
    scFilter.frequency.value = 1050;
    scFilter.Q.value = 7.5;

    const scGain = ctx.createGain();
    scGain.gain.value = 0.0;

    noiseSrc.connect(scFilter).connect(scGain).connect(master);
    noiseSrc.start();

    this.screechFilter = scFilter;
    this.screechGain = scGain;
    this.initialized = true;
  }

  public setEnabled(val: boolean) {
    this.enabled = val;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(val ? 0.36 : 0.0, this.ctx.currentTime, 0.04);
    }
  }

  public update(dt: number, tel: CarTelemetry, throttle: number) {
    if (!this.initialized || !this.ctx || !this.enabled) return;
    if (this.ctx.state === 'suspended') return;

    const now = this.ctx.currentTime;

    // 4-cylinder 4-stroke firing frequency: 2 firings per rev = rpm / 30 Hz
    const f0 = Math.max(24, tel.rpm / 30);
    this.osc1!.frequency.setTargetAtTime(f0, now, 0.025);
    this.osc2!.frequency.setTargetAtTime(f0 * 2.0, now, 0.025);
    this.oscSub!.frequency.setTargetAtTime(f0 * 0.5, now, 0.025);

    const rpmNorm = Math.min(1.1, tel.rpm / tel.redlineRpm);
    // Open filter brightness with throttle + high-RPM 4A-GE intake scream!
    const cutoff = 220 + rpmNorm * 1450 + throttle * 950;
    this.engineFilter!.frequency.setTargetAtTime(cutoff, now, 0.03);
    const engVol = 0.14 + rpmNorm * 0.16 + throttle * 0.12;
    this.engineGain!.gain.setTargetAtTime(engVol, now, 0.03);

    // Tire screech driven by average skid intensity of all 4 tires
    const maxSkid = Math.max(...tel.wheels.map((w) => w.skidIntensity));
    const avgSkid = tel.wheels.reduce((s, w) => s + w.skidIntensity, 0) * 0.25;
    const screechAmt = Math.min(1, maxSkid * 0.65 + avgSkid * 0.55);
    const driftPitch = 820 + Math.min(600, Math.abs(tel.driftAngleDeg) * 9 + tel.speedKmh * 2.2);
    this.screechFilter!.frequency.setTargetAtTime(driftPitch, now, 0.04);
    this.screechGain!.gain.setTargetAtTime(screechAmt * 0.28, now, 0.04);

    // Iconic AE86 105 km/h chime ("Ding-Dong!")
    if (tel.overSpeedChime) {
      this.chimeTimer -= dt;
      if (this.chimeTimer <= 0) {
        this.playChime();
        this.chimeTimer = 0.72;
      }
    } else {
      this.chimeTimer = 0.15;
    }

    // Exhaust backfire pop on high-RPM lift / downshift
    if (tel.backfirePulse > 0.7 && this.lastBackfire <= 0.7) {
      this.playBackfirePop();
    }
    this.lastBackfire = tel.backfirePulse;

    // Guardrail metallic impact thud
    if (tel.guardrailImpact > 0.3 && this.lastImpact <= 0.3) {
      this.playImpact(tel.guardrailImpact);
    }
    this.lastImpact = tel.guardrailImpact;

    // Optional 148 BPM Touge Eurobeat Synth Bassline!
    if (this.eurobeatEnabled) {
      const sixteenth = 60 / 148 / 4;
      this.beatAccum += dt;
      if (this.beatAccum >= sixteenth) {
        this.beatAccum -= sixteenth;
        this.playEurobeatStep(this.beatStep);
        this.beatStep = (this.beatStep + 1) % 16;
      }
    }
  }

  private playChime() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1046.5, now); // C6 bell tone
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.3);
  }

  private playBackfirePop() {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.08);
    g.gain.setValueAtTime(0.45, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  private playImpact(intensity: number) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(110, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.16);
    g.gain.setValueAtTime(Math.min(0.5, intensity * 0.45), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    osc.connect(g).connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.2);
  }

  private playEurobeatStep(step: number) {
    if (!this.ctx || !this.masterGain) return;
    const now = this.ctx.currentTime;
    // Kick on every 4 steps
    if (step % 4 === 0) {
      const k = this.ctx.createOscillator();
      const kg = this.ctx.createGain();
      k.type = 'sine';
      k.frequency.setValueAtTime(135, now);
      k.frequency.exponentialRampToValueAtTime(42, now + 0.09);
      kg.gain.setValueAtTime(0.22, now);
      kg.gain.exponentialRampToValueAtTime(0.001, now + 0.11);
      k.connect(kg).connect(this.masterGain);
      k.start(now);
      k.stop(now + 0.12);
    }
    // Octave Eurobeat bassline on off-beats (A minor / D minor / F / E)
    if (step % 2 === 1) {
      const notes = [55.0, 110.0, 65.41, 130.8, 73.42, 146.8, 82.41, 164.8];
      const freq = notes[Math.floor(step / 2) % notes.length];
      const b = this.ctx.createOscillator();
      const bf = this.ctx.createBiquadFilter();
      const bg = this.ctx.createGain();
      b.type = 'sawtooth';
      b.frequency.setValueAtTime(freq, now);
      bf.type = 'lowpass';
      bf.frequency.setValueAtTime(750, now);
      bg.gain.setValueAtTime(0.11, now);
      bg.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      b.connect(bf).connect(bg).connect(this.masterGain);
      b.start(now);
      b.stop(now + 0.1);
    }
  }
}
