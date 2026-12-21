import {
  BALL_GRAV,
  BALL_R,
  BALL_SPEED_LEVELS,
  BALL_STYLES,
  BOOT_CAPSULE_R,
  BOOT_SCALE,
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
  SLOT_SPAWN_X,
  WALL_L,
  WALL_R,
  WALL_RESTITUTION,
  WORLD_W,
  drawRoundRectPath,
  type CameraMode,
  type GameConfig,
  type GameMode,
  type InputState,
  type PowerCardId,
  type RosterSlot,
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
import type { BallSnapshot, PeerManager2v2, WorldSnapshot } from './peer';

interface CardSlotState {
  id: PowerCardId;
  used: boolean;
}

interface PlayerEntity {
  idx: number;
  team: 0 | 1;
  name: string;
  bootStyle: number;
  isHuman: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  onGround: boolean;
  kickTimer: number;
  kickDuration: number;
  kickGrade: number;
  kickBack: boolean;
  cards: CardSlotState[];
  speedTimer: number;
  superShoot: boolean;
  superJump: boolean;
  targetX: number;
  targetY: number;
}

interface BallEntity {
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
  targetX: number;
  targetY: number;
  trail: { x: number; y: number }[];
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

interface DustMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  alpha: number;
  phase: number;
}

export interface HudCardState {
  id: PowerCardId;
  used: boolean;
  active: boolean;
}

export interface HudSnapshot {
  mySlot: number;
  t0Names: string;
  t1Names: string;
  t0Cards: HudCardState[];
  t1Cards: HudCardState[];
  myCards: HudCardState[];
  score0: number;
  score1: number;
  targetScore: number;
  banner: string | null;
  matchOver: {
    winTeam: 0 | 1;
    winnerLabel: string;
    winnerNames: string;
    s0: number;
    s1: number;
    canPlayAgain: boolean;
  } | null;
}

export interface EngineCallbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onChargeUpdate: (val: number) => void;
  onControlHighlight: (input: InputState) => void;
}

export interface StartMatchParams {
  config: GameConfig;
  mode: GameMode;
  mySlot: number;
  roster: RosterSlot[];
  cameraMode: CameraMode;
  peerManager: PeerManager2v2 | null;
}

const EMPTY_INPUT: InputState = { left: false, right: false, jump: false, shootHold: false };

export class TallBall2v2Engine {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private callbacks: EngineCallbacks;

  private config: GameConfig;
  private mode: GameMode = 'single';
  private mySlot = 0;
  private cameraMode: CameraMode = 'smart';
  private peerManager: PeerManager2v2 | null = null;

  private viewW = window.innerWidth;
  private viewH = window.innerHeight;
  private dpr = 1;
  private cam = { centerX: 1100, spanW: 2500 };

  private running = false;
  private rafId = 0;
  private lastFrameTime = 0;
  private netSendAccum = 0;
  private netSeq = 0;
  private guestInputKeepAlive = 0;

  private players: PlayerEntity[] = [];
  private balls: BallEntity[] = [];
  private particles: Particle[] = [];
  private shockwaves: Shockwave[] = [];
  private dustMotes: DustMote[] = [];

  private scores: [number, number] = [0, 0];
  private targetScore = 8;
  private pointResetTimer = 0;
  private serveSide = 0;
  private matchOver = false;
  private winnerTeam: 0 | 1 = 0;

  private shakeTime = 0;
  private shakeMag = 0;
  private wallFlashL = 0;
  private wallFlashR = 0;
  private netRippleAmp = 0;
  private netRippleVel = 0;
  private goalFlash = 0;
  private goalFlashColor = '#00e5ff';

  private netRaise: [number, number] = [0, 0];
  private slowBallTimer: [number, number] = [0, 0];
  private heavyDropTimer: [number, number] = [0, 0];
  private invisTimer = 0;
  private invisTeam = -1;
  private splitTimer = 0;

  private shootCharge = [0, 0, 0, 0];
  private wasShootHold = [false, false, false, false];
  private shotFiredThisPress = [false, false, false, false];
  private jumpBuffer = [0, 0, 0, 0];
  private coyoteTimer = [0, 0, 0, 0];
  private aiRecoveryTimer = [0, 0, 0, 0];

  private remoteInputs: Record<number, InputState> = {};
  public kbInput: InputState = { ...EMPTY_INPUT };
  public touchInput: InputState = { ...EMPTY_INPUT };
  public mouseInput: InputState = { ...EMPTY_INPUT };
  public localInput: InputState = { ...EMPTY_INPUT };
  private pressedCodes = new Set<string>();

  private guestPrevScores: [number, number] = [0, 0];
  private guestMatchOver = false;
  private bannerText: string | null = null;
  private bannerTimer: number | null = null;
  private lastHudKey = '';
  private lastChargePct = -1;

  constructor(canvas: HTMLCanvasElement, initialConfig: GameConfig, callbacks: EngineCallbacks) {
    this.canvas = canvas;
    const context = canvas.getContext('2d', { alpha: false });
    if (!context) throw new Error('Canvas 2D context unavailable');
    this.ctx = context;
    this.config = { ...initialConfig };
    this.callbacks = callbacks;

    for (let i = 0; i < 42; i++) {
      this.dustMotes.push({
        x: Math.random() * WORLD_W,
        y: CEIL_Y + 30 + Math.random() * (GROUND_Y - CEIL_Y - 70),
        vx: (Math.random() - 0.5) * 28,
        vy: -10 - Math.random() * 16,
        r: 1.8 + Math.random() * 2.8,
        alpha: 0.14 + Math.random() * 0.28,
        phase: Math.random() * Math.PI * 2,
      });
    }
  }

  public setCameraMode(next: CameraMode) {
    this.cameraMode = next;
  }

  public start(params: StartMatchParams) {
    this.config = { ...params.config };
    this.mode = params.mode;
    this.mySlot = params.mySlot;
    this.cameraMode = params.cameraMode;
    this.peerManager = params.peerManager;
    this.clearAllInputs();

    this.scores = [0, 0];
    this.targetScore = 8;
    this.matchOver = false;
    this.winnerTeam = 0;
    this.pointResetTimer = 0;
    this.serveSide = 0;
    this.netRaise = [0, 0];
    this.slowBallTimer = [0, 0];
    this.heavyDropTimer = [0, 0];
    this.invisTimer = 0;
    this.invisTeam = -1;
    this.splitTimer = 0;
    this.particles = [];
    this.shockwaves = [];
    this.shakeTime = 0;
    this.shakeMag = 0;
    this.wallFlashL = 0;
    this.wallFlashR = 0;
    this.netRippleAmp = 0;
    this.netRippleVel = 0;
    this.goalFlash = 0;
    this.guestPrevScores = [0, 0];
    this.guestMatchOver = false;
    this.remoteInputs = {};
    this.bannerText = null;
    this.lastHudKey = '';
    this.lastChargePct = -1;
    this.netSeq = 0;
    this.netSendAccum = 0;
    this.guestInputKeepAlive = 0;
    if (this.bannerTimer !== null) {
      window.clearTimeout(this.bannerTimer);
      this.bannerTimer = null;
    }

    this.players = params.roster.map((r, i) => ({
      idx: i,
      team: r.team,
      name: r.name,
      bootStyle: r.boot,
      isHuman: r.isHuman,
      x: SLOT_SPAWN_X[i],
      y: BOOT_Y_REST,
      vx: 0,
      vy: 0,
      onGround: true,
      kickTimer: 0,
      kickDuration: 0.26,
      kickGrade: 1,
      kickBack: false,
      cards: r.cards.map((id) => ({ id, used: false })),
      speedTimer: 0,
      superShoot: false,
      superJump: false,
      targetX: SLOT_SPAWN_X[i],
      targetY: BOOT_Y_REST,
    }));

    this.cam.centerX = SLOT_SPAWN_X[this.mySlot] < NET_X ? 1100 : WORLD_W - 1100;
    this.cam.spanW = 2500;

    this.resetPositionsForServe();
    this.handleResize();

    this.running = true;
    this.lastFrameTime = performance.now();
    if (this.rafId) cancelAnimationFrame(this.rafId);

    const loop = (now: number) => {
      if (!this.running) return;
      const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      if (this.mode !== 'guest') {
        this.updatePhysics(rawDt);
        if (this.mode === 'host' && this.peerManager) {
          this.netSendAccum += rawDt;
          if (this.netSendAccum >= 0.031) {
            this.netSendAccum = 0;
            this.sendWorldSnapshot();
          }
        }
      } else {
        this.updateGuestVisuals(rawDt);
        this.shootCharge[this.mySlot] = this.localInput.shootHold
          ? Math.min(1, (this.shootCharge[this.mySlot] || 0) + rawDt * 2.35)
          : 0;
        this.emitChargeIfChanged(this.shootCharge[this.mySlot]);
        this.guestInputKeepAlive += rawDt;
        if (
          this.peerManager &&
          this.guestInputKeepAlive >= 0.085 &&
          (this.localInput.left ||
            this.localInput.right ||
            this.localInput.jump ||
            this.localInput.shootHold)
        ) {
          this.guestInputKeepAlive = 0;
          this.peerManager.sendFastToHost({
            type: 'input',
            seq: this.peerManager.getNextInputSeq(),
            input: { ...this.localInput },
          });
        }
      }

      this.render(rawDt, now * 0.001);
      this.rafId = requestAnimationFrame(loop);
    };

    this.rafId = requestAnimationFrame(loop);
  }

  public stop() {
    this.running = false;
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    if (this.bannerTimer !== null) {
      window.clearTimeout(this.bannerTimer);
      this.bannerTimer = null;
    }
    this.clearAllInputs();
  }

  public handleResize() {
    const vv = window.visualViewport;
    this.viewW = Math.round(vv?.width ?? window.innerWidth);
    this.viewH = Math.round(vv?.height ?? window.innerHeight);
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    this.canvas.width = Math.max(1, Math.floor(this.viewW * this.dpr));
    this.canvas.height = Math.max(1, Math.floor(this.viewH * this.dpr));
  }

  public handleVisibilityChange() {
    if (document.hidden) this.clearAllInputs();
    this.lastFrameTime = performance.now();
  }

  public setRemoteInput(slot: number, input: InputState) {
    this.remoteInputs[slot] = { ...input };
  }

  public replacePlayerWithBot(slot: number, botName: string) {
    const p = this.players[slot];
    if (!p) return;
    p.isHuman = false;
    p.name = botName;
    delete this.remoteInputs[slot];
    this.pushHud(true);
  }

  public applyRemoteCardUse(slot: number, slotIdx: number) {
    this.activatePowerCard(slot, slotIdx);
  }

  public triggerCardFromUI(slotIdx: number) {
    if (!this.running || this.matchOver || this.pointResetTimer > 0) return;
    if (this.mode === 'guest') {
      this.peerManager?.sendReliableToHost({ type: 'useCard', slotIdx });
    } else {
      this.activatePowerCard(this.mySlot, slotIdx);
    }
  }

  public syncCombinedInput() {
    let changed = false;
    const keys: (keyof InputState)[] = ['left', 'right', 'jump', 'shootHold'];
    for (const k of keys) {
      const val = Boolean(this.kbInput[k] || this.touchInput[k] || this.mouseInput[k]);
      if (this.localInput[k] !== val) {
        this.localInput[k] = val;
        changed = true;
      }
    }
    this.callbacks.onControlHighlight({ ...this.localInput });
    if (changed && this.mode === 'guest' && this.peerManager) {
      this.guestInputKeepAlive = 0;
      this.peerManager.sendFastToHost({
        type: 'input',
        seq: this.peerManager.getNextInputSeq(),
        input: { ...this.localInput },
      });
    }
  }

  public clearAllInputs() {
    this.kbInput = { ...EMPTY_INPUT };
    this.touchInput = { ...EMPTY_INPUT };
    this.mouseInput = { ...EMPTY_INPUT };
    this.pressedCodes.clear();
    this.syncCombinedInput();
  }

  private mapKeyToAction(e: { code?: string; key?: string }): keyof InputState | null {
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

  public handleKeyDown(e: KeyboardEvent) {
    if (!this.running) return;
    SFX.unlock();
    const act = this.mapKeyToAction(e);
    if (act) {
      e.preventDefault();
      this.pressedCodes.add(e.code || e.key);
      this.kbInput[act] = true;
      this.syncCombinedInput();
      return;
    }
    if (e.code === 'Digit1' || e.code === 'Numpad1' || e.key === '1') {
      e.preventDefault();
      this.triggerCardFromUI(0);
    } else if (e.code === 'Digit2' || e.code === 'Numpad2' || e.key === '2') {
      e.preventDefault();
      this.triggerCardFromUI(1);
    }
  }

  public handleKeyUp(e: KeyboardEvent) {
    if (!this.running) return;
    const act = this.mapKeyToAction(e);
    if (act) {
      this.pressedCodes.delete(e.code || e.key);
      let stillHeld = false;
      this.pressedCodes.forEach((cd) => {
        if (this.mapKeyToAction({ code: cd, key: cd }) === act) stillHeld = true;
      });
      this.kbInput[act] = stillHeld;
      this.syncCombinedInput();
    }
  }

  private emitSFX(name: SfxName, arg?: number) {
    SFX.play(name, arg);
    if (this.mode === 'host' && this.peerManager) {
      this.peerManager.broadcastFast({ type: 'sfx', sfxName: name, arg });
    }
  }

  private showBanner(msg: string, ms = 900) {
    this.bannerText = msg;
    this.pushHud(true);
    if (this.bannerTimer !== null) window.clearTimeout(this.bannerTimer);
    if (msg && ms > 0) {
      this.bannerTimer = window.setTimeout(() => {
        this.bannerText = null;
        this.pushHud(true);
      }, ms);
    }
  }

  private emitChargeIfChanged(val: number) {
    const pct = Math.round(val * 100);
    if (pct !== this.lastChargePct) {
      this.lastChargePct = pct;
      this.callbacks.onChargeUpdate(val);
    }
  }

  private spawnBall(x: number, y: number, vx: number, vy: number, isClone = false): BallEntity {
    return {
      x,
      y,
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
      targetX: x,
      targetY: y,
      trail: [],
    };
  }

  private spawnParticles(x: number, y: number, color: string, count = 10) {
    const room = 95 - this.particles.length;
    if (room <= 0) return;
    for (let i = 0; i < Math.min(count, room); i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 110 + Math.random() * 310;
      this.particles.push({
        x,
        y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 55,
        life: 0.28 + Math.random() * 0.24,
        maxLife: 0.52,
        r: 2.8 + Math.random() * 4,
        color,
      });
    }
  }

  private spawnConfetti(centerX: number, winTeam: 0 | 1) {
    const palette =
      winTeam === 0
        ? ['#00e5ff', '#38bdf8', '#ffffff', '#7dd3fc']
        : ['#ffc400', '#fb923c', '#ffffff', '#fde047'];
    for (let i = 0; i < 30; i++) {
      if (this.particles.length >= 120) break;
      const a = -Math.PI * 0.85 + Math.random() * Math.PI * 0.7;
      const sp = 220 + Math.random() * 420;
      this.particles.push({
        x: centerX + (Math.random() - 0.5) * 140,
        y: GROUND_Y - 80,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp - 120,
        life: 0.85 + Math.random() * 0.45,
        maxLife: 1.3,
        r: 5 + Math.random() * 4,
        color: palette[i % palette.length],
        isConfetti: true,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 10,
      });
    }
  }

  private addShockwave(x: number, y: number, color: string, maxR = 72) {
    if (this.shockwaves.length >= 16) this.shockwaves.shift();
    this.shockwaves.push({ x, y, r: 10, maxR, color, life: 0.28, maxLife: 0.28 });
  }

  private triggerShake(mag: number, time = 0.14) {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, time);
  }

  private isCardActive(p: PlayerEntity, id: PowerCardId): boolean {
    return (
      (id === 'raiseNet' && this.netRaise[p.team] > 0) ||
      (id === 'speed' && p.speedTimer > 0) ||
      (id === 'invis' && this.invisTimer > 0 && this.invisTeam === p.team) ||
      (id === 'powerShot' && p.superShoot) ||
      (id === 'highJump' && p.superJump) ||
      (id === 'slowBall' && this.slowBallTimer[p.team] > 0) ||
      (id === 'heavyDrop' && this.heavyDropTimer[p.team] > 0) ||
      (id === 'split' && this.splitTimer > 0)
    );
  }

  private pushHud(force = false) {
    if (this.players.length < 4) return;
    const key = `${this.mySlot}|${this.scores[0]}|${this.scores[1]}|${this.targetScore}|${this.bannerText || ''}|${this.matchOver ? 1 : 0}|${this.players
      .map((p) => p.cards.map((c) => `${c.used ? 1 : 0}${this.isCardActive(p, c.id) ? 1 : 0}`).join(''))
      .join(',')}`;
    if (!force && key === this.lastHudKey) return;
    this.lastHudKey = key;

    const t0 = this.players.filter((p) => p.team === 0);
    const t1 = this.players.filter((p) => p.team === 1);
    const me = this.players[this.mySlot] || this.players[0];

    this.callbacks.onHudUpdate({
      mySlot: this.mySlot,
      t0Names: t0.map((p) => p.name).join(' + '),
      t1Names: t1.map((p) => p.name).join(' + '),
      t0Cards: t0.flatMap((p) => p.cards.map((c) => ({ id: c.id, used: c.used, active: c.used && this.isCardActive(p, c.id) }))),
      t1Cards: t1.flatMap((p) => p.cards.map((c) => ({ id: c.id, used: c.used, active: c.used && this.isCardActive(p, c.id) }))),
      myCards: me.cards.map((c) => ({ id: c.id, used: c.used, active: c.used && this.isCardActive(me, c.id) })),
      score0: this.scores[0],
      score1: this.scores[1],
      targetScore: this.targetScore,
      banner: this.bannerText,
      matchOver: this.matchOver
        ? {
            winTeam: this.winnerTeam,
            winnerLabel: this.winnerTeam === 0 ? 'الفريق الأزرق' : 'الفريق الذهبي',
            winnerNames: this.players
              .filter((p) => p.team === this.winnerTeam)
              .map((p) => p.name)
              .join(' + '),
            s0: this.scores[0],
            s1: this.scores[1],
            canPlayAgain: this.mode !== 'guest',
          }
        : null,
    });
  }

  private resetPositionsForServe() {
    this.players.forEach((p, i) => {
      p.x = SLOT_SPAWN_X[i];
      p.y = BOOT_Y_REST;
      p.targetX = p.x;
      p.targetY = p.y;
      p.vx = 0;
      p.vy = 0;
      p.onGround = true;
      this.shootCharge[i] = 0;
      this.wasShootHold[i] = false;
      this.shotFiredThisPress[i] = false;
      this.jumpBuffer[i] = 0;
      this.coyoteTimer[i] = 0;
      this.aiRecoveryTimer[i] = 0;
    });
    this.splitTimer = 0;
    this.balls = [this.spawnBall(this.serveSide === 0 ? 780 : WORLD_W - 780, 210, 0, 140, false)];
    this.emitChargeIfChanged(0);
    this.pushHud(true);
  }

  private activatePowerCard(pIdx: number, slotIdx: number) {
    if (this.matchOver || this.pointResetTimer > 0) return;
    const p = this.players[pIdx];
    if (!p) return;
    const card = p.cards[slotIdx];
    if (!card || card.used) return;
    card.used = true;
    this.emitSFX('power');

    if (card.id === 'raiseNet') this.netRaise[p.team] = 3.0;
    else if (card.id === 'speed') p.speedTimer = 3.0;
    else if (card.id === 'invis') {
      this.invisTimer = 3.0;
      this.invisTeam = p.team;
    } else if (card.id === 'powerShot') p.superShoot = true;
    else if (card.id === 'highJump') p.superJump = true;
    else if (card.id === 'slowBall') this.slowBallTimer[p.team] = 3.0;
    else if (card.id === 'heavyDrop') this.heavyDropTimer[p.team] = 3.0;
    else if (card.id === 'split' && this.balls.length > 0 && this.balls.length < 2) {
      const b = this.balls[0];
      const cl = this.spawnBall(
        b.x,
        b.y,
        b.vx * 0.85 + (p.team === 0 ? 280 : -280),
        b.vy - 240,
        true
      );
      cl.lastShooter = b.lastShooter;
      this.balls.push(cl);
      this.splitTimer = 3.0;
      this.spawnParticles(b.x, b.y, '#10b981', 16);
      this.addShockwave(b.x, b.y, '#10b981', 90);
    }

    this.spawnParticles(p.x, p.y - 20, p.team === 0 ? '#00e5ff' : '#ffc400', 10);
    this.pushHud(true);
  }

  private onBallSavedByWallOrNet(b: BallEntity) {
    if (b.x < NET_X) {
      if (b.bouncesL === 1 && b.sideTouchesL < 2) b.bouncesL = 0;
    } else {
      if (b.bouncesR === 1 && b.sideTouchesR < 2) b.bouncesR = 0;
    }
  }

  private getBootClosest(p: PlayerEntity, bx: number) {
    const dir = p.team === 0 ? 1 : -1;
    const xA = p.x - 17 * dir;
    const xB = p.x + 26 * dir;
    return {
      cx: Math.max(Math.min(xA, xB), Math.min(Math.max(xA, xB), bx)),
      cy: p.y + 1,
    };
  }

  private clampPlayerX(p: PlayerEntity) {
    if (p.team === 0) {
      p.x = Math.max(WALL_L + 48, Math.min(NET_X - NET_W / 2 - 60, p.x));
    } else {
      p.x = Math.max(NET_X + NET_W / 2 + 60, Math.min(WALL_R - 48, p.x));
    }
  }

  private clampBallToSide(b: BallEntity, team: 0 | 1) {
    if (b.y + BALL_R > GROUND_Y - NET_H) {
      if (team === 0) b.x = Math.min(b.x, NET_X - NET_W / 2 - BALL_R - 1);
      else b.x = Math.max(b.x, NET_X + NET_W / 2 + BALL_R + 1);
    }
  }

  private executeBootKick(p: PlayerEntity, b: BallEntity, inp: InputState, isBehind: boolean) {
    const dir = p.team === 0 ? 1 : -1;
    const pf = (p.team === 0 && inp.right) || (p.team === 1 && inp.left);
    const pb = (p.team === 0 && inp.left) || (p.team === 1 && inp.right);

    p.kickTimer = 0;
    p.kickBack = isBehind && pf;
    b.lastShooter = p.team;

    let spd = [0, 2450, 2850, 3280][p.kickGrade] || 2450;
    if (p.superShoot) {
      spd *= 1.28;
      p.superShoot = false;
      b.powerGlow = 0.95;
      this.triggerShake(9, 0.22);
      this.spawnParticles(b.x, b.y, '#f97316', 20);
      this.addShockwave(b.x, b.y, '#f97316', 100);
      this.pushHud(true);
    } else if (p.kickGrade === 3) {
      b.powerGlow = 0.55;
      this.triggerShake(5.5, 0.14);
      this.addShockwave(b.x, b.y, '#ff2e7e', 76);
    } else if (p.kickGrade === 2) {
      this.addShockwave(b.x, b.y, '#ffc400', 58);
    }

    let vx: number;
    let vy: number;
    if (p.kickBack) {
      const ang = ((!p.onGround ? -26 : -52) * Math.PI) / 180;
      vx = Math.cos(ang) * spd * dir;
      vy = Math.sin(ang) * spd;
    } else {
      const ncy = GROUND_Y - NET_H - BALL_R - 8;
      const sd = !p.onGround
        ? pb
          ? -38
          : pf
            ? 34
            : 18
        : pb
          ? -54
          : pf
            ? p.kickGrade === 3
              ? -22
              : -28
            : p.kickGrade === 3
              ? -32
              : p.kickGrade === 2
                ? -36
                : -40;
      let cd = sd;
      if (!pb) {
        for (let d = sd; d >= -78; d -= 3) {
          const r = (d * Math.PI) / 180;
          const tvx = Math.cos(r) * spd * dir;
          const tvy = Math.sin(r) * spd;
          if (Math.abs(tvx) < 20) {
            cd = d;
            break;
          }
          const tn = (NET_X - b.x) / tvx;
          if (tn <= 0 || b.y + tvy * tn + 0.5 * BALL_GRAV * tn * tn <= ncy) {
            cd = d;
            break;
          }
          cd = d;
        }
      }
      const fr = (cd * Math.PI) / 180;
      vx = Math.cos(fr) * spd * dir;
      vy = Math.sin(fr) * spd;
    }

    b.vx = vx;
    b.vy = vy;
    const { cx, cy } = this.getBootClosest(p, b.x);
    const ms = BOOT_CAPSULE_R + BALL_R;
    if (Math.hypot(b.x - cx, b.y - cy) < ms) {
      b.x = cx + dir * (ms + 2);
      this.clampBallToSide(b, p.team);
    }

    this.emitSFX('kick', p.kickGrade);
    this.spawnParticles(
      b.x,
      b.y,
      p.kickGrade === 3 ? '#ff2e7e' : p.kickGrade === 2 ? '#ffc400' : '#00e5ff',
      8 + p.kickGrade * 3
    );
  }

  private getAIInput(idx: number, dt: number): InputState {
    const ai = this.players[idx];
    const inp: InputState = { left: false, right: false, jump: false, shootHold: false };
    if (!ai || this.pointResetTimer > 0 || this.matchOver || this.balls.length === 0) return inp;
    if (this.aiRecoveryTimer[idx] > 0) this.aiRecoveryTimer[idx] = Math.max(0, this.aiRecoveryTimer[idx] - dt);

    const mate = this.players[idx === 0 ? 1 : idx === 1 ? 0 : idx === 2 ? 3 : 2];
    const isLeft = ai.team === 0;
    let tb = this.balls[0];
    for (const b of this.balls) {
      if (
        (isLeft ? b.x < NET_X : b.x > NET_X) &&
        (!(isLeft ? tb.x < NET_X : tb.x > NET_X) || b.y > tb.y)
      ) {
        tb = b;
      }
    }

    const nowSec = performance.now() * 0.001;
    const confused = this.invisTimer > 0 && this.invisTeam !== ai.team;
    const predX = tb.x + tb.vx * Math.max(0.02, Math.min(0.14, (GROUND_Y - tb.y) / 1950));
    const onMySide = isLeft
      ? tb.x < NET_X - 20 || (tb.x < NET_X + 160 && tb.vx < -140)
      : tb.x > NET_X + 20 || (tb.x > NET_X - 160 && tb.vx > 140);
    const frontSlot = idx === 1 || idx === 2;
    const midHalf = isLeft ? (WALL_L + NET_X) / 2 : (NET_X + WALL_R) / 2;

    let chase = false;
    if (onMySide) {
      const ds = Math.abs(ai.x - predX);
      const dm = mate ? Math.abs(mate.x - predX) : 9999;
      chase =
        mate && mate.isHuman
          ? ds + 80 < dm || (ds < 360 && dm > 480)
          : ds <= dm + (frontSlot && (isLeft ? predX > midHalf : predX < midHalf) ? 90 : -90);
    }

    const homeX =
      mate && mate.isHuman
        ? isLeft
          ? mate.x > midHalf
            ? WALL_L + 420
            : NET_X - 460
          : mate.x < midHalf
            ? WALL_R - 420
            : NET_X + 460
        : isLeft
          ? frontSlot
            ? NET_X - 480
            : WALL_L + 420
          : frontSlot
            ? NET_X + 480
            : WALL_R - 420;

    let desX =
      chase && this.aiRecoveryTimer[idx] <= 0.04
        ? predX + (isLeft ? -28 : 28) + (confused ? Math.sin(nowSec * 7.5 + idx) * 240 : Math.sin(nowSec * 2.1 + idx) * 55)
        : homeX;
    desX = Math.max(isLeft ? WALL_L + 56 : NET_X + 78, Math.min(isLeft ? NET_X - 78 : WALL_R - 56, desX));

    if (ai.x < desX - 38) inp.right = true;
    else if (ai.x > desX + 38) inp.left = true;

    const dx = tb.x - ai.x;
    const dist = Math.hypot(dx, tb.y - ai.y);
    if (
      ai.onGround &&
      !confused &&
      this.aiRecoveryTimer[idx] <= 0 &&
      chase &&
      dist < 175 &&
      tb.y < GROUND_Y - 190 &&
      tb.y > 210 &&
      Math.sin(nowSec * 4.2 + idx) > 0.12
    ) {
      inp.jump = true;
    }

    if (dist < 155 && !confused && this.aiRecoveryTimer[idx] <= 0) {
      inp.shootHold = true;
      if (isLeft && dx < -42) {
        inp.right = true;
        inp.left = false;
      } else if (!isLeft && dx > 42) {
        inp.left = true;
        inp.right = false;
      }
      if (dist < 92) {
        inp.shootHold = false;
        this.aiRecoveryTimer[idx] = 0.30;
      }
    }

    if (Math.random() < dt * 0.38) {
      for (let ci = 0; ci < ai.cards.length; ci++) {
        const c = ai.cards[ci];
        if (c.used) continue;
        if (
          (c.id === 'powerShot' && dist < 155) ||
          (c.id === 'slowBall' && onMySide) ||
          (c.id === 'raiseNet' && !onMySide) ||
          (c.id === 'speed' && Math.abs(ai.x - desX) > 320)
        ) {
          this.activatePowerCard(idx, ci);
          break;
        }
      }
    }

    return inp;
  }

  private scorePoint(winTeam: 0 | 1) {
    this.scores[winTeam]++;
    this.serveSide = winTeam === 0 ? 1 : 0;
    this.emitSFX('point');
    this.triggerShake(7.5, 0.22);
    this.goalFlash = 0.45;
    this.goalFlashColor = winTeam === 0 ? '#00e5ff' : '#ffc400';
    this.spawnConfetti(winTeam === 0 ? WORLD_W * 0.72 : WORLD_W * 0.28, winTeam);

    if (this.scores[0] === 7 && this.scores[1] === 7 && this.targetScore === 8) {
      this.targetScore = 9;
      this.showBanner('تعادل 7 - 7! الحسم من 9 🔥', 1700);
    } else if (this.scores[winTeam] >= this.targetScore) {
      this.matchOver = true;
      this.winnerTeam = winTeam;
      this.emitSFX('victory');
      this.showBanner('', 0);
      this.spawnConfetti(NET_X, winTeam);
    } else {
      this.showBanner(`نقطة لـ ${winTeam === 0 ? 'الفريق الأزرق' : 'الفريق الذهبي'}!`, 850);
    }

    this.pointResetTimer = 0.85;
    this.pushHud(true);
  }

  private updateEffects(rawDt: number, bDt: number) {
    if (this.shakeTime > 0) this.shakeTime = Math.max(0, this.shakeTime - rawDt);
    if (this.wallFlashL > 0) this.wallFlashL = Math.max(0, this.wallFlashL - rawDt * 2.8);
    if (this.wallFlashR > 0) this.wallFlashR = Math.max(0, this.wallFlashR - rawDt * 2.8);
    if (this.goalFlash > 0) this.goalFlash = Math.max(0, this.goalFlash - rawDt * 1.4);

    // Damped-spring net ripple
    const springF = -140 * this.netRippleAmp - 9 * this.netRippleVel;
    this.netRippleVel += springF * rawDt;
    this.netRippleAmp += this.netRippleVel * rawDt;

    for (const m of this.dustMotes) {
      m.x += m.vx * rawDt;
      m.y += m.vy * rawDt;
      m.phase += rawDt * 1.5;
      if (m.y < CEIL_Y + 10) {
        m.y = GROUND_Y - 30;
        m.x = Math.random() * WORLD_W;
      }
      if (m.x < WALL_L) m.x = WALL_R - 10;
      else if (m.x > WALL_R) m.x = WALL_L + 10;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.x += pt.vx * bDt;
      pt.y += pt.vy * bDt;
      if (pt.isConfetti) {
        pt.vx *= Math.max(0, 1 - rawDt * 1.8);
        pt.vy += 650 * bDt;
        pt.rot = (pt.rot || 0) + (pt.vrot || 0) * rawDt;
      } else {
        pt.vy += 580 * bDt;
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

    for (const b of this.balls) {
      b.trail.unshift({ x: b.x, y: b.y });
      if (b.trail.length > 16) b.trail.pop();
    }
  }

  private updatePhysics(rawDt: number) {
    const cr = Math.min(0.032, rawDt);
    const pDt = cr * (PLAYER_SPEED_LEVELS[this.config.speed] || 0.78);
    const bDt = cr * (BALL_SPEED_LEVELS[this.config.speed] || 0.62);

    this.updateEffects(rawDt, bDt);

    this.netRaise = [Math.max(0, this.netRaise[0] - rawDt), Math.max(0, this.netRaise[1] - rawDt)];
    this.slowBallTimer = [Math.max(0, this.slowBallTimer[0] - rawDt), Math.max(0, this.slowBallTimer[1] - rawDt)];
    this.heavyDropTimer = [Math.max(0, this.heavyDropTimer[0] - rawDt), Math.max(0, this.heavyDropTimer[1] - rawDt)];
    if (this.invisTimer > 0) this.invisTimer = Math.max(0, this.invisTimer - rawDt);
    if (this.splitTimer > 0) {
      this.splitTimer = Math.max(0, this.splitTimer - rawDt);
      if (this.splitTimer === 0 && this.balls.length > 1) {
        this.balls = this.balls.filter((b) => !b.isClone);
      }
    }

    if (this.matchOver) return;
    if (this.pointResetTimer > 0) {
      this.pointResetTimer -= rawDt;
      if (this.pointResetTimer <= 0) this.resetPositionsForServe();
      return;
    }

    const inputs = this.players.map((p, i) =>
      !p.isHuman
        ? this.getAIInput(i, rawDt)
        : i === this.mySlot
          ? this.localInput
          : this.remoteInputs[i] || EMPTY_INPUT
    );

    for (let i = 0; i < 4; i++) {
      const p = this.players[i];
      const inp = inputs[i];
      if (p.speedTimer > 0) p.speedTimer = Math.max(0, p.speedTimer - rawDt);
      if (p.kickTimer > 0) p.kickTimer = Math.max(0, p.kickTimer - rawDt);
      if (this.jumpBuffer[i] > 0) this.jumpBuffer[i] = Math.max(0, this.jumpBuffer[i] - rawDt);
      this.coyoteTimer[i] = p.onGround ? 0.11 : Math.max(0, this.coyoteTimer[i] - rawDt);
      if (inp.jump) this.jumpBuffer[i] = 0.20;

      const ms = 620 * (!p.isHuman ? 0.88 : 1) * (p.speedTimer > 0 ? 1.5 : 1);
      const tvx = (inp.right ? ms : 0) - (inp.left ? ms : 0);
      if (tvx !== 0) {
        if (Math.sign(p.vx) !== Math.sign(tvx)) p.vx = tvx * 0.72;
        p.vx += (tvx - p.vx) * Math.min(1, rawDt * 26);
      } else {
        p.vx *= Math.max(0, 1 - rawDt * 26);
        if (Math.abs(p.vx) < 8) p.vx = 0;
      }

      if (this.jumpBuffer[i] > 0 && (p.onGround || this.coyoteTimer[i] > 0)) {
        this.jumpBuffer[i] = 0;
        this.coyoteTimer[i] = 0;
        p.vy = -1140 * (p.superJump ? 1.36 : 1);
        p.onGround = false;
        if (p.superJump) {
          p.superJump = false;
          this.spawnParticles(p.x, p.y + BOOT_CAPSULE_R, '#eab308', 14);
          this.addShockwave(p.x, GROUND_Y, '#eab308', 68);
          this.pushHud(true);
        }
        this.emitSFX('jump');
      }

      const jp = inp.shootHold && !this.wasShootHold[i];
      const jr = !inp.shootHold && this.wasShootHold[i];
      if (inp.shootHold && !this.shotFiredThisPress[i]) {
        this.shootCharge[i] = Math.min(1, this.shootCharge[i] + rawDt * (p.onGround ? 2.35 : 2.95));
        if (jp) {
          for (const b of this.balls) {
            const { cx, cy } = this.getBootClosest(p, b.x);
            const bh = (p.team === 0 && b.x < p.x - 50) || (p.team === 1 && b.x > p.x + 50);
            const pf = (p.team === 0 && inp.right) || (p.team === 1 && inp.left);
            if (Math.hypot(b.x - cx, b.y - cy) < BOOT_CAPSULE_R + BALL_R + 54 && (!bh || pf)) {
              p.kickGrade = 1;
              p.kickTimer = p.kickDuration;
              this.shotFiredThisPress[i] = true;
              this.shootCharge[i] = 0;
              this.executeBootKick(p, b, inp, bh);
              break;
            }
          }
        }
      } else if (!inp.shootHold) {
        if (jr && !this.shotFiredThisPress[i]) {
          p.kickGrade = this.shootCharge[i] >= 0.64 ? 3 : this.shootCharge[i] >= 0.24 ? 2 : 1;
          p.kickTimer = p.kickDuration;
          p.kickBack = false;
        }
        this.shootCharge[i] = 0;
        this.shotFiredThisPress[i] = false;
      }
      this.wasShootHold[i] = inp.shootHold;

      p.vy += (p.vy > 0 ? 2850 * 1.12 : 2850) * pDt;
      p.x += p.vx * pDt;
      p.y += p.vy * pDt;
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

    this.emitChargeIfChanged(this.shootCharge[this.mySlot] || 0);

    const subDt = bDt / 10;
    for (const b of this.balls) {
      b.bounceCooldown = Math.max(0, b.bounceCooldown - rawDt);
      b.wallCooldown = Math.max(0, b.wallCooldown - rawDt);
      b.netCooldown = Math.max(0, b.netCooldown - rawDt);
      b.powerGlow = Math.max(0, b.powerGlow - rawDt);

      for (let step = 0; step < 10; step++) {
        const px = b.x;
        const py = b.y;
        const inL = b.x < NET_X;
        const slow = inL
          ? this.slowBallTimer[0] > 0 && (b.lastShooter !== 0 || b.vx <= 60)
          : this.slowBallTimer[1] > 0 && (b.lastShooter !== 1 || b.vx >= -60);
        const heavy = inL ? this.heavyDropTimer[1] > 0 : this.heavyDropTimer[0] > 0;
        const edt = subDt * (slow ? 0.42 : 1);

        b.vy += BALL_GRAV * (heavy ? (b.vy > -60 ? 2.45 : 1.25) : 1) * edt;
        b.x += b.vx * edt;
        b.y += b.vy * edt;
        b.rot += b.vx * edt * 0.015;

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
            this.wallFlashL = 1;
            this.addShockwave(WALL_L, b.y, '#00e5ff', 68);
            this.emitSFX('bounceWall');
          }
        } else if (b.x + BALL_R > WALL_R) {
          b.x = WALL_R - BALL_R;
          b.vx = -Math.abs(b.vx) * WALL_RESTITUTION;
          b.vy *= 0.98;
          this.onBallSavedByWallOrNet(b);
          if (b.wallCooldown <= 0) {
            b.wallCooldown = 0.06;
            this.wallFlashR = 1;
            this.addShockwave(WALL_R, b.y, '#ffc400', 68);
            this.emitSFX('bounceWall');
          }
        }

        const nty = GROUND_Y - NET_H;
        const netL = NET_X - NET_W / 2 - BALL_R;
        const netR = NET_X + NET_W / 2 + BALL_R;
        const stY = GROUND_Y - 410;

        if (
          this.netRaise[0] > 0 &&
          (b.vx < 0 || px > NET_X) &&
          ((px >= NET_X && b.x <= NET_X + 16 + BALL_R) || (Math.abs(b.x - NET_X) < 16 + BALL_R && b.vx < 0)) &&
          b.y + BALL_R > stY &&
          b.y < nty + 10
        ) {
          b.x = NET_X + 16 + BALL_R + 1;
          b.vx = Math.max(580, Math.abs(b.vx) * 0.96);
          this.onBallSavedByWallOrNet(b);
          if (b.netCooldown <= 0) {
            b.netCooldown = 0.06;
            this.netRippleVel = 180;
            this.emitSFX('bounceNet');
          }
        } else if (
          this.netRaise[1] > 0 &&
          (b.vx > 0 || px < NET_X) &&
          ((px <= NET_X && b.x >= NET_X - 16 - BALL_R) || (Math.abs(b.x - NET_X) < 16 + BALL_R && b.vx > 0)) &&
          b.y + BALL_R > stY &&
          b.y < nty + 10
        ) {
          b.x = NET_X - 16 - BALL_R - 1;
          b.vx = -Math.max(580, Math.abs(b.vx) * 0.96);
          this.onBallSavedByWallOrNet(b);
          if (b.netCooldown <= 0) {
            b.netCooldown = 0.06;
            this.netRippleVel = -180;
            this.emitSFX('bounceNet');
          }
        } else if (
          (b.x >= netL && b.x <= netR && b.y + BALL_R > nty) ||
          (px !== b.x &&
            ((px < NET_X && b.x >= NET_X) || (px > NET_X && b.x <= NET_X)) &&
            py + (b.y - py) * ((NET_X - px) / (b.x - px)) + BALL_R > nty)
        ) {
          if (py + BALL_R <= nty + 12 && b.vy > 0) {
            b.y = nty - BALL_R - 0.5;
            b.vy = -Math.abs(b.vy) * 0.72;
            b.vx *= 0.95;
          } else {
            if (px <= NET_X) {
              b.x = netL - 1;
              b.vx = -Math.max(260, Math.abs(b.vx) * 0.8);
              this.netRippleVel = 155;
            } else {
              b.x = netR + 1;
              b.vx = Math.max(260, Math.abs(b.vx) * 0.8);
              this.netRippleVel = -155;
            }
            b.vy *= 0.9;
          }
          this.onBallSavedByWallOrNet(b);
          if (b.netCooldown <= 0) {
            b.netCooldown = 0.06;
            this.emitSFX('bounceNet');
          }
        }

        for (let i = 0; i < 4; i++) {
          const p = this.players[i];
          const inp = inputs[i];
          const { cx, cy } = this.getBootClosest(p, b.x);
          const dx = b.x - cx;
          const dy = b.y - cy;
          const dist = Math.hypot(dx, dy);
          const bh = (p.team === 0 && b.x < p.x - 50) || (p.team === 1 && b.x > p.x + 50);
          const pf = (p.team === 0 && inp.right) || (p.team === 1 && inp.left);
          const canS = !bh || pf;

          if (inp.shootHold && !this.shotFiredThisPress[i] && dist < BOOT_CAPSULE_R + BALL_R + 30 && canS) {
            p.kickGrade = this.shootCharge[i] >= 0.64 ? 3 : this.shootCharge[i] >= 0.24 ? 2 : 1;
            p.kickTimer = p.kickDuration;
            this.shotFiredThisPress[i] = true;
            this.shootCharge[i] = 0;
            this.executeBootKick(p, b, inp, bh);
            continue;
          }
          if (p.kickTimer > 0 && dist < BOOT_CAPSULE_R + BALL_R + 62 && canS) {
            this.executeBootKick(p, b, inp, bh);
            continue;
          }
          const md = BOOT_CAPSULE_R + BALL_R;
          if (dist < md && dist > 0.001) {
            const nx = dx / dist;
            const ny = dy / dist;
            b.x = cx + nx * (md + 1);
            b.y = cy + ny * (md + 1);
            this.clampBallToSide(b, p.team);
            const dot = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
            if (dot < 0) {
              b.vx -= 1.96 * dot * nx - p.vx * 0.48;
              b.vy = Math.min(b.vy - 1.96 * dot * ny, -420);
              const mg = Math.hypot(b.vx, b.vy);
              if (mg < 760 && mg > 1) {
                b.vx = (b.vx / mg) * 760;
                b.vy = Math.min(-380, (b.vy / mg) * 760);
              }
              b.lastShooter = p.team;
              this.emitSFX('kick', 1);
            }
          }
        }

        if (b.y + BALL_R >= GROUND_Y) {
          b.y = GROUND_Y - BALL_R;
          const hf = b.x < NET_X ? this.heavyDropTimer[1] > 0 : this.heavyDropTimer[0] > 0;
          b.vy = hf ? Math.max(-380, -Math.abs(b.vy) * 0.30) : Math.max(-960, -Math.abs(b.vy) * FLOOR_RESTITUTION);
          if (Math.abs(b.vy) < (hf ? 150 : 340)) b.vy = hf ? -165 : -360;
          b.vx *= hf ? 0.86 : 0.97;

          if (b.bounceCooldown <= 0) {
            b.bounceCooldown = 0.065;
            this.emitSFX('bounceFloor');
            this.spawnParticles(b.x, GROUND_Y, hf ? '#e11d48' : '#ffffff', 7);
            this.addShockwave(b.x, GROUND_Y, hf ? '#e11d48' : '#bae6fd', 56);
            if (b.x < NET_X) {
              b.bouncesL++;
              b.sideTouchesL++;
              b.bouncesR = 0;
              b.sideTouchesR = 0;
              if (b.bouncesL >= 2 || b.sideTouchesL >= 3) {
                this.scorePoint(1);
                return;
              }
            } else {
              b.bouncesR++;
              b.sideTouchesR++;
              b.bouncesL = 0;
              b.sideTouchesL = 0;
              if (b.bouncesR >= 2 || b.sideTouchesR >= 3) {
                this.scorePoint(0);
                return;
              }
            }
          }
        }
      }
    }

    this.pushHud();
  }

  private sendWorldSnapshot() {
    if (!this.peerManager) return;
    const snap: WorldSnapshot = {
      seq: ++this.netSeq,
      tNow: Math.round(performance.now()),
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
      invT: this.invisTeam,
      sp: Number(this.splitTimer.toFixed(2)),
      mo: this.matchOver,
      pr: Number(this.pointResetTimer.toFixed(2)),
    };
    this.peerManager.broadcastFast({ type: 'state', state: snap });
  }

  public applyWorldSnapshot(st: WorldSnapshot) {
    if (!this.players.length) return;
    st.p.forEach((sp, i) => {
      const p = this.players[i];
      if (!p) return;
      p.targetX = sp.x;
      p.targetY = sp.y;
      if (Math.hypot(sp.x - p.x, sp.y - p.y) > 220) {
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
      sp.u.forEach((u, ci) => {
        if (p.cards[ci]) p.cards[ci].used = u;
      });
    });

    const nextBalls: BallEntity[] = st.b.map((sb: BallSnapshot, idx: number) => {
      const existing = this.balls[idx];
      if (existing && existing.isClone === sb.cl && Math.hypot(sb.x - existing.x, sb.y - existing.y) < 300) {
        existing.targetX = sb.x;
        existing.targetY = sb.y;
        existing.vx = sb.vx;
        existing.vy = sb.vy;
        existing.rot = sb.r;
        existing.bouncesL = sb.bL;
        existing.bouncesR = sb.bR;
        existing.sideTouchesL = sb.tL;
        existing.sideTouchesR = sb.tR;
        existing.lastShooter = sb.ls;
        existing.powerGlow = sb.pg;
        return existing;
      }
      const created = this.spawnBall(sb.x, sb.y, sb.vx, sb.vy, sb.cl);
      created.rot = sb.r;
      created.bouncesL = sb.bL;
      created.bouncesR = sb.bR;
      created.sideTouchesL = sb.tL;
      created.sideTouchesR = sb.tR;
      created.lastShooter = sb.ls;
      created.powerGlow = sb.pg;
      return created;
    });
    this.balls = nextBalls;

    this.scores = [st.s[0], st.s[1]];
    this.targetScore = st.t;
    this.netRaise = [st.nr[0], st.nr[1]];
    this.slowBallTimer = [st.sb[0], st.sb[1]];
    this.heavyDropTimer = [st.hd[0], st.hd[1]];
    this.invisTimer = st.inv;
    this.invisTeam = st.invT;
    this.splitTimer = st.sp;
    this.pointResetTimer = st.pr;
    this.matchOver = st.mo;

    if (st.s[0] !== this.guestPrevScores[0] || st.s[1] !== this.guestPrevScores[1]) {
      const scorer: 0 | 1 = st.s[0] > this.guestPrevScores[0] ? 0 : 1;
      this.goalFlash = 0.45;
      this.goalFlashColor = scorer === 0 ? '#00e5ff' : '#ffc400';
      this.spawnConfetti(scorer === 0 ? WORLD_W * 0.72 : WORLD_W * 0.28, scorer);
      if (st.s[0] === 7 && st.s[1] === 7) {
        this.showBanner('تعادل 7 - 7! الحسم من 9 🔥', 1700);
      } else if (!st.mo) {
        this.showBanner(`نقطة لـ ${scorer === 0 ? 'الفريق الأزرق' : 'الفريق الذهبي'}!`, 850);
      }
      this.guestPrevScores = [st.s[0], st.s[1]];
    }

    if (st.mo && !this.guestMatchOver) {
      this.guestMatchOver = true;
      this.winnerTeam = st.s[0] > st.s[1] ? 0 : 1;
      this.showBanner('', 0);
      this.spawnConfetti(NET_X, this.winnerTeam);
    }

    this.pushHud();
  }

  private updateGuestVisuals(rawDt: number) {
    const bDt = Math.min(0.032, rawDt) * (BALL_SPEED_LEVELS[this.config.speed] || 0.62);
    this.updateEffects(rawDt, bDt);
    const alpha = Math.min(1, rawDt * 18);
    for (const p of this.players) {
      p.x += (p.targetX - p.x) * alpha;
      p.y += (p.targetY - p.y) * alpha;
      if (p.kickTimer > 0) p.kickTimer = Math.max(0, p.kickTimer - rawDt);
    }
    for (const b of this.balls) {
      b.x += (b.targetX - b.x) * Math.min(1, rawDt * 22);
      b.y += (b.targetY - b.y) * Math.min(1, rawDt * 22);
    }
  }

  private render(rawDt: number, tSec: number) {
    const ctx = this.ctx;
    const theme = COURT_STYLES[this.config.court] || COURT_STYLES[0];
    const nt = NET_STYLES[this.config.net] || NET_STYLES[0];
    const bt = BALL_STYLES[this.config.ball] || BALL_STYLES[0];
    const myP = this.players[this.mySlot] || this.players[0];
    const myTeam = myP ? myP.team : 0;
    const arena = getArenaCache(this.config.court);

    ctx.save();
    ctx.scale(this.dpr, this.dpr);

    const isP = this.viewH > this.viewW;
    const isCL = !isP && this.viewH <= 560;
    const topP = isCL ? 42 : 54;
    const botP = isCL ? 70 : isP ? 105 : 96;
    const PLAY_H = GROUND_Y + 40;
    const availW = Math.max(200, this.viewW - 10);
    const availH = Math.max(150, this.viewH - topP - botP);

    let tSpan = WORLD_W;
    let tCx = WORLD_W / 2;
    if (this.cameraMode === 'smart' && myP && this.balls[0]) {
      const mn = Math.min(myP.x - 300, this.balls[0].x - 340);
      const mx = Math.max(myP.x + 300, this.balls[0].x + 340);
      tSpan = Math.max(2200, Math.min(WORLD_W, (mx - mn) * 1.06));
      tCx = Math.max(tSpan / 2, Math.min(WORLD_W - tSpan / 2, (mn + mx) / 2));
    }

    const sm = Math.min(1, rawDt * 7.5);
    this.cam.spanW += (tSpan - this.cam.spanW) * sm;
    this.cam.centerX += (tCx - this.cam.centerX) * sm;
    this.cam.centerX = Math.max(this.cam.spanW / 2, Math.min(WORLD_W - this.cam.spanW / 2, this.cam.centerX));

    const scale = Math.min(availW / this.cam.spanW, availH / PLAY_H);
    const offX = (this.viewW - this.cam.spanW * scale) / 2 - (this.cam.centerX - this.cam.spanW / 2) * scale;
    const offY = isP ? topP + Math.max(8, (availH - PLAY_H * scale) * 0.42) : topP + (availH - PLAY_H * scale) / 2;

    ctx.fillStyle = theme.sky1;
    ctx.fillRect(0, 0, this.viewW, Math.max(0, offY + GROUND_Y * scale));
    ctx.fillStyle = theme.floor2;
    ctx.fillRect(0, offY + GROUND_Y * scale, this.viewW, Math.max(0, this.viewH - (offY + GROUND_Y * scale)));

    const shX = this.shakeTime > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    const shY = this.shakeTime > 0 ? (Math.random() - 0.5) * this.shakeMag * 2 : 0;
    ctx.translate(offX + shX, offY + shY);
    ctx.scale(scale, scale);

    ctx.drawImage(arena, 0, 0);

    // Sweeping live volumetric stadium floodlights (additive, super fast)
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const lightXs = [440, 1140, NET_X, WORLD_W - 1140, WORLD_W - 440];
    lightXs.forEach((lx, idx) => {
      const sway = Math.sin(tSec * (0.45 + idx * 0.08) + idx * 1.4) * 140;
      const g = ctx.createLinearGradient(lx, CEIL_Y, lx + sway, GROUND_Y);
      g.addColorStop(0, idx === 2 ? 'rgba(0,229,255,0.12)' : theme.beamColor);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(lx - 48, CEIL_Y);
      ctx.lineTo(lx + 48, CEIL_Y);
      ctx.lineTo(lx + sway + 280, GROUND_Y);
      ctx.lineTo(lx + sway - 280, GROUND_Y);
      ctx.closePath();
      ctx.fill();
    });

    // Ambient floating dust motes / stadium sparkles
    for (const m of this.dustMotes) {
      ctx.globalAlpha = m.alpha * (0.55 + 0.45 * Math.sin(m.phase));
      ctx.fillStyle = '#e0f2fe';
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Goal side flash overlay
    if (this.goalFlash > 0) {
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = this.goalFlash * 0.28;
      ctx.fillStyle = this.goalFlashColor;
      ctx.fillRect(WALL_L, CEIL_Y, WALL_R - WALL_L, GROUND_Y - CEIL_Y);
      ctx.restore();
    }

    // Glass wall impact flashes
    if (this.wallFlashL > 0) {
      ctx.save();
      ctx.globalAlpha = this.wallFlashL * 0.65;
      ctx.fillStyle = '#00e5ff';
      ctx.fillRect(WALL_L - 8, CEIL_Y, 16, GROUND_Y - CEIL_Y);
      ctx.restore();
    }
    if (this.wallFlashR > 0) {
      ctx.save();
      ctx.globalAlpha = this.wallFlashR * 0.65;
      ctx.fillStyle = '#ffc400';
      ctx.fillRect(WALL_R - 8, CEIL_Y, 16, GROUND_Y - CEIL_Y);
      ctx.restore();
    }

    // Multi-ball bounce warning floor indicators per half
    let warnL = false;
    let warnR = false;
    for (const b of this.balls) {
      if (b.bouncesL >= 1 || b.sideTouchesL >= 2) warnL = true;
      if (b.bouncesR >= 1 || b.sideTouchesR >= 2) warnR = true;
    }
    const pulse = 0.22 + 0.14 * Math.sin(tSec * 12);
    if (warnL) {
      ctx.fillStyle = `rgba(239,68,68,${pulse})`;
      ctx.fillRect(WALL_L, GROUND_Y, NET_X - WALL_L - 10, 14);
    }
    if (warnR) {
      ctx.fillStyle = `rgba(239,68,68,${pulse})`;
      ctx.fillRect(NET_X + 10, GROUND_Y, WALL_R - NET_X - 10, 14);
    }

    // Active slow/heavy tint overlays per half
    if (this.slowBallTimer[0] > 0) {
      ctx.fillStyle = 'rgba(6,182,212,0.10)';
      ctx.fillRect(WALL_L, CEIL_Y, NET_X - WALL_L, GROUND_Y - CEIL_Y);
    }
    if (this.slowBallTimer[1] > 0) {
      ctx.fillStyle = 'rgba(6,182,212,0.10)';
      ctx.fillRect(NET_X, CEIL_Y, WALL_R - NET_X, GROUND_Y - CEIL_Y);
    }
    if (this.heavyDropTimer[1] > 0) {
      ctx.fillStyle = 'rgba(225,29,72,0.10)';
      ctx.fillRect(WALL_L, CEIL_Y, NET_X - WALL_L, GROUND_Y - CEIL_Y);
    }
    if (this.heavyDropTimer[0] > 0) {
      ctx.fillStyle = 'rgba(225,29,72,0.10)';
      ctx.fillRect(NET_X, CEIL_Y, WALL_R - NET_X, GROUND_Y - CEIL_Y);
    }

    // Net with damped-spring ripple + raised barrier
    const topY = GROUND_Y - NET_H;
    if (this.netRaise[0] > 0 || this.netRaise[1] > 0) {
      ctx.fillStyle = 'rgba(239,68,68,0.34)';
      ctx.fillRect(NET_X - 13, GROUND_Y - 410, 26, topY - (GROUND_Y - 410));
      ctx.strokeStyle = '#ff4d6d';
      ctx.lineWidth = 3;
      ctx.strokeRect(NET_X - 13, GROUND_Y - 410, 26, topY - (GROUND_Y - 410));
      const maxNr = Math.max(this.netRaise[0], this.netRaise[1]);
      ctx.fillStyle = '#fecaca';
      ctx.fillRect(NET_X - 30, GROUND_Y - 424, 60 * (maxNr / 3), 5);
    }

    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(NET_X - NET_W / 2, topY, NET_W, NET_H);
    ctx.strokeStyle = nt.mesh;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let y = topY + 12; y < GROUND_Y; y += 12) {
      const sway = this.netRippleAmp * Math.sin(((y - topY) / NET_H) * Math.PI) * 0.2;
      ctx.moveTo(NET_X - NET_W / 2 + sway, y);
      ctx.lineTo(NET_X + NET_W / 2 + sway, y);
    }
    ctx.stroke();
    ctx.fillStyle = nt.post;
    ctx.fillRect(NET_X - 5, topY - 4, 10, NET_H + 10);
    ctx.fillStyle = nt.tape;
    ctx.fillRect(NET_X - NET_W / 2 - 4, topY - 6, NET_W + 8, 13);

    // Shockwaves (rendered underneath boots & balls)
    for (const sw of this.shockwaves) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, sw.life / sw.maxLife) * 0.78;
      ctx.strokeStyle = sw.color;
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // Players (4 boots) with floor pools, local-player tracking ring & buff bars
    const glowCyan = getGlowSprite('#00e5ff');
    const glowGold = getGlowSprite('#ffc400');
    const glowGreen = getGlowSprite('#00e676');
    const glowOrange = getGlowSprite('#f97316');

    this.players.forEach((p) => {
      const dir = p.team === 0 ? 1 : -1;
      const isMe = p.idx === this.mySlot;

      // Ground light pool
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = isMe ? 0.42 : 0.20;
      const plGlow = isMe ? glowGreen : p.team === 0 ? glowCyan : glowGold;
      ctx.drawImage(plGlow, p.x - 86, GROUND_Y - 18, 172, 46);
      ctx.restore();

      // Contact shadow
      const shScale = Math.max(0.45, 1 - (BOOT_Y_REST - p.y) / 420);
      ctx.fillStyle = 'rgba(0,0,0,0.38)';
      ctx.beginPath();
      ctx.ellipse(p.x, GROUND_Y + 4, 52 * shScale, 10 * shScale, 0, 0, Math.PI * 2);
      ctx.fill();

      // Active buff halo around boot
      if (p.speedTimer > 0 || p.superShoot || p.superJump) {
        ctx.save();
        ctx.globalCompositeOperation = 'lighter';
        ctx.globalAlpha = 0.55 + 0.2 * Math.sin(tSec * 12);
        const aura = p.superShoot ? glowOrange : p.superJump ? glowGold : glowCyan;
        ctx.drawImage(aura, p.x - 76, p.y - 76, 152, 152);
        ctx.restore();
      }

      ctx.save();
      ctx.translate(p.x, p.y);

      // Nameplate
      ctx.font = isMe ? '900 15px Cairo, sans-serif' : '700 13px Cairo, sans-serif';
      ctx.textAlign = 'center';
      const lbl = isMe ? `▼ ${p.name}` : p.name;
      ctx.fillStyle = isMe ? 'rgba(6,42,30,0.86)' : 'rgba(5,10,24,0.74)';
      const tw = Math.min(148, Math.max(58, ctx.measureText(lbl).width + 16));
      drawRoundRectPath(ctx, -tw / 2, -70, tw, 22, 8);
      ctx.fill();
      if (isMe) {
        ctx.strokeStyle = 'rgba(0,230,118,0.72)';
        ctx.lineWidth = 1.6;
        ctx.stroke();
      }
      ctx.fillStyle = isMe ? '#00e676' : p.team === 0 ? '#67e8f9' : '#fde047';
      ctx.fillText(lbl, 0, -54);

      // Active speed timer bar above name
      if (p.speedTimer > 0) {
        ctx.fillStyle = 'rgba(0,0,0,0.5)';
        ctx.fillRect(-30, -78, 60, 4);
        ctx.fillStyle = '#00e5ff';
        ctx.fillRect(-30, -78, 60 * Math.min(1, p.speedTimer / 3), 4);
      }

      ctx.scale(dir * BOOT_SCALE, BOOT_SCALE);
      let rot = p.vx * 0.00024;
      if (p.kickTimer > 0) {
        const s = Math.sin((1 - p.kickTimer / p.kickDuration) * Math.PI);
        rot = p.kickBack ? s * 0.65 : -s * 0.72;
      }
      ctx.rotate(rot);
      ctx.drawImage(getBootSprite(p.bootStyle), -BOOT_SPRITE_OX, -BOOT_SPRITE_OY);
      ctx.restore();
    });

    // Balls with floor pools, luminous motion ribbons & radial glow sprites
    const ballBaseGlow = getGlowSprite(bt.glow);
    const cloneGlow = getGlowSprite('#10b981');

    this.balls.forEach((b) => {
      const alpha = this.invisTimer > 0 ? (this.invisTeam !== myTeam ? 0.04 : 0.35) : 1;
      ctx.save();
      ctx.globalAlpha = alpha;

      // Ground shadow + glow pool
      const heightRatio = Math.max(0.25, 1 - (GROUND_Y - b.y) / 680);
      ctx.fillStyle = 'rgba(0,0,0,0.34)';
      ctx.beginPath();
      ctx.ellipse(b.x, GROUND_Y + 3, 28 * heightRatio, 7 * heightRatio, 0, 0, Math.PI * 2);
      ctx.fill();

      // Motion ribbon trail
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < b.trail.length - 1; i++) {
        const pt = b.trail[i];
        const ratio = 1 - i / b.trail.length;
        ctx.globalAlpha = alpha * ratio * (b.powerGlow > 0 ? 0.48 : 0.25);
        ctx.fillStyle = b.powerGlow > 0 ? '#f97316' : b.isClone ? '#10b981' : bt.glow;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(3, BALL_R * ratio * 0.85), 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Radial halo sprite
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = alpha * (b.powerGlow > 0 ? 0.88 : 0.34);
      const spGlow = b.powerGlow > 0 ? glowOrange : b.isClone ? cloneGlow : ballBaseGlow;
      const gSize = b.powerGlow > 0 ? 156 : 112;
      ctx.drawImage(spGlow, b.x - gSize / 2, b.y - gSize / 2, gSize, gSize);
      ctx.restore();

      // Ball sprite
      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.rotate(b.rot);
      const sp = getBallSprite(this.config.ball, b.isClone);
      ctx.drawImage(sp, -sp.width / 2, -sp.height / 2);
      ctx.restore();

      ctx.restore();
    });

    // Particles & confetti
    this.particles.forEach((pt) => {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.fillStyle = pt.color;
      if (pt.isConfetti) {
        ctx.translate(pt.x, pt.y);
        ctx.rotate(pt.rot || 0);
        ctx.fillRect(-pt.r, -pt.r * 0.48, pt.r * 2, pt.r * 0.96);
      } else {
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    });

    ctx.restore();
  }
}
