export type SfxName =
  | 'click'
  | 'tick'
  | 'jump'
  | 'kick'
  | 'bounceFloor'
  | 'bounceWall'
  | 'bounceNet'
  | 'power'
  | 'point'
  | 'wheelWin'
  | 'victory';

export type MusicMode = 'menu' | 'match';

interface ExtendedAudioContext extends AudioContext {
  _comp?: DynamicsCompressorNode;
  _noiseBuf?: AudioBuffer;
}

// Gentle warm chord progressions (MIDI note numbers)
const MENU_CHORDS: number[][] = [
  [53, 57, 60, 64], // Fmaj7
  [52, 55, 59, 62], // Em7
  [50, 53, 57, 60], // Dm7
  [48, 52, 55, 59], // Cmaj7
];

const MENU_ARP: (number | null)[] = [
  69, 72, 76, 72, 74, 72, 69, null,
  67, 71, 74, 71, 72, 71, 67, null,
  65, 69, 72, 69, 71, 69, 65, null,
  64, 67, 71, 67, 72, 67, 64, null,
];

const MATCH_CHORDS: number[][] = [
  [48, 55, 60, 64], // C
  [45, 52, 57, 60], // Am
  [41, 48, 53, 57], // F
  [43, 50, 55, 59], // G
];

const MATCH_MELODY: (number | null)[] = [
  72, null, 76, 79, null, 76, 74, null,
  69, null, 72, 76, null, 72, 71, null,
  69, null, 72, 77, null, 76, 72, null,
  74, null, 71, 67, null, 69, 71, null,
];

const MATCH_BASS: (number | null)[] = [
  48, null, 48, null, 55, null, 48, null,
  45, null, 45, null, 52, null, 45, null,
  41, null, 41, null, 48, null, 41, null,
  43, null, 43, null, 50, null, 43, null,
];

function midiToHz(m: number): number {
  return 440 * Math.pow(2, (m - 69) / 12);
}

class SoundEngine {
  private ctx: ExtendedAudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicBus: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private musicDuckGain: GainNode | null = null;

  private muted = false;
  private musicMuted = false;
  private unlocked = false;
  private lastPlayed: Record<string, number> = {};

  private musicMode: MusicMode = 'menu';
  private musicStep = 0;
  private musicTimer: number | null = null;
  private pageHidden = false;
  private duckTimeout: number | null = null;

  private canPlay(key: string, minGapMs: number): boolean {
    const now = performance.now();
    const prev = this.lastPlayed[key] || 0;
    if (now - prev < minGapMs) return false;
    this.lastPlayed[key] = now;
    return true;
  }

  private getTargetMusicGain(): number {
    if (this.muted || this.musicMuted || this.pageHidden) return 0;
    // Deliberately soft so every kick, bounce, click, and goal SFX pops cleanly above the music
    return this.musicMode === 'match' ? 0.14 : 0.16;
  }

  private ensureContext(): ExtendedAudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      try {
        const ctx = new AudioCtx() as ExtendedAudioContext;
        const comp = ctx.createDynamicsCompressor();
        comp.threshold.value = -14;
        comp.knee.value = 18;
        comp.ratio.value = 6;
        const gain = ctx.createGain();
        gain.gain.value = this.muted ? 0 : 0.88;
        comp.connect(gain);
        gain.connect(ctx.destination);
        ctx._comp = comp;

        // Warm low-pass music sub-bus with dedicated ducking gain so it never covers SFX
        const musicFilter = ctx.createBiquadFilter();
        musicFilter.type = 'lowpass';
        musicFilter.frequency.value = 2100;
        musicFilter.Q.value = 0.7;

        const musicDuck = ctx.createGain();
        musicDuck.gain.value = 1.0;

        const musicBus = ctx.createGain();
        musicBus.gain.value = this.getTargetMusicGain();

        musicFilter.connect(musicDuck);
        musicDuck.connect(musicBus);
        musicBus.connect(gain);

        this.musicFilter = musicFilter;
        this.musicDuckGain = musicDuck;
        this.musicBus = musicBus;

        const sampleCount = Math.floor(ctx.sampleRate * 0.12);
        const buf = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < sampleCount; i++) {
          data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (sampleCount * 0.35));
        }
        ctx._noiseBuf = buf;

        this.ctx = ctx;
        this.masterGain = gain;
      } catch {
        return null;
      }
    }
    return this.ctx;
  }

  public unlock() {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended' && !this.pageHidden) {
      ctx.resume().catch(() => {});
    }
    if (!this.unlocked) {
      try {
        const buf = ctx.createBuffer(1, 1, 22050);
        const src = ctx.createBufferSource();
        src.buffer = buf;
        src.connect(ctx.destination);
        src.start(0);
        this.unlocked = true;
      } catch {
        // ignore unlock race
      }
    }
    this.startMusicLoop();
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public isMusicMuted(): boolean {
    return this.musicMuted;
  }

  public setPageHidden(hidden: boolean) {
    this.pageHidden = hidden;
    if (!this.ctx || !this.musicBus) return;
    const now = this.ctx.currentTime;
    this.musicBus.gain.cancelScheduledValues(now);
    this.musicBus.gain.setTargetAtTime(this.getTargetMusicGain(), now, 0.08);
    if (hidden) {
      this.stopMusicLoop();
    } else if (this.unlocked) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      this.startMusicLoop();
    }
  }

  public setMusicMode(mode: MusicMode) {
    if (this.musicMode === mode) return;
    this.musicMode = mode;
    this.musicStep = 0;
    if (this.ctx && this.musicBus && this.musicFilter) {
      const now = this.ctx.currentTime;
      this.musicBus.gain.cancelScheduledValues(now);
      this.musicBus.gain.setTargetAtTime(this.getTargetMusicGain(), now, 0.25);
      this.musicFilter.frequency.setTargetAtTime(mode === 'match' ? 2350 : 1850, now, 0.25);
    }
    if (this.unlocked && !this.pageHidden) {
      this.restartMusicLoop();
    }
  }

  public toggleMute(): boolean {
    this.unlock();
    this.muted = !this.muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.muted ? 0 : 0.88, this.ctx.currentTime, 0.03);
    }
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.getTargetMusicGain(), this.ctx.currentTime, 0.05);
    }
    if (!this.muted) this.play('click');
    return this.muted;
  }

  public toggleMusic(): boolean {
    this.unlock();
    this.musicMuted = !this.musicMuted;
    if (this.musicBus && this.ctx) {
      this.musicBus.gain.setTargetAtTime(this.getTargetMusicGain(), this.ctx.currentTime, 0.08);
    }
    if (!this.muted) this.play('click');
    return this.musicMuted;
  }

  private duckMusic(amount = 0.45, holdMs = 160) {
    if (!this.ctx || !this.musicDuckGain || this.muted || this.musicMuted) return;
    const now = this.ctx.currentTime;
    this.musicDuckGain.gain.cancelScheduledValues(now);
    this.musicDuckGain.gain.setTargetAtTime(amount, now, 0.015);
    if (this.duckTimeout !== null) window.clearTimeout(this.duckTimeout);
    this.duckTimeout = window.setTimeout(() => {
      if (this.ctx && this.musicDuckGain) {
        this.musicDuckGain.gain.setTargetAtTime(1.0, this.ctx.currentTime, 0.18);
      }
    }, holdMs);
  }

  private restartMusicLoop() {
    this.stopMusicLoop();
    this.startMusicLoop();
  }

  private stopMusicLoop() {
    if (this.musicTimer !== null) {
      window.clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  private startMusicLoop() {
    if (this.musicTimer !== null || this.pageHidden || !this.ctx || !this.musicFilter) return;
    // Menu: dreamy 96 BPM eighth-notes (~312ms). Match: playful bouncy 112 BPM eighth-notes (~268ms)
    const stepMs = this.musicMode === 'match' ? 268 : 312;
    this.musicTimer = window.setInterval(() => {
      this.playMusicStep();
    }, stepMs);
    this.playMusicStep();
  }

  private playMusicNote(
    freq: number,
    type: OscillatorType,
    duration: number,
    vol: number,
    detuneCents = 0
  ) {
    if (!this.ctx || !this.musicFilter) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (detuneCents) osc.detune.value = detuneCents;
    g.gain.setValueAtTime(0.0008, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.018);
    g.gain.exponentialRampToValueAtTime(0.0008, now + duration);
    osc.connect(g);
    g.connect(this.musicFilter);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  private playSoftHat(vol: number) {
    if (!this.ctx || !this.ctx._noiseBuf || !this.musicFilter) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.ctx._noiseBuf;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 5200;
    const g = this.ctx.createGain();
    g.gain.value = vol;
    src.connect(hp);
    hp.connect(g);
    g.connect(this.musicFilter);
    src.start(0, 0, 0.045);
  }

  private playMusicStep() {
    if (this.muted || this.musicMuted || this.pageHidden) return;
    if (!this.ctx || this.ctx.state !== 'running') return;

    const s = this.musicStep % 32;
    this.musicStep++;

    if (this.musicMode === 'menu') {
      // Soft dreamy chord pad every 8 steps (1 bar)
      if (s % 8 === 0) {
        const chord = MENU_CHORDS[Math.floor(s / 8) % MENU_CHORDS.length];
        chord.forEach((n, i) => {
          this.playMusicNote(midiToHz(n), 'sine', 2.35, i === 0 ? 0.16 : 0.11, (i - 1.5) * 4);
        });
      }
      // Gentle kalimba/marimba sparkle arpeggio
      const arpNote = MENU_ARP[s];
      if (arpNote !== null) {
        this.playMusicNote(midiToHz(arpNote), 'triangle', 0.34, 0.12);
      }
    } else {
      // Match mode: upbeat, light, bouncy arcade groove that stays nicely underneath SFX
      if (s % 8 === 0) {
        const chord = MATCH_CHORDS[Math.floor(s / 8) % MATCH_CHORDS.length];
        chord.forEach((n, i) => {
          this.playMusicNote(midiToHz(n), 'sine', 1.65, i === 0 ? 0.11 : 0.075, (i - 1.5) * 3);
        });
      }
      const bassNote = MATCH_BASS[s];
      if (bassNote !== null) {
        this.playMusicNote(midiToHz(bassNote), 'triangle', 0.24, 0.16);
      }
      const melNote = MATCH_MELODY[s];
      if (melNote !== null) {
        this.playMusicNote(midiToHz(melNote), 'sine', 0.26, 0.11);
      }
      // Subtle off-beat shaker/hat shimmer
      if (s % 2 === 1) {
        this.playSoftHat(s % 4 === 3 ? 0.055 : 0.032);
      }
    }
  }

  private tone(freq: number, type: OscillatorType, duration: number, vol = 0.28, slideTo?: number) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || ctx.state === 'closed') return;
    if (ctx.state === 'suspended' && !this.pageHidden) ctx.resume().catch(() => {});
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(Math.max(25, freq), now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(25, slideTo), now + duration);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx._comp || ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.015);
  }

  private noiseHit(duration = 0.08, vol = 0.25, filterFreq = 900) {
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (!ctx || !ctx._noiseBuf) return;
    const src = ctx.createBufferSource();
    src.buffer = ctx._noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    const gain = ctx.createGain();
    gain.gain.value = vol;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx._comp || ctx.destination);
    src.start(0, 0, Math.min(0.12, duration));
  }

  public play(name: SfxName, arg?: number) {
    switch (name) {
      case 'click':
        this.tone(660, 'sine', 0.07, 0.24, 920);
        break;
      case 'tick':
        if (!this.canPlay('tick', 28)) return;
        this.tone(980, 'triangle', 0.035, 0.17, 480);
        break;
      case 'jump':
        if (!this.canPlay('jump', 80)) return;
        this.tone(250, 'sine', 0.15, 0.26, 590);
        break;
      case 'kick': {
        if (!this.canPlay('kick', 55)) return;
        const grade = arg ?? 1;
        this.duckMusic(0.55, 110);
        const f = grade === 3 ? 220 : grade === 2 ? 185 : 155;
        this.tone(f, 'triangle', 0.14, 0.44, 50);
        this.noiseHit(0.07, 0.28 + grade * 0.08, 750 + grade * 300);
        this.tone(420 * (0.7 + grade * 0.25), 'sine', 0.09, 0.18, 200);
        break;
      }
      case 'bounceFloor':
        if (!this.canPlay('bounceFloor', 55)) return;
        this.tone(340, 'sine', 0.09, 0.28, 150);
        this.noiseHit(0.04, 0.15, 1100);
        break;
      case 'bounceWall':
        if (!this.canPlay('bounceWall', 55)) return;
        this.tone(210, 'triangle', 0.08, 0.22, 95);
        this.noiseHit(0.05, 0.16, 650);
        break;
      case 'bounceNet':
        if (!this.canPlay('bounceNet', 60)) return;
        this.tone(270, 'sawtooth', 0.09, 0.16, 130);
        break;
      case 'power':
        this.duckMusic(0.42, 220);
        this.tone(440, 'sine', 0.15, 0.28, 880);
        setTimeout(() => this.tone(660, 'triangle', 0.2, 0.28, 1240), 65);
        break;
      case 'point':
        this.duckMusic(0.32, 420);
        this.tone(523, 'triangle', 0.13, 0.30);
        setTimeout(() => this.tone(659, 'triangle', 0.15, 0.30), 85);
        setTimeout(() => this.tone(784, 'triangle', 0.26, 0.32), 170);
        break;
      case 'wheelWin':
        this.duckMusic(0.38, 340);
        [523, 659, 784, 1046].forEach((f, i) =>
          setTimeout(() => this.tone(f, 'sine', 0.16, 0.28), i * 70)
        );
        break;
      case 'victory':
        this.duckMusic(0.22, 950);
        [523, 659, 784, 1046, 1318].forEach((f, i) =>
          setTimeout(() => this.tone(f, 'triangle', 0.28, 0.34), i * 105)
        );
        break;
    }
  }
}

export const SFX = new SoundEngine();
