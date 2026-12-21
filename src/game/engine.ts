import {
  BALL_GRAV,
  BALL_R,
  BALL_SPEED_LEVELS,
  BALL_STYLES,
  BOOT_CAPSULE_R,
  BOOT_SCALE,
  BOOT_STYLES,
  BOOT_Y_REST,
  CEIL_Y,
  COURT_STYLES,
  FLOOR_RESTITUTION,
  GROUND_Y,
  NET_H,
  NET_STYLES,
  NET_W,
  NET_X,
  PLAYER_SPEED_LEVELS,
  WALL_L,
  WALL_R,
  WALL_RESTITUTION,
  WORLD_W,
  drawRoundRectPath,
  shuffleCardIds,
  type GameConfig,
  type GameMode,
  type InputState,
  type PowerCardId,
} from './constants';
import { SFX, type SfxName } from './audio';
import {
  BOOT_SPRITE_OX,
  BOOT_SPRITE_OY,
  getArenaCache,
  getBallSprite,
  getBootSprite,
  getGlowSprite,
} from './sprites';
import type { PeerManager, WorldSnapshot } from './peer';

export interface PlayerCardState {
  id: PowerCardId;
  used: boolean;
}

export interface PlayerEntity {
  idx: number;
  name: string;
  bootStyle: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
  kickTimer: number;
  kickDuration: number;
  kickGrade: number;
  kickBack: boolean;
  cards: PlayerCardState[];
  speedTimer: number;
  superShoot: boolean;
  superJump: boolean;
  // Smooth interpolation targets (guest only)
  tx: number;
  ty: number;
}

interface TrailPoint {
  x: number;
  y: number;
}

export interface BallEntity {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  bouncesL: number;
  bouncesR: number;
  sideTouchesL: number;
  sideTouchesR: number;
  bounceCooldown: number;
  wallCooldown: number;
  netCooldown: number;
  lastShooter: number;
  isClone: boolean;
  powerGlow: number;
  trail: TrailPoint[];
  tx: number;
  ty: number;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  r: number;
  color: string;
  isConfetti?: boolean;
  rot?: number;
  vrot?: number;
}

interface Shockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  color: string;
  life: number;
  maxLife: number;
}

interface AmbientMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
}

export interface HudSnapshot {
  myIdx: number;
  p1Name: string;
  p2Name: string;
  score1: number;
  score2: number;
  targetScore: number;
  p1Cards: { id: PowerCardId; used: boolean; active: boolean }[];
  p2Cards: { id: PowerCardId; used: boolean; active: boolean }[];
  banner: string | null;
  matchOver: { winnerName: string; s1: number; s2: number; canPlayAgain: boolean } | null;
}

export interface EngineCallbacks {
  onHudUpdate: (hud: HudSnapshot) => void;
  onChargeUpdate: (charge: number) => void;
  onControlHighlight: (input: InputState) => void;
}

export interface MatchStartParams {
  config: GameConfig;
  mode: GameMode;
  myCards: PowerCardId[];
  remoteName: string;
  remoteBoot: number;
  remoteCards: PowerCardId[];
  peerManager: PeerManager | null;
}

export class TallBallEngine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: EngineCallbacks;

  private config: GameConfig;
  private mode: GameMode = 'single';
  private peerManager: PeerManager | null = null;

  private viewW = 1280;
  private viewH = 720;
  private dpr = 1;

  private running = false;
  private rafId = 0;
  private lastFrameTime = 0;
  private stateSeqCounter = 0;
  private netSyncAcc = 0;
  private inputKeepAliveAcc = 0;

  private players: PlayerEntity[] = [];
  private balls: BallEntity[] = [];
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private motes: AmbientMote[] = [];

  private scores: [number, number] = [0, 0];
  private targetScore = 8;
  private pointResetTimer = 0;
  private serveSide = 0;
  private matchOver = false;
  private winnerName = '';

  private shakeTime = 0;
  private shakeMag = 0;
  private wallFlashL = 0;
  private wallFlashR = 0;
  private netRipple = 0;
  private netRippleVel = 0;
  private netRippleY = GROUND_Y - NET_H * 0.5;
  private crowdExcite = 0;

  private netRaise: [number, number] = [0, 0];
  private slowBallTimer: [number, number] = [0, 0];
  private heavyDropTimer: [number, number] = [0, 0];
  private invisTimer = 0;
  private invisOwner = -1;
  private splitTimer = 0;

  private shootCharge: [number, number] = [0, 0];
  private wasShootHold: [boolean, boolean] = [false, false];
  private shotFiredThisPress: [boolean, boolean] = [false, false];
  private jumpBuffer: [number, number] = [0, 0];
  private coyoteTimer: [number, number] = [0, 0];
  private aiRecoveryTimer = 0;

  private guestPrevScores: [number, number] = [0, 0];
  private guestMatchOver = false;
  private lastHudKey = '';
  private lastChargePct = -1;

  private bannerMsg: string | null = null;
  private bannerTimer: number | null = null;

  public kbInput: InputState = { left: false, right: false, jump: false, shootHold: false };
  public touchInput: InputState = { left: false, right: false, jump: false, shootHold: false };
  public mouseInput: InputState = { left: false, right: false, jump: false, shootHold: false };
  public localInput: InputState = { left: false, right: false, jump: false, shootHold: false };
  public remoteInput: InputState = { left: false, right: false, jump: false, shootHold: false };
  private pressedCodes = new Set<string>();

  constructor(canvas: HTMLCanvasElement, initialConfig: GameConfig, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.config = { ...initialConfig };
    this.callbacks = callbacks;

    this.initAmbientMotes();
    this.handleResize();
  }

  private initAmbientMotes() {
    this.motes = [];
    for (let i = 0; i < 34; i++) {
      this.motes.push({
        x: WALL_L + Math.random() * (WALL_R - WALL_L),
        y: CEIL_Y + 20 + Math.random() * (GROUND_Y - CEIL_Y - 50),
        vx: (Math.random() - 0.5) * 18,
        vy: -8 - Math.random() * 14,
        r: 1.3 + Math.random() * 2.4,
        alpha: 0.16 + Math.random() * 0.35,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public handleResize = () => {
    const vv = window.visualViewport;
    this.viewW = Math.round(vv ? vv.width : window.innerWidth);
    this.viewH = Math.round(vv ? vv.height : window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.max(1, Math.floor(this.viewW * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.viewH * this.dpr));
  };

  public handleVisibilityChange = () => {
    if (document.hidden) {
      this.clearAllInputs();
    } else {
      this.lastFrameTime = performance.now();
    }
  };

  public start(params: MatchStartParams) {
    this.stop();
    this.config = { ...params.config };
    this.mode = params.mode;
    this.peerManager = params.peerManager;
    this.peerManager?.resetSequenceGuards();
    this.stateSeqCounter = 0;
    this.netSyncAcc = 0;
    this.inputKeepAliveAcc = 0;

    this.clearAllInputs();
    this.remoteInput = { left: false, right: false, jump: false, shootHold: false };
    this.guestPrevScores = [0, 0];
    this.guestMatchOver = false;
    this.lastHudKey = '';
    this.lastChargePct = -1;
    this.clearBanner();

    const pName = this.config.name.trim() || 'البطل';
    const p1Name = this.mode === 'guest' ? params.remoteName : pName;
    const p2Name = this.mode === 'guest' ? pName : params.remoteName;
    const p1Boot = this.mode === 'guest' ? params.remoteBoot : this.config.boot;
    const p2Boot = this.mode === 'guest' ? this.config.boot : params.remoteBoot;
    const p1Cards = this.mode === 'guest' ? (params.remoteCards.length === 3 ? params.remoteCards : shuffleCardIds(3)) : params.myCards.slice(0, 3);
    const p2Cards = this.mode === 'guest' ? params.myCards.slice(0, 3) : (params.remoteCards.length === 3 ? params.remoteCards : shuffleCardIds(3));

    this.players = [
      this.makePlayer(0, p1Name, p1Boot, p1Cards),
      this.makePlayer(1, p2Name, p2Boot, p2Cards),
    ];
    this.scores = [0, 0];
    this.targetScore = 8;
    this.matchOver = false;
    this.winnerName = '';
    this.pointResetTimer = 0;
    this.serveSide = 0;
    this.netRaise = [0, 0];
    this.slowBallTimer = [0, 0];
    this.heavyDropTimer = [0, 0];
    this.invisTimer = 0;
    this.invisOwner = -1;
    this.splitTimer = 0;
    this.particles = [];
    this.shockwaves = [];
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.wallFlashL = 0;
    this.wallFlashR = 0;
    this.netRipple = 0;
    this.netRippleVel = 0;
    this.crowdExcite = 0;

    this.resetPositionsForServe();
    this.handleResize();
    window.setTimeout(this.handleResize, 100);

    this.running = true;
    this.lastFrameTime = performance.now();
    this.loop(this.lastFrameTime);
  }

  public stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.clearBanner();
    this.clearAllInputs();
    this.remoteInput = { left: false, right: false, jump: false, shootHold: false };
  }

  public setRemoteInput(inp: InputState) {
    this.remoteInput = {
      left: Boolean(inp.left),
      right: Boolean(inp.right),
      jump: Boolean(inp.jump),
      shootHold: Boolean(inp.shootHold),
    };
  }

  public applyRemoteCardUse(pIdx: number, slotIdx: number) {
    if (!this.running || this.matchOver || this.pointResetTimer > 0) return;
    this.activatePowerCard(pIdx, slotIdx);
  }

  public applyWorldSnapshot(st: WorldSnapshot) {
    if (!this.running || this.mode !== 'guest' || this.players.length < 2) return;

    st.p.forEach((sp, idx) => {
      const p = this.players[idx];
      if (!p) return;
      p.tx = sp.x;
      p.ty = sp.y;
      // Snap only if hugely desynced (e.g. serve reset), else smoothly blend
      if (Math.hypot(p.tx - p.x, p.ty - p.y) > 220) {
        p.x = sp.x;
        p.y = sp.y;
      }
      p.vx = sp.vx;
      p.vy = sp.vy;
      p.kickTimer = sp.kt;
      p.kickGrade = sp.kg;
      p.kickBack = sp.kb;
      p.speedTimer = sp.st;
      p.superShoot = sp.ss;
      p.superJump = sp.sj;
      p.onGround = sp.y >= BOOT_Y_REST - 2;
      sp.u.forEach((u, ci) => {
        if (p.cards[ci]) p.cards[ci].used = u;
      });
    });

    // Reconcile balls smoothly
    if (this.balls.length !== st.b.length) {
      this.balls = st.b.map((sb) => ({
        x: sb.x,
        y: sb.y,
        tx: sb.x,
        ty: sb.y,
        vx: sb.vx,
        vy: sb.vy,
        rot: sb.r,
        bouncesL: sb.bL,
        bouncesR: sb.bR,
        sideTouchesL: sb.tL,
        sideTouchesR: sb.tR,
        bounceCooldown: 0,
        wallCooldown: 0,
        netCooldown: 0,
        lastShooter: sb.ls,
        isClone: sb.cl,
        powerGlow: sb.pg,
        trail: [],
      }));
    } else {
      st.b.forEach((sb, i) => {
        const b = this.balls[i];
        b.tx = sb.x;
        b.ty = sb.y;
        if (Math.hypot(sb.x - b.x, sb.y - b.y) > 240) {
          b.x = sb.x;
          b.y = sb.y;
          b.trail = [];
        }
        b.vx = sb.vx;
        b.vy = sb.vy;
        b.rot = sb.r;
        b.bouncesL = sb.bL;
        b.bouncesR = sb.bR;
        b.sideTouchesL = sb.tL;
        b.sideTouchesR = sb.tR;
        b.lastShooter = sb.ls;
        b.isClone = sb.cl;
        b.powerGlow = sb.pg;
      });
    }

    this.scores = st.s;
    this.targetScore = st.t;
    this.netRaise = st.nr;
    this.slowBallTimer = st.sb;
    this.heavyDropTimer = st.hd;
    this.invisTimer = st.inv;
    this.invisOwner = st.invO;
    this.splitTimer = st.sp;
    this.pointResetTimer = st.pr;
    this.matchOver = st.mo;

    if (st.s[0] !== this.guestPrevScores[0] || st.s[1] !== this.guestPrevScores[1]) {
      this.crowdExcite = 1.0;
      const sx = st.s[0] > this.guestPrevScores[0] ? WORLD_W * 0.72 : WORLD_W * 0.28;
      this.spawnConfetti(sx, 260, st.s[0] > this.guestPrevScores[0] ? '#00e5ff' : '#ffc400', 22);
      if (st.s[0] === 7 && st.s[1] === 7) {
        this.showBanner('تعادل 7 - 7! الحسم من 9 🔥', 1700);
      } else if (!st.mo) {
        const w = st.s[0] > this.guestPrevScores[0] ? 0 : 1;
        this.showBanner(`نقطة لـ ${this.players[w].name}!`, 800);
      }
      this.guestPrevScores = [st.s[0], st.s[1]];
    }

    if (st.mo && !this.guestMatchOver) {
      this.guestMatchOver = true;
      const winIdx = st.s[0] > st.s[1] ? 0 : 1;
      this.winnerName = this.players[winIdx].name;
      this.spawnConfetti(WORLD_W * 0.5, 220, '#ffc400', 36);
      this.emitHud(true);
    } else {
      this.emitHud(false);
    }
  }

  public triggerCardFromUI(slotIdx: number) {
    if (!this.running || this.matchOver || this.pointResetTimer > 0) return;
    if (this.mode === 'guest') {
      this.peerManager?.sendReliable({ type: 'useCard', slotIdx });
    } else {
      this.activatePowerCard(0, slotIdx);
    }
  }

  public syncCombinedInput() {
    const keys: (keyof InputState)[] = ['left', 'right', 'jump', 'shootHold'];
    let changed = false;
    keys.forEach((k) => {
      const val = Boolean(this.kbInput[k] || this.touchInput[k] || this.mouseInput[k]);
      if (this.localInput[k] !== val) {
        this.localInput[k] = val;
        changed = true;
      }
    });
    this.callbacks.onControlHighlight({ ...this.localInput });
    if (changed && this.mode === 'guest' && this.peerManager) {
      this.peerManager.sendFast({
        type: 'input',
        seq: this.peerManager.getNextInputSeq(),
        input: { ...this.localInput },
      });
    }
  }

  public clearAllInputs() {
    this.kbInput = { left: false, right: false, jump: false, shootHold: false };
    this.touchInput = { left: false, right: false, jump: false, shootHold: false };
    this.mouseInput = { left: false, right: false, jump: false, shootHold: false };
    this.pressedCodes.clear();
    this.syncCombinedInput();
  }

  public mapKeyToAction(e: KeyboardEvent): keyof InputState | null {
    const c = e.code || '';
    const k = (e.key || '').toLowerCase();
    if (c === 'ArrowLeft' || c === 'KeyA' || k === 'arrowleft' || k === 'a' || k === 'ش') return 'left';
    if (c === 'ArrowRight' || c === 'KeyD' || k === 'arrowright' || k === 'd' || k === 'ي') return 'right';
    if (c === 'ArrowUp' || c === 'KeyW' || c === 'Space' || k === 'arrowup' || k === 'w' || k === ' ' || k === 'ص')
      return 'jump';
    if (
      ['Enter', 'KeyF', 'KeyJ', 'KeyK', 'ShiftLeft', 'ShiftRight', 'KeyS', 'ArrowDown'].includes(c) ||
      ['enter', 'f', 'j', 'k', 's', 'arrowdown', 'ب', 'ت', 'ن'].includes(k)
    )
      return 'shootHold';
    return null;
  }

  public handleKeyDown = (e: KeyboardEvent) => {
    if (!this.running) return;
    SFX.unlock();
    const action = this.mapKeyToAction(e);
    if (action) {
      e.preventDefault();
      this.pressedCodes.add(e.code || e.key);
      this.kbInput[action] = true;
      this.syncCombinedInput();
      return;
    }
    if (e.code === 'Digit1' || e.code === 'Numpad1' || e.key === '1') {
      e.preventDefault();
      this.triggerCardFromUI(0);
    } else if (e.code === 'Digit2' || e.code === 'Numpad2' || e.key === '2') {
      e.preventDefault();
      this.triggerCardFromUI(1);
    } else if (e.code === 'Digit3' || e.code === 'Numpad3' || e.key === '3') {
      e.preventDefault();
      this.triggerCardFromUI(2);
    }
  };

  public handleKeyUp = (e: KeyboardEvent) => {
    if (!this.running) return;
    const action = this.mapKeyToAction(e);
    if (action) {
      this.pressedCodes.delete(e.code || e.key);
      let stillHeld = false;
      this.pressedCodes.forEach((code) => {
        if (this.mapKeyToAction({ code, key: code } as KeyboardEvent) === action) stillHeld = true;
      });
      this.kbInput[action] = stillHeld;
      this.syncCombinedInput();
    }
  };

  private emitSFX(name: SfxName, arg?: number) {
    SFX.play(name, arg);
    if (this.mode === 'host' && this.peerManager) {
      this.peerManager.sendFast({ type: 'sfx', sfxName: name, arg });
    }
  }

  private makePlayer(idx: number, name: string, bootStyle: number, cardIds: PowerCardId[]): PlayerEntity {
    const sx = idx === 0 ? 290 : WORLD_W - 290;
    return {
      idx,
      name,
      bootStyle,
      x: sx,
      y: BOOT_Y_REST,
      tx: sx,
      ty: BOOT_Y_REST,
      vx: 0,
      vy: 0,
      onGround: true,
      kickTimer: 0,
      kickDuration: 0.26,
      kickGrade: 1,
      kickBack: false,
      cards: cardIds.map((id) => ({ id, used: false })),
      speedTimer: 0,
      superShoot: false,
      superJump: false,
    };
  }

  private spawnBall(x: number, y: number, vx: number, vy: number, isClone = false): BallEntity {
    return {
      x,
      y,
      tx: x,
      ty: y,
      vx,
      vy,
      rot: 0,
      bouncesL: 0,
      bouncesR: 0,
      sideTouchesL: 0,
      sideTouchesR: 0,
      bounceCooldown: 0,
      wallCooldown: 0,
      netCooldown: 0,
      lastShooter: -1,
      isClone,
      powerGlow: 0,
      trail: [],
    };
  }

  private spawnParticles(x: number, y: number, color: string, count = 10) {
    const cap = 100;
    const room = cap - this.particles.length;
    if (room <= 0) return;
    const n = Math.min(count, room);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 110 + Math.random() * 320;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 60,
        life: 0.28 + Math.random() * 0.24,
        maxLife: 0.52,
        r: 2.8 + Math.random() * 4.2,
        color,
      });
    }
  }

  private spawnConfetti(x: number, y: number, primary: string, count = 24) {
    const colors = [primary, '#ffc400', '#00e5ff', '#ff2e7e', '#00e676', '#ffffff'];
    const cap = 140;
    const n = Math.min(count, cap - this.particles.length);
    for (let i = 0; i < n; i++) {
      const a = -Math.PI * 0.1 - Math.random() * Math.PI * 0.8;
      const sp = 180 + Math.random() * 460;
      this.particles.push({
        x: x + (Math.random() - 0.5) * 80,
        y: y + (Math.random() - 0.5) * 40,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 120,
        life: 0.85 + Math.random() * 0.75,
        maxLife: 1.6,
        r: 5 + Math.random() * 5,
        color: colors[i % colors.length],
        isConfetti: true,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 14,
      });
    }
  }

  private addShockwave(x: number, y: number, color: string, maxR = 68) {
    if (this.shockwaves.length >= 14) this.shockwaves.shift();
    this.shockwaves.push({ x, y, r: 10, maxR, color, life: 0.26, maxLife: 0.26 });
  }

  private triggerShake(mag: number, time = 0.14) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, time);
  }

  private clearBanner() {
    if (this.bannerTimer !== null) {
      window.clearTimeout(this.bannerTimer);
      this.bannerTimer = null;
    }
    this.bannerMsg = null;
  }

  private showBanner(msg: string, ms = 900) {
    this.clearBanner();
    this.bannerMsg = msg;
    this.emitHud(true);
    if (msg && ms > 0) {
      this.bannerTimer = window.setTimeout(() => {
        this.bannerMsg = null;
        this.emitHud(true);
      }, ms);
    }
  }

  private isCardActive(pIdx: number, id: PowerCardId): boolean {
    const p = this.players[pIdx];
    if (!p) return false;
    return (
      (id === 'raiseNet' && this.netRaise[pIdx] > 0) ||
      (id === 'speed' && p.speedTimer > 0) ||
      (id === 'invis' && this.invisTimer > 0 && this.invisOwner === pIdx) ||
      (id === 'powerShot' && p.superShoot) ||
      (id === 'highJump' && p.superJump) ||
      (id === 'slowBall' && this.slowBallTimer[pIdx] > 0) ||
      (id === 'heavyDrop' && this.heavyDropTimer[pIdx] > 0) ||
      (id === 'split' && this.splitTimer > 0)
    );
  }

  private emitHud(force: boolean) {
    if (this.players.length < 2) return;
    const myIdx = this.mode === 'guest' ? 1 : 0;
    const p1Cards = this.players[0].cards.map((c) => ({
      id: c.id,
      used: c.used,
      active: this.isCardActive(0, c.id),
    }));
    const p2Cards = this.players[1].cards.map((c) => ({
      id: c.id,
      used: c.used,
      active: this.isCardActive(1, c.id),
    }));

    const key = [
      myIdx,
      this.players[0].name,
      this.players[1].name,
      this.scores[0],
      this.scores[1],
      this.targetScore,
      this.bannerMsg || '',
      this.matchOver ? 1 : 0,
      this.winnerName,
      p1Cards.map((c) => `${c.id}:${c.used ? 1 : 0}:${c.active ? 1 : 0}`).join(','),
      p2Cards.map((c) => `${c.id}:${c.used ? 1 : 0}:${c.active ? 1 : 0}`).join(','),
    ].join('|');

    if (!force && key === this.lastHudKey) return;
    this.lastHudKey = key;

    this.callbacks.onHudUpdate({
      myIdx,
      p1Name: this.players[0].name,
      p2Name: this.players[1].name,
      score1: this.scores[0],
      score2: this.scores[1],
      targetScore: this.targetScore,
      p1Cards,
      p2Cards,
      banner: this.bannerMsg,
      matchOver: this.matchOver
        ? {
            winnerName: this.winnerName,
            s1: this.scores[0],
            s2: this.scores[1],
            canPlayAgain: this.mode !== 'guest',
          }
        : null,
    });
  }

  private emitCharge(val: number) {
    const pct = Math.round(val * 100);
    if (pct === this.lastChargePct) return;
    this.lastChargePct = pct;
    this.callbacks.onChargeUpdate(val);
  }

  private resetPositionsForServe() {
    this.players[0].x = 290;
    this.players[0].y = BOOT_Y_REST;
    this.players[0].vx = 0;
    this.players[0].vy = 0;
    this.players[0].onGround = true;
    this.players[1].x = WORLD_W - 290;
    this.players[1].y = BOOT_Y_REST;
    this.players[1].vx = 0;
    this.players[1].vy = 0;
    this.players[1].onGround = true;

    this.shootCharge = [0, 0];
    this.wasShootHold = [false, false];
    this.shotFiredThisPress = [false, false];
    this.jumpBuffer = [0, 0];
    this.coyoteTimer = [0, 0];
    this.aiRecoveryTimer = 0;
    this.splitTimer = 0;

    const sx = this.serveSide === 0 ? 370 : WORLD_W - 370;
    this.balls = [this.spawnBall(sx, 200, 0, 140, false)];
    this.emitCharge(0);
    this.emitHud(true);
  }

  private activatePowerCard(pIdx: number, slotIdx: number) {
    const p = this.players[pIdx];
    if (!p) return;
    const card = p.cards[slotIdx];
    if (!card || card.used) return;
    card.used = true;
    this.emitSFX('power');

    switch (card.id) {
      case 'raiseNet':
        this.netRaise[pIdx] = 3.0;
        break;
      case 'speed':
        p.speedTimer = 3.0;
        this.addShockwave(p.x, p.y, '#00e5ff', 76);
        break;
      case 'invis':
        this.invisTimer = 3.0;
        this.invisOwner = pIdx;
        break;
      case 'powerShot':
        p.superShoot = true;
        this.addShockwave(p.x, p.y, '#f97316', 72);
        break;
      case 'highJump':
        p.superJump = true;
        this.addShockwave(p.x, p.y, '#eab308', 72);
        break;
      case 'slowBall':
        this.slowBallTimer[pIdx] = 3.0;
        break;
      case 'heavyDrop':
        this.heavyDropTimer[pIdx] = 3.0;
        break;
      case 'split':
        if (this.balls.length > 0 && this.balls.length < 2) {
          const b = this.balls[0];
          const clone = this.spawnBall(
            b.x,
            b.y,
            b.vx * 0.85 + (pIdx === 0 ? 240 : -240),
            b.vy - 240,
            true
          );
          clone.lastShooter = b.lastShooter;
          this.balls.push(clone);
          this.splitTimer = 3.0;
          this.spawnParticles(b.x, b.y, '#10b981', 16);
          this.addShockwave(b.x, b.y, '#10b981', 88);
        }
        break;
    }
    this.emitHud(true);
  }

  private onBallSavedByWallOrNet(b: BallEntity) {
    if (b.x < NET_X) {
      if (b.bouncesL === 1 && b.sideTouchesL < 2) b.bouncesL = 0;
    } else {
      if (b.bouncesR === 1 && b.sideTouchesR < 2) b.bouncesR = 0;
    }
  }

  private getBootClosest(p: PlayerEntity, bx: number) {
    const dir = p.idx === 0 ? 1 : -1;
    const xA = p.x - 17 * dir;
    const xB = p.x + 26 * dir;
    const cx = Math.max(Math.min(xA, xB), Math.min(Math.max(xA, xB), bx));
    return { cx, cy: p.y + 1 };
  }

  private clampPlayerX(p: PlayerEntity) {
    if (p.idx === 0) p.x = Math.max(WALL_L + 48, Math.min(NET_X - NET_W / 2 - 60, p.x));
    else p.x = Math.max(NET_X + NET_W / 2 + 60, Math.min(WALL_R - 48, p.x));
  }

  private clampBallToSide(b: BallEntity, sideIdx: number) {
    const netTopY = GROUND_Y - NET_H;
    if (b.y + BALL_R > netTopY) {
      if (sideIdx === 0) b.x = Math.min(b.x, NET_X - NET_W / 2 - BALL_R - 1);
      else b.x = Math.max(b.x, NET_X + NET_W / 2 + BALL_R + 1);
    }
  }

  private resolveAntiWedge(b: BallEntity, i: number) {
    const p = this.players[i];
    const netTopY = GROUND_Y - NET_H;
    if (b.y + BALL_R <= netTopY - 4) return;
    const netWallL = NET_X - NET_W / 2 - BALL_R;
    const netWallR = NET_X + NET_W / 2 + BALL_R;
    const nearNetWall =
      (i === 0 && b.x >= netWallL - 14 && b.x < NET_X) ||
      (i === 1 && b.x <= netWallR + 14 && b.x > NET_X);
    if (!nearNetWall) return;

    const { cx, cy } = this.getBootClosest(p, b.x);
    const minD = BOOT_CAPSULE_R + BALL_R + 2;
    const dx = b.x - cx;
    const dy = b.y - cy;
    if (Math.hypot(dx, dy) < minD) {
      p.x += (i === 0 ? -1 : 1) * 5;
      this.clampPlayerX(p);
      const remain = Math.sqrt(Math.max(0, minD * minD - dx * dx));
      b.y = Math.min(b.y - 6, cy - remain - 3);
      b.vy = Math.min(b.vy, -620);
      b.vx = i === 0 ? -280 : 280;
      this.spawnParticles(b.x, b.y, '#00e5ff', 5);
    }
  }

  private computeSmartShotVelocity(
    bX: number,
    bY: number,
    spd: number,
    dirToOpp: number,
    isAir: boolean,
    pressingForward: boolean,
    pressingBack: boolean,
    isKickBack: boolean,
    kickGrade: number
  ) {
    if (isKickBack) {
      const ang = ((isAir ? -26 : -52) * Math.PI) / 180;
      return { vx: Math.cos(ang) * spd * dirToOpp, vy: Math.sin(ang) * spd };
    }
    const netClearY = GROUND_Y - NET_H - BALL_R - 8;
    let startDeg: number;
    if (isAir) {
      startDeg = pressingBack ? -38 : pressingForward ? 34 : 18;
    } else {
      startDeg = pressingBack
        ? -54
        : pressingForward
          ? kickGrade === 3
            ? -22
            : -28
          : kickGrade === 3
            ? -32
            : kickGrade === 2
              ? -36
              : -40;
    }
    let chosenDeg = startDeg;
    if (!pressingBack) {
      for (let deg = startDeg; deg >= -78; deg -= 3) {
        const rad = (deg * Math.PI) / 180;
        const vx = Math.cos(rad) * spd * dirToOpp;
        const vy = Math.sin(rad) * spd;
        if (Math.abs(vx) < 20) {
          chosenDeg = deg;
          break;
        }
        const tNet = (NET_X - bX) / vx;
        if (tNet <= 0) {
          chosenDeg = deg;
          break;
        }
        if (bY + vy * tNet + 0.5 * BALL_GRAV * tNet * tNet <= netClearY) {
          chosenDeg = deg;
          break;
        }
        chosenDeg = deg;
      }
    }
    const finalRad = (chosenDeg * Math.PI) / 180;
    return { vx: Math.cos(finalRad) * spd * dirToOpp, vy: Math.sin(finalRad) * spd };
  }

  private executeBootKick(p: PlayerEntity, i: number, b: BallEntity, inp: InputState, isBehind: boolean) {
    const dirToOpp = i === 0 ? 1 : -1;
    const pressingTowardOpp = (i === 0 && inp.right) || (i === 1 && inp.left);
    const pressingBack = (i === 0 && inp.left) || (i === 1 && inp.right);

    p.kickTimer = 0;
    p.kickBack = isBehind && pressingTowardOpp;
    b.lastShooter = i;

    const gradeSpeeds = [0, 2150, 2520, 2900];
    let spd = gradeSpeeds[p.kickGrade] || 2150;
    if (p.superShoot) {
      spd *= 1.28;
      p.superShoot = false;
      b.powerGlow = 0.95;
      this.triggerShake(10, 0.22);
      this.spawnParticles(b.x, b.y, '#f97316', 22);
      this.addShockwave(b.x, b.y, '#f97316', 100);
      this.emitHud(true);
    } else if (p.kickGrade === 3) {
      b.powerGlow = 0.55;
      this.triggerShake(5.5, 0.13);
      this.addShockwave(b.x, b.y, '#ff2e7e', 74);
    } else if (p.kickGrade === 2) {
      b.powerGlow = 0.30;
      this.addShockwave(b.x, b.y, '#ffc400', 56);
    } else {
      b.powerGlow = 0.16;
      this.addShockwave(b.x, b.y, '#00e5ff', 44);
    }

    if (p.kickBack) this.spawnParticles(p.x, p.y, '#00e5ff', 10);

    const shot = this.computeSmartShotVelocity(
      b.x,
      b.y,
      spd,
      dirToOpp,
      !p.onGround,
      pressingTowardOpp,
      pressingBack,
      p.kickBack,
      p.kickGrade
    );
    b.vx = shot.vx;
    b.vy = shot.vy;

    const { cx, cy } = this.getBootClosest(p, b.x);
    const minSep = BOOT_CAPSULE_R + BALL_R;
    if (Math.hypot(b.x - cx, b.y - cy) < minSep) {
      b.x = cx + dirToOpp * (minSep + 2);
      this.clampBallToSide(b, i);
      this.resolveAntiWedge(b, i);
    }

    this.emitSFX('kick', p.kickGrade);
    this.spawnParticles(
      b.x,
      b.y,
      p.kickGrade === 3 ? '#ff2e7e' : p.kickGrade === 2 ? '#ffc400' : '#00e5ff',
      8 + p.kickGrade * 4
    );
  }

  private resolveNetAndShield(b: BallEntity, prevX: number, prevY: number) {
    const netTopY = GROUND_Y - NET_H;
    const netL = NET_X - NET_W / 2 - BALL_R;
    const netR = NET_X + NET_W / 2 + BALL_R;

    const shieldTopY = GROUND_Y - 360;
    if (this.netRaise[0] > 0 && (b.vx < 0 || prevX > NET_X)) {
      const crossed =
        (prevX >= NET_X && b.x <= NET_X + 16 + BALL_R) ||
        (Math.abs(b.x - NET_X) < 16 + BALL_R && b.vx < 0);
      if (crossed && b.y + BALL_R > shieldTopY && b.y < netTopY + 10) {
        b.x = NET_X + 16 + BALL_R + 1;
        b.vx = Math.max(540, Math.abs(b.vx) * 0.96);
        this.onBallSavedByWallOrNet(b);
        if (b.netCooldown <= 0) {
          b.netCooldown = 0.06;
          this.netRippleVel = 150;
          this.netRippleY = b.y;
          this.emitSFX('bounceNet');
          this.spawnParticles(NET_X, b.y, '#ef4444', 10);
          this.addShockwave(NET_X, b.y, '#ef4444', 58);
        }
        return;
      }
    }
    if (this.netRaise[1] > 0 && (b.vx > 0 || prevX < NET_X)) {
      const crossed =
        (prevX <= NET_X && b.x >= NET_X - 16 - BALL_R) ||
        (Math.abs(b.x - NET_X) < 16 + BALL_R && b.vx > 0);
      if (crossed && b.y + BALL_R > shieldTopY && b.y < netTopY + 10) {
        b.x = NET_X - 16 - BALL_R - 1;
        b.vx = -Math.max(540, Math.abs(b.vx) * 0.96);
        this.onBallSavedByWallOrNet(b);
        if (b.netCooldown <= 0) {
          b.netCooldown = 0.06;
          this.netRippleVel = -150;
          this.netRippleY = b.y;
          this.emitSFX('bounceNet');
          this.spawnParticles(NET_X, b.y, '#ef4444', 10);
          this.addShockwave(NET_X, b.y, '#ef4444', 58);
        }
        return;
      }
    }

    let hitNet = false;
    if (b.x >= netL && b.x <= netR && b.y + BALL_R > netTopY) {
      hitNet = true;
    } else if (prevX !== b.x && ((prevX < NET_X && b.x >= NET_X) || (prevX > NET_X && b.x <= NET_X))) {
      const tCross = (NET_X - prevX) / (b.x - prevX);
      const yAtNet = prevY + (b.y - prevY) * tCross;
      if (yAtNet + BALL_R > netTopY) hitNet = true;
    }

    if (hitNet) {
      if (prevY + BALL_R <= netTopY + 12 && b.vy > 0) {
        b.y = netTopY - BALL_R - 0.5;
        b.vy = -Math.abs(b.vy) * 0.72;
        b.vx *= 0.95;
      } else {
        if (prevX <= NET_X) {
          b.x = netL - 1;
          b.vx = -Math.max(260, Math.abs(b.vx) * 0.8);
          this.netRippleVel = 180;
        } else {
          b.x = netR + 1;
          b.vx = Math.max(260, Math.abs(b.vx) * 0.8);
          this.netRippleVel = -180;
        }
        this.netRippleY = b.y;
        b.vy *= 0.9;
      }
      this.onBallSavedByWallOrNet(b);
      if (b.netCooldown <= 0) {
        b.netCooldown = 0.06;
        this.emitSFX('bounceNet');
        this.spawnParticles(NET_X, Math.max(netTopY, b.y), '#ffffff', 5);
      }
    }
  }

  private getAIInput(dt: number): InputState {
    const ai = this.players[1];
    const input: InputState = { left: false, right: false, jump: false, shootHold: false };
    if (this.pointResetTimer > 0 || this.matchOver || this.balls.length === 0) return input;
    if (this.aiRecoveryTimer > 0) this.aiRecoveryTimer = Math.max(0, this.aiRecoveryTimer - dt);

    let targetBall = this.balls[0];
    for (const b of this.balls) {
      if (
        b.x > NET_X &&
        (targetBall.x <= NET_X || b.bouncesR > targetBall.bouncesR || b.y > targetBall.y)
      ) {
        targetBall = b;
      }
    }

    const nowSec = performance.now() * 0.001;
    const confused = this.invisTimer > 0 && this.invisOwner === 0;
    const humanJitter = confused ? Math.sin(nowSec * 7.5) * 230 : Math.sin(nowSec * 2.2) * 65;

    let desiredX = WORLD_W * 0.77;
    const ballComing =
      targetBall.x > NET_X + 25 || (targetBall.x > NET_X - 120 && targetBall.vx > 180);
    if (ballComing && this.aiRecoveryTimer <= 0.04) {
      const timeEst = Math.max(0.02, Math.min(0.11, (GROUND_Y - targetBall.y) / 1950));
      desiredX = targetBall.x + targetBall.vx * timeEst + 32 + humanJitter;
      desiredX = Math.max(NET_X + 78, Math.min(WALL_R - 56, desiredX));
    }

    const deadZone = 40;
    if (ai.x < desiredX - deadZone) input.right = true;
    else if (ai.x > desiredX + deadZone) input.left = true;

    const dx = targetBall.x - ai.x;
    const dy = targetBall.y - ai.y;
    const dist = Math.hypot(dx, dy);

    if (
      ai.onGround &&
      !confused &&
      this.aiRecoveryTimer <= 0 &&
      targetBall.x > NET_X + 60 &&
      dist < 165 &&
      targetBall.y < GROUND_Y - 175 &&
      targetBall.y > 195 &&
      Math.sin(nowSec * 4.2) > 0.15
    ) {
      input.jump = true;
    }

    if (dist < 145 && !confused && this.aiRecoveryTimer <= 0) {
      input.shootHold = true;
      if (dist < 92) {
        input.shootHold = false;
        this.aiRecoveryTimer = 0.34;
        if (dx > 36) {
          input.left = true;
          input.right = false;
        }
      }
    }

    if (Math.random() < dt * 0.42) {
      for (let i = 0; i < ai.cards.length; i++) {
        const c = ai.cards[i];
        if (c.used) continue;
        if (c.id === 'raiseNet' && this.players[0].x > NET_X - 260 && targetBall.x < NET_X) {
          this.activatePowerCard(1, i);
          break;
        }
        if (c.id === 'speed' && Math.abs(ai.x - desiredX) > 250) {
          this.activatePowerCard(1, i);
          break;
        }
        if (c.id === 'split' && targetBall.vx < -150 && targetBall.x < NET_X + 120) {
          this.activatePowerCard(1, i);
          break;
        }
        if (c.id === 'invis' && targetBall.vx < -160) {
          this.activatePowerCard(1, i);
          break;
        }
        if (c.id === 'powerShot' && dist < 145) {
          this.activatePowerCard(1, i);
          break;
        }
        if (c.id === 'highJump' && targetBall.y < 270 && targetBall.x > NET_X + 70) {
          this.activatePowerCard(1, i);
          break;
        }
        if (c.id === 'slowBall' && targetBall.x > NET_X && targetBall.vx > 70) {
          this.activatePowerCard(1, i);
          break;
        }
        if (c.id === 'heavyDrop' && targetBall.x < NET_X && targetBall.vy > -100) {
          this.activatePowerCard(1, i);
          break;
        }
      }
    }
    return input;
  }

  private scorePoint(winnerIdx: number) {
    this.scores[winnerIdx]++;
    this.serveSide = winnerIdx === 0 ? 1 : 0;
    this.crowdExcite = 1.0;
    this.emitSFX('point');
    this.triggerShake(7.5, 0.2);

    const celebX = winnerIdx === 0 ? WORLD_W * 0.72 : WORLD_W * 0.28;
    const celebCol = winnerIdx === 0 ? '#00e5ff' : '#ffc400';
    this.spawnConfetti(celebX, 270, celebCol, 22);

    if (this.scores[0] === 7 && this.scores[1] === 7 && this.targetScore === 8) {
      this.targetScore = 9;
      this.showBanner('تعادل 7 - 7! الحسم من 9 🔥', 1700);
    } else if (this.scores[winnerIdx] >= this.targetScore) {
      this.matchOver = true;
      this.winnerName = this.players[winnerIdx].name;
      this.emitSFX('victory');
      this.spawnConfetti(WORLD_W * 0.5, 220, '#ffc400', 42);
      this.showBanner('', 0);
    } else {
      this.showBanner(`نقطة لـ ${this.players[winnerIdx].name}!`, 800);
    }

    this.pointResetTimer = 0.82;
    this.emitHud(true);
  }

  private updateEffects(rawDt: number) {
    if (this.wallFlashL > 0) this.wallFlashL = Math.max(0, this.wallFlashL - rawDt * 4.5);
    if (this.wallFlashR > 0) this.wallFlashR = Math.max(0, this.wallFlashR - rawDt * 4.5);
    if (this.crowdExcite > 0) this.crowdExcite = Math.max(0, this.crowdExcite - rawDt * 1.1);

    // Damped spring net ripple
    const springK = 190;
    const damp = 11;
    const acc = -springK * this.netRipple - damp * this.netRippleVel;
    this.netRippleVel += acc * rawDt;
    this.netRipple += this.netRippleVel * rawDt;
    if (Math.abs(this.netRipple) < 0.05 && Math.abs(this.netRippleVel) < 0.1) {
      this.netRipple = 0;
      this.netRippleVel = 0;
    }

    // Floating stadium dust motes
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      m.x += m.vx * rawDt;
      m.y += m.vy * rawDt;
      m.phase += rawDt * 1.8;
      if (m.y < CEIL_Y + 10) {
        m.y = GROUND_Y - 30;
        m.x = WALL_L + Math.random() * (WALL_R - WALL_L);
      }
      if (m.x < WALL_L + 10) m.x = WALL_R - 12;
      else if (m.x > WALL_R - 10) m.x = WALL_L + 12;
    }

    // Ball motion trails
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      const spd = Math.hypot(b.vx, b.vy);
      if (spd > 280) {
        b.trail.unshift({ x: b.x, y: b.y });
        if (b.trail.length > 10) b.trail.pop();
      } else if (b.trail.length > 0) {
        b.trail.pop();
      }
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * rawDt * 0.65;
      pt.y += pt.vy * rawDt * 0.65;
      pt.vy += (pt.isConfetti ? 420 : 620) * rawDt * 0.65;
      if (pt.isConfetti) {
        pt.vx *= Math.max(0, 1 - rawDt * 1.4);
        pt.rot = (pt.rot || 0) + (pt.vrot || 0) * rawDt;
      }
      pt.life -= rawDt;
      if (pt.life <= 0) this.particles.splice(i, 1);
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= rawDt;
      sw.r += (sw.maxR - sw.r) * Math.min(1, rawDt * 15);
      if (sw.life <= 0) this.shockwaves.splice(i, 1);
    }
  }

  private updatePhysics(rawDt: number) {
    const clampedRaw = Math.min(0.032, rawDt);
    const pSpeedMult = PLAYER_SPEED_LEVELS[this.config.speed] || 0.74;
    const bSpeedMult = BALL_SPEED_LEVELS[this.config.speed] || 0.60;
    const playerDt = clampedRaw * pSpeedMult;
    const ballDt = clampedRaw * bSpeedMult;

    let timerExpired = false;
    const prevNet0 = this.netRaise[0] > 0;
    const prevNet1 = this.netRaise[1] > 0;
    const prevSlow0 = this.slowBallTimer[0] > 0;
    const prevSlow1 = this.slowBallTimer[1] > 0;
    const prevHeavy0 = this.heavyDropTimer[0] > 0;
    const prevHeavy1 = this.heavyDropTimer[1] > 0;
    const prevInvis = this.invisTimer > 0;
    const prevSplit = this.splitTimer > 0;

    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - rawDt);
    if (this.netRaise[0] > 0) this.netRaise[0] = Math.max(0, this.netRaise[0] - rawDt);
    if (this.netRaise[1] > 0) this.netRaise[1] = Math.max(0, this.netRaise[1] - rawDt);
    if (this.slowBallTimer[0] > 0) this.slowBallTimer[0] = Math.max(0, this.slowBallTimer[0] - rawDt);
    if (this.slowBallTimer[1] > 0) this.slowBallTimer[1] = Math.max(0, this.slowBallTimer[1] - rawDt);
    if (this.heavyDropTimer[0] > 0) this.heavyDropTimer[0] = Math.max(0, this.heavyDropTimer[0] - rawDt);
    if (this.heavyDropTimer[1] > 0) this.heavyDropTimer[1] = Math.max(0, this.heavyDropTimer[1] - rawDt);
    if (this.invisTimer > 0) this.invisTimer = Math.max(0, this.invisTimer - rawDt);
    if (this.splitTimer > 0) {
      this.splitTimer = Math.max(0, this.splitTimer - rawDt);
      if (this.splitTimer === 0 && this.balls.length > 1) {
        const cl = this.balls.find((b) => b.isClone);
        if (cl) this.spawnParticles(cl.x, cl.y, '#10b981', 12);
        this.balls = this.balls.filter((b) => !b.isClone);
      }
    }

    if (
      (prevNet0 && this.netRaise[0] === 0) ||
      (prevNet1 && this.netRaise[1] === 0) ||
      (prevSlow0 && this.slowBallTimer[0] === 0) ||
      (prevSlow1 && this.slowBallTimer[1] === 0) ||
      (prevHeavy0 && this.heavyDropTimer[0] === 0) ||
      (prevHeavy1 && this.heavyDropTimer[1] === 0) ||
      (prevInvis && this.invisTimer === 0) ||
      (prevSplit && this.splitTimer === 0)
    ) {
      timerExpired = true;
    }

    this.updateEffects(rawDt);

    if (this.matchOver) {
      if (timerExpired) this.emitHud(true);
      return;
    }

    if (this.pointResetTimer > 0) {
      this.pointResetTimer -= rawDt;
      if (this.pointResetTimer <= 0) this.resetPositionsForServe();
      if (timerExpired) this.emitHud(true);
      return;
    }

    const inputs = [this.localInput, this.mode === 'single' ? this.getAIInput(rawDt) : this.remoteInput];
    const GRAVITY = 2850;
    const BASE_MOVE = 480;
    const JUMP_VEL = -1120;

    for (let i = 0; i < 2; i++) {
      const p = this.players[i];
      const inp = inputs[i];
      const prevSpeedActive = p.speedTimer > 0;
      if (p.speedTimer > 0) p.speedTimer = Math.max(0, p.speedTimer - rawDt);
      if (prevSpeedActive && p.speedTimer === 0) timerExpired = true;
      if (p.kickTimer > 0) p.kickTimer = Math.max(0, p.kickTimer - rawDt);
      if (this.jumpBuffer[i] > 0) this.jumpBuffer[i] = Math.max(0, this.jumpBuffer[i] - rawDt);
      if (p.onGround) this.coyoteTimer[i] = 0.11;
      else if (this.coyoteTimer[i] > 0) this.coyoteTimer[i] = Math.max(0, this.coyoteTimer[i] - rawDt);

      if (inp.jump) this.jumpBuffer[i] = 0.2;

      const aiScale = this.mode === 'single' && i === 1 ? 0.85 : 1.0;
      const maxSpd = BASE_MOVE * aiScale * (p.speedTimer > 0 ? 1.5 : 1.0);
      let targetVx = 0;
      if (inp.left) targetVx -= maxSpd;
      if (inp.right) targetVx += maxSpd;

      if (targetVx !== 0) {
        if (Math.sign(p.vx) !== Math.sign(targetVx)) p.vx = targetVx * 0.72;
        p.vx += (targetVx - p.vx) * Math.min(1, rawDt * 26);
      } else {
        p.vx *= Math.max(0, 1 - rawDt * 26);
        if (Math.abs(p.vx) < 8) p.vx = 0;
      }

      if (this.jumpBuffer[i] > 0 && (p.onGround || this.coyoteTimer[i] > 0)) {
        this.jumpBuffer[i] = 0;
        this.coyoteTimer[i] = 0;
        p.vy = JUMP_VEL * (p.superJump ? 1.36 : 1.0);
        p.onGround = false;
        if (p.superJump) {
          p.superJump = false;
          this.spawnParticles(p.x, p.y + BOOT_CAPSULE_R, '#eab308', 16);
          this.addShockwave(p.x, GROUND_Y, '#eab308', 70);
          timerExpired = true;
        }
        this.emitSFX('jump');
      }

      const shootJustPressed = inp.shootHold && !this.wasShootHold[i];
      const shootJustReleased = !inp.shootHold && this.wasShootHold[i];

      if (inp.shootHold) {
        if (!this.shotFiredThisPress[i]) {
          this.shootCharge[i] = Math.min(1, this.shootCharge[i] + rawDt * (p.onGround ? 2.35 : 2.95));
          if (shootJustPressed) {
            for (const b of this.balls) {
              const { cx, cy } = this.getBootClosest(p, b.x);
              const dist = Math.hypot(b.x - cx, b.y - cy);
              const isBehindHeel = (i === 0 && b.x < p.x - 50) || (i === 1 && b.x > p.x + 50);
              const pressingTowardOpp = (i === 0 && inp.right) || (i === 1 && inp.left);
              if (dist < BOOT_CAPSULE_R + BALL_R + 54 && (!isBehindHeel || pressingTowardOpp)) {
                p.kickGrade = 1;
                p.kickTimer = p.kickDuration;
                this.shotFiredThisPress[i] = true;
                this.shootCharge[i] = 0;
                this.executeBootKick(p, i, b, inp, isBehindHeel);
                break;
              }
            }
          }
        }
      } else {
        if (shootJustReleased && !this.shotFiredThisPress[i]) {
          const ch = this.shootCharge[i];
          p.kickGrade = ch >= 0.64 ? 3 : ch >= 0.24 ? 2 : 1;
          p.kickTimer = p.kickDuration;
          p.kickBack = false;
        }
        this.shootCharge[i] = 0;
        this.shotFiredThisPress[i] = false;
      }
      this.wasShootHold[i] = inp.shootHold;

      const gravNow = p.vy > 0 ? GRAVITY * 1.12 : GRAVITY;
      p.vy += gravNow * playerDt;
      p.x += p.vx * playerDt;
      p.y += p.vy * playerDt;

      if (p.y >= BOOT_Y_REST) {
        p.y = BOOT_Y_REST;
        p.vy = 0;
        p.onGround = true;
      } else {
        p.onGround = false;
      }
      if (p.y < CEIL_Y + BOOT_CAPSULE_R) {
        p.y = CEIL_Y + BOOT_CAPSULE_R;
        p.vy = 0;
      }
      this.clampPlayerX(p);
    }

    const myIdx = this.mode === 'guest' ? 1 : 0;
    this.emitCharge(this.shootCharge[myIdx]);

    const SUBSTEPS = 10;
    const subDt = ballDt / SUBSTEPS;

    for (let bIdx = 0; bIdx < this.balls.length; bIdx++) {
      const b = this.balls[bIdx];
      if (b.bounceCooldown > 0) b.bounceCooldown = Math.max(0, b.bounceCooldown - rawDt);
      if (b.wallCooldown > 0) b.wallCooldown = Math.max(0, b.wallCooldown - rawDt);
      if (b.netCooldown > 0) b.netCooldown = Math.max(0, b.netCooldown - rawDt);
      if (b.powerGlow > 0) b.powerGlow = Math.max(0, b.powerGlow - rawDt);

      let pointScored = false;
      for (let step = 0; step < SUBSTEPS; step++) {
        const prevX = b.x;
        const prevY = b.y;
        const inLeft = b.x < NET_X;
        const slowActiveHere = inLeft
          ? this.slowBallTimer[0] > 0 && (b.lastShooter !== 0 || b.vx <= 60)
          : this.slowBallTimer[1] > 0 && (b.lastShooter !== 1 || b.vx >= -60);
        const heavyActiveHere = inLeft ? this.heavyDropTimer[1] > 0 : this.heavyDropTimer[0] > 0;

        const effDt = subDt * (slowActiveHere ? 0.42 : 1.0);
        const gravMult = heavyActiveHere ? (b.vy > -60 ? 2.45 : 1.25) : 1.0;

        b.vy += BALL_GRAV * gravMult * effDt;
        b.x += b.vx * effDt;
        b.y += b.vy * effDt;
        b.rot += b.vx * effDt * 0.015;

        if (b.y - BALL_R < CEIL_Y) {
          b.y = CEIL_Y + BALL_R;
          b.vy = Math.abs(b.vy) * 0.9;
        }

        if (b.x - BALL_R < WALL_L) {
          b.x = WALL_L + BALL_R;
          b.vx = Math.abs(b.vx) * WALL_RESTITUTION;
          b.vy *= 0.98;
          this.onBallSavedByWallOrNet(b);
          if (b.wallCooldown <= 0) {
            b.wallCooldown = 0.06;
            this.wallFlashL = 1.0;
            this.emitSFX('bounceWall');
            this.spawnParticles(WALL_L, b.y, '#e2e8f0', 7);
            this.addShockwave(WALL_L, b.y, '#7dd3fc', 54);
          }
        } else if (b.x + BALL_R > WALL_R) {
          b.x = WALL_R - BALL_R;
          b.vx = -Math.abs(b.vx) * WALL_RESTITUTION;
          b.vy *= 0.98;
          this.onBallSavedByWallOrNet(b);
          if (b.wallCooldown <= 0) {
            b.wallCooldown = 0.06;
            this.wallFlashR = 1.0;
            this.emitSFX('bounceWall');
            this.spawnParticles(WALL_R, b.y, '#e2e8f0', 7);
            this.addShockwave(WALL_R, b.y, '#fde68a', 54);
          }
        }

        this.resolveNetAndShield(b, prevX, prevY);

        for (let i = 0; i < 2; i++) {
          const p = this.players[i];
          const inp = inputs[i];
          const { cx, cy } = this.getBootClosest(p, b.x);
          const dx = b.x - cx;
          const dy = b.y - cy;
          const dist = Math.hypot(dx, dy);

          const isBehindHeel = (i === 0 && b.x < p.x - 50) || (i === 1 && b.x > p.x + 50);
          const pressingTowardOpp = (i === 0 && inp.right) || (i === 1 && inp.left);
          const canShootHere = !isBehindHeel || pressingTowardOpp;

          if (inp.shootHold && !this.shotFiredThisPress[i] && dist < BOOT_CAPSULE_R + BALL_R + 30 && canShootHere) {
            const ch = this.shootCharge[i];
            p.kickGrade = ch >= 0.64 ? 3 : ch >= 0.24 ? 2 : 1;
            p.kickTimer = p.kickDuration;
            this.shotFiredThisPress[i] = true;
            this.shootCharge[i] = 0;
            this.executeBootKick(p, i, b, inp, isBehindHeel);
            continue;
          }

          if (p.kickTimer > 0 && dist < BOOT_CAPSULE_R + BALL_R + 62 && canShootHere) {
            this.executeBootKick(p, i, b, inp, isBehindHeel);
            continue;
          }

          const minDist = BOOT_CAPSULE_R + BALL_R;
          if (dist < minDist && dist > 0.001) {
            const nx = dx / dist;
            const ny = dy / dist;
            b.x = cx + nx * (minDist + 1);
            b.y = cy + ny * (minDist + 1);
            this.clampBallToSide(b, i);

            const dot = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
            if (dot < 0) {
              b.vx -= 1.96 * dot * nx;
              b.vy -= 1.96 * dot * ny;
              b.vx += p.vx * 0.48;
              b.vy = Math.min(b.vy, -420);
              const mag = Math.hypot(b.vx, b.vy);
              if (mag < 720 && mag > 1) {
                b.vx = (b.vx / mag) * 720;
                b.vy = Math.min(-380, (b.vy / mag) * 720);
              }
              b.lastShooter = i;
              this.emitSFX('kick', 1);
            }
            this.resolveAntiWedge(b, i);
          }
        }

        if (b.y + BALL_R >= GROUND_Y) {
          b.y = GROUND_Y - BALL_R;
          const inLeftFloor = b.x < NET_X;
          const heavyFloorHere = inLeftFloor ? this.heavyDropTimer[1] > 0 : this.heavyDropTimer[0] > 0;
          if (heavyFloorHere) {
            b.vy = Math.max(-380, -Math.abs(b.vy) * 0.3);
            if (Math.abs(b.vy) < 150) b.vy = -165;
            b.vx *= 0.86;
          } else {
            b.vy = Math.max(-920, -Math.abs(b.vy) * FLOOR_RESTITUTION);
            if (Math.abs(b.vy) < 340) b.vy = -360;
            b.vx *= 0.97;
          }

          if (b.bounceCooldown <= 0) {
            b.bounceCooldown = 0.065;
            this.emitSFX('bounceFloor');
            this.spawnParticles(b.x, GROUND_Y, heavyFloorHere ? '#e11d48' : '#ffffff', 6);
            this.addShockwave(b.x, GROUND_Y, heavyFloorHere ? '#e11d48' : '#ffffff', 42);

            if (b.x < NET_X) {
              b.bouncesL++;
              b.sideTouchesL++;
              b.bouncesR = 0;
              b.sideTouchesR = 0;
              if (b.bouncesL >= 2 || b.sideTouchesL >= 3) {
                this.scorePoint(1);
                pointScored = true;
                break;
              }
            } else {
              b.bouncesR++;
              b.sideTouchesR++;
              b.bouncesL = 0;
              b.sideTouchesL = 0;
              if (b.bouncesR >= 2 || b.sideTouchesR >= 3) {
                this.scorePoint(0);
                pointScored = true;
                break;
              }
            }
          }
        }
      }
      if (pointScored) return;
    }

    if (timerExpired) this.emitHud(true);
  }

  private updateGuestInterpolation(rawDt: number) {
    const blend = Math.min(1, rawDt * 18);
    const bSpeedMult = BALL_SPEED_LEVELS[this.config.speed] || 0.6;
    for (let i = 0; i < this.players.length; i++) {
      const p = this.players[i];
      p.x += (p.tx - p.x) * blend;
      p.y += (p.ty - p.y) * blend;
    }
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      b.tx += b.vx * rawDt * bSpeedMult * 0.35;
      b.ty += b.vy * rawDt * bSpeedMult * 0.35;
      b.x += (b.tx - b.x) * Math.min(1, rawDt * 22);
      b.y += (b.ty - b.y) * Math.min(1, rawDt * 22);
    }
    this.updateEffects(rawDt);
    if (this.localInput.shootHold && this.pointResetTimer <= 0 && !this.matchOver) {
      const p = this.players[1];
      const rate = p && !p.onGround ? 2.95 : 2.35;
      this.shootCharge[1] = Math.min(1, this.shootCharge[1] + rawDt * rate);
    } else {
      this.shootCharge[1] = 0;
    }
    this.emitCharge(this.shootCharge[1]);
  }

  // =========================================================================
  // HIGH-VITALITY RENDERING (ZERO shadowBlur — additive radial glow sprites!)
  // =========================================================================
  private drawSweepingLights(nowSec: number, courtIdx: number) {
    const ctx = this.ctx;
    const theme = COURT_STYLES[courtIdx] || COURT_STYLES[0];
    const fixtures = [340, NET_X, WORLD_W - 340];

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < fixtures.length; i++) {
      const lx = fixtures[i];
      const sway = Math.sin(nowSec * (0.55 + i * 0.14) + i * 2.1) * (i === 1 ? 65 : 105);
      const exciteBoost = 1 + this.crowdExcite * 0.45;
      const g = ctx.createLinearGradient(lx, CEIL_Y, lx + sway, GROUND_Y);
      g.addColorStop(0, theme.beamColor);
      g.addColorStop(0.55, i === 1 ? 'rgba(0, 229, 255, 0.055)' : 'rgba(255, 225, 160, 0.045)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.globalAlpha = exciteBoost * 0.92;
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(lx - 48, CEIL_Y);
      ctx.lineTo(lx + 48, CEIL_Y);
      ctx.lineTo(lx + sway + 310, GROUND_Y);
      ctx.lineTo(lx + sway - 310, GROUND_Y);
      ctx.closePath();
      ctx.fill();
    }

    // Subtle crowd excitement flash near the stadium rim on goals
    if (this.crowdExcite > 0.05) {
      const pulse = this.crowdExcite * (0.5 + 0.5 * Math.sin(nowSec * 24));
      ctx.globalAlpha = pulse * 0.22;
      const rim = ctx.createLinearGradient(0, CEIL_Y, 0, GROUND_Y - 120);
      rim.addColorStop(0, '#00e5ff');
      rim.addColorStop(1, 'rgba(0, 229, 255, 0)');
      ctx.fillStyle = rim;
      ctx.fillRect(WALL_L, CEIL_Y, WALL_R - WALL_L, GROUND_Y - CEIL_Y);
    }
    ctx.restore();
  }

  private drawGlassImpactFlashes() {
    const ctx = this.ctx;
    if (this.wallFlashL <= 0 && this.wallFlashR <= 0) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    if (this.wallFlashL > 0) {
      const g = ctx.createLinearGradient(0, 0, WALL_L + 110, 0);
      g.addColorStop(0, `rgba(125, 211, 252, ${(this.wallFlashL * 0.55).toFixed(2)})`);
      g.addColorStop(1, 'rgba(125, 211, 252, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, CEIL_Y, WALL_L + 110, GROUND_Y - CEIL_Y);
    }
    if (this.wallFlashR > 0) {
      const g = ctx.createLinearGradient(WORLD_W, 0, WALL_R - 110, 0);
      g.addColorStop(0, `rgba(253, 224, 71, ${(this.wallFlashR * 0.55).toFixed(2)})`);
      g.addColorStop(1, 'rgba(253, 224, 71, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(WALL_R - 110, CEIL_Y, WORLD_W - WALL_R + 110, GROUND_Y - CEIL_Y);
    }
    ctx.restore();
  }

  private drawAmbientMotes() {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < this.motes.length; i++) {
      const m = this.motes[i];
      const twinkle = 0.55 + 0.45 * Math.sin(m.phase);
      ctx.globalAlpha = m.alpha * twinkle;
      ctx.fillStyle = i % 3 === 0 ? '#bae6fd' : '#fef3c7';
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  private drawHalfCourtAura(
    x0: number,
    x1: number,
    color: string,
    label: string,
    remaining: number,
    nowSec: number,
    isDownward: boolean
  ) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = color + '24';
    ctx.fillRect(x0, CEIL_Y, x1 - x0, GROUND_Y - CEIL_Y);
    ctx.strokeStyle = color;
    ctx.globalAlpha = 0.46;
    ctx.lineWidth = 2.4;
    if (isDownward) {
      for (let x = x0 + 70; x < x1 - 40; x += 125) {
        const yOff = ((nowSec * 250 + x) % (GROUND_Y - 130)) + 85;
        ctx.beginPath();
        ctx.moveTo(x - 11, yOff - 11);
        ctx.lineTo(x, yOff);
        ctx.lineTo(x + 11, yOff - 11);
        ctx.stroke();
      }
    } else {
      for (let x = x0 + 90; x < x1 - 40; x += 145) {
        ctx.beginPath();
        ctx.arc(x, GROUND_Y - 155, 16 + Math.sin(nowSec * 4 + x) * 6, 0, Math.PI * 2);
        ctx.stroke();
      }
    }
    const cx = (x0 + x1) / 2;
    ctx.globalAlpha = 0.92;
    ctx.fillStyle = color;
    ctx.font = '900 16px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(label, cx, CEIL_Y + 46);

    // Thin remaining timer bar
    const ratio = Math.max(0, Math.min(1, remaining / 3.0));
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    drawRoundRectPath(ctx, cx - 64, CEIL_Y + 56, 128, 6, 3);
    ctx.fill();
    ctx.fillStyle = color;
    drawRoundRectPath(ctx, cx - 64, CEIL_Y + 56, Math.max(4, 128 * ratio), 6, 3);
    ctx.fill();
    ctx.restore();
  }

  private drawBounceTag(x: number, y: number, txt: string, urgent = true) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = urgent ? 'rgba(220, 38, 38, 0.94)' : 'rgba(217, 119, 6, 0.94)';
    drawRoundRectPath(ctx, x - 98, y - 16, 196, 30, 10);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = '800 14px Cairo, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(txt, x, y + 5);
    ctx.restore();
  }

  private drawNet() {
    const ctx = this.ctx;
    const netTheme = NET_STYLES[this.config.net] || NET_STYLES[0];
    const topY = GROUND_Y - NET_H;

    if (this.netRaise[0] > 0 || this.netRaise[1] > 0) {
      const shieldTop = GROUND_Y - 360;
      const g = ctx.createLinearGradient(NET_X - 18, 0, NET_X + 18, 0);
      g.addColorStop(0, 'rgba(239, 68, 68, 0)');
      g.addColorStop(0.5, 'rgba(239, 68, 68, 0.45)');
      g.addColorStop(1, 'rgba(239, 68, 68, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(NET_X - 24, shieldTop, 48, topY - shieldTop);
      ctx.fillStyle = 'rgba(239, 68, 68, 0.36)';
      ctx.fillRect(NET_X - 10, shieldTop, 20, topY - shieldTop);
      ctx.strokeStyle = '#ff4d6d';
      ctx.lineWidth = 3;
      ctx.strokeRect(NET_X - 10, shieldTop, 20, topY - shieldTop);
    }

    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.34)';
    ctx.beginPath();
    ctx.ellipse(NET_X, GROUND_Y + 5, 22, 6, 0, 0, Math.PI * 2);
    ctx.fill();

    // Dynamic mesh ripple curve
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(NET_X - NET_W / 2, topY, NET_W, NET_H);

    ctx.strokeStyle = netTheme.mesh;
    ctx.lineWidth = netTheme.type === 'chain' ? 2.1 : 1.7;
    ctx.beginPath();
    for (let y = topY + 12; y < GROUND_Y; y += 11) {
      const distY = Math.abs(y - this.netRippleY);
      const disp = this.netRipple * Math.exp(-(distY * distY) / 4800) * 0.14;
      ctx.moveTo(NET_X - NET_W / 2 + disp, y);
      ctx.lineTo(NET_X + NET_W / 2 + disp, y + (netTheme.type === 'chain' ? 6 : 0));
    }
    ctx.stroke();

    ctx.fillStyle = netTheme.post;
    ctx.fillRect(NET_X - 4.5, topY - 4, 9, NET_H + 10);
    ctx.fillStyle = netTheme.postShine;
    ctx.fillRect(NET_X - 1.5, topY - 4, 3, NET_H + 10);
    ctx.fillStyle = netTheme.tape;
    ctx.fillRect(NET_X - NET_W / 2 - 4, topY - 6, NET_W + 8, 13);
    ctx.strokeStyle = netTheme.tapeEdge;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(NET_X - NET_W / 2 - 4, topY - 6, NET_W + 8, 13);
    ctx.restore();
  }

  private drawFootballBoot(p: PlayerEntity, myIdx: number) {
    const ctx = this.ctx;
    const bootStyle = BOOT_STYLES[p.bootStyle] || BOOT_STYLES[0];
    const dir = p.idx === 0 ? 1 : -1;
    const hRatio = Math.max(0.25, 1 - (BOOT_Y_REST - p.y) / 310);

    // Subtle colored ground glow ring beneath active player
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const glowCol = p.superShoot ? '#f97316' : p.superJump ? '#eab308' : p.speedTimer > 0 ? '#00e5ff' : bootStyle.rimGlow;
    const gs = getGlowSprite(glowCol);
    ctx.globalAlpha = p.superShoot || p.superJump || p.speedTimer > 0 ? 0.58 : 0.24;
    ctx.drawImage(gs, p.x - 66, GROUND_Y - 22, 132, 48);
    ctx.restore();

    ctx.fillStyle = `rgba(0,0,0,${(0.40 * hRatio).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(p.x, GROUND_Y + 4, 52 * hRatio, 10 * hRatio, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.save();
    ctx.translate(p.x, p.y);

    if (p.idx === myIdx && this.shootCharge[myIdx] > 0.03) {
      const ch = this.shootCharge[myIdx];
      const barW = 72;
      const col = ch >= 0.64 ? '#ff2e7e' : ch >= 0.24 ? '#ffc400' : '#00e5ff';
      ctx.fillStyle = 'rgba(0,0,0,0.62)';
      drawRoundRectPath(ctx, -barW / 2, -58, barW, 9, 4.5);
      ctx.fill();
      ctx.fillStyle = col;
      drawRoundRectPath(ctx, -barW / 2 + 1, -57, Math.max(4, (barW - 2) * ch), 7, 3.5);
      ctx.fill();
    }

    ctx.scale(dir * BOOT_SCALE, BOOT_SCALE);

    if (p.speedTimer > 0) {
      ctx.strokeStyle = '#00e5ff';
      ctx.lineWidth = 3.2;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(-42, -8);
      ctx.lineTo(-68, -8);
      ctx.moveTo(-46, 4);
      ctx.lineTo(-78, 4);
      ctx.moveTo(-38, 16);
      ctx.lineTo(-62, 16);
      ctx.stroke();
    }

    let rot = p.vx * 0.00024;
    if (p.kickTimer > 0) {
      const prog = 1 - p.kickTimer / p.kickDuration;
      const swing = Math.sin(prog * Math.PI);
      rot = p.kickBack ? swing * 0.65 : -swing * 0.72;
    }
    ctx.rotate(rot);

    if (p.superShoot) {
      ctx.fillStyle = 'rgba(255, 109, 0, 0.34)';
      ctx.beginPath();
      ctx.ellipse(5, 3, 56, 32, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    const sprite = getBootSprite(p.bootStyle);
    ctx.drawImage(sprite, -BOOT_SPRITE_OX, -BOOT_SPRITE_OY);

    if (p.kickTimer > 0) {
      ctx.strokeStyle =
        p.kickGrade === 3
          ? 'rgba(255,46,126,0.82)'
          : p.kickGrade === 2
            ? 'rgba(255,196,0,0.75)'
            : 'rgba(0,229,255,0.68)';
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(12, 2, 46, -0.78, 0.78);
      ctx.stroke();
    }
    ctx.restore();
  }

  private drawPadelBall(b: BallEntity, myIdx: number) {
    const ctx = this.ctx;
    const ballTheme = BALL_STYLES[this.config.ball] || BALL_STYLES[0];
    let alpha = 1;
    if (this.invisTimer > 0) alpha = this.invisOwner !== myIdx ? 0.04 : 0.35;

    const inLeft = b.x < NET_X;
    const isSlowed = inLeft
      ? this.slowBallTimer[0] > 0 && (b.lastShooter !== 0 || b.vx <= 60)
      : this.slowBallTimer[1] > 0 && (b.lastShooter !== 1 || b.vx >= -60);
    const isHeavy = inLeft ? this.heavyDropTimer[1] > 0 : this.heavyDropTimer[0] > 0;

    // Motion ribbon trail
    if (b.trail.length > 1 && alpha > 0.2) {
      const trailCol = b.powerGlow > 0.6 ? '#f97316' : b.powerGlow > 0.35 ? '#ff2e7e' : b.isClone ? '#10b981' : ballTheme.glow;
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < b.trail.length - 1; i++) {
        const pt = b.trail[i];
        const tAlpha = (1 - i / b.trail.length) * (b.powerGlow > 0 ? 0.45 : 0.26) * alpha;
        const tRad = BALL_R * (1 - i / (b.trail.length * 1.15));
        ctx.globalAlpha = tAlpha;
        ctx.fillStyle = trailCol;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(4, tRad), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.save();
    ctx.globalAlpha = alpha;

    // Ground shadow + glowing pool light beneath the ball
    const sh = Math.max(0.2, 1 - (GROUND_Y - b.y) / 450);
    const glowHex = b.powerGlow > 0.55 ? '#f97316' : isHeavy ? '#e11d48' : isSlowed ? '#06b6d4' : b.isClone ? '#10b981' : ballTheme.glow;
    const gs = getGlowSprite(glowHex);

    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * sh * (b.powerGlow > 0 ? 0.65 : 0.34);
    ctx.drawImage(gs, b.x - 56 * sh, GROUND_Y - 16, 112 * sh, 36);
    ctx.restore();

    ctx.fillStyle = `rgba(0,0,0,${(0.38 * sh * alpha).toFixed(2)})`;
    ctx.beginPath();
    ctx.ellipse(b.x, GROUND_Y + 4, BALL_R * sh * 1.15, 7 * sh, 0, 0, Math.PI * 2);
    ctx.fill();

    ctx.translate(b.x, b.y);

    // Ball ambient aura halo
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.globalAlpha = alpha * (b.powerGlow > 0 ? 0.72 : 0.38);
    const auraR = b.powerGlow > 0 ? 64 : 44;
    ctx.drawImage(gs, -auraR, -auraR, auraR * 2, auraR * 2);
    ctx.restore();

    if (isSlowed) {
      ctx.strokeStyle = '#06b6d4';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(0, 0, BALL_R + 8, 0, Math.PI * 2);
      ctx.stroke();
    }
    if (isHeavy) {
      ctx.strokeStyle = '#e11d48';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(-14, -BALL_R - 16);
      ctx.lineTo(-14, -BALL_R - 3);
      ctx.moveTo(0, -BALL_R - 23);
      ctx.lineTo(0, -BALL_R - 5);
      ctx.moveTo(14, -BALL_R - 16);
      ctx.lineTo(14, -BALL_R - 3);
      ctx.stroke();
    }
    if (b.powerGlow > 0) {
      ctx.strokeStyle = 'rgba(255, 130, 30, 0.85)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(0, 0, BALL_R + 3, 0, Math.PI * 2);
      ctx.stroke();
    }

    ctx.save();
    ctx.rotate(b.rot);
    const sprite = getBallSprite(this.config.ball, b.isClone);
    const half = sprite.width / 2;
    ctx.drawImage(sprite, -half, -half);
    ctx.restore();
    ctx.restore();
  }

  private render() {
    const ctx = this.ctx;
    const theme = COURT_STYLES[this.config.court] || COURT_STYLES[0];
    const nowSec = performance.now() * 0.001;
    const myIdx = this.mode === 'guest' ? 1 : 0;
    const arenaCache = getArenaCache(this.config.court);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const isPortrait = this.viewH > this.viewW;
    const isCompactLandscape = !isPortrait && this.viewH <= 560;
    const topHudPad = isCompactLandscape ? 42 : 54;
    const bottomCtrlPad = isCompactLandscape ? 62 : isPortrait ? 96 : 84;

    const PLAY_H = GROUND_Y + 34;
    const availW = Math.max(200, this.viewW - 10);
    const availH = Math.max(150, this.viewH - topHudPad - bottomCtrlPad);

    const scale = Math.min(availW / WORLD_W, availH / PLAY_H);
    const offsetX = (this.viewW - WORLD_W * scale) / 2;
    const offsetY = isPortrait
      ? topHudPad + Math.max(8, (availH - PLAY_H * scale) * 0.42)
      : topHudPad + (availH - PLAY_H * scale) / 2;

    const floorStart = offsetY + GROUND_Y * scale;
    ctx.fillStyle = theme.sky1;
    ctx.fillRect(0, 0, this.viewW, Math.max(0, floorStart));
    ctx.fillStyle = theme.floor2;
    ctx.fillRect(0, floorStart, this.viewW, Math.max(0, this.viewH - floorStart));

    const sx = this.shakeTime > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    const sy = this.shakeTime > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    ctx.translate(offsetX + sx, offsetY + sy);
    ctx.scale(scale, scale);

    ctx.drawImage(arenaCache, 0, 0);
    this.drawSweepingLights(nowSec, this.config.court);
    this.drawGlassImpactFlashes();
    this.drawAmbientMotes();

    if (this.slowBallTimer[0] > 0)
      this.drawHalfCourtAura(WALL_L, NET_X, '#06b6d4', '⏱️ إبطاء الكرة', this.slowBallTimer[0], nowSec, false);
    if (this.slowBallTimer[1] > 0)
      this.drawHalfCourtAura(NET_X, WALL_R, '#06b6d4', '⏱️ إبطاء الكرة', this.slowBallTimer[1], nowSec, false);
    if (this.heavyDropTimer[0] > 0)
      this.drawHalfCourtAura(NET_X, WALL_R, '#e11d48', '☄️ جاذبية ثقيلة', this.heavyDropTimer[0], nowSec, true);
    if (this.heavyDropTimer[1] > 0)
      this.drawHalfCourtAura(WALL_L, NET_X, '#e11d48', '☄️ جاذبية ثقيلة', this.heavyDropTimer[1], nowSec, true);

    // Check ALL active balls for highest danger warning on each side!
    let maxBouncesL = 0;
    let maxTouchesL = 0;
    let maxBouncesR = 0;
    let maxTouchesR = 0;
    for (let i = 0; i < this.balls.length; i++) {
      const b = this.balls[i];
      if (b.sideTouchesL > maxTouchesL) maxTouchesL = b.sideTouchesL;
      if (b.bouncesL > maxBouncesL) maxBouncesL = b.bouncesL;
      if (b.sideTouchesR > maxTouchesR) maxTouchesR = b.sideTouchesR;
      if (b.bouncesR > maxBouncesR) maxBouncesR = b.bouncesR;
    }
    if (maxTouchesL > 0) {
      const msgL =
        maxTouchesL >= 2 ? 'لمسة أخيرة! 🔥' : maxBouncesL === 1 ? 'لمسة أرض 1 ⚠️' : 'فرصة حائط/شبكة 🧱';
      this.drawBounceTag(NET_X / 2, GROUND_Y + 22, msgL, maxTouchesL >= 2 || maxBouncesL === 1);
    }
    if (maxTouchesR > 0) {
      const msgR =
        maxTouchesR >= 2 ? 'لمسة أخيرة! 🔥' : maxBouncesR === 1 ? 'لمسة أرض 1 ⚠️' : 'فرصة حائط/شبكة 🧱';
      this.drawBounceTag(NET_X + (WORLD_W - NET_X) / 2, GROUND_Y + 22, msgR, maxTouchesR >= 2 || maxBouncesR === 1);
    }

    this.drawNet();

    for (let i = 0; i < this.shockwaves.length; i++) {
      const sw = this.shockwaves[i];
      ctx.save();
      ctx.globalAlpha = Math.max(0, sw.life / sw.maxLife) * 0.88;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 4.2;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    for (let i = 0; i < this.players.length; i++) {
      this.drawFootballBoot(this.players[i], myIdx);
    }
    for (let i = 0; i < this.balls.length; i++) {
      this.drawPadelBall(this.balls[i], myIdx);
    }

    for (let i = 0; i < this.particles.length; i++) {
      const pt = this.particles[i];
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      if (pt.isConfetti) {
        ctx.save();
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot || 0);
        ctx.fillRect(-pt.r, -pt.r * 0.45, pt.r * 2, pt.r * 0.9);
        ctx.restore();
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  private loop = (now: number) => {
    if (!this.running) return;
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
    this.lastFrameTime = now;

    if (this.mode !== 'guest') {
      this.updatePhysics(rawDt);
      if (this.mode === 'host' && this.peerManager) {
        this.netSyncAcc += rawDt;
        // ~33Hz compact unreliable state snapshots (guarded by bufferedAmount!)
        if (this.netSyncAcc >= 0.030) {
          this.netSyncAcc = 0;
          this.peerManager.sendFast({
            type: 'state',
            state: {
              seq: ++this.stateSeqCounter,
              tNow: now,
              p: this.players.map((p) => ({
                x: Math.round(p.x),
                y: Math.round(p.y),
                vx: Math.round(p.vx),
                vy: Math.round(p.vy),
                kt: Number(p.kickTimer.toFixed(3)),
                kg: p.kickGrade,
                kb: p.kickBack,
                st: Number(p.speedTimer.toFixed(2)),
                ss: p.superShoot,
                sj: p.superJump,
                u: p.cards.map((c) => c.used),
              })),
              b: this.balls.map((b) => ({
                x: Math.round(b.x),
                y: Math.round(b.y),
                vx: Math.round(b.vx),
                vy: Math.round(b.vy),
                r: Number(b.rot.toFixed(2)),
                bL: b.bouncesL,
                bR: b.bouncesR,
                tL: b.sideTouchesL,
                tR: b.sideTouchesR,
                ls: b.lastShooter,
                cl: b.isClone,
                pg: Number(b.powerGlow.toFixed(2)),
              })),
              s: [this.scores[0], this.scores[1]],
              t: this.targetScore,
              nr: [Number(this.netRaise[0].toFixed(2)), Number(this.netRaise[1].toFixed(2))],
              sb: [Number(this.slowBallTimer[0].toFixed(2)), Number(this.slowBallTimer[1].toFixed(2))],
              hd: [Number(this.heavyDropTimer[0].toFixed(2)), Number(this.heavyDropTimer[1].toFixed(2))],
              inv: Number(this.invisTimer.toFixed(2)),
              invO: this.invisOwner,
              sp: Number(this.splitTimer.toFixed(2)),
              mo: this.matchOver,
              pr: Number(this.pointResetTimer.toFixed(2)),
            },
          });
        }
      }
    } else {
      this.updateGuestInterpolation(rawDt);
      // Lightweight input keep-alive while holding a key so unreliable drops never leave a button stuck
      this.inputKeepAliveAcc += rawDt;
      if (this.inputKeepAliveAcc >= 0.085 && this.peerManager) {
        this.inputKeepAliveAcc = 0;
        if (
          this.localInput.left ||
          this.localInput.right ||
          this.localInput.jump ||
          this.localInput.shootHold
        ) {
          this.peerManager.sendFast({
            type: 'input',
            seq: this.peerManager.getNextInputSeq(),
            input: { ...this.localInput },
          });
        }
      }
    }

    this.render();
    this.rafId = requestAnimationFrame(this.loop);
  };
}
