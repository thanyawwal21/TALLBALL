import Peer, { DataConnection } from 'peerjs';
import type { InputState, PowerCardId, SpeedLevel } from './constants';
import type { SfxName } from './audio';

export interface PlayerSnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  kt: number;
  kg: number;
  kb: boolean;
  st: number;
  ss: boolean;
  sj: boolean;
  u: boolean[];
}

export interface BallSnapshot {
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  bL: number;
  bR: number;
  tL: number;
  tR: number;
  ls: number;
  cl: boolean;
  pg: number;
}

export interface WorldSnapshot {
  seq: number;
  tNow: number;
  p: PlayerSnapshot[];
  b: BallSnapshot[];
  s: [number, number];
  t: number;
  nr: [number, number];
  sb: [number, number];
  hd: [number, number];
  inv: number;
  invO: number;
  sp: number;
  mo: boolean;
  pr: number;
}

export type ReliableNetPayload =
  | {
      type: 'hello';
      name: string;
      boot: number;
      court: number;
      ball: number;
      net: number;
      speed: SpeedLevel;
    }
  | { type: 'cards'; cards: PowerCardId[] }
  | { type: 'useCard'; slotIdx: number }
  | { type: 'rematch' };

export type NetMessage =
  | (Extract<ReliableNetPayload, { type: 'hello' }> & { mid?: number })
  | (Extract<ReliableNetPayload, { type: 'cards' }> & { mid?: number })
  | (Extract<ReliableNetPayload, { type: 'useCard' }> & { mid: number })
  | (Extract<ReliableNetPayload, { type: 'rematch' }> & { mid: number })
  | { type: 'input'; seq: number; input: InputState }
  | { type: 'state'; state: WorldSnapshot }
  | { type: 'sfx'; sfxName: SfxName; arg?: number }
  | { type: 'ack'; mid: number }
  | { type: 'ping'; ts: number }
  | { type: 'pong'; ts: number };

export interface PeerCallbacks {
  onStatus: (text: string, state: 'connecting' | 'waiting' | 'paired' | 'error') => void;
  onPaired: (role: 'host' | 'guest') => void;
  onMessage: (msg: NetMessage) => void;
  onDisconnect: () => void;
  onPingUpdate?: (rttMs: number) => void;
}

const ICE_CONFIG: RTCConfiguration = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ],
  iceCandidatePoolSize: 4,
};

const MAX_BUFFERED_AMOUNT = 64 * 1024;
const CONNECT_TIMEOUT_MS = 12000;
const ACK_RETRY_INTERVAL_MS = 380;
const ACK_MAX_RETRIES = 12;

export function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = 'TB';
  for (let i = 0; i < 4; i++) {
    s += chars[Math.floor(Math.random() * chars.length)];
  }
  return s;
}

export function normalizeRoomCode(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleaned) return '';
  if (cleaned.length === 4 && !cleaned.startsWith('TB')) return 'TB' + cleaned;
  return cleaned;
}

interface PendingAck {
  msg: NetMessage;
  retries: number;
  lastSent: number;
}

export class PeerManager {
  private peer: Peer | null = null;
  private conn: DataConnection | null = null;
  private callbacks: PeerCallbacks;
  private connectTimer: number | null = null;
  private retryTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempts = 0;
  private disposed = false;

  private nextMid = 1;
  private pendingAcks = new Map<number, PendingAck>();
  private seenMids = new Set<number>();
  private lastStateSeq = -1;
  private lastInputSeq = -1;
  private inputSeqCounter = 0;

  public roomCode = '';
  public role: 'host' | 'guest' | null = null;
  public rttMs: number | null = null;

  constructor(callbacks: PeerCallbacks) {
    this.callbacks = callbacks;
  }

  public isConnected(): boolean {
    return Boolean(this.conn && this.conn.open);
  }

  public getNextInputSeq(): number {
    return ++this.inputSeqCounter;
  }

  public resetSequenceGuards() {
    this.lastStateSeq = -1;
    this.lastInputSeq = -1;
  }

  private clearTimers() {
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }
    if (this.retryTimer !== null) {
      window.clearInterval(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public destroy() {
    this.disposed = true;
    this.clearTimers();
    this.pendingAcks.clear();
    this.seenMids.clear();
    this.role = null;
    this.rttMs = null;

    if (this.conn) {
      try {
        this.conn.removeAllListeners();
        this.conn.close();
      } catch {
        // ignore close errors
      }
      this.conn = null;
    }
    if (this.peer) {
      try {
        this.peer.removeAllListeners();
        this.peer.destroy();
      } catch {
        // ignore destroy errors
      }
      this.peer = null;
    }
  }

  private createPeerInstance(id?: string): Peer {
    const opts = {
      debug: 0,
      config: ICE_CONFIG,
    };
    return id ? new Peer(id, opts) : new Peer(opts);
  }

  public startHost(): string {
    this.destroy();
    this.disposed = false;
    this.reconnectAttempts = 0;
    this.roomCode = generateRoomCode();
    this.callbacks.onStatus('جاري تجهيز الغرفة والاتصال بخادم الاقتران...', 'connecting');

    const peer = this.createPeerInstance('tallball-' + this.roomCode);
    this.peer = peer;

    peer.on('open', () => {
      if (this.disposed || this.peer !== peer) return;
      this.reconnectAttempts = 0;
      this.callbacks.onStatus('الغرفة جاهزة! شارك الكود مع صديقك...', 'waiting');
    });

    peer.on('connection', (c) => {
      if (this.disposed || this.peer !== peer) {
        try {
          c.close();
        } catch {
          // ignore
        }
        return;
      }
      if (this.conn && this.conn.open) {
        try {
          c.close();
        } catch {
          // ignore
        }
        return;
      }
      this.role = 'host';
      this.attachConnection(c);
    });

    peer.on('disconnected', () => {
      if (this.disposed || this.peer !== peer) return;
      if (this.reconnectAttempts < 3 && !peer.destroyed) {
        this.reconnectAttempts++;
        this.callbacks.onStatus('انقطع خادم الإشارة، جاري إعادة الاتصال...', 'connecting');
        window.setTimeout(() => {
          if (!this.disposed && this.peer === peer && !peer.destroyed && peer.disconnected) {
            try {
              peer.reconnect();
            } catch {
              // ignore
            }
          }
        }, 900);
      }
    });

    peer.on('error', (err) => {
      if (this.disposed || this.peer !== peer) return;
      if (err.type === 'unavailable-id') {
        this.startHost();
        return;
      }
      const msg =
        err.type === 'peer-unavailable'
          ? 'لم يتم العثور على الغرفة. تأكد من الكود.'
          : err.type === 'network'
            ? 'تعذر الاتصال بالشبكة. تحقق من الإنترنت.'
            : 'خطأ في الاتصال: ' + (err.type || err.message);
      this.callbacks.onStatus(msg, 'error');
    });

    return this.roomCode;
  }

  public joinRoom(rawCode: string) {
    const code = normalizeRoomCode(rawCode);
    if (!code) {
      this.callbacks.onStatus('يرجى إدخال كود الغرفة أولاً.', 'error');
      return;
    }

    // Close any previous pending outgoing connection
    if (this.conn) {
      try {
        this.conn.removeAllListeners();
        this.conn.close();
      } catch {
        // ignore
      }
      this.conn = null;
    }
    this.clearTimers();
    this.pendingAcks.clear();
    this.seenMids.clear();
    this.resetSequenceGuards();
    this.disposed = false;
    this.callbacks.onStatus(`جاري الاقتران السريع مع ${code}...`, 'connecting');

    const doConnect = () => {
      if (this.disposed || !this.peer || this.peer.destroyed) return;
      this.role = 'guest';
      // Unreliable fast WebRTC data channel avoids TCP head-of-line blocking / freezing!
      const c = this.peer.connect('tallball-' + code, {
        reliable: false,
        serialization: 'json',
      });
      this.attachConnection(c);

      this.connectTimer = window.setTimeout(() => {
        if (!this.isConnected() && !this.disposed) {
          try {
            c.close();
          } catch {
            // ignore
          }
          this.conn = null;
          this.callbacks.onStatus('انتهت مهلة الاقتران. تأكد أن الغرفة مفتوحة وجرب مجدداً.', 'error');
        }
      }, CONNECT_TIMEOUT_MS);
    };

    if (!this.peer || this.peer.destroyed) {
      const peer = this.createPeerInstance();
      this.peer = peer;
      peer.on('open', () => {
        if (!this.disposed && this.peer === peer) doConnect();
      });
      peer.on('error', (err) => {
        if (this.disposed || this.peer !== peer) return;
        this.clearTimers();
        const msg =
          err.type === 'peer-unavailable'
            ? 'الغرفة غير موجودة أو أُغلقت.'
            : 'فشل الاتصال: ' + (err.type || err.message);
        this.callbacks.onStatus(msg, 'error');
      });
    } else if (this.peer.disconnected) {
      this.peer.reconnect();
      window.setTimeout(doConnect, 600);
    } else {
      doConnect();
    }
  }

  private attachConnection(c: DataConnection) {
    this.conn = c;
    this.resetSequenceGuards();
    this.pendingAcks.clear();
    this.seenMids.clear();

    c.on('open', () => {
      if (this.disposed || this.conn !== c) return;
      if (this.connectTimer !== null) {
        window.clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.startBackgroundLoops();
      this.callbacks.onStatus('تم الاقتران! جاري فتح العجلة...', 'paired');
      if (this.role) this.callbacks.onPaired(this.role);
    });

    c.on('data', (raw) => {
      if (this.disposed || this.conn !== c || !raw || typeof raw !== 'object') return;
      const msg = raw as NetMessage;

      if (msg.type === 'ack') {
        this.pendingAcks.delete(msg.mid);
        return;
      }

      if (msg.type === 'ping') {
        this.sendRaw({ type: 'pong', ts: msg.ts });
        return;
      }

      if (msg.type === 'pong') {
        const rtt = Math.max(1, Math.round(performance.now() - msg.ts));
        this.rttMs = rtt;
        this.callbacks.onPingUpdate?.(rtt);
        return;
      }

      // Drop stale/out-of-order unreliable state snapshots
      if (msg.type === 'state') {
        if (msg.state.seq <= this.lastStateSeq) return;
        this.lastStateSeq = msg.state.seq;
        this.callbacks.onMessage(msg);
        return;
      }

      // Drop stale/out-of-order unreliable input packets
      if (msg.type === 'input') {
        if (msg.seq <= this.lastInputSeq) return;
        this.lastInputSeq = msg.seq;
        this.callbacks.onMessage(msg);
        return;
      }

      // Idempotent ACK handling for critical one-shot control events
      if ('mid' in msg && typeof msg.mid === 'number') {
        this.sendRaw({ type: 'ack', mid: msg.mid });
        if (this.seenMids.has(msg.mid)) return;
        this.seenMids.add(msg.mid);
        if (this.seenMids.size > 160) {
          const first = this.seenMids.values().next().value;
          if (first !== undefined) this.seenMids.delete(first);
        }
      }

      this.callbacks.onMessage(msg);
    });

    c.on('close', () => {
      if (this.disposed || this.conn !== c) return;
      this.clearTimers();
      this.conn = null;
      this.callbacks.onDisconnect();
    });

    c.on('error', () => {
      if (this.disposed || this.conn !== c) return;
      this.callbacks.onStatus('حدث انقطاع مؤقت في قناة اللعب.', 'error');
    });
  }

  private startBackgroundLoops() {
    if (this.retryTimer !== null) window.clearInterval(this.retryTimer);
    this.retryTimer = window.setInterval(() => {
      if (!this.isConnected()) return;
      const now = performance.now();
      for (const [mid, item] of this.pendingAcks.entries()) {
        if (now - item.lastSent >= ACK_RETRY_INTERVAL_MS) {
          if (item.retries >= ACK_MAX_RETRIES) {
            this.pendingAcks.delete(mid);
            continue;
          }
          item.retries++;
          item.lastSent = now;
          this.sendRaw(item.msg);
        }
      }
    }, 160);

    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => {
      if (!this.isConnected()) return;
      this.sendRaw({ type: 'ping', ts: performance.now() });
    }, 2000);
    // Initial probe right away
    this.sendRaw({ type: 'ping', ts: performance.now() });
  }

  private canSendStateWithoutBackpressure(): boolean {
    if (!this.conn || !this.conn.open) return false;
    const dc = (this.conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
    if (dc && typeof dc.bufferedAmount === 'number' && dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
      return false;
    }
    return true;
  }

  private sendRaw(msg: NetMessage) {
    if (!this.conn || !this.conn.open) return;
    try {
      this.conn.send(msg);
    } catch {
      // ignore transient channel error
    }
  }

  /** Send unreliable high-frequency packet (skips if SCTP buffer is congested to prevent freezing). */
  public sendFast(msg: NetMessage) {
    if (!this.canSendStateWithoutBackpressure()) return;
    this.sendRaw(msg);
  }

  /** Send critical one-shot control packet with automatic ACK retry over the fast unreliable channel. */
  public sendReliable(msg: ReliableNetPayload) {
    const mid = this.nextMid++;
    const full = { ...msg, mid } as NetMessage;
    this.pendingAcks.set(mid, { msg: full, retries: 0, lastSent: performance.now() });
    this.sendRaw(full);
  }
}
