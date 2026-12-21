import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BALL_STYLES,
  BOOT_STYLES,
  COURT_STYLES,
  NET_STYLES,
  POWER_CARDS,
  loadSavedConfig,
  saveConfig,
  shuffleCardIds,
  type GameConfig,
  type GameMode,
  type InputState,
  type PowerCardId,
  type ScreenId,
  type SpeedLevel,
} from './game/constants';
import { SFX } from './game/audio';
import { PeerManager, type NetMessage } from './game/peer';
import { TallBallEngine, type HudSnapshot } from './game/engine';
import { SilhouetteBackground } from './components/SilhouetteBackground';
import { WheelScreen } from './components/WheelScreen';
import { InstructionsModal } from './components/InstructionsModal';

interface RemoteInfo {
  name: string;
  boot: number;
  cards: PowerCardId[] | null;
}

const EMPTY_INPUT: InputState = { left: false, right: false, jump: false, shootHold: false };

export default function App() {
  const [config, setConfig] = useState<GameConfig>(() => loadSavedConfig());
  const [screen, setScreen] = useState<ScreenId>('menu');
  const [muted, setMuted] = useState(false);
  const [musicMuted, setMusicMuted] = useState(false);
  const [instOpen, setInstOpen] = useState(false);
  const [rotateDismissed, setRotateDismissed] = useState(false);

  // Lobby state
  const [roomCode, setRoomCode] = useState('...');
  const [joinCode, setJoinCode] = useState('');
  const [lobbyStatus, setLobbyStatus] = useState('جاري تجهيز الاتصال...');
  const [lobbyState, setLobbyState] = useState<'connecting' | 'waiting' | 'paired' | 'error'>('connecting');
  const [rttMs, setRttMs] = useState<number | null>(null);

  // Wheel state
  const [wheelKey, setWheelKey] = useState(0);
  const [wheelStatus, setWheelStatus] = useState('');

  // Gameplay HUD state
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [charge, setCharge] = useState(0);
  const [activeCtrls, setActiveCtrls] = useState<InputState>(EMPTY_INPUT);

  // Refs for synchronous game/network coordination
  const configRef = useRef<GameConfig>(config);
  configRef.current = config;
  const screenRef = useRef<ScreenId>(screen);
  screenRef.current = screen;

  const modeRef = useRef<GameMode>('single');
  const peerRef = useRef<PeerManager | null>(null);
  const remoteInfoRef = useRef<RemoteInfo>({ name: 'المنافس', boot: 1, cards: null });
  const myCardsRef = useRef<PowerCardId[]>([]);
  const wheelStartingRef = useRef(false);
  const transitionTimerRef = useRef<number | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<TallBallEngine | null>(null);
  const btnLeftRef = useRef<HTMLButtonElement | null>(null);
  const btnRightRef = useRef<HTMLButtonElement | null>(null);
  const btnJumpRef = useRef<HTMLButtonElement | null>(null);
  const btnShootRef = useRef<HTMLButtonElement | null>(null);
  const touchControlsRef = useRef<HTMLDivElement | null>(null);

  // Unlock audio on first user gesture anywhere & pause music when tab is hidden
  useEffect(() => {
    const unlock = () => SFX.unlock();
    const onVis = () => SFX.setPageHidden(document.hidden);
    const events: (keyof DocumentEventMap)[] = ['touchstart', 'pointerdown', 'mousedown', 'keydown'];
    events.forEach((ev) => document.addEventListener(ev, unlock, { capture: true, passive: true }));
    document.addEventListener('visibilitychange', onVis);
    return () => {
      events.forEach((ev) => document.removeEventListener(ev, unlock, { capture: true }));
      document.removeEventListener('visibilitychange', onVis);
    };
  }, []);

  // Switch between soft menu music and upbeat light match groove
  useEffect(() => {
    SFX.setMusicMode(screen === 'game' ? 'match' : 'menu');
  }, [screen]);

  const clearTransitionTimer = useCallback(() => {
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
  }, []);

  const updateConfig = useCallback((patch: Partial<GameConfig>) => {
    setConfig((prev) => {
      const next = { ...prev, ...patch };
      saveConfig(next);
      return next;
    });
  }, []);

  const toggleMute = useCallback(() => {
    setMuted(SFX.toggleMute());
  }, []);

  const toggleMusic = useCallback(() => {
    setMusicMuted(SFX.toggleMusic());
  }, []);

  const startMatchNow = useCallback(() => {
    clearTransitionTimer();
    wheelStartingRef.current = false;
    setHud(null);
    setCharge(0);
    setActiveCtrls(EMPTY_INPUT);
    setScreen('game');
  }, [clearTransitionTimer]);

  // Mount & start TallBallEngine when entering gameplay screen
  useEffect(() => {
    if (screen !== 'game') {
      if (engineRef.current) {
        engineRef.current.stop();
        engineRef.current = null;
      }
      return;
    }
    const canvas = canvasRef.current;
    if (!canvas) return;

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }

    const engine = new TallBallEngine(canvas, configRef.current, {
      onHudUpdate: (snap) => setHud(snap),
      onChargeUpdate: (val) => setCharge(val),
      onControlHighlight: (inp) => setActiveCtrls(inp),
    });
    engineRef.current = engine;

    engine.start({
      config: configRef.current,
      mode: modeRef.current,
      myCards: myCardsRef.current.length === 3 ? myCardsRef.current : shuffleCardIds(3),
      remoteName: remoteInfoRef.current.name,
      remoteBoot: remoteInfoRef.current.boot,
      remoteCards: remoteInfoRef.current.cards || shuffleCardIds(3),
      peerManager: peerRef.current,
    });

    const onResize = () => engine.handleResize();
    const onOrient = () => {
      window.setTimeout(onResize, 60);
      window.setTimeout(onResize, 260);
    };
    const onKeyDown = (e: KeyboardEvent) => engine.handleKeyDown(e);
    const onKeyUp = (e: KeyboardEvent) => engine.handleKeyUp(e);
    const onBlur = () => engine.clearAllInputs();
    const onVis = () => engine.handleVisibilityChange();
    const onMouseUp = () => {
      if (engine.mouseInput.left || engine.mouseInput.right || engine.mouseInput.jump || engine.mouseInput.shootHold) {
        engine.mouseInput = { left: false, right: false, jump: false, shootHold: false };
        engine.syncCombinedInput();
      }
    };

    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onOrient);
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('mouseup', onMouseUp);

    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onOrient);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('mouseup', onMouseUp);
      engine.stop();
      engineRef.current = null;
    };
  }, [screen]);

  // Multi-touch controller bindings (tracks all simultaneous fingers accurately)
  useEffect(() => {
    if (screen !== 'game') return;
    const tcEl = touchControlsRef.current;
    if (!tcEl) return;

    const evaluateTouches = (touchList: TouchList) => {
      const engine = engineRef.current;
      if (!engine) return;
      const items = [
        { key: 'left' as const, el: btnLeftRef.current },
        { key: 'right' as const, el: btnRightRef.current },
        { key: 'jump' as const, el: btnJumpRef.current },
        { key: 'shootHold' as const, el: btnShootRef.current },
      ].filter((x): x is { key: keyof InputState; el: HTMLButtonElement } => Boolean(x.el));

      const rects = items.map((b) => ({ key: b.key, rect: b.el.getBoundingClientRect() }));
      const next: InputState = { left: false, right: false, jump: false, shootHold: false };

      for (let i = 0; i < touchList.length; i++) {
        const t = touchList[i];
        let matched: keyof InputState | null = null;
        let bestDist = Infinity;
        for (const item of rects) {
          const r = item.rect;
          const pad = 16;
          if (t.clientX >= r.left - pad && t.clientX <= r.right + pad && t.clientY >= r.top - pad && t.clientY <= r.bottom + pad) {
            const d = Math.hypot(t.clientX - (r.left + r.right) / 2, t.clientY - (r.top + r.bottom) / 2);
            if (d < bestDist) {
              bestDist = d;
              matched = item.key;
            }
          }
        }
        if (matched) next[matched] = true;
      }

      engine.touchInput = next;
      engine.syncCombinedInput();
    };

    const handler = (e: TouchEvent) => {
      e.preventDefault();
      SFX.unlock();
      evaluateTouches(e.touches);
    };

    tcEl.addEventListener('touchstart', handler, { passive: false });
    tcEl.addEventListener('touchmove', handler, { passive: false });
    tcEl.addEventListener('touchend', handler, { passive: false });
    tcEl.addEventListener('touchcancel', handler, { passive: false });

    return () => {
      tcEl.removeEventListener('touchstart', handler);
      tcEl.removeEventListener('touchmove', handler);
      tcEl.removeEventListener('touchend', handler);
      tcEl.removeEventListener('touchcancel', handler);
    };
  }, [screen]);

  const enterWheelPhase = useCallback(() => {
    clearTransitionTimer();
    wheelStartingRef.current = false;
    myCardsRef.current = [];
    setWheelStatus('');
    setWheelKey((k) => k + 1);
    setScreen('wheel');
  }, [clearTransitionTimer]);

  const checkBothWheelReady = useCallback(() => {
    if (wheelStartingRef.current) return;
    if (myCardsRef.current.length === 3 && remoteInfoRef.current.cards && remoteInfoRef.current.cards.length === 3) {
      wheelStartingRef.current = true;
      setWheelStatus('الكل جاهز! تبدأ المباراة...');
      clearTransitionTimer();
      transitionTimerRef.current = window.setTimeout(() => {
        startMatchNow();
      }, 450);
    }
  }, [clearTransitionTimer, startMatchNow]);

  const returnToMainMenu = useCallback(() => {
    SFX.unlock();
    SFX.play('click');
    clearTransitionTimer();
    wheelStartingRef.current = false;
    if (engineRef.current) {
      engineRef.current.stop();
      engineRef.current = null;
    }
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }
    modeRef.current = 'single';
    setRttMs(null);
    setScreen('menu');
  }, [clearTransitionTimer]);

  // Ensure PeerManager is cleaned up on unmount
  useEffect(() => {
    return () => {
      clearTransitionTimer();
      peerRef.current?.destroy();
    };
  }, [clearTransitionTimer]);

  const ensurePeerManager = useCallback(() => {
    if (peerRef.current) peerRef.current.destroy();
    const pm = new PeerManager({
      onStatus: (text, state) => {
        setLobbyStatus(text);
        setLobbyState(state);
      },
      onPingUpdate: (ms) => {
        setRttMs(ms);
      },
      onPaired: (role) => {
        modeRef.current = role;
        SFX.play('power');
        const cfg = configRef.current;
        remoteInfoRef.current = { name: 'المنافس', boot: (cfg.boot + 1) % 3, cards: null };
        pm.sendReliable({
          type: 'hello',
          name: cfg.name.trim() || 'البطل',
          boot: cfg.boot,
          court: cfg.court,
          ball: cfg.ball,
          net: cfg.net,
          speed: cfg.speed,
        });
        clearTransitionTimer();
        transitionTimerRef.current = window.setTimeout(() => {
          enterWheelPhase();
        }, 420);
      },
      onMessage: (msg: NetMessage) => {
        if (msg.type === 'hello') {
          remoteInfoRef.current.name = msg.name || 'المنافس';
          remoteInfoRef.current.boot = msg.boot ?? 1;
          if (modeRef.current === 'guest') {
            updateConfig({
              court: msg.court ?? 0,
              ball: msg.ball ?? 0,
              net: msg.net ?? 0,
              speed: msg.speed || 'normal',
            });
          }
        } else if (msg.type === 'cards') {
          remoteInfoRef.current.cards = msg.cards;
          checkBothWheelReady();
        } else if (msg.type === 'input' && modeRef.current === 'host') {
          engineRef.current?.setRemoteInput(msg.input);
        } else if (msg.type === 'useCard' && modeRef.current === 'host') {
          engineRef.current?.applyRemoteCardUse(1, msg.slotIdx);
        } else if (msg.type === 'state' && modeRef.current === 'guest') {
          if (screenRef.current === 'game') {
            engineRef.current?.applyWorldSnapshot(msg.state);
          }
        } else if (msg.type === 'sfx' && modeRef.current === 'guest') {
          if (screenRef.current === 'game') {
            SFX.play(msg.sfxName, msg.arg);
          }
        } else if (msg.type === 'rematch') {
          remoteInfoRef.current.cards = null;
          enterWheelPhase();
        }
      },
      onDisconnect: () => {
        if (screenRef.current === 'game' || screenRef.current === 'wheel') {
          returnToMainMenu();
        } else if (screenRef.current === 'lobby') {
          setLobbyStatus('انقطع الاتصال مع الخصم. يمكنك المحاولة مرة أخرى.');
          setLobbyState('error');
          setRttMs(null);
        }
      },
    });
    peerRef.current = pm;
    return pm;
  }, [checkBothWheelReady, clearTransitionTimer, enterWheelPhase, returnToMainMenu, updateConfig]);

  const handleOpenOnline = useCallback(() => {
    SFX.unlock();
    SFX.play('click');
    setScreen('lobby');
    const pm = ensurePeerManager();
    setRoomCode(pm.startHost());
  }, [ensurePeerManager]);

  const handleSinglePlayer = useCallback(() => {
    SFX.unlock();
    SFX.play('click');
    modeRef.current = 'single';
    remoteInfoRef.current = {
      name: 'الكمبيوتر',
      boot: (configRef.current.boot + 1) % 3,
      cards: shuffleCardIds(3),
    };
    enterWheelPhase();
  }, [enterWheelPhase]);

  const handleWheelComplete = useCallback(
    (cards: PowerCardId[]) => {
      myCardsRef.current = cards.slice(0, 3);
      if (modeRef.current === 'single') {
        setWheelStatus('استعد! تبدأ المباراة...');
        clearTransitionTimer();
        transitionTimerRef.current = window.setTimeout(() => {
          startMatchNow();
        }, 420);
      } else {
        peerRef.current?.sendReliable({ type: 'cards', cards: cards.slice(0, 3) });
        if (!remoteInfoRef.current.cards) {
          setWheelStatus('بانتظار إكمال الخصم للعجلة...');
        }
        checkBothWheelReady();
      }
    },
    [checkBothWheelReady, clearTransitionTimer, startMatchNow]
  );

  const handlePlayAgain = useCallback(() => {
    SFX.unlock();
    SFX.play('click');
    if (modeRef.current === 'single') {
      remoteInfoRef.current.cards = shuffleCardIds(3);
    } else {
      remoteInfoRef.current.cards = null;
      peerRef.current?.sendReliable({ type: 'rematch' });
    }
    enterWheelPhase();
  }, [enterWheelPhase]);

  const bindMouseButton = (key: keyof InputState) => ({
    onMouseDown: (e: React.MouseEvent) => {
      if (e.button !== 0 || !engineRef.current) return;
      SFX.unlock();
      engineRef.current.mouseInput[key] = true;
      engineRef.current.syncCombinedInput();
    },
  });

  const myCards = hud ? (hud.myIdx === 0 ? hud.p1Cards : hud.p2Cards) : [];
  const oppCardsLeft = hud && hud.myIdx !== 0 ? hud.p1Cards : [];
  const oppCardsRight = hud && hud.myIdx !== 1 ? hud.p2Cards : [];

  const chargePct = Math.round(charge * 100);
  const chargeLabel = charge >= 0.64 ? 'قوة 3 🔥' : charge >= 0.24 ? 'قوة 2 ⚡' : charge > 0.02 ? 'قوة 1' : 'شووت';

  return (
    <div className="relative h-full w-full overflow-hidden">
      {/* Live Animated Silhouette Rally Background for Menu / Lobby / Wheel */}
      {screen !== 'game' && (
        <SilhouetteBackground courtIdx={config.court} ballIdx={config.ball} dimmed={screen !== 'menu'} />
      )}

      {/* Top Bar (outside gameplay) */}
      {screen !== 'game' && (
        <header
          className="fixed left-0 right-0 top-0 z-40 flex items-center justify-between gap-2 px-3 py-2.5 pointer-events-none"
          style={{ paddingTop: 'max(10px, env(safe-area-inset-top))' }}
        >
          <div className="flex items-center gap-2 pointer-events-auto">
            {screen !== 'menu' && (
              <button
                type="button"
                onClick={returnToMainMenu}
                className="rounded-xl border border-white/15 bg-slate-950/75 px-3 py-1.5 text-xs font-extrabold text-white backdrop-blur-md transition hover:bg-slate-800/85 active:scale-95 whitespace-nowrap cursor-pointer"
              >
                🏠 القائمة
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                SFX.unlock();
                SFX.play('click');
                setInstOpen(true);
              }}
              className="rounded-xl border border-white/15 bg-slate-950/75 px-3 py-1.5 text-xs font-extrabold text-white backdrop-blur-md transition hover:bg-slate-800/85 active:scale-95 whitespace-nowrap cursor-pointer"
            >
              📖 التعليمات
            </button>
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={toggleMusic}
              title="الموسيقى الخلفية"
              className={`rounded-xl border px-3 py-1.5 text-xs font-extrabold backdrop-blur-md transition active:scale-95 whitespace-nowrap cursor-pointer ${
                musicMuted || muted
                  ? 'border-white/15 bg-slate-950/65 text-slate-400'
                  : 'border-amber-400/35 bg-amber-950/55 text-amber-200 hover:bg-amber-900/65'
              }`}
            >
              {musicMuted || muted ? '🔇 موسيقى' : '🎵 موسيقى'}
            </button>
            <button
              type="button"
              onClick={toggleMute}
              className="rounded-xl border border-white/15 bg-slate-950/75 px-3 py-1.5 text-xs font-extrabold text-white backdrop-blur-md transition hover:bg-slate-800/85 active:scale-95 whitespace-nowrap cursor-pointer"
            >
              {muted ? '🔇 صامت' : '🔊 الصوت'}
            </button>
          </div>
        </header>
      )}

      {/* MAIN MENU SCREEN */}
      {screen === 'menu' && (
        <main className="fixed inset-0 z-10 flex flex-col items-center px-3 pt-16 pb-5 scroll-y-touch">
          <div className="menu-glass my-auto w-full max-w-[780px] rounded-3xl p-5 sm:p-6">
            {/* Hero Brand Header with APK Icon */}
            <div className="mb-4 flex flex-col items-center gap-2 border-b border-white/10 pb-3 text-center">
              <div className="flex items-center justify-center gap-3">
                <img
                  src="/icon-192.png"
                  alt="TALL BALL"
                  className="h-14 w-14 rounded-2xl border border-cyan-400/40 object-cover shadow-lg shadow-cyan-500/25"
                />
                <h1
                  dir="ltr"
                  className="font-display m-0 text-5xl sm:text-6xl font-extrabold tracking-widest text-white leading-none"
                  style={{
                    textShadow: '0 0 22px rgba(0, 229, 255, 0.78), 0 4px 0 #0284c7, 0 8px 24px rgba(0, 0, 0, 0.7)',
                  }}
                >
                  TALL BALL
                </h1>
              </div>
              <p className="m-0 text-xs font-bold text-slate-300/90">
                بادل · كرة قدم · أونلاين PeerJS · عجلة القوى الخارقة
              </p>
            </div>

            {/* Player Name */}
            <div className="mb-3 flex items-center gap-3 rounded-2xl border border-white/15 bg-black/35 px-4 py-2">
              <label htmlFor="playerNameInput" className="text-sm font-extrabold text-cyan-300 whitespace-nowrap">
                اسم اللاعب:
              </label>
              <input
                id="playerNameInput"
                type="text"
                maxLength={16}
                placeholder="اكتب اسمك هنا..."
                value={config.name}
                onChange={(e) => updateConfig({ name: e.target.value })}
                className="min-w-0 flex-1 bg-transparent text-base font-bold text-white placeholder-white/40 outline-none"
              />
            </div>

            {/* Customization Grid */}
            <div className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <OptionBox title="👟 شكل ولون الحذاء الواقعي">
                {BOOT_STYLES.map((st, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      SFX.unlock();
                      SFX.play('click');
                      updateConfig({ boot: idx });
                    }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-xs font-bold transition cursor-pointer ${
                      config.boot === idx
                        ? 'border-cyan-400 bg-cyan-400/20 text-white shadow-sm shadow-cyan-400/30'
                        : 'border-white/10 bg-black/30 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border border-white/60"
                      style={{
                        background:
                          idx === 0
                            ? 'linear-gradient(135deg,#18181b,#ffffff)'
                            : idx === 1
                              ? 'linear-gradient(135deg,#f8fafc,#d4af37)'
                              : 'linear-gradient(135deg,#b91c1c,#111827)',
                      }}
                    />
                    <span className="truncate">{st.name}</span>
                  </button>
                ))}
              </OptionBox>

              <OptionBox title="🏟️ بيئة ونوع الملعب">
                {COURT_STYLES.map((st, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      SFX.unlock();
                      SFX.play('click');
                      updateConfig({ court: idx });
                    }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-xs font-bold transition cursor-pointer ${
                      config.court === idx
                        ? 'border-cyan-400 bg-cyan-400/20 text-white shadow-sm shadow-cyan-400/30'
                        : 'border-white/10 bg-black/30 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border border-white/60"
                      style={{ background: st.swatch }}
                    />
                    <span className="truncate">{st.name}</span>
                  </button>
                ))}
              </OptionBox>

              <OptionBox title="⚽ نوع وشكل الكرة">
                {BALL_STYLES.map((st, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      SFX.unlock();
                      SFX.play('click');
                      updateConfig({ ball: idx });
                    }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-xs font-bold transition cursor-pointer ${
                      config.ball === idx
                        ? 'border-cyan-400 bg-cyan-400/20 text-white shadow-sm shadow-cyan-400/30'
                        : 'border-white/10 bg-black/30 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border border-white/60"
                      style={{ background: st.swatch }}
                    />
                    <span className="truncate">{st.name}</span>
                  </button>
                ))}
              </OptionBox>

              <OptionBox title="🕸️ شكل وخامة الشبكة">
                {NET_STYLES.map((st, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      SFX.unlock();
                      SFX.play('click');
                      updateConfig({ net: idx });
                    }}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl border px-2 py-1.5 text-xs font-bold transition cursor-pointer ${
                      config.net === idx
                        ? 'border-cyan-400 bg-cyan-400/20 text-white shadow-sm shadow-cyan-400/30'
                        : 'border-white/10 bg-black/30 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    <span
                      className="h-3 w-3 shrink-0 rounded-full border border-white/60"
                      style={{ background: st.swatch }}
                    />
                    <span className="truncate">{st.name}</span>
                  </button>
                ))}
              </OptionBox>
            </div>

            {/* Speed selector */}
            <div className="mb-4">
              <OptionBox title="⚡ وتيرة اللعب وسرعة الكرة">
                {(
                  [
                    { val: 'slow', label: 'بطيء' },
                    { val: 'normal', label: 'متوسط' },
                    { val: 'fast', label: 'سريع' },
                  ] as { val: SpeedLevel; label: string }[]
                ).map((item) => (
                  <button
                    key={item.val}
                    type="button"
                    onClick={() => {
                      SFX.unlock();
                      SFX.play('click');
                      updateConfig({ speed: item.val });
                    }}
                    className={`flex-1 rounded-xl border px-2 py-1.5 text-xs font-bold transition cursor-pointer ${
                      config.speed === item.val
                        ? 'border-cyan-400 bg-cyan-400/20 text-white shadow-sm shadow-cyan-400/30'
                        : 'border-white/10 bg-black/30 text-slate-300 hover:bg-white/10'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </OptionBox>
            </div>

            {/* Mode Buttons */}
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={handleSinglePlayer}
                className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-cyan-400 to-sky-500 px-5 py-3.5 text-base font-black text-slate-950 shadow-lg shadow-cyan-500/30 transition hover:brightness-105 active:scale-95 cursor-pointer"
              >
                🤖 فردي ضد الكمبيوتر
              </button>
              <button
                type="button"
                onClick={handleOpenOnline}
                className="flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-l from-amber-400 to-orange-500 px-5 py-3.5 text-base font-black text-slate-950 shadow-lg shadow-amber-500/30 transition hover:brightness-105 active:scale-95 cursor-pointer"
              >
                🌐 زوجي أونلاين (PeerJS)
              </button>
            </div>
          </div>
        </main>
      )}

      {/* ONLINE PEERJS LOBBY */}
      {screen === 'lobby' && (
        <section className="fixed inset-0 z-10 flex items-center justify-center px-3 pt-14 pb-6 scroll-y-touch">
          <div className="menu-glass w-full max-w-[480px] rounded-3xl p-6 text-center">
            <h2 className="m-0 mb-1 text-2xl font-black text-amber-400">🌐 اللعب الزوجي عبر PeerJS</h2>
            <p className="m-0 mb-3 text-xs font-semibold text-slate-300">
              اتصال سريع مباشر بدون تجميد (قناة منخفضة الكمون مع تأكيد تلقائي للرسائل المهمة)
            </p>

            <div
              dir="ltr"
              className="my-3 rounded-2xl border-2 border-dashed border-amber-400/45 bg-black/45 py-3 text-3xl font-black tracking-[5px] text-amber-400 tabular-nums"
            >
              {roomCode}
            </div>

            <div className="mb-4 flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => {
                  SFX.play('click');
                  navigator.clipboard?.writeText(roomCode);
                  setLobbyStatus(`تم نسخ الكود: ${roomCode}`);
                  setLobbyState('waiting');
                }}
                className="rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/20 cursor-pointer"
              >
                📋 نسخ الكود
              </button>
              <button
                type="button"
                onClick={() => {
                  SFX.play('click');
                  const pm = ensurePeerManager();
                  setRoomCode(pm.startHost());
                }}
                className="rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-xs font-bold text-white transition hover:bg-white/20 cursor-pointer"
              >
                🔄 كود جديد
              </button>
            </div>

            <div className="border-t border-white/10 pt-4">
              <div className="mb-2 text-xs font-bold text-slate-300">أو انضم لغرفة صديقك (اكتب الكود أو آخر 4 أحرف):</div>
              <div className="flex gap-2">
                <input
                  type="text"
                  dir="ltr"
                  maxLength={8}
                  placeholder="TB1234"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && joinCode.trim()) {
                      SFX.unlock();
                      SFX.play('click');
                      peerRef.current?.joinRoom(joinCode);
                    }
                  }}
                  className="min-w-0 flex-1 rounded-xl border border-white/15 bg-black/45 px-3 py-2.5 text-center text-lg font-black tracking-widest text-white uppercase outline-none focus:border-cyan-400"
                />
                <button
                  type="button"
                  onClick={() => {
                    SFX.unlock();
                    SFX.play('click');
                    peerRef.current?.joinRoom(joinCode);
                  }}
                  className="rounded-xl bg-gradient-to-l from-cyan-400 to-sky-500 px-5 py-2.5 text-sm font-black text-slate-950 transition active:scale-95 cursor-pointer"
                >
                  دخول
                </button>
              </div>
            </div>

            <div
              className={`mt-4 min-h-6 text-sm font-extrabold ${
                lobbyState === 'error'
                  ? 'text-rose-400'
                  : lobbyState === 'paired'
                    ? 'text-emerald-400'
                    : 'text-cyan-300'
              }`}
            >
              {lobbyStatus}
              {rttMs !== null && lobbyState === 'paired' && (
                <span className="mr-2 text-xs font-bold text-slate-300 tabular-nums">({rttMs}ms)</span>
              )}
            </div>
          </div>
        </section>
      )}

      {/* SPINNING WHEEL SCREEN */}
      {screen === 'wheel' && (
        <WheelScreen key={wheelKey} statusText={wheelStatus} onCardsComplete={handleWheelComplete} />
      )}

      {/* FULLSCREEN GAMEPLAY SCREEN (ZERO backdrop-filter for locked 60/120fps) */}
      {screen === 'game' && (
        <section className="fixed inset-0 z-10 h-dvh w-screen overflow-hidden bg-[#050811] touch-none-area">
          <canvas ref={canvasRef} className="fixed inset-0 block h-dvh w-screen touch-none-area" />

          {/* Top Game HUD */}
          <div
            className="fixed left-0 right-0 top-0 z-30 flex items-center justify-between gap-1.5 px-2 pointer-events-none"
            style={{
              paddingTop: 'max(6px, env(safe-area-inset-top))',
              paddingLeft: 'max(8px, env(safe-area-inset-left))',
              paddingRight: 'max(8px, env(safe-area-inset-right))',
            }}
          >
            <button
              type="button"
              onClick={returnToMainMenu}
              title="القائمة"
              className="pointer-events-auto shrink-0 rounded-xl border border-white/20 bg-slate-950/85 px-2.5 py-1.5 text-sm font-extrabold text-white active:scale-90 cursor-pointer"
            >
              🏠
            </button>

            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <div className="max-w-[130px] truncate text-xs sm:text-base font-black text-cyan-300 drop-shadow">
                {hud?.p1Name || 'اللاعب 1'}
              </div>
              <div className="flex gap-1">
                {oppCardsLeft.map((c, idx) => {
                  const meta = POWER_CARDS.find((m) => m.id === c.id);
                  return (
                    <div
                      key={idx}
                      className={`rounded-lg border px-1.5 py-0.5 text-[11px] font-bold ${
                        c.used && c.active
                          ? 'border-emerald-400 bg-emerald-500/30 opacity-100'
                          : c.used
                            ? 'border-slate-600 bg-slate-900/70 opacity-25'
                            : 'border-white/20 bg-slate-950/85'
                      }`}
                    >
                      {meta?.icon}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="flex shrink-0 items-center gap-2 rounded-2xl border border-white/20 bg-slate-950/90 px-3 py-1 shadow-xl">
              <span className="min-w-6 text-center text-xl sm:text-3xl font-black text-cyan-300 tabular-nums leading-none">
                {hud?.score1 ?? 0}
              </span>
              <span className="rounded-lg bg-amber-400/20 px-2 py-0.5 text-[10px] sm:text-xs font-extrabold text-amber-300 whitespace-nowrap">
                {hud?.targetScore === 9 ? 'الحسم: 9 🔥' : 'الفوز: 8'}
              </span>
              <span className="min-w-6 text-center text-xl sm:text-3xl font-black text-amber-300 tabular-nums leading-none">
                {hud?.score2 ?? 0}
              </span>
            </div>

            <div className="flex min-w-0 flex-1 flex-row-reverse items-center gap-1.5 text-left">
              <div className="max-w-[130px] truncate text-xs sm:text-base font-black text-amber-300 drop-shadow">
                {hud?.p2Name || 'الكمبيوتر'}
              </div>
              <div className="flex gap-1">
                {oppCardsRight.map((c, idx) => {
                  const meta = POWER_CARDS.find((m) => m.id === c.id);
                  return (
                    <div
                      key={idx}
                      className={`rounded-lg border px-1.5 py-0.5 text-[11px] font-bold ${
                        c.used && c.active
                          ? 'border-emerald-400 bg-emerald-500/30 opacity-100'
                          : c.used
                            ? 'border-slate-600 bg-slate-900/70 opacity-25'
                            : 'border-white/20 bg-slate-950/85'
                      }`}
                    >
                      {meta?.icon}
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="pointer-events-auto flex shrink-0 items-center gap-1">
              <button
                type="button"
                onClick={toggleMusic}
                title="الموسيقى الخلفية"
                className={`rounded-xl border px-2 py-1.5 text-sm font-extrabold active:scale-90 cursor-pointer ${
                  musicMuted || muted
                    ? 'border-white/15 bg-slate-950/75 text-slate-400'
                    : 'border-amber-400/40 bg-amber-950/75 text-amber-200'
                }`}
              >
                {musicMuted || muted ? '🔕' : '🎵'}
              </button>
              <button
                type="button"
                onClick={toggleMute}
                title="الصوت"
                className="rounded-xl border border-white/20 bg-slate-950/85 px-2.5 py-1.5 text-sm font-extrabold text-white active:scale-90 cursor-pointer"
              >
                {muted ? '🔇' : '🔊'}
              </button>
            </div>
          </div>

          {/* Portrait Rotate Hint */}
          {!rotateDismissed && (
            <button
              type="button"
              onClick={() => setRotateDismissed(true)}
              className="fixed left-1/2 top-14 z-20 hidden -translate-x-1/2 items-center gap-1.5 rounded-full border border-cyan-400/40 bg-slate-950/90 px-3 py-1 text-[11px] font-extrabold text-sky-100 max-md:portrait:inline-flex cursor-pointer"
            >
              📱 أدر الهاتف بالعرض لملعب أكبر ✕
            </button>
          )}

          {/* Banner & Match Over Overlay */}
          <div className="pointer-events-none fixed left-1/2 top-[46%] z-40 -translate-x-1/2 -translate-y-1/2 text-center">
            {hud?.banner && !hud.matchOver && (
              <div
                className="whitespace-nowrap rounded-2xl border-2 border-white/25 bg-slate-950/92 px-6 py-2.5 text-2xl sm:text-4xl font-black text-white shadow-2xl"
                style={{ textShadow: '0 0 22px rgba(0,229,255,0.65)' }}
              >
                {hud.banner}
              </div>
            )}

            {hud?.matchOver && (
              <div className="pointer-events-auto min-w-[290px] rounded-3xl border-2 border-amber-400 bg-[#0b132a]/96 px-7 py-6 shadow-2xl">
                <h2 className="m-0 mb-2 text-2xl font-black text-amber-400">
                  🏆 الفائز: {hud.matchOver.winnerName}
                </h2>
                <div className="mb-4 text-2xl font-black text-white tabular-nums">
                  {hud.matchOver.s1} - {hud.matchOver.s2}
                </div>
                <div className="flex flex-wrap justify-center gap-2.5">
                  {hud.matchOver.canPlayAgain && (
                    <button
                      type="button"
                      onClick={handlePlayAgain}
                      className="rounded-xl bg-gradient-to-l from-cyan-400 to-sky-500 px-5 py-2.5 text-sm font-black text-slate-950 cursor-pointer"
                    >
                      🎡 مباراة جديدة
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={returnToMainMenu}
                    className="rounded-xl bg-gradient-to-l from-amber-400 to-orange-500 px-5 py-2.5 text-sm font-black text-slate-950 cursor-pointer"
                  >
                    🏠 الرئيسية
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Player Power Cards Bar */}
          <div
            className="tb-bottom-powers fixed left-1/2 z-30 flex -translate-x-1/2 items-center justify-center gap-1.5"
            style={{ bottom: 'max(8px, env(safe-area-inset-bottom))' }}
          >
            {myCards.map((c, slotIdx) => {
              const meta = POWER_CARDS.find((m) => m.id === c.id);
              if (!meta) return null;
              return (
                <button
                  key={slotIdx}
                  type="button"
                  disabled={c.used}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    SFX.unlock();
                    engineRef.current?.triggerCardFromUI(slotIdx);
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.currentTarget.blur();
                    SFX.unlock();
                    engineRef.current?.triggerCardFromUI(slotIdx);
                  }}
                  className={`tb-bottom-card flex items-center justify-center gap-1.5 rounded-2xl border-2 px-2.5 py-1.5 text-xs font-extrabold text-white shadow-lg transition active:scale-90 whitespace-nowrap cursor-pointer ${
                    c.used && c.active
                      ? 'border-emerald-400 bg-emerald-500/30 opacity-100 pointer-events-none'
                      : c.used
                        ? 'border-slate-600 bg-slate-950/75 opacity-25 pointer-events-none'
                        : 'border-amber-400 bg-slate-950/88 hover:bg-slate-900'
                  }`}
                >
                  <span className="hidden lg:inline rounded bg-white/10 px-1.5 text-[10px] text-amber-300">
                    {slotIdx + 1}
                  </span>
                  <span className="text-base leading-none">{meta.icon}</span>
                  <span className="hidden lg:inline">{meta.name}</span>
                </button>
              );
            })}
          </div>

          {/* Touch & Mouse Controls */}
          <div
            ref={touchControlsRef}
            dir="ltr"
            className="pointer-events-none fixed left-0 right-0 bottom-0 z-30 flex items-end justify-between px-2.5 touch-none-area"
            style={{
              bottom: 'max(8px, env(safe-area-inset-bottom))',
              left: 'max(10px, env(safe-area-inset-left))',
              right: 'max(10px, env(safe-area-inset-right))',
            }}
          >
            <div className="pointer-events-auto flex items-center gap-2.5 touch-none-area">
              <button
                ref={btnLeftRef}
                type="button"
                {...bindMouseButton('left')}
                className={`ctrl-btn-game tb-ctrl-btn flex h-[58px] w-[66px] sm:h-[70px] sm:w-[78px] flex-col items-center justify-center rounded-2xl border-2 border-white/25 bg-slate-950/65 text-xl font-black text-white shadow-lg cursor-pointer select-none ${
                  activeCtrls.left ? 'pressed' : ''
                }`}
              >
                <span className="pointer-events-none">◀</span>
                <span className="tb-ctrl-lbl pointer-events-none text-[10px] font-extrabold opacity-90">يسار</span>
              </button>
              <button
                ref={btnRightRef}
                type="button"
                {...bindMouseButton('right')}
                className={`ctrl-btn-game tb-ctrl-btn flex h-[58px] w-[66px] sm:h-[70px] sm:w-[78px] flex-col items-center justify-center rounded-2xl border-2 border-white/25 bg-slate-950/65 text-xl font-black text-white shadow-lg cursor-pointer select-none ${
                  activeCtrls.right ? 'pressed' : ''
                }`}
              >
                <span className="pointer-events-none">▶</span>
                <span className="tb-ctrl-lbl pointer-events-none text-[10px] font-extrabold opacity-90">يمين</span>
              </button>
            </div>

            <div className="pointer-events-auto flex items-center gap-2.5 touch-none-area">
              <button
                ref={btnJumpRef}
                type="button"
                {...bindMouseButton('jump')}
                className={`ctrl-btn-game tb-ctrl-btn jump-btn flex h-[58px] w-[66px] sm:h-[70px] sm:w-[78px] flex-col items-center justify-center rounded-2xl border-2 border-emerald-400/60 bg-slate-950/65 text-xl font-black text-white shadow-lg cursor-pointer select-none ${
                  activeCtrls.jump ? 'pressed' : ''
                }`}
              >
                <span className="pointer-events-none">▲</span>
                <span className="tb-ctrl-lbl pointer-events-none text-[10px] font-extrabold opacity-90">قفز</span>
              </button>
              <button
                ref={btnShootRef}
                type="button"
                {...bindMouseButton('shootHold')}
                className={`ctrl-btn-game tb-ctrl-btn tb-shoot-btn shoot-btn relative flex h-[58px] w-[76px] sm:h-[70px] sm:w-[92px] flex-col items-center justify-center overflow-hidden rounded-2xl border-2 border-amber-400/65 bg-slate-950/65 text-xl font-black text-white shadow-lg cursor-pointer select-none ${
                  activeCtrls.shootHold ? 'pressed' : ''
                }`}
              >
                <div
                  className="pointer-events-none absolute bottom-0 left-0 right-0 opacity-85"
                  style={{
                    height: `${chargePct}%`,
                    background: 'linear-gradient(to top, #00e5ff, #ffc400, #ff2e7e)',
                  }}
                />
                <span className="pointer-events-none relative z-10">⚡</span>
                <span className="tb-ctrl-lbl pointer-events-none relative z-10 text-[10px] font-extrabold opacity-95">
                  {chargeLabel}
                </span>
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Modals */}
      <InstructionsModal open={instOpen} onClose={() => setInstOpen(false)} />
    </div>
  );
}

function OptionBox({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-2.5">
      <div className="mb-1.5 text-xs font-extrabold text-slate-200/90">{title}</div>
      <div className="flex gap-1.5">{children}</div>
    </div>
  );
}
