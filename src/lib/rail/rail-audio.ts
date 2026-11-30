/**
 * Synthesized Web Audio API engine for the Random Ride Departure Board.
 * Zero external asset dependencies; gracefully no-ops when muted or blocked.
 */
class RailAudioEngine {
  private ctx: AudioContext | null = null;
  private isMuted = false;
  private readonly volume = 0.5;

  private getContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    try {
      if (!this.ctx) {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext })
            .webkitAudioContext;
        if (AudioCtx) {
          this.ctx = new AudioCtx();
        }
      }
      if (this.ctx && this.ctx.state === "suspended") {
        this.ctx.resume().catch(() => {});
      }
      return this.ctx;
    } catch {
      return null;
    }
  }

  public setMuted(muted: boolean): void {
    this.isMuted = muted;
  }

  public getMuted(): boolean {
    return this.isMuted;
  }

  public playClick(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(720, now);
      osc.frequency.exponentialRampToValueAtTime(420, now + 0.035);
      gain.gain.setValueAtTime(0.12 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.04);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.045);
    } catch {
      // Ignore audio errors
    }
  }

  /**
   * Crisp split-flap board clack + subtle rising harmonic as routes narrow down.
   */
  public playFlapTick(pitchMultiplier = 1): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const baseFreq = 460 * Math.max(0.75, Math.min(2.2, pitchMultiplier));

      osc.type = "sine";
      osc.frequency.setValueAtTime(baseFreq, now);
      osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.35, now + 0.045);

      gain.gain.setValueAtTime(0.18 * this.volume, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.065);
    } catch {
      // Ignore audio errors
    }
  }

  /**
   * Warm low double-pulse for the 1v1 Final Call showdown.
   */
  public playSignalPulse(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const offsets = [0, 0.16];
      for (const offset of offsets) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.setValueAtTime(110, now + offset);
        osc.frequency.exponentialRampToValueAtTime(62, now + offset + 0.12);
        gain.gain.setValueAtTime(0.32 * this.volume, now + offset);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.14);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + offset);
        osc.stop(now + offset + 0.15);
      }
    } catch {
      // Ignore audio errors
    }
  }

  /**
   * British Rail style 3-tone station announcement chime (E5 -> C5 -> G5).
   */
  public playStationChime(): void {
    if (this.isMuted) return;
    const ctx = this.getContext();
    if (!ctx) return;

    try {
      const now = ctx.currentTime;
      const notes = [
        { freq: 659.25, offset: 0, duration: 0.24 }, // E5
        { freq: 523.25, offset: 0.14, duration: 0.24 }, // C5
        { freq: 783.99, offset: 0.28, duration: 0.48 }, // G5
      ];

      for (const n of notes) {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "triangle";
        osc.frequency.setValueAtTime(n.freq, now + n.offset);
        gain.gain.setValueAtTime(0.001, now + n.offset);
        gain.gain.linearRampToValueAtTime(0.24 * this.volume, now + n.offset + 0.02);
        gain.gain.exponentialRampToValueAtTime(
          0.001,
          now + n.offset + n.duration,
        );
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + n.offset);
        osc.stop(now + n.offset + n.duration + 0.02);
      }
    } catch {
      // Ignore audio errors
    }
  }
}

export const railAudio = new RailAudioEngine();
