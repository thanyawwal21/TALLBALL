import {
  BALL_R,
  BALL_STYLES,
  BOOT_STYLES,
  CEIL_Y,
  COURT_STYLES,
  GROUND_Y,
  NET_X,
  WALL_L,
  WALL_R,
  WORLD_W,
  drawRoundRectPath,
} from './constants';

export const BOOT_SPRITE_OX = 64;
export const BOOT_SPRITE_OY = 52;
export const ARENA_CACHE_W = WORLD_W;
export const ARENA_CACHE_H = GROUND_Y + 90;

interface PatternsCache {
  ready: boolean;
  grass: CanvasPattern | null;
  wood: CanvasPattern | null;
  asphalt: CanvasPattern | null;
  brick: CanvasPattern | null;
  fence: CanvasPattern | null;
}

const PATTERNS: PatternsCache = {
  ready: false,
  grass: null,
  wood: null,
  asphalt: null,
  brick: null,
  fence: null,
};

function ensurePatterns(targetCtx: CanvasRenderingContext2D) {
  if (PATTERNS.ready) return;
  PATTERNS.ready = true;

  const gCan = document.createElement('canvas');
  gCan.width = 96;
  gCan.height = 96;
  const gc = gCan.getContext('2d')!;
  for (let i = 0; i < 420; i++) {
    gc.fillStyle =
      i % 3 === 0
        ? 'rgba(255,255,255,0.06)'
        : i % 2 === 0
          ? 'rgba(0,0,0,0.10)'
          : 'rgba(134,239,172,0.06)';
    gc.fillRect((i * 47) % 96, (i * 73) % 96, 1.5, 4);
  }
  PATTERNS.grass = targetCtx.createPattern(gCan, 'repeat');

  const wCan = document.createElement('canvas');
  wCan.width = 180;
  wCan.height = 72;
  const wc = wCan.getContext('2d')!;
  const tones = ['#c57d36', '#b86f2a', '#ce863f', '#ad6523'];
  for (let row = 0; row < 4; row++) {
    const py = row * 18;
    const off = (row % 2) * 90;
    for (let col = -1; col < 2; col++) {
      const px = col * 90 + off;
      wc.fillStyle = tones[(row + col + 4) % tones.length];
      wc.fillRect(px, py, 90, 18);
      wc.strokeStyle = 'rgba(69, 26, 3, 0.35)';
      wc.lineWidth = 1;
      wc.strokeRect(px + 0.5, py + 0.5, 89, 17);
      wc.fillStyle = 'rgba(92, 45, 12, 0.14)';
      wc.fillRect(px + 6, py + 4, 52, 1);
      wc.fillRect(px + 22, py + 11, 58, 1);
    }
  }
  PATTERNS.wood = targetCtx.createPattern(wCan, 'repeat');

  const aCan = document.createElement('canvas');
  aCan.width = 110;
  aCan.height = 110;
  const ac = aCan.getContext('2d')!;
  for (let i = 0; i < 650; i++) {
    ac.fillStyle = i % 4 === 0 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.16)';
    ac.fillRect((i * 53 + ((i * i) % 19)) % 110, (i * 79 + ((i * 7) % 23)) % 110, 2, 2);
  }
  PATTERNS.asphalt = targetCtx.createPattern(aCan, 'repeat');

  const bCan = document.createElement('canvas');
  bCan.width = 84;
  bCan.height = 42;
  const bc = bCan.getContext('2d')!;
  bc.fillStyle = 'rgba(30, 20, 16, 0.45)';
  bc.fillRect(0, 0, 84, 42);
  bc.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  bc.lineWidth = 1.5;
  bc.strokeRect(0, 0, 42, 21);
  bc.strokeRect(42, 0, 42, 21);
  bc.strokeRect(-21, 21, 42, 21);
  bc.strokeRect(21, 21, 42, 21);
  bc.strokeRect(63, 21, 42, 21);
  PATTERNS.brick = targetCtx.createPattern(bCan, 'repeat');

  const fCan = document.createElement('canvas');
  fCan.width = 28;
  fCan.height = 28;
  const fc = fCan.getContext('2d')!;
  fc.strokeStyle = 'rgba(203, 213, 225, 0.16)';
  fc.lineWidth = 1.4;
  fc.beginPath();
  fc.moveTo(0, 14);
  fc.lineTo(14, 0);
  fc.lineTo(28, 14);
  fc.lineTo(14, 28);
  fc.closePath();
  fc.stroke();
  PATTERNS.fence = targetCtx.createPattern(fCan, 'repeat');
}

function drawPerimeterBoards(
  c: CanvasRenderingContext2D,
  bgCol: string,
  accentCol: string,
  labels: string[]
) {
  c.fillStyle = bgCol;
  c.fillRect(WALL_L, GROUND_Y - 36, WALL_R - WALL_L, 36);
  c.strokeStyle = accentCol;
  c.lineWidth = 2;
  c.strokeRect(WALL_L, GROUND_Y - 36, WALL_R - WALL_L, 36);

  const segW = (WALL_R - WALL_L) / labels.length;
  c.font = '900 15px Cairo, sans-serif';
  c.textAlign = 'center';
  labels.forEach((lbl, idx) => {
    const bx = WALL_L + idx * segW;
    if (idx > 0) {
      c.strokeStyle = 'rgba(255,255,255,0.14)';
      c.beginPath();
      c.moveTo(bx, GROUND_Y - 36);
      c.lineTo(bx, GROUND_Y);
      c.stroke();
    }
    c.fillStyle = idx % 2 === 0 ? 'rgba(255,255,255,0.82)' : accentCol;
    c.fillText(lbl, bx + segW / 2, GROUND_Y - 12);
  });
}

function drawTemperedGlassWalls(c: CanvasRenderingContext2D, glassCol: string, frameCol: string) {
  c.fillStyle = glassCol;
  c.fillRect(0, CEIL_Y, WALL_L, GROUND_Y - CEIL_Y);
  c.fillRect(WALL_R, CEIL_Y, WORLD_W - WALL_R, GROUND_Y - CEIL_Y);

  c.strokeStyle = 'rgba(255,255,255,0.09)';
  c.lineWidth = 2.5;
  for (let x = WALL_L + 160; x < WALL_R - 40; x += 180) {
    c.beginPath();
    c.moveTo(x, CEIL_Y + 10);
    c.lineTo(x, GROUND_Y - 36);
    c.stroke();
    c.fillStyle = 'rgba(255,255,255,0.028)';
    c.beginPath();
    c.moveTo(x + 18, CEIL_Y + 24);
    c.lineTo(x + 54, CEIL_Y + 24);
    c.lineTo(x + 24, GROUND_Y - 40);
    c.lineTo(x - 12, GROUND_Y - 40);
    c.closePath();
    c.fill();
  }

  c.fillStyle = frameCol;
  c.fillRect(WALL_L - 8, CEIL_Y, 10, GROUND_Y - CEIL_Y);
  c.fillRect(WALL_R - 2, CEIL_Y, 10, GROUND_Y - CEIL_Y);
  c.strokeStyle = 'rgba(255,255,255,0.32)';
  c.lineWidth = 2.5;
  c.strokeRect(WALL_L, CEIL_Y, WALL_R - WALL_L, GROUND_Y - CEIL_Y);
}

let cachedCourtIdx = -1;
let arenaCacheCanvas: HTMLCanvasElement | null = null;

export function getArenaCache(courtIdx: number): HTMLCanvasElement {
  if (cachedCourtIdx === courtIdx && arenaCacheCanvas) return arenaCacheCanvas;

  if (!arenaCacheCanvas) {
    arenaCacheCanvas = document.createElement('canvas');
    arenaCacheCanvas.width = ARENA_CACHE_W;
    arenaCacheCanvas.height = ARENA_CACHE_H;
  }
  const c = arenaCacheCanvas.getContext('2d')!;
  ensurePatterns(c);
  const theme = COURT_STYLES[courtIdx] || COURT_STYLES[0];
  c.clearRect(0, 0, ARENA_CACHE_W, ARENA_CACHE_H);

  const bgSky = c.createLinearGradient(0, 0, 0, GROUND_Y);
  bgSky.addColorStop(0, theme.sky1);
  bgSky.addColorStop(1, theme.sky2);
  c.fillStyle = bgSky;
  c.fillRect(0, 0, WORLD_W, GROUND_Y);

  const lightXs = [440, 1140, NET_X, WORLD_W - 1140, WORLD_W - 440];

  if (theme.type === 'grass') {
    c.fillStyle = 'rgba(255,255,255,0.32)';
    for (let i = 0; i < 60; i++) {
      c.beginPath();
      c.arc(((i * 313) % (WORLD_W - 100)) + 50, 32 + ((i * 97) % 165), i % 3 === 0 ? 1.8 : 1.2, 0, Math.PI * 2);
      c.fill();
    }
    c.fillStyle = 'rgba(12, 20, 38, 0.78)';
    c.fillRect(WALL_L, GROUND_Y - 215, WALL_R - WALL_L, 179);
    c.fillStyle = 'rgba(30, 41, 59, 0.88)';
    c.fillRect(WALL_L, GROUND_Y - 135, WALL_R - WALL_L, 8);

    const crowdTones = [
      'rgba(226,232,240,0.16)',
      'rgba(148,163,184,0.18)',
      'rgba(253,224,71,0.18)',
      'rgba(74,222,128,0.18)',
      'rgba(56,189,248,0.16)',
    ];
    for (let row = 0; row < 2; row++) {
      const by = row === 0 ? GROUND_Y - 158 : GROUND_Y - 82;
      for (let cx = WALL_L + 34; cx < WALL_R - 24; cx += 42) {
        c.fillStyle = crowdTones[((cx + row * 7) | 0) % crowdTones.length];
        c.beginPath();
        c.arc(cx, by - 12, 7.5, 0, Math.PI * 2);
        c.fill();
        drawRoundRectPath(c, cx - 8, by - 4, 16, 22, 4);
        c.fill();
      }
    }

    lightXs.forEach((lx) => {
      c.fillStyle = '#0f172a';
      c.fillRect(lx - 58, CEIL_Y - 4, 116, 17);
      c.fillStyle = 'rgba(224, 242, 254, 0.34)';
      for (let b = -40; b <= 40; b += 20) {
        c.beginPath();
        c.arc(lx + b, CEIL_Y + 4, 9, 0, Math.PI * 2);
        c.fill();
      }
      c.fillStyle = '#fefce8';
      for (let b = -40; b <= 40; b += 20) {
        c.beginPath();
        c.arc(lx + b, CEIL_Y + 4, 4.8, 0, Math.PI * 2);
        c.fill();
      }
    });

    drawPerimeterBoards(c, '#064e3b', '#22c55e', [
      'TALL BALL 2 VS 2',
      'BLUE TEAM SIDE',
      'PADEL GRASS PRO',
      'GRAND DOUBLES ARENA',
      'TALL BALL 2 VS 2',
      'GRAND DOUBLES ARENA',
      'PADEL GRASS PRO',
      'GOLD TEAM SIDE',
      'CHAMPIONS TURF',
    ]);
    drawTemperedGlassWalls(c, theme.glass, theme.frame);
  } else if (theme.type === 'wood') {
    c.fillStyle = 'rgba(20, 14, 18, 0.55)';
    c.fillRect(WALL_L, CEIL_Y, WALL_R - WALL_L, 140);
    c.strokeStyle = 'rgba(180, 120, 60, 0.22)';
    c.lineWidth = 9;
    for (let bx = WALL_L + 160; bx < WALL_R - 80; bx += 290) {
      c.beginPath();
      c.moveTo(bx, CEIL_Y);
      c.lineTo(bx, GROUND_Y - 36);
      c.stroke();
    }
    lightXs.forEach((lx) => {
      c.fillStyle = '#334155';
      c.fillRect(lx - 52, CEIL_Y, 104, 12);
      c.fillStyle = 'rgba(253, 230, 138, 0.36)';
      c.fillRect(lx - 46, CEIL_Y + 7, 92, 12);
      c.fillStyle = '#fef3c7';
      c.fillRect(lx - 40, CEIL_Y + 9, 80, 6);
    });
    c.fillStyle = 'rgba(42, 24, 14, 0.65)';
    c.fillRect(WALL_L, GROUND_Y - 190, WALL_R - WALL_L, 154);
    for (let tier = 0; tier < 3; tier++) {
      c.fillStyle = 'rgba(146, 64, 14, 0.35)';
      c.fillRect(WALL_L, GROUND_Y - 168 + tier * 42, WALL_R - WALL_L, 6);
    }
    [NET_X - 780, NET_X, NET_X + 780].forEach((bx) => {
      c.save();
      c.fillStyle = 'rgba(28, 18, 12, 0.88)';
      c.strokeStyle = 'rgba(253, 230, 138, 0.50)';
      c.lineWidth = 2;
      drawRoundRectPath(c, bx - 150, 140, 300, 72, 10);
      c.fill();
      c.stroke();
      c.fillStyle = '#fde68a';
      c.font = '900 18px Cairo, sans-serif';
      c.textAlign = 'center';
      c.fillText('HARDWOOD DOUBLES ARENA', bx, 173);
      c.fillStyle = 'rgba(255,255,255,0.68)';
      c.font = '700 13px Cairo, sans-serif';
      c.fillText('TALL BALL 2 VS 2', bx, 198);
      c.restore();
    });

    drawPerimeterBoards(c, '#291509', '#f59e0b', [
      'HARDWOOD PRO',
      'TALL BALL 2 VS 2',
      'MAPLE COURT',
      'INDOOR DOUBLES',
      'CHAMPIONS',
      'INDOOR DOUBLES',
      'MAPLE COURT',
      'PRO SERIES',
    ]);
    drawTemperedGlassWalls(c, theme.glass, theme.frame);
  } else {
    c.fillStyle = 'rgba(24, 18, 16, 0.72)';
    for (let bx = 60; bx < WORLD_W - 120; bx += 220) {
      const bw = 130 + ((bx * 37) % 60);
      const by = 130 + ((bx * 19) % 100);
      c.fillRect(bx, by, bw, GROUND_Y - by);
      c.fillStyle = 'rgba(251, 191, 36, 0.20)';
      for (let wy = by + 20; wy < GROUND_Y - 180; wy += 30) {
        for (let wx = bx + 16; wx < bx + bw - 22; wx += 28) {
          if ((wx + wy) % 3 !== 0) c.fillRect(wx, wy, 10, 14);
        }
      }
      c.fillStyle = 'rgba(24, 18, 16, 0.72)';
    }
    if (PATTERNS.brick) {
      c.fillStyle = PATTERNS.brick;
      c.fillRect(WALL_L, GROUND_Y - 160, WALL_R - WALL_L, 160);
    }
    if (PATTERNS.fence) {
      c.fillStyle = PATTERNS.fence;
      c.fillRect(WALL_L, CEIL_Y + 40, WALL_R - WALL_L, GROUND_Y - CEIL_Y - 200);
    }
    c.strokeStyle = '#64748b';
    c.lineWidth = 4;
    c.beginPath();
    c.moveTo(WALL_L, CEIL_Y + 40);
    c.lineTo(WALL_R, CEIL_Y + 40);
    c.moveTo(WALL_L, GROUND_Y - 160);
    c.lineTo(WALL_R, GROUND_Y - 160);
    c.stroke();

    lightXs.forEach((lx) => {
      c.fillStyle = '#334155';
      c.fillRect(lx - 26, CEIL_Y + 24, 52, 12);
      c.fillStyle = 'rgba(251, 146, 60, 0.44)';
      c.beginPath();
      c.ellipse(lx, CEIL_Y + 36, 26, 11, 0, 0, Math.PI * 2);
      c.fill();
      c.fillStyle = '#fed7aa';
      c.beginPath();
      c.ellipse(lx, CEIL_Y + 36, 15, 6, 0, 0, Math.PI * 2);
      c.fill();
    });

    drawPerimeterBoards(c, '#27272a', '#f97316', [
      'STREET DOUBLES',
      'URBAN 2 VS 2',
      'TALL BALL',
      'NIGHT ARENA',
      'STREET DOUBLES',
      'NIGHT ARENA',
      'TALL BALL',
      'URBAN 2 VS 2',
    ]);

    c.fillStyle = theme.glass;
    c.fillRect(0, CEIL_Y, WALL_L, GROUND_Y - CEIL_Y);
    c.fillRect(WALL_R, CEIL_Y, WORLD_W - WALL_R, GROUND_Y - CEIL_Y);
    if (PATTERNS.fence) {
      c.fillStyle = PATTERNS.fence;
      c.fillRect(0, CEIL_Y, WALL_L, GROUND_Y - CEIL_Y);
      c.fillRect(WALL_R, CEIL_Y, WORLD_W - WALL_R, GROUND_Y - CEIL_Y);
    }
    c.fillStyle = '#334155';
    c.fillRect(WALL_L - 8, CEIL_Y, 10, GROUND_Y - CEIL_Y);
    c.fillRect(WALL_R - 2, CEIL_Y, 10, GROUND_Y - CEIL_Y);
    c.strokeStyle = '#64748b';
    c.lineWidth = 3;
    c.strokeRect(WALL_L, CEIL_Y, WALL_R - WALL_L, GROUND_Y - CEIL_Y);
  }

  // Floor base gradient
  const floorGrad = c.createLinearGradient(0, GROUND_Y, 0, ARENA_CACHE_H);
  floorGrad.addColorStop(0, theme.floor1);
  floorGrad.addColorStop(1, theme.floor2);
  c.fillStyle = floorGrad;
  c.fillRect(0, GROUND_Y, WORLD_W, ARENA_CACHE_H - GROUND_Y);

  if (theme.type === 'grass') {
    const bandCount = 28;
    const bandW = (WALL_R - WALL_L) / bandCount;
    for (let bi = 0; bi < bandCount; bi++) {
      const bx0 = WALL_L + bi * bandW;
      const bx1 = bx0 + bandW;
      c.fillStyle = bi % 2 === 0 ? 'rgba(0, 0, 0, 0.11)' : 'rgba(255, 255, 255, 0.045)';
      c.beginPath();
      c.moveTo(bx0, GROUND_Y);
      c.lineTo(bx1, GROUND_Y);
      c.lineTo((bx1 - NET_X) * 1.1 + NET_X, ARENA_CACHE_H);
      c.lineTo((bx0 - NET_X) * 1.1 + NET_X, ARENA_CACHE_H);
      c.closePath();
      c.fill();
    }
    if (PATTERNS.grass) {
      c.fillStyle = PATTERNS.grass;
      c.fillRect(0, GROUND_Y, WORLD_W, ARENA_CACHE_H - GROUND_Y);
    }
  } else if (theme.type === 'wood') {
    if (PATTERNS.wood) {
      c.fillStyle = PATTERNS.wood;
      c.fillRect(0, GROUND_Y, WORLD_W, ARENA_CACHE_H - GROUND_Y);
    }
    lightXs.forEach((lx) => {
      const sheen = c.createRadialGradient(lx, GROUND_Y + 28, 12, lx, GROUND_Y + 40, 340);
      sheen.addColorStop(0, 'rgba(255, 248, 220, 0.34)');
      sheen.addColorStop(0.5, 'rgba(255, 235, 180, 0.10)');
      sheen.addColorStop(1, 'rgba(255, 235, 180, 0)');
      c.fillStyle = sheen;
      c.fillRect(lx - 340, GROUND_Y, 680, 120);
    });
  } else {
    if (PATTERNS.asphalt) {
      c.fillStyle = PATTERNS.asphalt;
      c.fillRect(0, GROUND_Y, WORLD_W, ARENA_CACHE_H - GROUND_Y);
    }
    c.strokeStyle = 'rgba(15, 23, 42, 0.45)';
    c.lineWidth = 2;
    [520, 1480, 2260, 3120].forEach((cx) => {
      c.beginPath();
      c.moveTo(cx, GROUND_Y + 8);
      c.lineTo(cx + 38, GROUND_Y + 32);
      c.lineTo(cx + 12, GROUND_Y + 58);
      c.stroke();
    });
  }

  // Court lines (doubles zones)
  c.strokeStyle = theme.line;
  c.lineWidth = 4;
  c.beginPath();
  c.moveTo(WALL_L, GROUND_Y + 2);
  c.lineTo(WALL_R, GROUND_Y + 2);
  c.stroke();

  c.lineWidth = 2.6;
  c.beginPath();
  c.moveTo(WALL_L + 520, GROUND_Y + 2);
  c.lineTo(WALL_L + 420, ARENA_CACHE_H);
  c.moveTo(NET_X - 580, GROUND_Y + 2);
  c.lineTo(NET_X - 620, ARENA_CACHE_H);
  c.moveTo(NET_X, GROUND_Y + 2);
  c.lineTo(NET_X, ARENA_CACHE_H);
  c.moveTo(NET_X + 580, GROUND_Y + 2);
  c.lineTo(NET_X + 620, ARENA_CACHE_H);
  c.moveTo(WALL_R - 520, GROUND_Y + 2);
  c.lineTo(WALL_R - 420, ARENA_CACHE_H);
  c.stroke();

  cachedCourtIdx = courtIdx;
  return arenaCacheCanvas;
}

const bootSpriteCache: Record<number, HTMLCanvasElement> = {};
export function getBootSprite(bootIdx: number): HTMLCanvasElement {
  if (bootSpriteCache[bootIdx]) return bootSpriteCache[bootIdx];
  const st = BOOT_STYLES[bootIdx] || BOOT_STYLES[0];
  const can = document.createElement('canvas');
  can.width = 148;
  can.height = 116;
  const c = can.getContext('2d')!;
  c.translate(BOOT_SPRITE_OX, BOOT_SPRITE_OY + 4);

  const studs: [number, number, number][] = [
    [-30, 26, -24],
    [-18, 26, -13],
    [12, 26, 17],
    [24, 26, 28],
    [34, 23, 37],
  ];
  studs.forEach(([xL, yT, xR]) => {
    const sg = c.createLinearGradient(xL, yT, xR, 34);
    sg.addColorStop(0, '#f8fafc');
    sg.addColorStop(0.5, st.soleChrome);
    sg.addColorStop(1, '#334155');
    c.fillStyle = sg;
    c.beginPath();
    if (st.shape === 'aero' || st.shape === 'predator') {
      c.moveTo(xL - 1, yT - 3);
      c.lineTo(xR + 1, yT - 3);
      c.lineTo(xR - 2.2, 35);
      c.lineTo(xL + 0.4, 35);
    } else {
      c.moveTo(xL, yT - 3);
      c.lineTo(xR, yT - 3);
      c.lineTo(xR - 1.2, 34);
      c.lineTo(xL + 1.2, 34);
    }
    c.closePath();
    c.fill();
  });

  const soleG = c.createLinearGradient(-36, 16, 46, 26);
  soleG.addColorStop(0, st.sole);
  soleG.addColorStop(0.5, st.soleChrome);
  soleG.addColorStop(1, st.sole);
  c.fillStyle = soleG;
  c.beginPath();
  c.moveTo(-36, 20);
  c.lineTo(-34, 26);
  c.quadraticCurveTo(-18, 28, -4, 23);
  c.quadraticCurveTo(14, 28, 38, 25);
  c.quadraticCurveTo(47, 22, 48, 15);
  c.lineTo(42, 14);
  c.quadraticCurveTo(22, 20, -34, 19);
  c.closePath();
  c.fill();

  c.fillStyle = st.collar;
  c.beginPath();
  if (st.shape === 'sock' || st.shape === 'laceless') {
    c.moveTo(-33, -14);
    c.quadraticCurveTo(-32, -38, -24, -40);
    c.quadraticCurveTo(-13, -38, -6, -26);
    c.lineTo(-8, -8);
    c.lineTo(-33, -8);
  } else {
    c.moveTo(-32, -16);
    c.quadraticCurveTo(-29, -28, -22, -29);
    c.quadraticCurveTo(-12, -26, -5, -20);
    c.lineTo(-9, -8);
    c.lineTo(-32, -8);
  }
  c.closePath();
  c.fill();

  const ug = c.createLinearGradient(-15, -24, 15, 24);
  ug.addColorStop(0, st.upperTop);
  ug.addColorStop(0.45, st.upperMid);
  ug.addColorStop(1, st.upperBot);
  c.fillStyle = ug;
  c.beginPath();
  if (st.shape === 'aero') {
    c.moveTo(-34, 21);
    c.quadraticCurveTo(-40, 4, -35, -18);
    c.quadraticCurveTo(-28, -24, -20, -21);
    c.quadraticCurveTo(-9, -16, -2, -18);
    c.quadraticCurveTo(14, -10, 28, -2);
    c.quadraticCurveTo(48, 5, 50, 14);
    c.quadraticCurveTo(47, 21, 36, 22);
    c.quadraticCurveTo(10, 23, -34, 21);
  } else if (st.shape === 'predator') {
    c.moveTo(-35, 21);
    c.quadraticCurveTo(-40, 2, -34, -20);
    c.quadraticCurveTo(-27, -26, -20, -22);
    c.quadraticCurveTo(-10, -16, -2, -21);
    c.quadraticCurveTo(12, -13, 25, -6);
    c.quadraticCurveTo(45, 0, 47, 14);
    c.quadraticCurveTo(45, 22, 35, 22);
    c.quadraticCurveTo(10, 23, -35, 21);
  } else {
    c.moveTo(-34, 21);
    c.quadraticCurveTo(-39, 4, -34, -18);
    c.quadraticCurveTo(-28, -24, -22, -21);
    c.quadraticCurveTo(-11, -16, -4, -19);
    c.quadraticCurveTo(10, -11, 24, -4);
    c.quadraticCurveTo(44, 3, 46, 14);
    c.quadraticCurveTo(45, 21, 36, 22);
    c.quadraticCurveTo(10, 23, -34, 21);
  }
  c.closePath();
  c.fill();

  c.fillStyle = st.heel;
  c.beginPath();
  c.moveTo(-34, 20);
  c.quadraticCurveTo(-38, 4, -33, -13);
  c.quadraticCurveTo(-22, -2, -19, 20);
  c.closePath();
  c.fill();

  if (st.shape === 'predator') {
    c.strokeStyle = st.accent;
    c.lineWidth = 2.4;
    for (let k = 0; k < 4; k++) {
      c.beginPath();
      c.moveTo(18 + k * 5.5, -2 + k * 1.4);
      c.quadraticCurveTo(22 + k * 5.5, 7 + k * 1.2, 20 + k * 5.5, 17);
      c.stroke();
    }
  }
  if (st.shape === 'laceless') {
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 1.5;
    for (let k = -8; k < 28; k += 7) {
      c.beginPath();
      c.moveTo(k, -8);
      c.lineTo(k + 12, 18);
      c.stroke();
    }
  }

  c.lineCap = 'round';
  if (st.shape === 'sock') {
    c.fillStyle = st.stripe;
    c.beginPath();
    c.moveTo(-12, -6);
    c.lineTo(1, -6);
    c.lineTo(-4, 3);
    c.lineTo(8, 3);
    c.lineTo(-6, 14);
    c.lineTo(-2, 5);
    c.lineTo(-13, 5);
    c.closePath();
    c.fill();
  } else if (st.shape === 'aero' || st.shape === 'royal') {
    c.strokeStyle = st.stripeEdge;
    c.lineWidth = 4.6;
    c.beginPath();
    c.moveTo(-16, -6);
    c.lineTo(2, 5);
    c.lineTo(-14, 16);
    c.moveTo(-3, -7);
    c.lineTo(15, 5);
    c.lineTo(-1, 16);
    c.stroke();
    c.strokeStyle = st.stripe;
    c.lineWidth = 2.8;
    c.beginPath();
    c.moveTo(-16, -6);
    c.lineTo(2, 5);
    c.lineTo(-14, 16);
    c.moveTo(-3, -7);
    c.lineTo(15, 5);
    c.lineTo(-1, 16);
    c.stroke();
  } else {
    c.strokeStyle = st.stripeEdge;
    c.lineWidth = 4.8;
    c.beginPath();
    c.moveTo(-14, -6);
    c.lineTo(-2, 16);
    c.moveTo(-5, -8);
    c.lineTo(7, 16);
    c.moveTo(4, -7);
    c.lineTo(14, 13);
    c.stroke();
    c.strokeStyle = st.stripe;
    c.lineWidth = 3.2;
    c.beginPath();
    c.moveTo(-14, -6);
    c.lineTo(-2, 16);
    c.moveTo(-5, -8);
    c.lineTo(7, 16);
    c.moveTo(4, -7);
    c.lineTo(14, 13);
    c.stroke();
  }

  if (st.shape === 'laceless') {
    c.fillStyle = st.accent;
    c.beginPath();
    c.moveTo(4, -10);
    c.lineTo(16, -4);
    c.lineTo(8, 0);
    c.closePath();
    c.fill();
  } else {
    c.strokeStyle = st.laces;
    c.lineWidth = 2.2;
    for (let i = 0; i < 4; i++) {
      const lx = -1 + i * 5.8;
      const ly = -14 + i * 3.2;
      c.fillStyle = st.accent;
      c.beginPath();
      c.arc(lx, ly, 1.3, 0, Math.PI * 2);
      c.fill();
      c.beginPath();
      c.moveTo(lx, ly);
      c.lineTo(lx + 4.5, ly - 2.6);
      c.stroke();
    }
  }

  c.strokeStyle = 'rgba(255,255,255,0.45)';
  c.lineWidth = 2.1;
  c.beginPath();
  c.moveTo(16, -2);
  c.quadraticCurveTo(35, 5, 42, 12);
  c.stroke();

  bootSpriteCache[bootIdx] = can;
  return can;
}

const ballSpriteCache: Record<string, HTMLCanvasElement> = {};
export function getBallSprite(ballIdx: number, isClone: boolean): HTMLCanvasElement {
  const key = `${ballIdx}_${isClone ? 1 : 0}`;
  if (ballSpriteCache[key]) return ballSpriteCache[key];

  const bt = BALL_STYLES[ballIdx] || BALL_STYLES[0];
  const sz = BALL_R * 2 + 8;
  const can = document.createElement('canvas');
  can.width = sz;
  can.height = sz;
  const c = can.getContext('2d')!;
  c.translate(sz / 2, sz / 2);

  c.save();
  c.beginPath();
  c.arc(0, 0, BALL_R, 0, Math.PI * 2);
  c.clip();
  const g = c.createRadialGradient(-7, -7, 2, 0, 0, BALL_R);
  if (isClone) {
    g.addColorStop(0, '#a7f3d0');
    g.addColorStop(0.35, '#10b981');
    g.addColorStop(1, '#065f46');
  } else {
    g.addColorStop(0, '#ffffff');
    g.addColorStop(0.22, bt.main);
    g.addColorStop(0.82, bt.shade);
    g.addColorStop(1, '#090d16');
  }
  c.fillStyle = g;
  c.fillRect(-BALL_R, -BALL_R, BALL_R * 2, BALL_R * 2);

  if (bt.type === 'padel') {
    c.fillStyle = 'rgba(255,255,255,0.22)';
    for (let d = 0; d < 18; d++) {
      c.fillRect(Math.cos(d * 1.9) * (d % 16), Math.sin(d * 2.3) * (d % 15), 1.4, 1.4);
    }
    c.strokeStyle = 'rgba(0,0,0,0.24)';
    c.lineWidth = 4.6;
    c.beginPath();
    c.arc(-BALL_R * 0.56, 0, BALL_R * 0.72, -1.0, 1.0);
    c.stroke();
    c.beginPath();
    c.arc(BALL_R * 0.56, 0, BALL_R * 0.72, Math.PI - 1.0, Math.PI + 1.0);
    c.stroke();
    c.strokeStyle = bt.seam;
    c.lineWidth = 2.6;
    c.beginPath();
    c.arc(-BALL_R * 0.56, 0, BALL_R * 0.72, -1.0, 1.0);
    c.stroke();
    c.beginPath();
    c.arc(BALL_R * 0.56, 0, BALL_R * 0.72, Math.PI - 1.0, Math.PI + 1.0);
    c.stroke();
  } else if (bt.type === 'soccer') {
    c.strokeStyle = 'rgba(15, 23, 42, 0.38)';
    c.lineWidth = 1.6;
    const drawPent = (px: number, py: number, pr: number) => {
      c.beginPath();
      for (let k = 0; k < 5; k++) {
        const ang = (k * Math.PI * 2) / 5 - Math.PI / 2;
        const x = px + Math.cos(ang) * pr;
        const y = py + Math.sin(ang) * pr;
        if (k === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.closePath();
      c.fillStyle = '#18181b';
      c.fill();
      c.stroke();
    };
    for (let k = 0; k < 5; k++) {
      const ang = (k * Math.PI * 2) / 5 - Math.PI / 2;
      c.beginPath();
      c.moveTo(0, 0);
      c.lineTo(Math.cos(ang) * BALL_R * 1.1, Math.sin(ang) * BALL_R * 1.1);
      c.stroke();
      drawPent(Math.cos(ang) * BALL_R * 0.96, Math.sin(ang) * BALL_R * 0.96, 8);
    }
    drawPent(0, 0, 8.2);
  } else {
    c.fillStyle = 'rgba(0,0,0,0.16)';
    for (let d = 0; d < 24; d++) {
      c.fillRect(Math.cos(d * 2.1) * ((d * 5) % 18), Math.sin(d * 1.7) * ((d * 7) % 18), 1.5, 1.5);
    }
    c.strokeStyle = '#1c1917';
    c.lineWidth = 2.2;
    c.beginPath();
    c.moveTo(-BALL_R, 0);
    c.lineTo(BALL_R, 0);
    c.moveTo(0, -BALL_R);
    c.lineTo(0, BALL_R);
    c.stroke();
    c.beginPath();
    c.arc(-BALL_R * 0.65, 0, BALL_R * 0.72, -1.0, 1.0);
    c.stroke();
    c.beginPath();
    c.arc(BALL_R * 0.65, 0, BALL_R * 0.72, Math.PI - 1.0, Math.PI + 1.0);
    c.stroke();
  }
  c.restore();

  c.strokeStyle = 'rgba(0,0,0,0.35)';
  c.lineWidth = 1.4;
  c.beginPath();
  c.arc(0, 0, BALL_R, 0, Math.PI * 2);
  c.stroke();

  ballSpriteCache[key] = can;
  return can;
}

const glowSpriteCache: Record<string, HTMLCanvasElement> = {};
export function getGlowSprite(colorHex: string): HTMLCanvasElement {
  if (glowSpriteCache[colorHex]) return glowSpriteCache[colorHex];
  const size = 160;
  const can = document.createElement('canvas');
  can.width = size;
  can.height = size;
  const c = can.getContext('2d')!;
  const g = c.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  g.addColorStop(0, colorHex + 'cc');
  g.addColorStop(0.28, colorHex + '66');
  g.addColorStop(0.62, colorHex + '1a');
  g.addColorStop(1, colorHex + '00');
  c.fillStyle = g;
  c.fillRect(0, 0, size, size);
  glowSpriteCache[colorHex] = can;
  return can;
}
