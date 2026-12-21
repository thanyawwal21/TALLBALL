import Peer, { DataConnection } from 'peerjs';
import type {
  InputState,
  PowerCardId,
  RosterSlot,
  SharedMatchSettings,
} from './constants';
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
  invT: number;
  sp: number;
  mo: boolean;
  pr: number;
}

export type ReliableNetPayload =
  | { type: 'hello'; name: string; boot: number }
  | { type: 'requestMove'; targetSlot: number }
  | { type: 'cards'; cards: PowerCardId[] }
  | { type: 'useCard'; slotIdx: number }
  | { type: 'roomFull' }
  | {
      type: 'roster';
      slots: RosterSlot[];
      settings: SharedMatchSettings;
      assignedSlot?: number;
    }
  | {
      type: 'startWheel';
      slots: RosterSlot[];
      settings: SharedMatchSettings;
    }
  | { type: 'wheelProgress'; readyCount: number; totalHumans: number }
  | {
      type: 'beginMatch';
      slots: RosterSlot[];
      settings: SharedMatchSettings;
    }
  | { type: 'rematch'; slots: RosterSlot[] };

export type NetMessage =
  | (ReliableNetPayload & { mid?: number })
  | { type: 'input'; seq: number; input: InputState }
  | { type: 'state'; state: WorldSnapshot }
  | { type: 'sfx'; sfxName: SfxName; arg?: number }
  | { type: 'ack'; mid: number }
  | { type: 'ping'; ts: number }
  | { type: 'pong'; ts: number };

export interface Peer2v2Callbacks {
  onStatus: (text: string, state: 'connecting' | 'waiting' | 'paired' | 'error') => void;
  onGuestConnected?: () => void;
  onPeerMessage: (peerId: string, msg: NetMessage) => void;
  onPeerDisconnected: (peerId: string) => void;
  onHostDisconnected: () => void;
  onPingUpdate?: (rttMs: number | null) => void;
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
  for (let i = 0; i < 4; i++) s += chars[Math.floor(Math.random() * chars.length)];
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

interface PeerConnEntry {
  peerId: string;
  conn: DataConnection;
  pendingAcks: Map<number, PendingAck>;
  seenMids: Set<number>;
  lastInputSeq: number;
  lastStateSeq: number;
  rttMs: number | null;
}

/**
 * Multi-peer 2v2 PeerJS star-topology manager:
 * - Single unreliable (non-head-of-line-blocking) DataConnection per peer
 * - Per-peer ACK retry queue for critical lobby/wheel/card/rematch control messages
 * - Per-peer bufferedAmount guard (64 KB) + monotonic seq numbers for zero lag/freezing
 */
export class PeerManager2v2 {
  private peer: Peer | null = null;
  private hostEntries = new Map<string, PeerConnEntry>();
  private guestEntry: PeerConnEntry | null = null;

  private callbacks: Peer2v2Callbacks;
  private connectTimer: number | null = null;
  private retryTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempts = 0;
  private disposed = false;

  private nextMid = 1;
  private inputSeqCounter = 0;

  public roomCode = '';
  public role: 'host' | 'guest' | null = null;

  constructor(callbacks: Peer2v2Callbacks) {
    this.callbacks = callbacks;
  }

  public getMyPeerId(): string | null {
    return this.peer?.id ?? null;
  }

  public isGuestConnected(): boolean {
    return Boolean(this.guestEntry && this.guestEntry.conn.open);
  }

  public getNextInputSeq(): number {
    return ++this.inputSeqCounter;
  }

  public resetSequenceGuards() {
    this.hostEntries.forEach((entry) => {
      entry.lastInputSeq = -1;
      entry.lastStateSeq = -1;
    });
    if (this.guestEntry) {
      this.guestEntry.lastInputSeq = -1;
      this.guestEntry.lastStateSeq = -1;
    }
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

  private closeEntry(entry: PeerConnEntry | null) {
    if (!entry) return;
    entry.pendingAcks.clear();
    entry.seenMids.clear();
    try {
      entry.conn.removeAllListeners();
      entry.conn.close();
    } catch {
      // ignore close errors
    }
  }

  public destroy() {
    this.disposed = true;
    this.clearTimers();
    this.hostEntries.forEach((e) => this.closeEntry(e));
    this.hostEntries.clear();
    this.closeEntry(this.guestEntry);
    this.guestEntry = null;
    this.role = null;
    this.callbacks.onPingUpdate?.(null);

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
    const opts = { debug: 0, config: ICE_CONFIG };
    return id ? new Peer(id, opts) : new Peer(opts);
  }

  public startHost(): string {
    this.destroy();
    this.disposed = false;
    this.role = 'host';
    this.reconnectAttempts = 0;
    this.roomCode = generateRoomCode();
    this.callbacks.onStatus('جاري تجهيز الغرفة والاتصال بخادم PeerJS...', 'connecting');

    const peer = this.createPeerInstance('tallball2v2-' + this.roomCode);
    this.peer = peer;

    peer.on('open', () => {
      if (this.disposed || this.peer !== peer) return;
      this.reconnectAttempts = 0;
      this.startBackgroundLoops();
      this.callbacks.onStatus('الغرفة جاهزة! شارك الكود مع أصدقائك (حتى 4 لاعبين)...', 'waiting');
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
      this.attachHostConnection(c);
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

    // Tear down any existing host room or previous outgoing attempt cleanly
    this.hostEntries.forEach((e) => this.closeEntry(e));
    this.hostEntries.clear();
    this.closeEntry(this.guestEntry);
    this.guestEntry = null;
    if (this.connectTimer !== null) {
      window.clearTimeout(this.connectTimer);
      this.connectTimer = null;
    }

    this.disposed = false;
    this.role = 'guest';
    this.roomCode = code;
    this.callbacks.onStatus(`جاري الاقتران السريع بالغرفة ${code}...`, 'connecting');

    const doConnect = () => {
      if (this.disposed || !this.peer || this.peer.destroyed) return;
      // Single fast unreliable channel prevents head-of-line blocking / lag spikes
      const c = this.peer.connect('tallball2v2-' + code, {
        reliable: false,
        serialization: 'json',
      });
      this.attachGuestConnection(c);

      this.connectTimer = window.setTimeout(() => {
        if (!this.isGuestConnected() && !this.disposed) {
          this.closeEntry(this.guestEntry);
          this.guestEntry = null;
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

  private createEntry(conn: DataConnection): PeerConnEntry {
    return {
      peerId: conn.peer,
      conn,
      pendingAcks: new Map(),
      seenMids: new Set(),
      lastInputSeq: -1,
      lastStateSeq: -1,
      rttMs: null,
    };
  }

  private attachHostConnection(c: DataConnection) {
    const existing = this.hostEntries.get(c.peer);
    if (existing) this.closeEntry(existing);

    const entry = this.createEntry(c);
    this.hostEntries.set(c.peer, entry);

    c.on('data', (raw) => {
      if (this.disposed || this.hostEntries.get(c.peer) !== entry) return;
      this.handleIncomingData(entry, raw, true);
    });

    c.on('close', () => {
      if (this.disposed || this.hostEntries.get(c.peer) !== entry) return;
      this.hostEntries.delete(c.peer);
      this.updateAggregateHostRtt();
      this.callbacks.onPeerDisconnected(c.peer);
    });

    c.on('error', () => {
      if (this.disposed || this.hostEntries.get(c.peer) !== entry) return;
      this.callbacks.onStatus('حدث انقطاع مؤقت مع أحد اللاعبين.', 'error');
    });
  }

  private attachGuestConnection(c: DataConnection) {
    const entry = this.createEntry(c);
    this.guestEntry = entry;

    c.on('open', () => {
      if (this.disposed || this.guestEntry !== entry) return;
      if (this.connectTimer !== null) {
        window.clearTimeout(this.connectTimer);
        this.connectTimer = null;
      }
      this.startBackgroundLoops();
      this.callbacks.onStatus('تم الانضمام! بانتظار المضيف لبدء المباراة...', 'paired');
      this.callbacks.onGuestConnected?.();
    });

    c.on('data', (raw) => {
      if (this.disposed || this.guestEntry !== entry) return;
      this.handleIncomingData(entry, raw, false);
    });

    c.on('close', () => {
      if (this.disposed || this.guestEntry !== entry) return;
      this.clearTimers();
      this.guestEntry = null;
      this.callbacks.onPingUpdate?.(null);
      this.callbacks.onHostDisconnected();
    });

    c.on('error', () => {
      if (this.disposed || this.guestEntry !== entry) return;
      this.callbacks.onStatus('حدث انقطاع مؤقت في قناة اللعب.', 'error');
    });
  }

  private handleIncomingData(entry: PeerConnEntry, raw: unknown, isHostSide: boolean) {
    if (!raw || typeof raw !== 'object') return;
    const msg = raw as NetMessage;

    if (msg.type === 'ack') {
      entry.pendingAcks.delete(msg.mid);
      return;
    }

    if (msg.type === 'ping') {
      this.sendRaw(entry, { type: 'pong', ts: msg.ts });
      return;
    }

    if (msg.type === 'pong') {
      entry.rttMs = Math.max(1, Math.round(performance.now() - msg.ts));
      if (isHostSide) this.updateAggregateHostRtt();
      else this.callbacks.onPingUpdate?.(entry.rttMs);
      return;
    }

    if (msg.type === 'state') {
      if (msg.state.seq <= entry.lastStateSeq) return;
      entry.lastStateSeq = msg.state.seq;
      this.callbacks.onPeerMessage(entry.peerId, msg);
      return;
    }

    if (msg.type === 'input') {
      if (msg.seq <= entry.lastInputSeq) return;
      entry.lastInputSeq = msg.seq;
      this.callbacks.onPeerMessage(entry.peerId, msg);
      return;
    }

    if ('mid' in msg && typeof msg.mid === 'number') {
      this.sendRaw(entry, { type: 'ack', mid: msg.mid });
      if (entry.seenMids.has(msg.mid)) return;
      entry.seenMids.add(msg.mid);
      if (entry.seenMids.size > 160) {
        const first = entry.seenMids.values().next().value;
        if (first !== undefined) entry.seenMids.delete(first);
      }
    }

    this.callbacks.onPeerMessage(entry.peerId, msg);
  }

  private updateAggregateHostRtt() {
    let maxRtt: number | null = null;
    this.hostEntries.forEach((e) => {
      if (e.rttMs !== null) maxRtt = maxRtt === null ? e.rttMs : Math.max(maxRtt, e.rttMs);
    });
    this.callbacks.onPingUpdate?.(maxRtt);
  }

  private startBackgroundLoops() {
    if (this.retryTimer !== null) window.clearInterval(this.retryTimer);
    this.retryTimer = window.setInterval(() => {
      const now = performance.now();
      const entries = this.role === 'host' ? Array.from(this.hostEntries.values()) : this.guestEntry ? [this.guestEntry] : [];
      for (const entry of entries) {
        if (!entry.conn.open) continue;
        for (const [mid, item] of entry.pendingAcks.entries()) {
          if (now - item.lastSent >= ACK_RETRY_INTERVAL_MS) {
            if (item.retries >= ACK_MAX_RETRIES) {
              entry.pendingAcks.delete(mid);
              continue;
            }
            item.retries++;
            item.lastSent = now;
            this.sendRaw(entry, item.msg);
          }
        }
      }
    }, 160);

    if (this.pingTimer !== null) window.clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => {
      const now = performance.now();
      if (this.role === 'host') {
        this.hostEntries.forEach((e) => {
          if (e.conn.open) this.sendRaw(e, { type: 'ping', ts: now });
        });
      } else if (this.guestEntry?.conn.open) {
        this.sendRaw(this.guestEntry, { type: 'ping', ts: now });
      }
    }, 2000);

    if (this.guestEntry?.conn.open) {
      this.sendRaw(this.guestEntry, { type: 'ping', ts: performance.now() });
    }
  }

  private canSendFast(entry: PeerConnEntry): boolean {
    if (!entry.conn.open) return false;
    const dc = (entry.conn as unknown as { dataChannel?: RTCDataChannel }).dataChannel;
    if (dc && typeof dc.bufferedAmount === 'number' && dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
      return false;
    }
    return true;
  }

  private sendRaw(entry: PeerConnEntry, msg: NetMessage) {
    if (!entry.conn.open) return;
    try {
      entry.conn.send(msg);
    } catch {
      // ignore transient channel error
    }
  }

  /** Fast unreliable broadcast from Host to all connected Guests (skips congested peers). */
  public broadcastFast(msg: NetMessage) {
    this.hostEntries.forEach((entry) => {
      if (this.canSendFast(entry)) this.sendRaw(entry, msg);
    });
  }

  /** Reliable ACK-retried broadcast from Host to all connected Guests. */
  public broadcastReliable(payload: ReliableNetPayload) {
    this.hostEntries.forEach((entry) => {
      this.sendReliableEntry(entry, payload);
    });
  }

  /** Reliable ACK-retried message from Host to one specific peer. */
  public sendReliableToPeer(peerId: string, payload: ReliableNetPayload) {
    const entry = this.hostEntries.get(peerId);
    if (entry) this.sendReliableEntry(entry, payload);
  }

  /** Close a specific peer connection (e.g., when room is full). */
  public kickPeer(peerId: string, delayMs = 200) {
    const entry = this.hostEntries.get(peerId);
    if (!entry) return;
    window.setTimeout(() => {
      if (this.hostEntries.get(peerId) === entry) {
        this.hostEntries.delete(peerId);
        this.closeEntry(entry);
      }
    }, delayMs);
  }

  /** Fast unreliable packet from Guest to Host (guarded by bufferedAmount). */
  public sendFastToHost(msg: NetMessage) {
    if (this.guestEntry && this.canSendFast(this.guestEntry)) {
      this.sendRaw(this.guestEntry, msg);
    }
  }

  /** Reliable ACK-retried control packet from Guest to Host. */
  public sendReliableToHost(payload: ReliableNetPayload) {
    if (this.guestEntry) {
      this.sendReliableEntry(this.guestEntry, payload);
    }
  }

  private sendReliableEntry(entry: PeerConnEntry, payload: ReliableNetPayload) {
    const mid = this.nextMid++;
    const full = { ...payload, mid } as NetMessage;
    entry.pendingAcks.set(mid, { msg: full, retries: 0, lastSent: performance.now() });
    this.sendRaw(entry, full);
  }
}
