// Retro 8-bit Web Audio API synthesizer — no external audio files required,
// and structured so real audio buffers can be plugged in cleanly later.

class AudioManager {
  private ctx: AudioContext | null = null;
  private muted = false;
  private bgmEnabled = false;
  private bgmTimer: number | null = null;
  private bgmStep = 0;
  private lastMoveTick = 0;

  private ensureContext(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  unlock(): void {
    this.ensureContext();
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopBgm();
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  toggleBgm(): boolean {
    this.bgmEnabled = !this.bgmEnabled;
    if (this.bgmEnabled && !this.muted) {
      this.startBgm();
    } else {
      this.stopBgm();
    }
    return this.bgmEnabled;
  }

  isBgmEnabled(): boolean {
    return this.bgmEnabled;
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType = 'square',
    volume = 0.08,
    delay = 0,
    slideTo?: number
  ): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), now + duration);
    }
    gain.gain.setValueAtTime(volume, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  playMoveTick(): void {
    const now = performance.now();
    if (now - this.lastMoveTick < 140) return;
    this.lastMoveTick = now;
    this.playTone(220, 0.04, 'triangle', 0.035, 0, 260);
  }

  playCoinInserted(): void {
    this.playTone(987.77, 0.07, 'square', 0.08, 0);
    this.playTone(1318.51, 0.18, 'square', 0.08, 0.07);
  }

  playClawClose(): void {
    this.playTone(320, 0.12, 'sawtooth', 0.06, 0, 140);
  }

  playGrabSuccess(): void {
    this.playTone(523.25, 0.09, 'square', 0.08, 0);
    this.playTone(659.25, 0.09, 'square', 0.08, 0.09);
    this.playTone(783.99, 0.14, 'square', 0.08, 0.18);
  }

  playGrabFailed(): void {
    this.playTone(300, 0.12, 'sawtooth', 0.07, 0, 210);
    this.playTone(210, 0.22, 'sawtooth', 0.07, 0.13, 120);
  }

  playPrizeFalling(): void {
    this.playTone(600, 0.22, 'sine', 0.08, 0, 220);
  }

  playCollectionReward(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.playTone(n, 0.12, 'square', 0.08, i * 0.08);
    });
  }

  private startBgm(): void {
    if (this.bgmTimer !== null || typeof window === 'undefined') return;
    const melody = [523, 659, 784, 659, 587, 698, 880, 698, 523, 659, 784, 1046, 784, 659, 523, 0];
    this.bgmTimer = window.setInterval(() => {
      if (this.muted || !this.bgmEnabled) return;
      const freq = melody[this.bgmStep % melody.length];
      this.bgmStep++;
      if (freq > 0) {
        this.playTone(freq, 0.14, 'triangle', 0.03);
      }
    }, 240);
  }

  private stopBgm(): void {
    if (this.bgmTimer !== null && typeof window !== 'undefined') {
      window.clearInterval(this.bgmTimer);
      this.bgmTimer = null;
    }
  }
}

export const audioManager = new AudioManager();
