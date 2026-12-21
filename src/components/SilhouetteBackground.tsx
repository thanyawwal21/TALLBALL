import { useEffect, useRef } from 'react';
import { BALL_STYLES, COURT_STYLES } from '../game/constants';

interface SilhouetteBackgroundProps {
  courtIdx: number;
  ballIdx: number;
  dimmed?: boolean;
}

interface DemoMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  a: number;
  p: number;
}

interface DemoShockwave {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
}

function drawSilhouetteBoot(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  dir: 1 | -1,
  rot: number,
  rimColor: string,
  scale: number
) {
  c.save();
  c.translate(x, y);
  c.scale(dir * scale, scale);
  c.rotate(rot);

  c.fillStyle = rimColor + '38';
  c.beginPath();
  c.ellipse(6, 2, 54, 30, 0, 0, Math.PI * 2);
  c.fill();

  c.fillStyle = '#03060f';
  [-28, -16, 12, 24, 34].forEach((sx) => {
    c.beginPath();
    c.roundRect(sx - 2.5, 22, 5, 11, 1.5);
    c.fill();
  });

  c.beginPath();
  c.moveTo(-34, 21);
  c.quadraticCurveTo(-40, 4, -34, -18);
  c.quadraticCurveTo(-29, -30, -21, -28);
  c.quadraticCurveTo(-12, -23, -4, -19);
  c.quadraticCurveTo(10, -11, 26, -3);
  c.quadraticCurveTo(45, 4, 47, 14);
  c.quadraticCurveTo(46, 22, 36, 23);
  c.quadraticCurveTo(10, 25, -34, 21);
  c.closePath();
  c.fillStyle = '#040814';
  c.fill();
  c.lineWidth = 2.6;
  c.strokeStyle = rimColor;
  c.stroke();

  c.strokeStyle = rimColor + '99';
  c.lineWidth = 2.2;
  c.beginPath();
  c.moveTo(-14, -4);
  c.lineTo(12, 13);
  c.moveTo(-4, -8);
  c.lineTo(18, 8);
  c.stroke();

  c.restore();
}

export function SilhouetteBackground({ courtIdx, ballIdx, dimmed = false }: SilhouetteBackgroundProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const courtRef = useRef(courtIdx);
  const ballRef = useRef(ballIdx);
  courtRef.current = courtIdx;
  ballRef.current = ballIdx;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let rafId = 0;
    let w = window.innerWidth;
    let h = window.innerHeight;
    let dpr = Math.min(window.devicePixelRatio || 1, 1.5);

    const resize = () => {
      w = window.innerWidth;
      h = window.innerHeight;
      dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      canvas.width = Math.max(1, Math.floor(w * dpr));
      canvas.height = Math.max(1, Math.floor(h * dpr));
    };
    resize();
    window.addEventListener('resize', resize);

    // Autonomous 2v2 silhouette rally (2 cyan vs 2 gold boots across center net)
    const VW = 1800;
    const VH = 900;
    const GROUND = 775;
    const NET_X = VW / 2;
    const NET_H = 175;
    const GRAV = 1480;

    const players = [
      { x: 250, y: GROUND - 38, vx: 0, vy: 0, kick: 0, home: 250, dir: 1 as 1 | -1, rim: '#00e5ff', scale: 1.08 },
      { x: 640, y: GROUND - 38, vx: 0, vy: 0, kick: 0, home: 640, dir: 1 as 1 | -1, rim: '#38bdf8', scale: 1.18 },
      { x: VW - 640, y: GROUND - 38, vx: 0, vy: 0, kick: 0, home: VW - 640, dir: -1 as 1 | -1, rim: '#ffc400', scale: 1.18 },
      { x: VW - 250, y: GROUND - 38, vx: 0, vy: 0, kick: 0, home: VW - 250, dir: -1 as 1 | -1, rim: '#fb923c', scale: 1.08 },
    ];

    const ball = { x: 520, y: 310, vx: 660, vy: -320, r: 22 };
    const trail: { x: number; y: number }[] = [];
    const shockwaves: DemoShockwave[] = [];
    const motes: DemoMote[] = [];
    for (let i = 0; i < 46; i++) {
      motes.push({
        x: Math.random() * VW,
        y: Math.random() * (GROUND - 60),
        vx: (Math.random() - 0.5) * 20,
        vy: -10 - Math.random() * 18,
        r: 1.5 + Math.random() * 2.8,
        a: 0.14 + Math.random() * 0.34,
        p: Math.random() * Math.PI * 2,
      });
    }

    const addWave = (x: number, y: number, color: string, maxR = 88) => {
      if (shockwaves.length > 10) shockwaves.shift();
      shockwaves.push({ x, y, r: 14, maxR, life: 0.45, maxLife: 0.45, color });
    };

    const launchVolley = (fromLeft: boolean) => {
      const targetX = fromLeft ? VW * (0.62 + Math.random() * 0.28) : VW * (0.1 + Math.random() * 0.28);
      const flightT = 1.05 + Math.random() * 0.34;
      ball.vx = (targetX - ball.x) / flightT;
      ball.vy = (GROUND - 110 - ball.y - 0.5 * GRAV * flightT * flightT) / flightT;
      const tNet = (NET_X - ball.x) / (ball.vx || 1);
      if (tNet > 0) {
        const yNet = ball.y + ball.vy * tNet + 0.5 * GRAV * tNet * tNet;
        if (yNet > GROUND - NET_H - 95) {
          ball.vy -= (yNet - (GROUND - NET_H - 125)) / tNet;
        }
      }
    };

    let last = performance.now();
    const renderFrame = (now: number) => {
      const dt = reduceMotion ? 0 : Math.min(0.035, Math.max(0.001, (now - last) / 1000));
      last = now;
      const tSec = now * 0.001;

      const court = COURT_STYLES[courtRef.current] || COURT_STYLES[0];
      const ballTheme = BALL_STYLES[ballRef.current] || BALL_STYLES[0];

      if (!reduceMotion) {
        ball.vy += GRAV * dt;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;

        if (ball.x < 70) {
          ball.x = 70;
          ball.vx = Math.abs(ball.vx) * 0.92;
          addWave(60, ball.y, '#00e5ff', 72);
        } else if (ball.x > VW - 70) {
          ball.x = VW - 70;
          ball.vx = -Math.abs(ball.vx) * 0.92;
          addWave(VW - 60, ball.y, '#ffc400', 72);
        }
        if (ball.y < 60) {
          ball.y = 60;
          ball.vy = Math.abs(ball.vy) * 0.85;
        }

        // Left duo & right duo autonomous tracking
        players.forEach((p, idx) => {
          const isLeft = idx < 2;
          const isFront = idx === 1 || idx === 2;
          const onSide = isLeft ? ball.x < NET_X + 60 && ball.vx < 0 : ball.x > NET_X - 60 && ball.vx > 0;
          const myZone = isLeft
            ? isFront ? ball.x > 460 : ball.x <= 460
            : isFront ? ball.x < VW - 460 : ball.x >= VW - 460;

          let target = p.home + Math.sin(tSec * (1.0 + idx * 0.16) + idx) * 48;
          if (onSide && myZone) {
            target = isLeft
              ? Math.max(120, Math.min(NET_X - 90, ball.x - 16))
              : Math.max(NET_X + 90, Math.min(VW - 120, ball.x + 16));
          }
          p.vx = (target - p.x) * 6.2;
          p.x += p.vx * dt;

          if (onSide && Math.abs(ball.x - p.x) < 120 && ball.y < GROUND - 150 && p.y >= GROUND - 40) {
            p.vy = -660;
          }
          p.vy += 1750 * dt;
          p.y += p.vy * dt;
          if (p.y > GROUND - 38) {
            p.y = GROUND - 38;
            p.vy = 0;
          }
          if (p.kick > 0) p.kick = Math.max(0, p.kick - dt * 3.4);

          if (Math.hypot(ball.x - p.x, ball.y - p.y) < 92 && (isLeft ? ball.vx <= 80 : ball.vx >= -80)) {
            p.kick = 1;
            launchVolley(isLeft);
            addWave(ball.x, ball.y, p.rim, 102);
          }
        });

        if (ball.y > GROUND - ball.r) {
          ball.y = GROUND - ball.r;
          const isLeft = ball.x < NET_X;
          launchVolley(isLeft);
          addWave(ball.x, GROUND, isLeft ? '#00e5ff' : '#ffc400', 76);
        }

        trail.unshift({ x: ball.x, y: ball.y });
        if (trail.length > 22) trail.pop();

        for (let i = shockwaves.length - 1; i >= 0; i--) {
          const sw = shockwaves[i];
          sw.life -= dt;
          sw.r += (sw.maxR - sw.r) * Math.min(1, dt * 8);
          if (sw.life <= 0) shockwaves.splice(i, 1);
        }

        for (const m of motes) {
          m.x += m.vx * dt;
          m.y += m.vy * dt;
          m.p += dt * 1.4;
          if (m.y < 10) {
            m.y = GROUND - 20;
            m.x = Math.random() * VW;
          }
          if (m.x < 0) m.x = VW;
          else if (m.x > VW) m.x = 0;
        }
      }

      ctx.save();
      ctx.scale(dpr, dpr);

      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, court.sky1);
      bg.addColorStop(0.68, court.sky2);
      bg.addColorStop(1, '#040812');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const scale = Math.max(w / VW, h / VH);
      const ox = (w - VW * scale) / 2;
      const oy = h - VH * scale + (h > w ? 0 : 18);
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);

      // Sweeping floodlights
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      [220, 620, NET_X, VW - 620, VW - 220].forEach((tx, idx) => {
        const sway = Math.sin(tSec * (0.4 + idx * 0.09) + idx * 1.7) * 120;
        const beam = ctx.createLinearGradient(tx, 0, tx + sway, GROUND);
        beam.addColorStop(0, idx < 2 ? 'rgba(0, 229, 255, 0.16)' : idx > 2 ? 'rgba(255, 196, 0, 0.16)' : court.beamColor);
        beam.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(tx - 42, -10);
        ctx.lineTo(tx + 42, -10);
        ctx.lineTo(tx + sway + 310, GROUND);
        ctx.lineTo(tx + sway - 310, GROUND);
        ctx.closePath();
        ctx.fill();
      });
      ctx.restore();

      // Crowd tier silhouette
      ctx.fillStyle = 'rgba(3, 6, 14, 0.72)';
      ctx.fillRect(0, GROUND - 150, VW, 150);
      ctx.fillStyle = 'rgba(10, 18, 38, 0.78)';
      for (let cx = 24; cx < VW; cx += 36) {
        const bob = Math.sin(tSec * 2.2 + cx * 0.07) * 4;
        ctx.beginPath();
        ctx.arc(cx, GROUND - 96 + bob, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(cx - 10, GROUND - 86 + bob, 20, 32);
      }

      // Floor & glowing accent line
      const floorG = ctx.createLinearGradient(0, GROUND, 0, VH + 40);
      floorG.addColorStop(0, '#071124');
      floorG.addColorStop(1, '#02050c');
      ctx.fillStyle = floorG;
      ctx.fillRect(0, GROUND, VW, VH - GROUND + 60);

      const lineG = ctx.createLinearGradient(0, GROUND, VW, GROUND);
      lineG.addColorStop(0, 'rgba(0, 229, 255, 0.75)');
      lineG.addColorStop(0.5, court.accent + 'cc');
      lineG.addColorStop(1, 'rgba(255, 196, 0, 0.75)');
      ctx.fillStyle = lineG;
      ctx.fillRect(0, GROUND - 2, VW, 4);

      // Center net silhouette
      ctx.fillStyle = 'rgba(2, 6, 16, 0.85)';
      ctx.fillRect(NET_X - 7, GROUND - NET_H, 14, NET_H);
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 1.6;
      for (let ny = GROUND - NET_H + 14; ny < GROUND; ny += 14) {
        ctx.beginPath();
        ctx.moveTo(NET_X - 7, ny);
        ctx.lineTo(NET_X + 7, ny);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(NET_X - 10, GROUND - NET_H - 4, 20, 10);

      // Floating light motes
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (const m of motes) {
        ctx.globalAlpha = m.a * (0.5 + 0.5 * Math.sin(m.p));
        ctx.fillStyle = '#e0f2fe';
        ctx.beginPath();
        ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();

      // Floor light pool under ball
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const sh = Math.max(0.2, 1 - (GROUND - ball.y) / 600);
      const pool = ctx.createRadialGradient(ball.x, GROUND + 2, 4, ball.x, GROUND + 2, 120 * sh);
      pool.addColorStop(0, ballTheme.glow + '66');
      pool.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = pool;
      ctx.beginPath();
      ctx.ellipse(ball.x, GROUND + 2, 120 * sh, 26 * sh, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      // Shockwaves
      for (const sw of shockwaves) {
        ctx.save();
        ctx.globalAlpha = Math.max(0, sw.life / sw.maxLife) * 0.72;
        ctx.strokeStyle = sw.color;
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(sw.x, sw.y, sw.r, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Luminous ball trail & orb
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      for (let i = 0; i < trail.length - 1; i++) {
        const pt = trail[i];
        const ratio = 1 - i / trail.length;
        ctx.globalAlpha = ratio * 0.36;
        ctx.fillStyle = i < 6 ? '#ffffff' : ballTheme.glow;
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, Math.max(3, ball.r * ratio * 0.9), 0, Math.PI * 2);
        ctx.fill();
      }
      const ballGlow = ctx.createRadialGradient(ball.x, ball.y, 4, ball.x, ball.y, 68);
      ballGlow.addColorStop(0, '#ffffffcc');
      ballGlow.addColorStop(0.32, ballTheme.glow + 'aa');
      ballGlow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = ballGlow;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, 68, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();

      ctx.fillStyle = ballTheme.main;
      ctx.beginPath();
      ctx.arc(ball.x, ball.y, ball.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // 4 glowing boot silhouettes (2 cyan left vs 2 gold right)
      players.forEach((p) => {
        const rot = p.vx * 0.00024 - Math.sin(p.kick * Math.PI) * 0.72;
        drawSilhouetteBoot(ctx, p.x, p.y, p.dir, rot, p.rim, p.scale);
      });

      ctx.restore();
      rafId = requestAnimationFrame(renderFrame);
    };

    rafId = requestAnimationFrame(renderFrame);
    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden" aria-hidden="true">
      <canvas ref={canvasRef} className="block h-full w-full" />
      <div
        className="absolute inset-0 transition-opacity duration-300"
        style={{
          background: dimmed
            ? 'radial-gradient(circle at 50% 42%, rgba(5,10,24,0.52) 0%, rgba(3,6,16,0.82) 100%)'
            : 'radial-gradient(circle at 50% 45%, rgba(5,10,24,0.18) 0%, rgba(3,6,16,0.62) 100%)',
        }}
      />
    </div>
  );
}
