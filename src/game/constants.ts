export type SpeedLevel = 'slow' | 'normal' | 'fast';
export type GameMode = 'single' | 'host' | 'guest';
export type ScreenId = 'menu' | 'lobby' | 'wheel' | 'game';
export type CameraMode = 'smart' | 'full';

export type PowerCardId =
  | 'raiseNet'
  | 'speed'
  | 'invis'
  | 'powerShot'
  | 'split'
  | 'highJump'
  | 'slowBall'
  | 'heavyDrop';

export type BootShape = 'classic' | 'royal' | 'aero' | 'sock' | 'predator' | 'laceless';

export interface GameConfig {
  name: string;
  boot: number;
  court: number;
  ball: number;
  net: number;
  speed: SpeedLevel;
}

export interface SharedMatchSettings {
  court: number;
  ball: number;
  net: number;
  speed: SpeedLevel;
}

export interface InputState {
  left: boolean;
  right: boolean;
  jump: boolean;
  shootHold: boolean;
}

export interface RosterSlot {
  slot: number;
  team: 0 | 1;
  isHuman: boolean;
  peerId: string | null;
  name: string;
  boot: number;
  ready: boolean;
  cards: PowerCardId[];
}

export interface BootStyle {
  name: string;
  shape: BootShape;
  upperTop: string;
  upperMid: string;
  upperBot: string;
  heel: string;
  stripe: string;
  stripeEdge: string;
  sole: string;
  soleChrome: string;
  laces: string;
  collar: string;
  accent: string;
  swatch: string;
}

export interface CourtStyle {
  name: string;
  type: 'grass' | 'wood' | 'street';
  sky1: string;
  sky2: string;
  floor1: string;
  floor2: string;
  line: string;
  glass: string;
  frame: string;
  glow: string;
  accent: string;
  beamColor: string;
  swatch: string;
}

export interface BallStyle {
  name: string;
  type: 'padel' | 'soccer' | 'street';
  main: string;
  shade: string;
  seam: string;
  glow: string;
  swatch: string;
}

export interface NetStyle {
  name: string;
  post: string;
  postShine: string;
  mesh: string;
  tape: string;
  tapeEdge: string;
  type: 'fabric' | 'chain';
  swatch: string;
}

export interface PowerCardMeta {
  id: PowerCardId;
  icon: string;
  name: string;
  desc: string;
  duration: number;
  color: string;
}

export const DEFAULT_CONFIG: GameConfig = {
  name: 'البطل',
  boot: 0,
  court: 0,
  ball: 0,
  net: 0,
  speed: 'normal',
};

export const BOOT_STYLES: BootStyle[] = [
  {
    name: 'كلاسيك أسود',
    shape: 'classic',
    upperTop: '#3f3f46',
    upperMid: '#18181b',
    upperBot: '#09090b',
    heel: '#27272a',
    stripe: '#f8fafc',
    stripeEdge: '#cbd5e1',
    sole: '#111827',
    soleChrome: '#94a3b8',
    laces: '#f8fafc',
    collar: '#18181b',
    accent: '#eab308',
    swatch: 'linear-gradient(135deg,#18181b,#ffffff)',
  },
  {
    name: 'أبيض ذهبي',
    shape: 'royal',
    upperTop: '#ffffff',
    upperMid: '#f1f5f9',
    upperBot: '#cbd5e1',
    heel: '#d4af37',
    stripe: '#b45309',
    stripeEdge: '#fef08a',
    sole: '#1e293b',
    soleChrome: '#f59e0b',
    laces: '#ffffff',
    collar: '#e2e8f0',
    accent: '#d97706',
    swatch: 'linear-gradient(135deg,#f8fafc,#d4af37)',
  },
  {
    name: 'أحمر قرمزي',
    shape: 'aero',
    upperTop: '#ef4444',
    upperMid: '#b91c1c',
    upperBot: '#7f1d1d',
    heel: '#18181b',
    stripe: '#f8fafc',
    stripeEdge: '#fca5a5',
    sole: '#0f172a',
    soleChrome: '#cbd5e1',
    laces: '#18181b',
    collar: '#18181b',
    accent: '#f87171',
    swatch: 'linear-gradient(135deg,#ef4444,#111827)',
  },
  {
    name: 'سماوي نيون',
    shape: 'sock',
    upperTop: '#22d3ee',
    upperMid: '#0284c7',
    upperBot: '#0c4a6e',
    heel: '#0f172a',
    stripe: '#e0f2fe',
    stripeEdge: '#00e5ff',
    sole: '#090d16',
    soleChrome: '#38bdf8',
    laces: '#00e5ff',
    collar: '#0f172a',
    accent: '#67e8f9',
    swatch: 'linear-gradient(135deg,#00e5ff,#0f172a)',
  },
  {
    name: 'أخضر زمردي',
    shape: 'predator',
    upperTop: '#34d399',
    upperMid: '#059669',
    upperBot: '#064e3b',
    heel: '#111827',
    stripe: '#bef264',
    stripeEdge: '#14532d',
    sole: '#052e16',
    soleChrome: '#a3e635',
    laces: '#ecfccb',
    collar: '#064e3b',
    accent: '#a3e635',
    swatch: 'linear-gradient(135deg,#10b981,#064e3b)',
  },
  {
    name: 'بنفسجي ملكي',
    shape: 'laceless',
    upperTop: '#c084fc',
    upperMid: '#7e22ce',
    upperBot: '#3b0764',
    heel: '#1e1b4b',
    stripe: '#fde047',
    stripeEdge: '#e9d5ff',
    sole: '#1e1b4b',
    soleChrome: '#facc15',
    laces: '#facc15',
    collar: '#312e81',
    accent: '#fde047',
    swatch: 'linear-gradient(135deg,#a855f7,#3b0764)',
  },
];

export const COURT_STYLES: CourtStyle[] = [
  {
    name: 'عشب طبيعي',
    type: 'grass',
    sky1: '#050b18',
    sky2: '#102447',
    floor1: '#15803d',
    floor2: '#0b3d1e',
    line: 'rgba(248, 250, 252, 0.92)',
    glass: 'rgba(186, 230, 253, 0.14)',
    frame: '#1e293b',
    glow: '#86efac',
    accent: '#22c55e',
    beamColor: 'rgba(125, 240, 255, 0.17)',
    swatch: '#16a34a',
  },
  {
    name: 'خشب لامع',
    type: 'wood',
    sky1: '#140f17',
    sky2: '#312023',
    floor1: '#b86f2c',
    floor2: '#6b3a10',
    line: 'rgba(255, 255, 255, 0.90)',
    glass: 'rgba(253, 230, 138, 0.13)',
    frame: '#334155',
    glow: '#fde68a',
    accent: '#f59e0b',
    beamColor: 'rgba(254, 235, 165, 0.18)',
    swatch: '#c27834',
  },
  {
    name: 'ملعب شارع',
    type: 'street',
    sky1: '#181413',
    sky2: '#422618',
    floor1: '#334155',
    floor2: '#1b2434',
    line: 'rgba(254, 240, 138, 0.86)',
    glass: 'rgba(148, 163, 184, 0.14)',
    frame: '#475569',
    glow: '#fb923c',
    accent: '#f97316',
    beamColor: 'rgba(251, 146, 60, 0.20)',
    swatch: '#475569',
  },
];

export const BALL_STYLES: BallStyle[] = [
  {
    name: 'بادل وبرية',
    type: 'padel',
    main: '#d9f99d',
    shade: '#84cc16',
    seam: '#ffffff',
    glow: '#bef264',
    swatch: '#d9f99d',
  },
  {
    name: 'كرة قدم',
    type: 'soccer',
    main: '#f8fafc',
    shade: '#94a3b8',
    seam: '#1e293b',
    glow: '#38bdf8',
    swatch: 'linear-gradient(135deg,#fff,#111)',
  },
  {
    name: 'شوارع جلد',
    type: 'street',
    main: '#ea580c',
    shade: '#7c2d12',
    seam: '#1c1917',
    glow: '#fb923c',
    swatch: '#ea580c',
  },
];

export const NET_STYLES: NetStyle[] = [
  {
    name: 'قماش أسود',
    post: '#1e293b',
    postShine: '#64748b',
    mesh: 'rgba(15, 23, 42, 0.82)',
    tape: '#f8fafc',
    tapeEdge: '#cbd5e1',
    type: 'fabric',
    swatch: '#1e293b',
  },
  {
    name: 'أبيض كلاسيك',
    post: '#cbd5e1',
    postShine: '#ffffff',
    mesh: 'rgba(248, 250, 252, 0.78)',
    tape: '#ffffff',
    tapeEdge: '#94a3b8',
    type: 'fabric',
    swatch: '#f8fafc',
  },
  {
    name: 'سلك معدني',
    post: '#475569',
    postShine: '#94a3b8',
    mesh: 'rgba(203, 213, 225, 0.75)',
    tape: '#facc15',
    tapeEdge: '#1e293b',
    type: 'chain',
    swatch: '#94a3b8',
  },
];

export const POWER_CARDS: PowerCardMeta[] = [
  { id: 'raiseNet', icon: '🧱', name: 'رفع الشبكة', desc: '3ث', duration: 3.0, color: '#ef4444' },
  { id: 'speed', icon: '⚡', name: 'سرعة البرق', desc: '3ث', duration: 3.0, color: '#00e5ff' },
  { id: 'invis', icon: '👻', name: 'إخفاء الكرة', desc: '3ث', duration: 3.0, color: '#a855f7' },
  { id: 'powerShot', icon: '🔥', name: 'شووت صاروخي', desc: 'مرة', duration: 0, color: '#f97316' },
  { id: 'split', icon: '⚽', name: 'انقسام الكرة', desc: '3ث', duration: 3.0, color: '#10b981' },
  { id: 'highJump', icon: '🚀', name: 'قفزة عملاقة', desc: 'مرة', duration: 0, color: '#eab308' },
  { id: 'slowBall', icon: '❄️', name: 'إبطاء الكرة', desc: '3ث', duration: 3.0, color: '#06b6d4' },
  { id: 'heavyDrop', icon: '☄️', name: 'سقوط سريع', desc: '3ث', duration: 3.0, color: '#e11d48' },
];

// Doubled 2v2 arena dimensions (exact match with user's 2v2 rules)
export const WORLD_W = 3760;
export const WORLD_H = 770;
export const WALL_L = 36;
export const WALL_R = WORLD_W - 36;
export const CEIL_Y = 26;
export const GROUND_Y = 680;
export const NET_X = WORLD_W / 2;
export const NET_W = 18;
export const NET_H = 182;
export const BALL_R = 24;
export const BOOT_SCALE = 1.24;
export const BOOT_CAPSULE_R = 36;
export const BOOT_Y_REST = GROUND_Y - (BOOT_CAPSULE_R + 2);

export const SLOT_SPAWN_X: [number, number, number, number] = [340, 1280, 2480, 3420];
export const SLOT_ROLES: [string, string, string, string] = [
  'دفاع يسار',
  'هجوم يسار',
  'هجوم يمين',
  'دفاع يمين',
];
export const SPINS_PER_PLAYER = 2;

export const BALL_GRAV = 2950;
export const FLOOR_RESTITUTION = 0.6;
export const WALL_RESTITUTION = 0.99;

export const PLAYER_SPEED_LEVELS: Record<SpeedLevel, number> = {
  slow: 0.72,
  normal: 0.78,
  fast: 0.86,
};

export const BALL_SPEED_LEVELS: Record<SpeedLevel, number> = {
  slow: 0.52,
  normal: 0.62,
  fast: 0.74,
};

export function createDefaultRoster(cfg: GameConfig): RosterSlot[] {
  const n = cfg.name.trim() || 'البطل';
  return [
    { slot: 0, team: 0, isHuman: true, peerId: 'HOST', name: n, boot: cfg.boot, ready: false, cards: [] },
    { slot: 1, team: 0, isHuman: false, peerId: null, name: 'رفيق آلي', boot: (cfg.boot + 2) % BOOT_STYLES.length, ready: true, cards: [] },
    { slot: 2, team: 1, isHuman: false, peerId: null, name: 'منافس 1', boot: (cfg.boot + 1) % BOOT_STYLES.length, ready: true, cards: [] },
    { slot: 3, team: 1, isHuman: false, peerId: null, name: 'منافس 2', boot: (cfg.boot + 3) % BOOT_STYLES.length, ready: true, cards: [] },
  ];
}

export function shuffleCardIds(count = SPINS_PER_PLAYER): PowerCardId[] {
  const a = POWER_CARDS.map((c) => c.id);
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, count);
}

export function drawRoundRectPath(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rr = Math.min(r || 0, Math.abs(w) / 2, Math.abs(h) / 2);
  c.beginPath();
  c.moveTo(x + rr, y);
  c.arcTo(x + w, y, x + w, y + h, rr);
  c.arcTo(x + w, y + h, x, y + h, rr);
  c.arcTo(x, y + h, x, y, rr);
  c.arcTo(x, y, x + w, y, rr);
  c.closePath();
}

const STORAGE_KEY = 'tallball_2v2_prefs_v1';

export function loadSavedConfig(): GameConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CONFIG };
    const parsed = JSON.parse(raw) as Partial<GameConfig>;
    return {
      name: typeof parsed.name === 'string' ? parsed.name.slice(0, 16) : DEFAULT_CONFIG.name,
      boot: typeof parsed.boot === 'number' && parsed.boot >= 0 && parsed.boot < BOOT_STYLES.length ? parsed.boot : 0,
      court: typeof parsed.court === 'number' && parsed.court >= 0 && parsed.court < COURT_STYLES.length ? parsed.court : 0,
      ball: typeof parsed.ball === 'number' && parsed.ball >= 0 && parsed.ball < BALL_STYLES.length ? parsed.ball : 0,
      net: typeof parsed.net === 'number' && parsed.net >= 0 && parsed.net < NET_STYLES.length ? parsed.net : 0,
      speed: parsed.speed === 'slow' || parsed.speed === 'normal' || parsed.speed === 'fast' ? parsed.speed : 'normal',
    };
  } catch {
    return { ...DEFAULT_CONFIG };
  }
}

export function saveConfig(cfg: GameConfig) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage errors
  }
}
