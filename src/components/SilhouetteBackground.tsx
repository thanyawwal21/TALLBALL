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

  // Subtle colored silhouette rim halo
  c.fillStyle = rimColor + '38';
  c.beginPath();
  c.ellipse(6, 2, 54, 30, 0, 0, Math.PI * 2);
  c.fill();

  // Studs silhouette
  c.fillStyle = '#03060f';
  const studs = [-28, -16, 12, 24, 34];
  studs.forEach((sx) => {
    c.beginPath();
    c.roundRect(sx - 2.5, 22, 5, 11, 1.5);
    c.fill();
  });

  // Main athletic boot silhouette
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

  // Sleek motion streak accent on silhouette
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

    // Autonomous live rally simulation in normalized 1600x900 arena coordinates
    const VW = 1600;
    const VH = 900;
    const GROUND = 775;
    const NET_X = VW / 2;
    const NET_H = 175;
    const GRAV = 1480;

    let pL = { x: 320, y: GROUND - 40, vx: 0, vy: 0, kick: 0 };
    let pR = { x: VW - 320, y: GROUND - 40, vx: 0, vy: 0, kick: 0 };
    let ball = { x: 440, y: 310, vx: 620, vy: -320, r: 22 };
    const trail: { x: number; y: number }[] = [];
    const shockwaves: DemoShockwave[] = [];
    const motes: DemoMote[] = [];
    for (let i = 0; i < 42; i++) {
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
      if (shockwaves.length > 8) shockwaves.shift();
      shockwaves.push({ x, y, r: 14, maxR, life: 0.45, maxLife: 0.45, color });
    };

    const launchVolley = (fromLeft: boolean) => {
      const targetX = fromLeft ? VW * (0.68 + Math.random() * 0.2) : VW * (0.12 + Math.random() * 0.2);
      const flightT = 1.05 + Math.random() * 0.32;
      ball.vx = (targetX - ball.x) / flightT;
      ball.vy = (GROUND - 110 - ball.y - 0.5 * GRAV * flightT * flightT) / flightT;
      // Guarantee clean arc over net
      const tNet = (NET_X - ball.x) / (ball.vx || 1);
      if (tNet > 0) {
        const yNet = ball.y + ball.vy * tNet + 0.5 * GRAV * tNet * tNet;
        if (yNet > GROUND - NET_H - 95) {
          ball.vy -= (yNet - (GROUND - NET_H - 120)) / tNet;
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

      // Update autonomous silhouette rally
      if (!reduceMotion) {
        ball.vy += GRAV * dt;
        ball.x += ball.vx * dt;
        ball.y += ball.vy * dt;

        // Back glass wall elastic bounce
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

        // Autonomous players track incoming ball
        const targetL = ball.x < NET_X + 60 && ball.vx < 0 ? Math.max(150, Math.min(NET_X - 110, ball.x - 16)) : 310 + Math.sin(tSec * 1.1) * 55;
        const targetR = ball.x > NET_X - 60 && ball.vx > 0 ? Math.max(NET_X + 110, Math.min(VW - 150, ball.x + 16)) : VW - 310 + Math.cos(tSec * 1.2) * 55;
        pL.vx = (targetL - pL.x) * 6.5;
        pR.vx = (targetR - pR.x) * 6.5;
        pL.x += pL.vx * dt;
        pR.x += pR.vx * dt;

        // Jump smoothly for volley hits
        if (ball.x < NET_X - 40 && ball.vx < 0 && Math.abs(ball.x - pL.x) < 120 && ball.y < GROUND - 150 && pL.y >= GROUND - 42) {
          pL.vy = -660;
        }
        if (ball.x > NET_X + 40 && ball.vx > 0 && Math.abs(ball.x - pR.x) < 120 && ball.y < GROUND - 150 && pR.y >= GROUND - 42) {
          pR.vy = -660;
        }

        [pL, pR].forEach((p) => {
          p.vy += 1750 * dt;
          p.y += p.vy * dt;
          if (p.y > GROUND - 40) {
            p.y = GROUND - 40;
            p.vy = 0;
          }
          if (p.kick > 0) p.kick = Math.max(0, p.kick - dt * 3.4);
        });

        // Kick hits
        if (Math.hypot(ball.x - pL.x, ball.y - pL.y) < 92 && ball.vx <= 80) {
          pL.kick = 1;
          launchVolley(true);
          addWave(ball.x, ball.y, '#00e5ff', 105);
        } else if (Math.hypot(ball.x - pR.x, ball.y - pR.y) < 92 && ball.vx >= -80) {
          pR.kick = 1;
          launchVolley(false);
          addWave(ball.x, ball.y, '#ffc400', 105);
        }

        // Ground bounce safeguard
        if (ball.y > GROUND - ball.r) {
          ball.y = GROUND - ball.r;
          if (ball.x < NET_X) {
            pL.kick = 1;
            launchVolley(true);
            addWave(ball.x, GROUND, '#00e5ff', 76);
          } else {
            pR.kick = 1;
            launchVolley(false);
            addWave(ball.x, GROUND, '#ffc400', 76);
          }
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

      // Draw full-bleed atmospheric backdrop
      ctx.save();
      ctx.scale(dpr, dpr);

      const bg = ctx.createLinearGradient(0, 0, 0, h);
      bg.addColorStop(0, court.sky1);
      bg.addColorStop(0.68, court.sky2);
      bg.addColorStop(1, '#040812');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Fit virtual arena covering full viewport cleanly
      const scale = Math.max(w / VW, h / VH);
      const ox = (w - VW * scale) / 2;
      const oy = h - VH * scale + (h > w ? 0 : 18);
      ctx.translate(ox, oy);
      ctx.scale(scale, scale);

      // Volumetric sweeping floodlight shafts
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const towers = [220, NET_X, VW - 220];
      towers.forEach((tx, idx) => {
        const sway = Math.sin(tSec * (0.42 + idx * 0.12) + idx * 1.9) * (idx === 1 ? 85 : 150);
        const beam = ctx.createLinearGradient(tx, 0, tx + sway, GROUND);
        beam.addColorStop(0, idx === 1 ? 'rgba(0, 229, 255, 0.22)' : court.beamColor);
        beam.addColorStop(0.55, idx === 1 ? 'rgba(0, 229, 255, 0.06)' : 'rgba(255, 210, 120, 0.05)');
        beam.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = beam;
        ctx.beginPath();
        ctx.moveTo(tx - 44, -10);
        ctx.lineTo(tx + 44, -10);
        ctx.lineTo(tx + sway + 340, GROUND);
        ctx.lineTo(tx + sway - 340, GROUND);
        ctx.closePath();
        ctx.fill();

        // Fixture glow
        const lamp = ctx.createRadialGradient(tx, 20, 4, tx, 20, 74);
        lamp.addColorStop(0, 'rgba(255,255,255,0.65)');
        lamp.addColorStop(0.4, court.glow + '33');
        lamp.addColorStop(1, 'rgba(0,0,0,0)');
        ctx.fillStyle = lamp;
        ctx.beginPath();
        ctx.arc(tx, 20, 74, 0, Math.PI * 2);
        ctx.fill();
      });
      ctx.restore();

      // Distant stadium tiered silhouette + subtle crowd rim
      ctx.fillStyle = 'rgba(3, 6, 14, 0.72)';
      ctx.fillRect(0, GROUND - 150, VW, 150);
      ctx.fillStyle = 'rgba(10, 18, 38, 0.78)';
      for (let cx = 24; cx < VW; cx += 34) {
        const bob = Math.sin(tSec * 2.2 + cx * 0.07) * 4;
        ctx.beginPath();
        ctx.arc(cx, GROUND - 96 + bob, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillRect(cx - 10, GROUND - 86 + bob, 20, 32);
      }

      // Dramatic glowing court floor silhouette & reflection line
      const floorG = ctx.createLinearGradient(0, GROUND, 0, VH + 40);
      floorG.addColorStop(0, '#071124');
      floorG.addColorStop(1, '#02050c');
      ctx.fillStyle = floorG;
      ctx.fillRect(0, GROUND, VW, VH - GROUND + 60);

      // Court accent horizon line
      const lineG = ctx.createLinearGradient(0, GROUND, VW, GROUND);
      lineG.addColorStop(0, 'rgba(0, 229, 255, 0.15)');
      lineG.addColorStop(0.5, court.accent + 'cc');
      lineG.addColorStop(1, 'rgba(255, 196, 0, 0.25)');
      ctx.fillStyle = lineG;
      ctx.fillRect(0, GROUND - 2, VW, 4);

      // Center net silhouette with glowing top tape
      ctx.fillStyle = 'rgba(2, 6, 16, 0.85)';
      ctx.fillRect(NET_X - 7, GROUND - NET_H, 14, NET_H);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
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

      // Floor light reflection under ball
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

      // Luminous ball motion ribbon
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
      ctx.restore();

      // Glowing ball orb
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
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

      // Player boot silhouettes (left cyan rim, right gold rim)
      const rotL = pL.vx * 0.00025 - Math.sin(pL.kick * Math.PI) * 0.72;
      const rotR = pR.vx * 0.00025 - Math.sin(pR.kick * Math.PI) * 0.72;
      drawSilhouetteBoot(ctx, pL.x, pL.y, 1, rotL, '#00e5ff', 1.26);
      drawSilhouetteBoot(ctx, pR.x, pR.y, -1, rotR, '#ffc400', 1.26);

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
