import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BALL_STYLES,
  BOOT_STYLES,
  COURT_STYLES,
  NET_STYLES,
  POWER_CARDS,
  SLOT_ROLES,
  SPINS_PER_PLAYER,
  createDefaultRoster,
  loadSavedConfig,
  saveConfig,
  shuffleCardIds,
  type CameraMode,
  type GameConfig,
  type GameMode,
  type InputState,
  type PowerCardId,
  type RosterSlot,
  type SharedMatchSettings,
  type SpeedLevel,
} from './game/constants';
import { SFX } from './game/audio';
import { PeerManager2v2, type NetMessage } from './game/peer';
import { TallBall2v2Engine, type HudSnapshot } from './game/engine';
import { SilhouetteBackground } from './components/SilhouetteBackground';
import { WheelScreen } from './components/WheelScreen';
import { InstructionsModal } from './components/InstructionsModal';

type AppScreen = 'menu' | 'lobby' | 'wheel' | 'game';

const SPEED_OPTIONS: { id: SpeedLevel; label: string }[] = [
  { id: 'slow', label: 'بطيئة' },
  { id: 'normal', label: 'عادية' },
  { id: 'fast', label: 'سريعة' },
];

const INITIAL_HUD: HudSnapshot = {
  mySlot: 0,
  t0Names: 'البطل • رفيق آلي',
  t1Names: 'منافس 1 • منافس 2',
  t0Cards: [],
  t1Cards: [],
  myCards: [],
  score0: 0,
  score1: 0,
  targetScore: 8,
  banner: null,
  matchOver: null,
};

const EMPTY_INPUT: InputState = { left: false, right: false, jump: false, shootHold: false };

function cloneRoster(slots: RosterSlot[]): RosterSlot[] {
  return slots.map((s) => ({ ...s, cards: [...s.cards] }));
}

function getDefaultBotName(slot: number): string {
  if (slot === 0) return 'حارس آلي';
  if (slot === 1) return 'رفيق آلي';
  if (slot === 2) return 'منافس 1';
  return 'منافس 2';
}

function copyTextFallback(text: string): Promise<boolean> {
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard
      .writeText(text)
      .then(() => true)
      .catch(() => execTextareaCopy(text));
  }
  return Promise.resolve(execTextareaCopy(text));
}

function execTextareaCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

export default function App() {
  const [config, setConfig] = useState<GameConfig>(() => loadSavedConfig());
  const [screen, setScreen] = useState<AppScreen>('menu');
  const [mode, setMode] = useState<GameMode>('single');
  const [cameraMode, setCameraMode] = useState<CameraMode>('smart');
  const [mySlot, setMySlot] = useState<number>(0);
  const [roster, setRoster] = useState<RosterSlot[]>(() => createDefaultRoster(loadSavedConfig()));
  const [swapSlot, setSwapSlot] = useState<number | null>(null);

  const [muted, setMuted] = useState(false);
  const [musicEnabled, setMusicEnabled] = useState(true);
  const [showInstructions, setShowInstructions] = useState(false);

  const [roomCode, setRoomCode] = useState('TB----');
  const [joinInput, setJoinInput] = useState('');
  const [copyLabel, setCopyLabel] = useState('📋 نسخ');
  const [netStatus, setNetStatus] = useState<{
    text: string;
    state: 'connecting' | 'waiting' | 'paired' | 'error';
  }>({ text: 'جاري تجهيز الغرفة...', state: 'waiting' });
  const [rttMs, setRttMs] = useState<number | null>(null);

  const [wheelSessionKey, setWheelSessionKey] = useState(0);
  const [wheelStatus, setWheelStatus] = useState('');
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [chargePct, setChargePct] = useState(0);
  const [activeCtrl, setActiveCtrl] = useState<InputState>(EMPTY_INPUT);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<TallBall2v2Engine | null>(null);
  const peerRef = useRef<PeerManager2v2 | null>(null);
  const controlsRef = useRef<HTMLDivElement | null>(null);
  const activeTouchesRef = useRef<Map<number, keyof InputState>>(new Map());
  const mouseDownRef = useRef<keyof InputState | null>(null);

  const configRef = useRef(config);
  configRef.current = config;
  const screenRef = useRef(screen);
  screenRef.current = screen;
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const mySlotRef = useRef(mySlot);
  mySlotRef.current = mySlot;
  const rosterRef = useRef(roster);
  rosterRef.current = roster;
  const cameraModeRef = useRef(cameraMode);
  cameraModeRef.current = cameraMode;

  useEffect(() => {
    saveConfig(config);
  }, [config]);

  useEffect(() => {
    SFX.setMusicMode(screen === 'game' ? 'match' : 'menu');
  }, [screen]);

  useEffect(() => {
    const unlockOnce = () => {
      SFX.unlock();
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
    window.addEventListener('pointerdown', unlockOnce, { passive: true });
    window.addEventListener('keydown', unlockOnce, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlockOnce);
      window.removeEventListener('keydown', unlockOnce);
    };
  }, []);

  const sharedSettingsFromConfig = useCallback((cfg: GameConfig): SharedMatchSettings => {
    return {
      court: cfg.court,
      ball: cfg.ball,
      net: cfg.net,
      speed: cfg.speed,
    };
  }, []);

  const applySharedSettings = useCallback((settings: SharedMatchSettings) => {
    setConfig((prev) => ({
      ...prev,
      court: settings.court,
      ball: settings.ball,
      net: settings.net,
      speed: settings.speed,
    }));
  }, []);

  const getOrCreateEngine = useCallback(() => {
    if (engineRef.current) return engineRef.current;
    const canvas = canvasRef.current;
    if (!canvas) return null;
    const engine = new TallBall2v2Engine(canvas, configRef.current, {
      onHudUpdate: setHud,
      onChargeUpdate: (val) => setChargePct(Math.round(val * 100)),
      onControlHighlight: setActiveCtrl,
    });
    engineRef.current = engine;
    return engine;
  }, []);

  const launchMatch = useCallback(
    (activeRoster: RosterSlot[], activeMode: GameMode, activeSlot: number, activeCfg: GameConfig) => {
      setScreen('game');
      setChargePct(0);
      setActiveCtrl(EMPTY_INPUT);
      setSwapSlot(null);
      requestAnimationFrame(() => {
        const engine = getOrCreateEngine();
        if (!engine) return;
        engine.start({
          config: activeCfg,
          mode: activeMode,
          mySlot: activeSlot,
          roster: activeRoster,
          cameraMode: cameraModeRef.current,
          peerManager: peerRef.current,
        });
      });
    },
    [getOrCreateEngine]
  );

  const checkAllHumansReady = useCallback(
    (slots: RosterSlot[]) => {
      if (modeRef.current !== 'host') return;
      const humans = slots.filter((s) => s.isHuman);
      const readyHumans = humans.filter((s) => s.ready && s.cards.length === SPINS_PER_PLAYER);
      const readyCount = readyHumans.length;
      const totalHumans = humans.length;

      setWheelStatus(
        readyCount < totalHumans
          ? `جاهز: ${readyCount} / ${totalHumans} لاعبين... بانتظار البقية`
          : 'الجميع جاهز! تنطلق المباراة الآن...'
      );
      peerRef.current?.broadcastReliable({
        type: 'wheelProgress',
        readyCount,
        totalHumans,
      });

      if (readyCount === totalHumans) {
        const finalized = slots.map((s) =>
          s.isHuman ? { ...s, cards: [...s.cards] } : { ...s, ready: true, cards: shuffleCardIds(SPINS_PER_PLAYER) }
        );
        rosterRef.current = finalized;
        setRoster(finalized);
        const settings = sharedSettingsFromConfig(configRef.current);
        peerRef.current?.broadcastReliable({
          type: 'beginMatch',
          slots: finalized,
          settings,
        });
        window.setTimeout(() => {
          if (screenRef.current === 'wheel' && modeRef.current === 'host') {
            launchMatch(finalized, 'host', mySlotRef.current, configRef.current);
          }
        }, 550);
      }
    },
    [launchMatch, sharedSettingsFromConfig]
  );

  const openWheelScreen = useCallback(
    (initialRoster: RosterSlot[], statusText: string) => {
      engineRef.current?.stop();
      setRoster(initialRoster);
      rosterRef.current = initialRoster;
      setSwapSlot(null);
      setWheelStatus(statusText);
      setWheelSessionKey((k) => k + 1);
      setScreen('wheel');
    },
    []
  );

  const handleHostIncomingMessage = useCallback(
    (peerId: string, msg: NetMessage) => {
      const slots = cloneRoster(rosterRef.current);

      if (msg.type === 'hello') {
        let existingIdx = slots.findIndex((s) => s.peerId === peerId);
        if (existingIdx === -1) {
          existingIdx = slots.findIndex((s) => !s.isHuman);
        }
        if (existingIdx === -1) {
          peerRef.current?.sendReliableToPeer(peerId, { type: 'roomFull' });
          peerRef.current?.kickPeer(peerId, 260);
          return;
        }
        const safeName = (msg.name || 'لاعب').trim().slice(0, 14) || 'لاعب';
        const safeBoot =
          typeof msg.boot === 'number' && msg.boot >= 0 && msg.boot < BOOT_STYLES.length ? msg.boot : 0;
        slots[existingIdx] = {
          ...slots[existingIdx],
          isHuman: true,
          peerId,
          name: safeName,
          boot: safeBoot,
          ready: false,
          cards: [],
        };
        rosterRef.current = slots;
        setRoster(slots);

        const settings = sharedSettingsFromConfig(configRef.current);
        peerRef.current?.broadcastReliable({ type: 'roster', slots, settings });
        peerRef.current?.sendReliableToPeer(peerId, {
          type: 'roster',
          slots,
          settings,
          assignedSlot: existingIdx,
        });
        const humanCount = slots.filter((s) => s.isHuman).length;
        setNetStatus({
          text: `متصل الآن: ${humanCount}/4 لاعبين — يمكنك التبديل أو بدء المباراة!`,
          state: 'paired',
        });
        SFX.play('point');
        return;
      }

      if (msg.type === 'requestMove' && screenRef.current === 'lobby') {
        const fromIdx = slots.findIndex((s) => s.peerId === peerId);
        const toIdx = msg.targetSlot;
        if (
          fromIdx !== -1 &&
          toIdx >= 0 &&
          toIdx < 4 &&
          fromIdx !== toIdx &&
          !slots[toIdx].isHuman
        ) {
          const from = slots[fromIdx];
          const to = slots[toIdx];
          slots[toIdx] = { ...from, slot: toIdx, team: to.team };
          slots[fromIdx] = {
            ...to,
            slot: fromIdx,
            team: from.team,
            isHuman: false,
            peerId: null,
            name: getDefaultBotName(fromIdx),
            ready: true,
            cards: [],
          };
          rosterRef.current = slots;
          setRoster(slots);
          const settings = sharedSettingsFromConfig(configRef.current);
          peerRef.current?.broadcastReliable({ type: 'roster', slots, settings });
          peerRef.current?.sendReliableToPeer(peerId, {
            type: 'roster',
            slots,
            settings,
            assignedSlot: toIdx,
          });
          SFX.play('click');
        }
        return;
      }

      if (msg.type === 'cards') {
        const idx = slots.findIndex((s) => s.peerId === peerId);
        if (idx !== -1 && Array.isArray(msg.cards)) {
          slots[idx] = {
            ...slots[idx],
            cards: msg.cards.slice(0, SPINS_PER_PLAYER),
            ready: true,
          };
          rosterRef.current = slots;
          setRoster(slots);
          checkAllHumansReady(slots);
        }
        return;
      }

      if (msg.type === 'input') {
        const idx = slots.findIndex((s) => s.peerId === peerId);
        if (idx !== -1) {
          engineRef.current?.setRemoteInput(idx, msg.input);
        }
        return;
      }

      if (msg.type === 'useCard') {
        const idx = slots.findIndex((s) => s.peerId === peerId);
        if (idx !== -1) {
          engineRef.current?.applyRemoteCardUse(idx, msg.slotIdx);
        }
      }
    },
    [checkAllHumansReady, sharedSettingsFromConfig]
  );

  const handleGuestIncomingMessage = useCallback(
    (msg: NetMessage) => {
      if (msg.type === 'roomFull') {
        setNetStatus({ text: 'الغرفة ممتلئة بالفعل (4 لاعبين كحد أقصى).', state: 'error' });
        SFX.play('bounceNet');
        return;
      }

      if (msg.type === 'roster') {
        rosterRef.current = msg.slots;
        setRoster(msg.slots);
        applySharedSettings(msg.settings);
        if (typeof msg.assignedSlot === 'number') {
          mySlotRef.current = msg.assignedSlot;
          setMySlot(msg.assignedSlot);
        } else {
          const myPid = peerRef.current?.getMyPeerId();
          if (myPid) {
            const idx = msg.slots.findIndex((s) => s.peerId === myPid);
            if (idx !== -1) {
              mySlotRef.current = idx;
              setMySlot(idx);
            }
          }
        }
        return;
      }

      if (msg.type === 'startWheel') {
        rosterRef.current = msg.slots;
        applySharedSettings(msg.settings);
        const myPid = peerRef.current?.getMyPeerId();
        const foundIdx = myPid ? msg.slots.findIndex((s) => s.peerId === myPid) : mySlotRef.current;
        if (foundIdx !== -1) {
          mySlotRef.current = foundIdx;
          setMySlot(foundIdx);
        }
        const totalHumans = msg.slots.filter((s) => s.isHuman).length;
        openWheelScreen(msg.slots, `أدر العجلة مرتين لاختيار قوتيك (0 / ${totalHumans})`);
        return;
      }

      if (msg.type === 'wheelProgress') {
        setWheelStatus(
          msg.readyCount < msg.totalHumans
            ? `جاهز: ${msg.readyCount} / ${msg.totalHumans} لاعبين... بانتظار البقية`
            : 'الجميع جاهز! تنطلق المباراة الآن...'
        );
        return;
      }

      if (msg.type === 'beginMatch') {
        const mergedCfg: GameConfig = { ...configRef.current, ...msg.settings };
        configRef.current = mergedCfg;
        setConfig(mergedCfg);
        rosterRef.current = msg.slots;
        setRoster(msg.slots);
        launchMatch(msg.slots, 'guest', mySlotRef.current, mergedCfg);
        return;
      }

      if (msg.type === 'rematch') {
        const totalHumans = msg.slots.filter((s) => s.isHuman).length;
        openWheelScreen(msg.slots, `مباراة جديدة! أدر العجلة مرتين (0 / ${totalHumans})`);
        return;
      }

      if (msg.type === 'state') {
        engineRef.current?.applyWorldSnapshot(msg.state);
        return;
      }

      if (msg.type === 'sfx') {
        SFX.play(msg.sfxName, msg.arg);
      }
    },
    [applySharedSettings, launchMatch, openWheelScreen]
  );

  const ensurePeerManager = useCallback(() => {
    if (peerRef.current) return peerRef.current;
    const pm = new PeerManager2v2({
      onStatus: (text, state) => setNetStatus({ text, state }),
      onGuestConnected: () => {
        modeRef.current = 'guest';
        setMode('guest');
        const cfg = configRef.current;
        pm.sendReliableToHost({
          type: 'hello',
          name: cfg.name.trim() || 'لاعب',
          boot: cfg.boot,
        });
      },
      onPeerMessage: (_peerId, msg) => {
        if (modeRef.current === 'host') {
          handleHostIncomingMessage(_peerId, msg);
        } else {
          handleGuestIncomingMessage(msg);
        }
      },
      onPeerDisconnected: (peerId) => {
        if (modeRef.current !== 'host') return;
        const slots = cloneRoster(rosterRef.current);
        const idx = slots.findIndex((s) => s.peerId === peerId);
        if (idx === -1) return;

        const botName = getDefaultBotName(idx);
        slots[idx] = {
          ...slots[idx],
          isHuman: false,
          peerId: null,
          name: botName,
          ready: true,
        };
        rosterRef.current = slots;
        setRoster(slots);

        if (screenRef.current === 'game') {
          engineRef.current?.replacePlayerWithBot(idx, botName);
          setNetStatus({ text: `انقطع لاعب — تم تعويضه بـ (${botName}) آلياً.`, state: 'waiting' });
        } else if (screenRef.current === 'wheel') {
          checkAllHumansReady(slots);
        } else {
          const settings = sharedSettingsFromConfig(configRef.current);
          peerRef.current?.broadcastReliable({ type: 'roster', slots, settings });
          const humanCount = slots.filter((s) => s.isHuman).length;
          setNetStatus({
            text: `غادر لاعب وتم استبداله بكمبيوتر (${humanCount}/4 متصل).`,
            state: humanCount > 1 ? 'paired' : 'waiting',
          });
        }
      },
      onHostDisconnected: () => {
        if (screenRef.current === 'game' || screenRef.current === 'wheel' || screenRef.current === 'lobby') {
          engineRef.current?.stop();
          setNetStatus({ text: 'انقطع الاتصال بالمضيف.', state: 'error' });
          setScreen('lobby');
          setMode('host');
          modeRef.current = 'host';
          setMySlot(0);
          mySlotRef.current = 0;
          const fresh = createDefaultRoster(configRef.current);
          setRoster(fresh);
          rosterRef.current = fresh;
          const newCode = pm.startHost();
          setRoomCode(newCode);
        }
      },
      onPingUpdate: (ms) => setRttMs(ms),
    });
    peerRef.current = pm;
    return pm;
  }, [checkAllHumansReady, handleGuestIncomingMessage, handleHostIncomingMessage, sharedSettingsFromConfig]);

  const destroyPeer = useCallback(() => {
    if (peerRef.current) {
      peerRef.current.destroy();
      peerRef.current = null;
    }
    setRttMs(null);
  }, []);

  const goToMenu = useCallback(() => {
    engineRef.current?.stop();
    destroyPeer();
    setSwapSlot(null);
    setScreen('menu');
  }, [destroyPeer]);

  const startSinglePlayer = () => {
    SFX.unlock();
    SFX.play('click');
    destroyPeer();
    const cfg = configRef.current;
    const base = createDefaultRoster(cfg);
    setMode('single');
    modeRef.current = 'single';
    setMySlot(0);
    mySlotRef.current = 0;
    setRoster(base);
    rosterRef.current = base;
    setSwapSlot(null);
    setScreen('lobby');
  };

  const startOnlineHost = () => {
    SFX.unlock();
    SFX.play('click');
    const cfg = configRef.current;
    const base = createDefaultRoster(cfg);
    setMode('host');
    modeRef.current = 'host';
    setMySlot(0);
    mySlotRef.current = 0;
    setRoster(base);
    rosterRef.current = base;
    setSwapSlot(null);
    setScreen('lobby');
    const pm = ensurePeerManager();
    const code = pm.startHost();
    setRoomCode(code);
  };

  const handleJoinRoom = () => {
    SFX.unlock();
    SFX.play('click');
    const raw = joinInput.trim();
    if (!raw) {
      setNetStatus({ text: 'يرجى إدخال كود الغرفة أولاً.', state: 'error' });
      return;
    }
    setMode('guest');
    modeRef.current = 'guest';
    setSwapSlot(null);
    const pm = ensurePeerManager();
    pm.joinRoom(raw);
  };

  const handleCopyCode = async () => {
    SFX.unlock();
    SFX.play('click');
    const ok = await copyTextFallback(roomCode);
    setCopyLabel(ok ? '✓ تم النسخ' : 'حدد الكود');
    window.setTimeout(() => setCopyLabel('📋 نسخ'), 1400);
  };

  const handleSlotAction = (slotIdx: number) => {
    SFX.unlock();
    SFX.play('click');
    const slots = cloneRoster(rosterRef.current);

    if (modeRef.current === 'guest') {
      if (!slots[slotIdx].isHuman) {
        peerRef.current?.sendReliableToHost({ type: 'requestMove', targetSlot: slotIdx });
      }
      return;
    }

    if (swapSlot === null) {
      setSwapSlot(slotIdx);
      return;
    }
    if (swapSlot === slotIdx) {
      setSwapSlot(null);
      return;
    }

    const a = slots[swapSlot];
    const b = slots[slotIdx];
    slots[swapSlot] = { ...b, slot: swapSlot, team: a.team };
    slots[slotIdx] = { ...a, slot: slotIdx, team: b.team };
    setSwapSlot(null);

    const newMyIdx = slots.findIndex((s) => s.peerId === 'HOST');
    if (newMyIdx !== -1) {
      setMySlot(newMyIdx);
      mySlotRef.current = newMyIdx;
    }

    rosterRef.current = slots;
    setRoster(slots);

    if (modeRef.current === 'host') {
      const settings = sharedSettingsFromConfig(configRef.current);
      peerRef.current?.broadcastReliable({ type: 'roster', slots, settings });
    }
  };

  const handleCycleBotBoot = (slotIdx: number) => {
    SFX.unlock();
    SFX.play('click');
    if (modeRef.current === 'guest') return;
    const slots = cloneRoster(rosterRef.current);
    if (slots[slotIdx].isHuman) return;
    slots[slotIdx] = {
      ...slots[slotIdx],
      boot: (slots[slotIdx].boot + 1) % BOOT_STYLES.length,
    };
    rosterRef.current = slots;
    setRoster(slots);
    if (modeRef.current === 'host') {
      peerRef.current?.broadcastReliable({
        type: 'roster',
        slots,
        settings: sharedSettingsFromConfig(configRef.current),
      });
    }
  };

  const handleStartFromLobby = () => {
    SFX.unlock();
    SFX.play('click');
    const slots = cloneRoster(rosterRef.current).map((s) => ({
      ...s,
      ready: !s.isHuman,
      cards: [],
    }));
    if (modeRef.current === 'single') {
      openWheelScreen(slots, 'أدر العجلة مرتين لاختيار قوتيك قبل الانطلاق');
      return;
    }
    if (modeRef.current === 'host') {
      const totalHumans = slots.filter((s) => s.isHuman).length;
      const settings = sharedSettingsFromConfig(configRef.current);
      peerRef.current?.resetSequenceGuards();
      peerRef.current?.broadcastReliable({ type: 'startWheel', slots, settings });
      openWheelScreen(slots, `بانتظار الجميع: 0 / ${totalHumans} لاعبين...`);
    }
  };

  const handleCardsComplete = useCallback(
    (cards: PowerCardId[]) => {
      const currentMode = modeRef.current;
      if (currentMode === 'single') {
        const finalized = cloneRoster(rosterRef.current).map((s, idx) =>
          idx === mySlotRef.current
            ? { ...s, ready: true, cards: cards.slice(0, SPINS_PER_PLAYER) }
            : { ...s, ready: true, cards: shuffleCardIds(SPINS_PER_PLAYER) }
        );
        rosterRef.current = finalized;
        setRoster(finalized);
        setWheelStatus('رائع! تنطلق المباراة الآن...');
        window.setTimeout(() => {
          if (screenRef.current === 'wheel' && modeRef.current === 'single') {
            launchMatch(finalized, 'single', mySlotRef.current, configRef.current);
          }
        }, 550);
        return;
      }

      if (currentMode === 'host') {
        const slots = cloneRoster(rosterRef.current);
        const idx = mySlotRef.current;
        if (slots[idx]) {
          slots[idx] = { ...slots[idx], ready: true, cards: cards.slice(0, SPINS_PER_PLAYER) };
        }
        rosterRef.current = slots;
        setRoster(slots);
        checkAllHumansReady(slots);
        return;
      }

      setWheelStatus('تم إرسال قوتيك! بانتظار بقية اللاعبين...');
      peerRef.current?.sendReliableToHost({
        type: 'cards',
        cards: cards.slice(0, SPINS_PER_PLAYER),
      });
    },
    [checkAllHumansReady, launchMatch]
  );

  const handlePlayAgain = () => {
    SFX.unlock();
    SFX.play('click');
    const slots = cloneRoster(rosterRef.current).map((s) => ({
      ...s,
      ready: !s.isHuman,
      cards: [],
    }));
    if (modeRef.current === 'host') {
      peerRef.current?.resetSequenceGuards();
      peerRef.current?.broadcastReliable({ type: 'rematch', slots });
      const totalHumans = slots.filter((s) => s.isHuman).length;
      openWheelScreen(slots, `مباراة جديدة! جاهز: 0 / ${totalHumans}`);
    } else if (modeRef.current === 'single') {
      openWheelScreen(slots, 'مباراة جديدة! أدر العجلة مرتين لاختيار قوتيك');
    }
  };

  const toggleCameraMode = () => {
    SFX.unlock();
    SFX.play('click');
    setCameraMode((prev) => {
      const next: CameraMode = prev === 'smart' ? 'full' : 'smart';
      cameraModeRef.current = next;
      engineRef.current?.setCameraMode(next);
      return next;
    });
  };

  const toggleMute = () => {
    SFX.unlock();
    const isNowMuted = SFX.toggleMute();
    setMuted(isNowMuted);
    if (!isNowMuted) SFX.play('click');
  };

  const toggleMusic = () => {
    SFX.unlock();
    const isMusicMuted = SFX.toggleMusic();
    setMusicEnabled(!isMusicMuted);
    SFX.play('click');
  };

  useEffect(() => {
    const onResize = () => engineRef.current?.handleResize();
    const onVisibility = () => {
      SFX.setPageHidden(document.hidden);
      engineRef.current?.handleVisibilityChange();
    };
    const onBlur = () => engineRef.current?.clearAllInputs();
    const onKeyDown = (e: KeyboardEvent) => engineRef.current?.handleKeyDown(e);
    const onKeyUp = (e: KeyboardEvent) => engineRef.current?.handleKeyUp(e);

    window.addEventListener('resize', onResize);
    window.visualViewport?.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('resize', onResize);
      window.visualViewport?.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      engineRef.current?.stop();
      destroyPeer();
    };
  }, [destroyPeer]);

  const syncTouchFromMap = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    const next: InputState = { left: false, right: false, jump: false, shootHold: false };
    activeTouchesRef.current.forEach((act) => {
      next[act] = true;
    });
    engine.touchInput = next;
    engine.syncCombinedInput();
  }, []);

  const resolveControlActionAt = (clientX: number, clientY: number): keyof InputState | null => {
    const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
    const btn = el?.closest('[data-ctrl]') as HTMLElement | null;
    if (!btn) return null;
    const act = btn.dataset.ctrl as keyof InputState | undefined;
    return act || null;
  };

  useEffect(() => {
    const area = controlsRef.current;
    if (!area) return;

    const handleTouchStart = (e: TouchEvent) => {
      if (screenRef.current !== 'game') return;
      SFX.unlock();
      let handled = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        const act = resolveControlActionAt(t.clientX, t.clientY);
        if (act) {
          handled = true;
          activeTouchesRef.current.set(t.identifier, act);
        }
      }
      if (handled) {
        e.preventDefault();
        syncTouchFromMap();
      }
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (screenRef.current !== 'game') return;
      if (!activeTouchesRef.current.size) return;
      let changed = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (!activeTouchesRef.current.has(t.identifier)) continue;
        const act = resolveControlActionAt(t.clientX, t.clientY);
        if (act) {
          if (activeTouchesRef.current.get(t.identifier) !== act) {
            activeTouchesRef.current.set(t.identifier, act);
            changed = true;
          }
        } else {
          activeTouchesRef.current.delete(t.identifier);
          changed = true;
        }
      }
      e.preventDefault();
      if (changed) syncTouchFromMap();
    };

    const handleTouchEnd = (e: TouchEvent) => {
      let changed = false;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const id = e.changedTouches[i].identifier;
        if (activeTouchesRef.current.has(id)) {
          activeTouchesRef.current.delete(id);
          changed = true;
        }
      }
      if (changed) syncTouchFromMap();
    };

    area.addEventListener('touchstart', handleTouchStart, { passive: false });
    area.addEventListener('touchmove', handleTouchMove, { passive: false });
    area.addEventListener('touchend', handleTouchEnd, { passive: false });
    area.addEventListener('touchcancel', handleTouchEnd, { passive: false });
    return () => {
      area.removeEventListener('touchstart', handleTouchStart);
      area.removeEventListener('touchmove', handleTouchMove);
      area.removeEventListener('touchend', handleTouchEnd);
      area.removeEventListener('touchcancel', handleTouchEnd);
    };
  }, [screen, syncTouchFromMap]);

  useEffect(() => {
    const clearMouse = () => {
      if (mouseDownRef.current && engineRef.current) {
        engineRef.current.mouseInput[mouseDownRef.current] = false;
        mouseDownRef.current = null;
        engineRef.current.syncCombinedInput();
      }
    };
    window.addEventListener('mouseup', clearMouse);
    return () => window.removeEventListener('mouseup', clearMouse);
  }, []);

  const handleMouseControlDown = (act: keyof InputState) => {
    const engine = engineRef.current;
    if (!engine) return;
    SFX.unlock();
    mouseDownRef.current = act;
    engine.mouseInput[act] = true;
    engine.syncCombinedInput();
  };

  const humanCount = roster.filter((s) => s.isHuman).length;
  const botCount = 4 - humanCount;
  const isOvertime = hud.targetScore > 8;

  const renderSlotCard = (slot: RosterSlot) => {
    const isMe =
      mode === 'single'
        ? slot.slot === mySlot
        : mode === 'host'
          ? slot.peerId === 'HOST'
          : slot.slot === mySlot;
    const isSwapSelected = swapSlot === slot.slot;
    const bootStyle = BOOT_STYLES[slot.boot] || BOOT_STYLES[0];
    const teamRing = slot.team === 0 ? 'border-cyan-400/35' : 'border-amber-400/35';

    return (
      <div
        key={slot.slot}
        className={`flex flex-col gap-2 rounded-2xl border p-3 transition ${
          isSwapSelected
            ? 'border-amber-400 bg-amber-400/15 shadow-lg shadow-amber-500/15'
            : isMe
              ? 'border-emerald-400/65 bg-emerald-500/12'
              : `${teamRing} bg-black/35`
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span
              className="h-5 w-5 shrink-0 rounded-full border border-white/50 shadow"
              style={{ background: bootStyle.swatch }}
            />
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold text-white">
                {slot.name} {isMe ? <span className="text-emerald-300">(أنت)</span> : null}
              </div>
              <div className="text-[11px] font-bold text-slate-400">
                {SLOT_ROLES[slot.slot]} • {slot.isHuman ? '👤 لاعب' : '🤖 كمبيوتر'}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {mode !== 'guest' && !slot.isHuman && (
              <button
                type="button"
                onClick={() => handleCycleBotBoot(slot.slot)}
                title="تغيير حذاء الكمبيوتر"
                className="rounded-xl border border-white/15 bg-white/10 px-2 py-1 text-xs font-bold text-white transition hover:bg-white/20 cursor-pointer"
              >
                👟
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSlotAction(slot.slot)}
              disabled={mode === 'guest' && slot.isHuman}
              className={`rounded-xl border px-2.5 py-1 text-[11px] font-extrabold transition cursor-pointer disabled:cursor-default disabled:opacity-40 ${
                isSwapSelected
                  ? 'border-amber-300 bg-amber-400 text-slate-950'
                  : mode === 'guest' && !slot.isHuman
                    ? 'border-cyan-400/45 bg-cyan-400/15 text-cyan-200 hover:bg-cyan-400/25'
                    : 'border-white/15 bg-white/10 text-slate-100 hover:bg-white/20'
              }`}
            >
              {mode === 'guest'
                ? slot.isHuman
                  ? 'محجوز'
                  : 'انضم هنا'
                : isSwapSelected
                  ? 'إلغاء'
                  : swapSlot !== null
                    ? 'بدّل هنا'
                    : 'تبديل'}
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div dir="rtl" className="relative h-full w-full overflow-hidden bg-[#050a18] text-slate-50">
      {/* Live autonomous 2v2 silhouette stadium behind Menu / Lobby / Wheel */}
      {screen !== 'game' && (
        <SilhouetteBackground courtIdx={config.court} ballIdx={config.ball} dimmed={screen !== 'menu'} />
      )}

      {/* Top utility bar (non-game screens) — zero download buttons */}
      {screen !== 'game' && (
        <header className="fixed top-2.5 right-3 left-3 z-30 flex items-center justify-between gap-2 pointer-events-none">
          <div className="flex items-center gap-2 pointer-events-auto">
            {screen !== 'menu' && (
              <button
                type="button"
                onClick={() => {
                  SFX.unlock();
                  SFX.play('click');
                  goToMenu();
                }}
                className="rounded-xl border border-white/15 bg-[#090f22]/85 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-white/15 cursor-pointer"
              >
                🏠 القائمة
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                SFX.unlock();
                SFX.play('click');
                setShowInstructions(true);
              }}
              className="rounded-xl border border-white/15 bg-[#090f22]/85 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-white/15 cursor-pointer"
            >
              📖 التعليمات
            </button>
          </div>

          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              type="button"
              onClick={toggleMusic}
              className={`rounded-xl border px-3 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                musicEnabled
                  ? 'border-cyan-400/45 bg-cyan-500/18 text-cyan-200 hover:bg-cyan-500/28'
                  : 'border-white/15 bg-[#090f22]/85 text-slate-300 hover:bg-white/15'
              }`}
            >
              {musicEnabled ? '🎵 موسيقى' : '🎵 صامت'}
            </button>
            <button
              type="button"
              onClick={toggleMute}
              className="rounded-xl border border-white/15 bg-[#090f22]/85 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-white/15 cursor-pointer"
            >
              {muted ? '🔇 مكتوم' : '🔊 الصوت'}
            </button>
          </div>
        </header>
      )}

      {/* MENU SCREEN */}
      {screen === 'menu' && (
        <main className="fixed inset-0 z-10 flex items-center justify-center px-3 py-14 scroll-y-touch">
          <div className="menu-glass w-full max-w-[780px] rounded-3xl p-5 sm:p-6">
            <div className="mb-4 flex flex-col items-center gap-2.5 text-center sm:flex-row sm:justify-between sm:text-right">
              <div className="flex items-center gap-3.5">
                <img
                  src="/icon-2v2-192.png"
                  alt="TALL BALL 2 VS 2"
                  className="h-16 w-16 rounded-2xl border-2 border-amber-400/75 shadow-lg shadow-cyan-500/25 object-cover"
                />
                <div>
                  <div className="flex items-center justify-center gap-2 sm:justify-start">
                    <h1
                      className="font-display m-0 text-4xl font-black tracking-wide leading-none sm:text-5xl"
                      style={{
                        background: 'linear-gradient(90deg, #00e5ff, #ffffff 48%, #ffc400)',
                        WebkitBackgroundClip: 'text',
                        WebkitTextFillColor: 'transparent',
                      }}
                    >
                      TALL BALL
                    </h1>
                    <span className="rounded-lg bg-gradient-to-l from-amber-400 to-orange-500 px-2.5 py-0.5 text-xs font-black text-slate-950 shadow">
                      2 VS 2
                    </span>
                  </div>
                  <p className="m-0 mt-1 text-xs font-bold text-slate-300">
                    بطولة الثنائيات — ملعب مضاعف، 6 أحذية، كروت خارقة وموسيقى متفاعلة
                  </p>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="playerName" className="text-xs font-extrabold text-cyan-300">
                  اسم اللاعب
                </label>
                <input
                  id="playerName"
                  type="text"
                  maxLength={14}
                  value={config.name}
                  onChange={(e) => setConfig((prev) => ({ ...prev, name: e.target.value }))}
                  placeholder="البطل"
                  className="rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-sm font-bold text-white outline-none transition focus:border-cyan-400"
                />
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-extrabold text-cyan-300">سرعة اللعب</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {SPEED_OPTIONS.map((sp) => (
                    <button
                      key={sp.id}
                      type="button"
                      onClick={() => {
                        SFX.unlock();
                        SFX.play('click');
                        setConfig((prev) => ({ ...prev, speed: sp.id }));
                      }}
                      className={`rounded-xl border py-2.5 text-xs font-extrabold transition cursor-pointer ${
                        config.speed === sp.id
                          ? 'border-cyan-400 bg-cyan-400/20 text-white shadow-sm shadow-cyan-400/30'
                          : 'border-white/12 bg-black/30 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      {sp.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="text-xs font-extrabold text-cyan-300">تصميم الحذاء (6 أشكال مختلفة)</span>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 md:grid-cols-6">
                  {BOOT_STYLES.map((b, i) => (
                    <button
                      key={b.name}
                      type="button"
                      onClick={() => {
                        SFX.unlock();
                        SFX.play('click');
                        setConfig((prev) => ({ ...prev, boot: i }));
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-2 py-2 text-[11px] font-extrabold transition cursor-pointer ${
                        config.boot === i
                          ? 'border-cyan-400 bg-cyan-400/20 text-white'
                          : 'border-white/12 bg-black/30 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/50"
                        style={{ background: b.swatch }}
                      />
                      <span className="truncate">{b.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-extrabold text-cyan-300">الأرضية</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {COURT_STYLES.map((c, i) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => {
                        SFX.unlock();
                        SFX.play('click');
                        setConfig((prev) => ({ ...prev, court: i }));
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2 text-[11px] font-extrabold transition cursor-pointer ${
                        config.court === i
                          ? 'border-cyan-400 bg-cyan-400/20 text-white'
                          : 'border-white/12 bg-black/30 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-white/40"
                        style={{ background: c.swatch }}
                      />
                      <span className="truncate">{c.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <span className="text-xs font-extrabold text-cyan-300">نوع الكرة</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {BALL_STYLES.map((b, i) => (
                    <button
                      key={b.name}
                      type="button"
                      onClick={() => {
                        SFX.unlock();
                        SFX.play('click');
                        setConfig((prev) => ({ ...prev, ball: i }));
                      }}
                      className={`flex items-center justify-center gap-1.5 rounded-xl border px-1.5 py-2 text-[11px] font-extrabold transition cursor-pointer ${
                        config.ball === i
                          ? 'border-cyan-400 bg-cyan-400/20 text-white'
                          : 'border-white/12 bg-black/30 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-white/40"
                        style={{ background: b.swatch }}
                      />
                      <span className="truncate">{b.name}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-col gap-1.5 sm:col-span-2">
                <span className="text-xs font-extrabold text-cyan-300">الشبكة</span>
                <div className="grid grid-cols-3 gap-1.5">
                  {NET_STYLES.map((n, i) => (
                    <button
                      key={n.name}
                      type="button"
                      onClick={() => {
                        SFX.unlock();
                        SFX.play('click');
                        setConfig((prev) => ({ ...prev, net: i }));
                      }}
                      className={`flex items-center justify-center gap-2 rounded-xl border px-2 py-2 text-xs font-extrabold transition cursor-pointer ${
                        config.net === i
                          ? 'border-cyan-400 bg-cyan-400/20 text-white'
                          : 'border-white/12 bg-black/30 text-slate-300 hover:bg-white/10'
                      }`}
                    >
                      <span
                        className="h-3.5 w-3.5 shrink-0 rounded-full border border-white/40"
                        style={{ background: n.swatch }}
                      />
                      <span>{n.name}</span>
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="mt-5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={startSinglePlayer}
                className="rounded-2xl bg-gradient-to-l from-cyan-400 to-sky-500 px-5 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-cyan-500/25 transition active:scale-[0.98] cursor-pointer"
              >
                🤖 فردي (مع رفيق ضد 2 كمبيوتر)
              </button>
              <button
                type="button"
                onClick={startOnlineHost}
                className="rounded-2xl bg-gradient-to-l from-amber-400 to-orange-500 px-5 py-3.5 text-sm font-black text-slate-950 shadow-lg shadow-amber-500/25 transition active:scale-[0.98] cursor-pointer"
              >
                🌐 أونلاين PeerJS (2 إلى 4 لاعبين)
              </button>
            </div>
          </div>
        </main>
      )}

      {/* LOBBY SCREEN (4-slot teams + PeerJS multi-peer star room) */}
      {screen === 'lobby' && (
        <main className="fixed inset-0 z-10 flex items-center justify-center px-3 py-14 scroll-y-touch">
          <div className="menu-glass w-full max-w-[820px] rounded-3xl p-5 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="m-0 text-xl font-black text-amber-400">
                  {mode === 'single' ? '🤖 تشكيل الثنائيات (لعب فردي)' : '🌐 غرفة 2 ضد 2 (PeerJS)'}
                </h2>
                <p className="m-0 mt-0.5 text-xs font-bold text-slate-300">
                  لاعبون حقيقيون: <span className="text-cyan-300">{humanCount}</span> • كمبيوتر:{' '}
                  <span className="text-amber-300">{botCount}</span>
                  {rttMs !== null && mode !== 'single' ? (
                    <span className="mr-2 text-emerald-300">• ({rttMs}ms)</span>
                  ) : null}
                </p>
              </div>
              <div className="text-[11px] font-bold text-slate-300">
                {mode === 'guest'
                  ? 'اضغط على أي مقعد كمبيوتر للانتقال إليه'
                  : 'اضغط "تبديل" لنقل أي لاعبين بين الفريقين'}
              </div>
            </div>

            {mode !== 'single' && (
              <div className="flex flex-col gap-2.5 rounded-2xl border border-white/12 bg-black/35 p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-extrabold text-slate-300">كود الغرفة:</span>
                    <span className="font-display rounded-xl border border-cyan-400/45 bg-cyan-400/12 px-3 py-1 text-2xl font-black tracking-widest text-cyan-300">
                      {roomCode}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleCopyCode}
                      className="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-white/20 cursor-pointer"
                    >
                      {copyLabel}
                    </button>
                    {mode === 'host' && (
                      <button
                        type="button"
                        onClick={() => {
                          SFX.unlock();
                          SFX.play('click');
                          const pm = ensurePeerManager();
                          const code = pm.startHost();
                          setRoomCode(code);
                        }}
                        className="rounded-xl border border-white/15 bg-white/10 px-3 py-1.5 text-xs font-extrabold text-white transition hover:bg-white/20 cursor-pointer"
                      >
                        🔄 كود جديد
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={joinInput}
                    maxLength={8}
                    onChange={(e) => setJoinInput(e.target.value.toUpperCase())}
                    placeholder="أدخل كود غرفة صديقك (مثال: TB1234)"
                    className="min-w-[200px] flex-1 rounded-xl border border-white/15 bg-black/45 px-3 py-2 text-sm font-bold text-white outline-none focus:border-cyan-400"
                  />
                  <button
                    type="button"
                    onClick={handleJoinRoom}
                    className="rounded-xl bg-gradient-to-l from-cyan-400 to-sky-500 px-4 py-2 text-xs font-black text-slate-950 transition active:scale-95 cursor-pointer"
                  >
                    دخول للغرفة
                  </button>
                </div>

                <div
                  className={`text-xs font-extrabold ${
                    netStatus.state === 'error'
                      ? 'text-rose-400'
                      : netStatus.state === 'paired'
                        ? 'text-emerald-300'
                        : 'text-cyan-200'
                  }`}
                >
                  {netStatus.text}
                </div>
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-2 rounded-2xl border border-cyan-400/30 bg-cyan-500/8 p-3">
                <div className="text-sm font-black text-cyan-300">🔵 الفريق الأزرق (يسار)</div>
                {roster.filter((s) => s.team === 0).map(renderSlotCard)}
              </div>

              <div className="flex flex-col gap-2 rounded-2xl border border-amber-400/30 bg-amber-500/8 p-3">
                <div className="text-sm font-black text-amber-300">🟡 الفريق الذهبي (يمين)</div>
                {roster.filter((s) => s.team === 1).map(renderSlotCard)}
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => {
                  SFX.unlock();
                  SFX.play('click');
                  goToMenu();
                }}
                className="rounded-2xl border border-white/15 bg-white/10 px-5 py-3 text-xs font-extrabold text-white transition hover:bg-white/20 cursor-pointer"
              >
                رجوع للقائمة
              </button>

              {mode !== 'guest' ? (
                <button
                  type="button"
                  onClick={handleStartFromLobby}
                  className="flex-1 rounded-2xl bg-gradient-to-l from-emerald-400 to-cyan-400 px-6 py-3 text-sm font-black text-slate-950 shadow-lg shadow-emerald-500/25 transition active:scale-[0.98] cursor-pointer sm:flex-none sm:min-w-[260px]"
                >
                  🎡 بدء المباراة وعجلة القوى
                </button>
              ) : (
                <div className="rounded-2xl border border-cyan-400/30 bg-cyan-400/10 px-5 py-3 text-xs font-extrabold text-cyan-200">
                  بانتظار المضيف لبدء المباراة...
                </div>
              )}
            </div>
          </div>
        </main>
      )}

      {/* WHEEL SCREEN (2 spins per player => 4 power cards per team) */}
      {screen === 'wheel' && (
        <WheelScreen
          key={wheelSessionKey}
          statusText={wheelStatus}
          spinsPerPlayer={SPINS_PER_PLAYER}
          onCardsComplete={handleCardsComplete}
        />
      )}

      {/* GAME SCREEN */}
      <div className={`fixed inset-0 z-20 ${screen === 'game' ? 'block' : 'hidden'}`}>
        <canvas ref={canvasRef} className="block h-full w-full touch-none-area" />

        {/* Compact top HUD (zero backdrop-filter during gameplay for silky 60fps) */}
        <div className="pointer-events-none fixed top-2 right-2.5 left-2.5 z-30 flex items-start justify-between gap-2">
          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={() => {
                SFX.unlock();
                SFX.play('click');
                goToMenu();
              }}
              className="rounded-xl border border-white/15 bg-[#090f22]/90 px-2.5 py-1.5 text-xs font-extrabold text-white transition hover:bg-white/15 cursor-pointer"
            >
              🏠
            </button>
            <button
              type="button"
              onClick={toggleCameraMode}
              className="rounded-xl border border-cyan-400/40 bg-[#090f22]/90 px-2.5 py-1.5 text-[11px] font-extrabold text-cyan-200 transition hover:bg-cyan-500/20 cursor-pointer"
            >
              {cameraMode === 'smart' ? '🎥 ذكي' : '🎥 كامل'}
            </button>
          </div>

          <div className="flex flex-1 max-w-[780px] items-center justify-center gap-1.5 sm:gap-3">
            {/* Blue team (Team 0) */}
            <div className="hidden min-w-0 flex-1 flex-col items-end sm:flex">
              <div className="truncate text-[11px] font-black text-cyan-300">{hud.t0Names}</div>
              <div className="mt-0.5 flex items-center gap-1">
                {hud.t0Cards.map((c, idx) => {
                  const meta = POWER_CARDS.find((p) => p.id === c.id);
                  return (
                    <span
                      key={idx}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-lg border text-xs ${
                        c.used
                          ? 'border-white/10 bg-black/40 opacity-35'
                          : 'border-cyan-400/50 bg-[#0a142c]/90'
                      }`}
                    >
                      {meta?.icon}
                    </span>
                  );
                })}
              </div>
            </div>

            {/* Scoreboard */}
            <div className="flex items-center gap-2 rounded-2xl border border-white/18 bg-[#070d1e]/92 px-3 py-1 shadow-xl sm:gap-3 sm:px-4">
              <span className="font-display tabular-nums text-2xl font-black text-cyan-300 sm:text-3xl">
                {hud.score0}
              </span>
              <div className="flex flex-col items-center leading-tight">
                <span className={`text-[10px] font-extrabold ${isOvertime ? 'text-rose-400' : 'text-amber-300'}`}>
                  {isOvertime ? `الحسم: ${hud.targetScore} 🔥` : `الفوز: ${hud.targetScore}`}
                </span>
                {rttMs !== null && mode !== 'single' && (
                  <span className="tabular-nums text-[9px] font-bold text-emerald-300">{rttMs}ms</span>
                )}
              </div>
              <span className="font-display tabular-nums text-2xl font-black text-amber-300 sm:text-3xl">
                {hud.score1}
              </span>
            </div>

            {/* Gold team (Team 1) */}
            <div className="hidden min-w-0 flex-1 flex-col items-start sm:flex">
              <div className="truncate text-[11px] font-black text-amber-300">{hud.t1Names}</div>
              <div className="mt-0.5 flex items-center gap-1">
                {hud.t1Cards.map((c, idx) => {
                  const meta = POWER_CARDS.find((p) => p.id === c.id);
                  return (
                    <span
                      key={idx}
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-lg border text-xs ${
                        c.used
                          ? 'border-white/10 bg-black/40 opacity-35'
                          : 'border-amber-400/50 bg-[#0a142c]/90'
                      }`}
                    >
                      {meta?.icon}
                    </span>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 pointer-events-auto">
            <button
              type="button"
              onClick={toggleMusic}
              className={`rounded-xl border px-2.5 py-1.5 text-xs font-extrabold transition cursor-pointer ${
                musicEnabled
                  ? 'border-cyan-400/45 bg-[#090f22]/90 text-cyan-200'
                  : 'border-white/15 bg-[#090f22]/90 text-slate-400'
              }`}
              title="الموسيقى"
            >
              {musicEnabled ? '🎵' : '🎶'}
            </button>
            <button
              type="button"
              onClick={toggleMute}
              className="rounded-xl border border-white/15 bg-[#090f22]/90 px-2.5 py-1.5 text-xs font-extrabold text-white cursor-pointer"
              title="الصوت"
            >
              {muted ? '🔇' : '🔊'}
            </button>
          </div>
        </div>

        {/* Center match banner */}
        {hud.banner && (
          <div className="pointer-events-none fixed top-20 left-1/2 z-30 -translate-x-1/2 rounded-2xl border border-amber-400/55 bg-[#070d1e]/92 px-5 py-2 text-center text-base font-black text-amber-300 shadow-2xl sm:text-xl">
            {hud.banner}
          </div>
        )}

        {/* Match-over modal */}
        {hud.matchOver && (
          <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#040812]/80 p-4">
            <div className="w-full max-w-[420px] rounded-3xl border border-amber-400/50 bg-[#0b132a] p-6 text-center shadow-2xl">
              <div className="text-4xl">🏆</div>
              <h2
                className={`m-0 mt-2 text-2xl font-black ${
                  hud.matchOver.winTeam === 0 ? 'text-cyan-300' : 'text-amber-300'
                }`}
              >
                {hud.matchOver.winnerLabel}
              </h2>
              <p className="m-0 mt-1 text-sm font-bold text-slate-200">{hud.matchOver.winnerNames}</p>
              <div className="font-display tabular-nums my-4 flex items-center justify-center gap-4 text-4xl font-black">
                <span className="text-cyan-300">{hud.matchOver.s0}</span>
                <span className="text-slate-400">-</span>
                <span className="text-amber-300">{hud.matchOver.s1}</span>
              </div>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                {hud.matchOver.canPlayAgain && (
                  <button
                    type="button"
                    onClick={handlePlayAgain}
                    className="flex-1 rounded-2xl bg-gradient-to-l from-amber-400 to-orange-500 px-4 py-3 text-sm font-black text-slate-950 transition active:scale-95 cursor-pointer"
                  >
                    🔄 مباراة جديدة
                  </button>
                )}
                <button
                  type="button"
                  onClick={goToMenu}
                  className="flex-1 rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-sm font-extrabold text-white transition hover:bg-white/20 cursor-pointer"
                >
                  🏠 القائمة
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Bottom local power cards (keys 1 & 2) */}
        <div className="tb-bottom-powers pointer-events-none fixed bottom-3 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2">
          {hud.myCards.map((c, idx) => {
            const meta = POWER_CARDS.find((p) => p.id === c.id);
            if (!meta) return null;
            return (
              <button
                key={idx}
                type="button"
                disabled={c.used}
                onClick={() => {
                  SFX.unlock();
                  engineRef.current?.triggerCardFromUI(idx);
                }}
                className={`tb-bottom-card pointer-events-auto flex items-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-black transition cursor-pointer disabled:opacity-35 disabled:cursor-default ${
                  c.active
                    ? 'border-amber-300 bg-amber-400/25 text-white shadow-lg shadow-amber-500/30'
                    : 'border-white/20 bg-[#090f22]/92 text-white hover:border-cyan-400'
                }`}
              >
                <span className="text-base">{meta.icon}</span>
                <span className="hidden sm:inline">{meta.name}</span>
                <span className="rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-cyan-200">
                  {idx + 1}
                </span>
              </button>
            );
          })}
        </div>

        {/* Multi-touch controls */}
        <div
          ref={controlsRef}
          className="pointer-events-none fixed right-3 bottom-3 left-3 z-30 flex items-end justify-between"
          dir="ltr"
        >
          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              type="button"
              data-ctrl="left"
              onMouseDown={() => handleMouseControlDown('left')}
              className={`ctrl-btn-game tb-ctrl-btn flex h-14 w-16 flex-col items-center justify-center rounded-2xl border border-white/20 bg-[#090f22]/85 text-xl font-black text-white touch-none-area ${
                activeCtrl.left ? 'pressed' : ''
              }`}
            >
              <span>◀</span>
              <span className="tb-ctrl-lbl text-[9px] font-bold text-slate-300">يسار</span>
            </button>
            <button
              type="button"
              data-ctrl="right"
              onMouseDown={() => handleMouseControlDown('right')}
              className={`ctrl-btn-game tb-ctrl-btn flex h-14 w-16 flex-col items-center justify-center rounded-2xl border border-white/20 bg-[#090f22]/85 text-xl font-black text-white touch-none-area ${
                activeCtrl.right ? 'pressed' : ''
              }`}
            >
              <span>▶</span>
              <span className="tb-ctrl-lbl text-[9px] font-bold text-slate-300">يمين</span>
            </button>
          </div>

          <div className="flex items-center gap-2 pointer-events-auto">
            <button
              type="button"
              data-ctrl="jump"
              onMouseDown={() => handleMouseControlDown('jump')}
              className={`ctrl-btn-game jump-btn tb-ctrl-btn flex h-14 w-16 flex-col items-center justify-center rounded-2xl border border-emerald-400/35 bg-[#090f22]/85 text-xl font-black text-emerald-300 touch-none-area ${
                activeCtrl.jump ? 'pressed' : ''
              }`}
            >
              <span>▲</span>
              <span className="tb-ctrl-lbl text-[9px] font-bold text-emerald-200">قفز</span>
            </button>
            <button
              type="button"
              data-ctrl="shootHold"
              onMouseDown={() => handleMouseControlDown('shootHold')}
              className={`ctrl-btn-game shoot-btn tb-ctrl-btn tb-shoot-btn relative flex h-14 w-20 flex-col items-center justify-center overflow-hidden rounded-2xl border border-amber-400/45 bg-[#090f22]/85 text-xl font-black text-amber-300 touch-none-area ${
                activeCtrl.shootHold ? 'pressed' : ''
              }`}
            >
              <span
                className="pointer-events-none absolute right-0 bottom-0 left-0 bg-amber-400/35 transition-none"
                style={{ height: `${chargePct}%` }}
              />
              <span className="relative z-10">⚽</span>
              <span className="tb-ctrl-lbl relative z-10 text-[9px] font-bold text-amber-200">شووت</span>
            </button>
          </div>
        </div>
      </div>

      <InstructionsModal open={showInstructions} onClose={() => setShowInstructions(false)} />
    </div>
  );
}
