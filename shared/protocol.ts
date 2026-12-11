export type ConnectionStatus =
  | 'WAITING'
  | 'CONNECTING'
  | 'CONNECTED'
  | 'DISCONNECTED'
  | 'RECONNECTING'
  | 'ROOM_EXPIRED';

export type GamePhase =
  | 'IDLE'
  | 'WAITING_FOR_PLAYER'
  | 'READY'
  | 'MOVING'
  | 'CLOSING'
  | 'GRABBING'
  | 'LIFTING'
  | 'RETURNING'
  | 'RELEASING'
  | 'RESULT'
  | 'PAUSED'
  | 'DISCONNECTED'
  | 'GAME_OVER';

export type Rarity = 'Common' | 'Uncommon' | 'Rare' | 'Epic' | 'Legendary';

export interface GrabResultPayload {
  success: boolean;
  plushieId?: string;
  plushieName?: string;
  rarity?: Rarity;
  points: number;
  coinsRemaining: number;
  totalScore: number;
}

export interface GameSyncState {
  phase: GamePhase;
  coins: number;
  score: number;
  costPerPlay: number;
  collectedCount: number;
  lastResult: GrabResultPayload | null;
}

// Client -> Server messages
export type ClientToServerMessage =
  | { type: 'host:create_room' }
  | { type: 'host:join_room'; roomId: string; hostToken: string }
  | { type: 'host:close_room'; roomId: string }
  | { type: 'game:state'; roomId: string; state: GameSyncState }
  | { type: 'game:grab_result'; roomId: string; result: GrabResultPayload }
  | {
      type: 'controller:join';
      roomId: string;
      controllerToken?: string;
    }
  | {
      type: 'controller:input';
      roomId: string;
      x: number;
      y: number;
      seq: number;
      ts: number;
    }
  | {
      type: 'controller:grab';
      roomId: string;
      seq: number;
      ts: number;
    }
  | {
      type: 'controller:start';
      roomId: string;
      seq: number;
      ts: number;
    }
  | {
      type: 'controller:disconnect';
      roomId: string;
    }
  | { type: 'ping'; ts: number };

// Server -> Client messages
export type ServerToClientMessage =
  | {
      type: 'room:created';
      roomId: string;
      hostToken: string;
      connectionStatus: ConnectionStatus;
    }
  | {
      type: 'room:joined_controller';
      roomId: string;
      controllerToken: string;
      connectionStatus: ConnectionStatus;
      gameState: GameSyncState;
    }
  | {
      type: 'room:player_connected';
      roomId: string;
      connectionStatus: ConnectionStatus;
    }
  | {
      type: 'room:player_disconnected';
      roomId: string;
      connectionStatus: ConnectionStatus;
      reason: string;
    }
  | {
      type: 'room:expired';
      roomId: string;
      reason: string;
    }
  | {
      type: 'room:error';
      code: string;
      message: string;
    }
  | {
      type: 'game:input';
      x: number;
      y: number;
      seq: number;
      ts: number;
    }
  | {
      type: 'game:grab_started';
      seq: number;
      ts: number;
    }
  | {
      type: 'game:start_requested';
      seq: number;
      ts: number;
    }
  | {
      type: 'game:state';
      state: GameSyncState;
    }
  | {
      type: 'game:grab_result';
      result: GrabResultPayload;
    }
  | { type: 'pong'; ts: number };
