import { useCallback, useEffect, useRef, useState } from 'react';
import { POWER_CARDS, SPINS_PER_PLAYER, type PowerCardId, type PowerCardMeta } from '../game/constants';
import { SFX } from '../game/audio';

interface WheelScreenProps {
  statusText: string;
  spinsPerPlayer?: number;
  onCardsComplete: (cards: PowerCardId[]) => void;
}

function shuffleSegments(): PowerCardMeta[] {
  const a = POWER_CARDS.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function WheelScreen({
  statusText,
  spinsPerPlayer = SPINS_PER_PLAYER,
  onCardsComplete,
}: WheelScreenProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [picked, setPicked] = useState<PowerCardId[]>([]);
  const [isSpinning, setIsSpinning] = useState(false);

  const pickedRef = useRef<PowerCardId[]>([]);
  pickedRef.current = picked;
  const onCompleteRef = useRef(onCardsComplete);
  onCompleteRef.current = onCardsComplete;

  const stateRef = useRef({
    segments: shuffleSegments(),
    angle: Math.random() * Math.PI * 2,
    vel: 0,
    spinning: false,
    friction: 0.955,
    dragActive: false,
    lastAngle: 0,
    lastTime: 0,
    velSamples: [] as number[],
    lastTickSector: -1,
    rafId: 0,
    lastFrameTime: 0,
    winFlash: 0,
    bulbPhase: 0,
  });

  const drawWheel = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wCtx = canvas.getContext('2d');
    if (!wCtx) return;

    const st = stateRef.current;
    const cx = 190;
    const cy = 190;
    const R = 160;
    wCtx.clearRect(0, 0, 380, 380);

    // Outer metallic glowing bezel
    const rimGrad = wCtx.createRadialGradient(cx, cy, R, cx, cy, R + 24);
    rimGrad.addColorStop(0, '#1e293b');
    rimGrad.addColorStop(0.55, '#0f172a');
    rimGrad.addColorStop(1, '#334155');
    wCtx.beginPath();
    wCtx.arc(cx, cy, R + 22, 0, Math.PI * 2);
    wCtx.fillStyle = rimGrad;
    wCtx.fill();

    // Orbiting stadium marquee bulbs
    const bulbCount = 16;
    for (let i = 0; i < bulbCount; i++) {
      const a = (i * Math.PI * 2) / bulbCount;
      const bx = cx + Math.cos(a) * (R + 12);
      const by = cy + Math.sin(a) * (R + 12);
      const active = Math.floor(st.bulbPhase + i) % 2 === 0 || st.winFlash > 0.2;
      wCtx.beginPath();
      wCtx.arc(bx, by, active ? 5.2 : 3.6, 0, Math.PI * 2);
      wCtx.fillStyle = st.winFlash > 0.2 ? '#00e5ff' : active ? '#ffc400' : 'rgba(255,255,255,0.22)';
      wCtx.fill();
    }

    const n = st.segments.length;
    const slice = (Math.PI * 2) / n;

    wCtx.save();
    wCtx.translate(cx, cy);
    wCtx.rotate(st.angle);

    for (let i = 0; i < n; i++) {
      const seg = st.segments[i];
      const a0 = i * slice;
      const a1 = a0 + slice;

      wCtx.beginPath();
      wCtx.moveTo(0, 0);
      wCtx.arc(0, 0, R, a0, a1);
      wCtx.closePath();
      const grad = wCtx.createRadialGradient(0, 0, 18, 0, 0, R);
      grad.addColorStop(0, '#0f172a');
      grad.addColorStop(1, seg.color);
      wCtx.fillStyle = grad;
      wCtx.fill();
      wCtx.lineWidth = 2.5;
      wCtx.strokeStyle = 'rgba(255,255,255,0.72)';
      wCtx.stroke();

      wCtx.save();
      wCtx.rotate(a0 + slice / 2);
      wCtx.textAlign = 'right';
      wCtx.fillStyle = '#ffffff';
      wCtx.font = '900 13px Cairo, sans-serif';
      wCtx.fillText(seg.name, R - 14, 5);
      wCtx.font = '20px sans-serif';
      wCtx.fillText(seg.icon, R - 102, 7);
      wCtx.restore();
    }

    // Center hub button
    wCtx.beginPath();
    wCtx.arc(0, 0, 30, 0, Math.PI * 2);
    wCtx.fillStyle = '#090f22';
    wCtx.fill();
    wCtx.lineWidth = 4;
    wCtx.strokeStyle = st.winFlash > 0.2 ? '#00e5ff' : '#ffc400';
    wCtx.stroke();
    wCtx.fillStyle = '#ffc400';
    wCtx.font = '900 13px Cairo, sans-serif';
    wCtx.textAlign = 'center';
    wCtx.fillText('اسحب', 0, 5);
    wCtx.restore();
  }, []);

  const startLoop = useCallback(() => {
    const st = stateRef.current;
    if (st.rafId) cancelAnimationFrame(st.rafId);
    st.lastFrameTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.004, (now - st.lastFrameTime) / 1000));
      const dtScale = Math.max(0.25, Math.min(2.2, (now - st.lastFrameTime) / 16.67));
      st.lastFrameTime = now;

      st.bulbPhase += dt * (st.spinning ? 14 : 2.6);
      if (st.winFlash > 0) st.winFlash = Math.max(0, st.winFlash - dt * 2.2);

      if (st.spinning) {
        st.angle += st.vel * dtScale;
        st.vel *= Math.pow(st.friction, dtScale);

        const slice = (Math.PI * 2) / st.segments.length;
        const topRel = (((-Math.PI / 2 - st.angle) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
        const sector = Math.floor(topRel / slice);
        if (sector !== st.lastTickSector) {
          st.lastTickSector = sector;
          SFX.play('tick');
        }

        if (Math.abs(st.vel) < 0.009) {
          st.spinning = false;
          st.vel = 0;
          st.winFlash = 1;
          setIsSpinning(false);
          const won = st.segments[sector];
          SFX.play('wheelWin');

          const nextPicked = [...pickedRef.current, won.id];
          setPicked(nextPicked);
          if (nextPicked.length >= spinsPerPlayer) {
            onCompleteRef.current(nextPicked.slice(0, spinsPerPlayer));
          }
        }
      }

      drawWheel();
      if (st.spinning || st.dragActive || st.winFlash > 0) {
        st.rafId = requestAnimationFrame(tick);
      } else {
        st.rafId = 0;
      }
    };

    st.rafId = requestAnimationFrame(tick);
  }, [drawWheel, spinsPerPlayer]);

  // Keep segments stable on mount (no visual jump when spinning starts!)
  useEffect(() => {
    const st = stateRef.current;
    st.segments = shuffleSegments();
    st.angle = Math.random() * Math.PI * 2;
    st.vel = 0;
    st.spinning = false;
    st.dragActive = false;
    drawWheel();
    return () => {
      if (st.rafId) cancelAnimationFrame(st.rafId);
      st.rafId = 0;
    };
  }, [drawWheel]);

  const triggerSpin = useCallback(
    (initialVel: number) => {
      const st = stateRef.current;
      if (st.spinning || pickedRef.current.length >= spinsPerPlayer) return;
      st.spinning = true;
      setIsSpinning(true);
      const jitter = 0.88 + Math.random() * 0.36;
      let v = initialVel * jitter + (Math.random() - 0.5) * 0.14;
      if (Math.abs(v) < 0.36) v = (v >= 0 ? 1 : -1) * (0.44 + Math.random() * 0.24);
      st.vel = v;
      st.friction = 0.948 + Math.random() * 0.013;
      startLoop();
    },
    [spinsPerPlayer, startLoop]
  );

  const getPointerAngle = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return Math.atan2(e.clientY - (r.top + r.height / 2), e.clientX - (r.left + r.width / 2));
  };

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const st = stateRef.current;
      if (!st.dragActive) return;
      const now = performance.now();
      const ang = getPointerAngle(e);
      let da = ang - st.lastAngle;
      while (da > Math.PI) da -= Math.PI * 2;
      while (da < -Math.PI) da += Math.PI * 2;
      st.angle += da;
      const dt = Math.max(8, now - st.lastTime);
      st.velSamples.push((da / dt) * 18);
      if (st.velSamples.length > 5) st.velSamples.shift();
      st.lastAngle = ang;
      st.lastTime = now;
    };
    const onUp = () => {
      const st = stateRef.current;
      if (!st.dragActive) return;
      st.dragActive = false;
      const avg = st.velSamples.length
        ? st.velSamples.reduce((a, b) => a + b, 0) / st.velSamples.length
        : 0;
      if (Math.abs(avg) > 0.06) {
        triggerSpin(Math.max(-0.9, Math.min(0.9, avg * 1.45)));
      }
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [triggerSpin]);

  const rem = spinsPerPlayer - picked.length;

  return (
    <section className="fixed inset-0 z-10 flex flex-col items-center justify-center px-3 py-14 scroll-y-touch">
      <div className="menu-glass w-full max-w-[660px] rounded-3xl p-5 flex flex-col items-center gap-3">
        <h2 className="m-0 text-2xl font-black text-amber-400">🎡 عجلة القوى الخارقة</h2>
        <div className="text-sm font-bold text-slate-200 text-center">
          {rem > 0
            ? `أدر العجلة باللمس أو أوتوماتيك (متبقي ${rem === 2 ? 'لفّتان' : 'لفة واحدة'} — لكل لاعب قوتان)`
            : 'تم اختيار قوتيك بنجاح!'}
        </div>

        <div
          className="relative flex items-center justify-center"
          style={{ width: 'min(320px, 74vw, 44vh)', height: 'min(320px, 74vw, 44vh)' }}
        >
          <div
            className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-10"
            style={{
              width: 0,
              height: 0,
              borderLeft: '15px solid transparent',
              borderRight: '15px solid transparent',
              borderTop: '28px solid #ffc400',
              filter: 'drop-shadow(0 4px 10px rgba(255,196,0,0.65))',
            }}
          />
          <canvas
            ref={canvasRef}
            width={380}
            height={380}
            onPointerDown={(e) => {
              const st = stateRef.current;
              if (st.spinning || pickedRef.current.length >= spinsPerPlayer) return;
              SFX.unlock();
              st.dragActive = true;
              st.lastAngle = getPointerAngle(e);
              st.lastTime = performance.now();
              st.velSamples = [];
              startLoop();
            }}
            className="h-full w-full cursor-grab active:cursor-grabbing touch-none-area"
          />
        </div>

        <button
          type="button"
          disabled={rem <= 0 || isSpinning}
          onClick={() => {
            SFX.unlock();
            SFX.play('click');
            const dir = Math.random() < 0.5 ? 1 : -1;
            triggerSpin(dir * (0.48 + Math.random() * 0.28));
          }}
          className="rounded-2xl bg-gradient-to-l from-amber-400 to-orange-500 px-6 py-2.5 text-sm font-black text-slate-950 shadow-lg shadow-amber-500/30 transition active:scale-95 disabled:opacity-45 cursor-pointer"
        >
          🎲 تدوير أوتوماتيك
        </button>

        <div className="grid w-full grid-cols-2 gap-2.5">
          {Array.from({ length: spinsPerPlayer }).map((_, i) => {
            const cid = picked[i];
            const meta = cid ? POWER_CARDS.find((c) => c.id === cid) : null;
            return (
              <div
                key={i}
                className={`rounded-xl border px-3 py-2.5 text-center text-xs sm:text-sm font-bold transition ${
                  meta
                    ? 'border-amber-400 bg-amber-400/15 text-white'
                    : 'border-white/15 bg-black/35 text-slate-300'
                }`}
              >
                {meta ? `${meta.icon} ${meta.name} (${meta.desc})` : `كرت ${i + 1}: ؟`}
              </div>
            );
          })}
        </div>

        <div className="min-h-5 text-sm font-extrabold text-cyan-300">{statusText}</div>
      </div>
    </section>
  );
}
