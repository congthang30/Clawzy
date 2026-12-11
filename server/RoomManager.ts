import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import type {
  ClientToServerMessage,
  ConnectionStatus,
  GameSyncState,
  ServerToClientMessage,
} from '../shared/protocol.ts';

export interface ClientMeta {
  ws: WebSocket;
  role: 'host' | 'controller' | 'unassigned';
  roomId: string | null;
  token: string | null;
  lastHeartbeat: number;
}

export interface Room {
  roomId: string;
  hostToken: string;
  hostWs: WebSocket | null;
  controllerWs: WebSocket | null;
  controllerToken: string | null;
  connectionStatus: ConnectionStatus;
  gameState: GameSyncState;
  createdAt: number;
  lastActivity: number;
  lastControllerSeq: number;
  lastInputAt: number;
  lastGrabAt: number;
}

const ROOM_TTL_MS = 30 * 60 * 1000; // 30 minutes inactivity
const INPUT_MIN_INTERVAL_MS = 20; // max 50Hz input rate per controller
const GRAB_COOLDOWN_MS = 400;

function generateRoomId(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let id = '';
  for (let i = 0; i < 6; i++) {
    id += chars[crypto.randomInt(0, chars.length)];
  }
  return id;
}

function generateToken(): string {
  return crypto.randomBytes(16).toString('hex');
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

export class RoomManager {
  private rooms = new Map<string, Room>();
  private clients = new Map<WebSocket, ClientMeta>();

  registerSocket(ws: WebSocket): void {
    this.clients.set(ws, {
      ws,
      role: 'unassigned',
      roomId: null,
      token: null,
      lastHeartbeat: Date.now(),
    });
  }

  unregisterSocket(ws: WebSocket): void {
    const meta = this.clients.get(ws);
    if (!meta) return;
    this.clients.delete(ws);

    if (!meta.roomId) return;
    const room = this.rooms.get(meta.roomId);
    if (!room) return;

    if (meta.role === 'host' && room.hostWs === ws) {
      room.hostWs = null;
      // Notify controller if host closed/disconnected
      if (room.controllerWs) {
        this.send(room.controllerWs, {
          type: 'room:expired',
          roomId: room.roomId,
          reason: 'Host display disconnected',
        });
        room.controllerWs.close(1000, 'Host disconnected');
        room.controllerWs = null;
      }
      this.rooms.delete(room.roomId);
    } else if (meta.role === 'controller' && room.controllerWs === ws) {
      room.controllerWs = null;
      room.connectionStatus = 'DISCONNECTED';
      room.lastActivity = Date.now();
      if (room.hostWs) {
        this.send(room.hostWs, {
          type: 'room:player_disconnected',
          roomId: room.roomId,
          connectionStatus: 'DISCONNECTED',
          reason: 'Controller connection lost',
        });
      }
    }
  }

  handleMessage(ws: WebSocket, raw: string): void {
    const meta = this.clients.get(ws);
    if (!meta) return;
    meta.lastHeartbeat = Date.now();

    let msg: ClientToServerMessage;
    try {
      msg = JSON.parse(raw) as ClientToServerMessage;
    } catch {
      this.sendError(ws, 'INVALID_JSON', 'Malformed message payload');
      return;
    }

    if (!msg || typeof msg.type !== 'string') {
      this.sendError(ws, 'INVALID_MESSAGE', 'Missing message type');
      return;
    }

    if (msg.type === 'ping') {
      this.send(ws, { type: 'pong', ts: msg.ts ?? Date.now() });
      return;
    }

    switch (msg.type) {
      case 'host:create_room':
        this.onHostCreateRoom(ws, meta);
        break;
      case 'host:join_room':
        this.onHostRejoinRoom(ws, meta, msg.roomId, msg.hostToken);
        break;
      case 'host:close_room':
        this.onHostCloseRoom(ws, meta, msg.roomId);
        break;
      case 'game:state':
        this.onGameState(ws, meta, msg.roomId, msg.state);
        break;
      case 'game:grab_result':
        this.onGrabResult(ws, meta, msg.roomId, msg.result);
        break;
      case 'controller:join':
        this.onControllerJoin(ws, meta, msg.roomId, msg.controllerToken);
        break;
      case 'controller:input':
        this.onControllerInput(ws, meta, msg);
        break;
      case 'controller:grab':
        this.onControllerGrab(ws, meta, msg);
        break;
      case 'controller:start':
        this.onControllerStart(ws, meta, msg);
        break;
      case 'controller:disconnect':
        this.onControllerDisconnect(ws, meta, msg.roomId);
        break;
      default:
        this.sendError(ws, 'UNKNOWN_TYPE', 'Unsupported message type');
    }
  }

  private onHostCreateRoom(ws: WebSocket, meta: ClientMeta): void {
    // Clean up previous room if host already owned one
    if (meta.roomId && meta.role === 'host') {
      const oldRoom = this.rooms.get(meta.roomId);
      if (oldRoom && oldRoom.hostWs === ws) {
        if (oldRoom.controllerWs) {
          this.send(oldRoom.controllerWs, {
            type: 'room:expired',
            roomId: oldRoom.roomId,
            reason: 'Host created a new room',
          });
        }
        this.rooms.delete(oldRoom.roomId);
      }
    }

    let roomId = generateRoomId();
    while (this.rooms.has(roomId)) {
      roomId = generateRoomId();
    }
    const hostToken = generateToken();
    const now = Date.now();
    const room: Room = {
      roomId,
      hostToken,
      hostWs: ws,
      controllerWs: null,
      controllerToken: null,
      connectionStatus: 'WAITING',
      gameState: {
        phase: 'WAITING_FOR_PLAYER',
        coins: 10,
        score: 0,
        costPerPlay: 1,
        collectedCount: 0,
        lastResult: null,
      },
      createdAt: now,
      lastActivity: now,
      lastControllerSeq: -1,
      lastInputAt: 0,
      lastGrabAt: 0,
    };

    this.rooms.set(roomId, room);
    meta.role = 'host';
    meta.roomId = roomId;
    meta.token = hostToken;

    this.send(ws, {
      type: 'room:created',
      roomId,
      hostToken,
      connectionStatus: 'WAITING',
    });
  }

  private onHostRejoinRoom(
    ws: WebSocket,
    meta: ClientMeta,
    roomIdRaw: string,
    hostToken: string
  ): void {
    const roomId = roomIdRaw.trim().toUpperCase();
    const room = this.rooms.get(roomId);
    if (!room || room.hostToken !== hostToken) {
      this.send(ws, {
        type: 'room:expired',
        roomId,
        reason: 'Room expired or invalid host token',
      });
      return;
    }
    room.hostWs = ws;
    room.lastActivity = Date.now();
    meta.role = 'host';
    meta.roomId = roomId;
    meta.token = hostToken;
    this.send(ws, {
      type: 'room:created',
      roomId,
      hostToken,
      connectionStatus: room.connectionStatus,
    });
  }

  private onHostCloseRoom(ws: WebSocket, meta: ClientMeta, roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room || meta.role !== 'host' || room.hostWs !== ws) return;
    if (room.controllerWs) {
      this.send(room.controllerWs, {
        type: 'room:expired',
        roomId,
        reason: 'Room closed by host',
      });
    }
    this.rooms.delete(roomId);
    meta.roomId = null;
  }

  private onGameState(
    ws: WebSocket,
    meta: ClientMeta,
    roomId: string,
    state: GameSyncState
  ): void {
    const room = this.rooms.get(roomId);
    if (!room || meta.role !== 'host' || room.hostWs !== ws) return;
    room.gameState = state;
    room.lastActivity = Date.now();
    if (room.controllerWs) {
      this.send(room.controllerWs, {
        type: 'game:state',
        state,
      });
    }
  }

  private onGrabResult(
    ws: WebSocket,
    meta: ClientMeta,
    roomId: string,
    result: Room['gameState']['lastResult']
  ): void {
    const room = this.rooms.get(roomId);
    if (!room || meta.role !== 'host' || room.hostWs !== ws || !result) return;
    room.lastActivity = Date.now();
    if (room.controllerWs) {
      this.send(room.controllerWs, {
        type: 'game:grab_result',
        result,
      });
    }
  }

  private onControllerJoin(
    ws: WebSocket,
    meta: ClientMeta,
    roomIdRaw: string,
    providedToken?: string
  ): void {
    const roomId = (roomIdRaw || '').trim().toUpperCase();
    const room = this.rooms.get(roomId);
    if (!room) {
      this.send(ws, {
        type: 'room:expired',
        roomId,
        reason: 'Room not found or has expired',
      });
      return;
    }

    // Only allow one active controller at a time.
    // Reconnect is allowed if the old controller disconnected OR if the same controllerToken reconnects.
    const isSameToken =
      providedToken && room.controllerToken && providedToken === room.controllerToken;
    if (room.controllerWs && room.controllerWs !== ws && !isSameToken) {
      this.sendError(
        ws,
        'ROOM_OCCUPIED',
        'This room already has an active controller'
      );
      return;
    }

    if (room.controllerWs && room.controllerWs !== ws && isSameToken) {
      // Close stale socket from same controller (e.g. page refresh)
      const oldMeta = this.clients.get(room.controllerWs);
      if (oldMeta) {
        oldMeta.roomId = null;
      }
      room.controllerWs.close(1000, 'Replaced by reconnected session');
    }

    const controllerToken = isSameToken ? providedToken! : generateToken();
    room.controllerWs = ws;
    room.controllerToken = controllerToken;
    room.connectionStatus = 'CONNECTED';
    room.lastActivity = Date.now();
    // Reset sequence counter on (re)connect so stale inputs aren't carried over
    room.lastControllerSeq = -1;

    meta.role = 'controller';
    meta.roomId = roomId;
    meta.token = controllerToken;

    this.send(ws, {
      type: 'room:joined_controller',
      roomId,
      controllerToken,
      connectionStatus: 'CONNECTED',
      gameState: room.gameState,
    });

    if (room.hostWs) {
      this.send(room.hostWs, {
        type: 'room:player_connected',
        roomId,
        connectionStatus: 'CONNECTED',
      });
    }
  }

  private validateControllerAction(
    ws: WebSocket,
    meta: ClientMeta,
    roomId: string,
    seq: number
  ): Room | null {
    const room = this.rooms.get(roomId);
    if (!room) {
      this.send(ws, {
        type: 'room:expired',
        roomId,
        reason: 'Room no longer exists',
      });
      return null;
    }
    if (
      meta.role !== 'controller' ||
      room.controllerWs !== ws ||
      meta.token !== room.controllerToken
    ) {
      this.sendError(ws, 'UNAUTHORIZED', 'Not authorized to control this room');
      return null;
    }
    if (typeof seq !== 'number' || !Number.isFinite(seq) || seq <= room.lastControllerSeq) {
      return null;
    }
    room.lastControllerSeq = seq;
    room.lastActivity = Date.now();
    return room;
  }

  private onControllerInput(
    ws: WebSocket,
    meta: ClientMeta,
    msg: Extract<ClientToServerMessage, { type: 'controller:input' }>
  ): void {
    const room = this.validateControllerAction(ws, meta, msg.roomId, msg.seq);
    if (!room || !room.hostWs) return;

    const now = Date.now();
    // Allow zero-input (release) immediately, rate-limit non-zero movement
    const isZero = Math.abs(msg.x) < 0.01 && Math.abs(msg.y) < 0.01;
    if (!isZero && now - room.lastInputAt < INPUT_MIN_INTERVAL_MS) {
      return;
    }
    room.lastInputAt = now;

    // Only accept movement during READY or MOVING
    if (room.gameState.phase !== 'READY' && room.gameState.phase !== 'MOVING') {
      return;
    }

    const x = clamp(Number(msg.x) || 0, -1, 1);
    const y = clamp(Number(msg.y) || 0, -1, 1);

    this.send(room.hostWs, {
      type: 'game:input',
      x,
      y,
      seq: msg.seq,
      ts: msg.ts || now,
    });
  }

  private onControllerGrab(
    ws: WebSocket,
    meta: ClientMeta,
    msg: Extract<ClientToServerMessage, { type: 'controller:grab' }>
  ): void {
    const room = this.validateControllerAction(ws, meta, msg.roomId, msg.seq);
    if (!room || !room.hostWs) return;

    const now = Date.now();
    if (now - room.lastGrabAt < GRAB_COOLDOWN_MS) return;

    if (room.gameState.phase !== 'READY' && room.gameState.phase !== 'MOVING') {
      return;
    }
    if (room.gameState.coins < room.gameState.costPerPlay) {
      return;
    }
    room.lastGrabAt = now;

    this.send(room.hostWs, {
      type: 'game:grab_started',
      seq: msg.seq,
      ts: msg.ts || now,
    });
  }

  private onControllerStart(
    ws: WebSocket,
    meta: ClientMeta,
    msg: Extract<ClientToServerMessage, { type: 'controller:start' }>
  ): void {
    const room = this.validateControllerAction(ws, meta, msg.roomId, msg.seq);
    if (!room || !room.hostWs) return;

    this.send(room.hostWs, {
      type: 'game:start_requested',
      seq: msg.seq,
      ts: msg.ts || Date.now(),
    });
  }

  private onControllerDisconnect(
    ws: WebSocket,
    meta: ClientMeta,
    roomId: string
  ): void {
    const room = this.rooms.get(roomId);
    if (!room || meta.role !== 'controller' || room.controllerWs !== ws) return;

    room.controllerWs = null;
    room.controllerToken = null;
    room.connectionStatus = 'DISCONNECTED';
    meta.roomId = null;
    meta.token = null;

    if (room.hostWs) {
      this.send(room.hostWs, {
        type: 'room:player_disconnected',
        roomId: room.roomId,
        connectionStatus: 'DISCONNECTED',
        reason: 'Player disconnected manually',
      });
    }
  }

  sweepExpired(): void {
    const now = Date.now();
    for (const [roomId, room] of this.rooms.entries()) {
      if (now - room.lastActivity > ROOM_TTL_MS) {
        if (room.hostWs) {
          this.send(room.hostWs, {
            type: 'room:expired',
            roomId,
            reason: 'Room expired due to inactivity',
          });
        }
        if (room.controllerWs) {
          this.send(room.controllerWs, {
            type: 'room:expired',
            roomId,
            reason: 'Room expired due to inactivity',
          });
        }
        this.rooms.delete(roomId);
      }
    }
  }

  getRoomInfo(roomId: string): { exists: boolean; status?: ConnectionStatus } {
    const room = this.rooms.get(roomId.trim().toUpperCase());
    if (!room) return { exists: false };
    return { exists: true, status: room.connectionStatus };
  }

  private send(ws: WebSocket, payload: ServerToClientMessage): void {
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  private sendError(ws: WebSocket, code: string, message: string): void {
    this.send(ws, { type: 'room:error', code, message });
  }
}
