import type { GamePhase } from '../../shared/protocol.ts';

const VALID_TRANSITIONS: Record<GamePhase, GamePhase[]> = {
  IDLE: ['WAITING_FOR_PLAYER', 'READY'],
  WAITING_FOR_PLAYER: ['READY', 'IDLE', 'DISCONNECTED'],
  READY: ['MOVING', 'CLOSING', 'PAUSED', 'DISCONNECTED', 'GAME_OVER', 'WAITING_FOR_PLAYER'],
  MOVING: ['READY', 'CLOSING', 'PAUSED', 'DISCONNECTED'],
  CLOSING: ['GRABBING', 'DISCONNECTED'],
  GRABBING: ['LIFTING', 'RESULT', 'DISCONNECTED'],
  LIFTING: ['RETURNING', 'RESULT', 'DISCONNECTED'],
  RETURNING: ['RELEASING', 'DISCONNECTED'],
  RELEASING: ['RESULT', 'DISCONNECTED'],
  RESULT: ['READY', 'GAME_OVER', 'DISCONNECTED', 'WAITING_FOR_PLAYER'],
  PAUSED: ['READY', 'WAITING_FOR_PLAYER', 'DISCONNECTED'],
  DISCONNECTED: ['READY', 'WAITING_FOR_PLAYER', 'IDLE'],
  GAME_OVER: ['READY', 'WAITING_FOR_PLAYER', 'IDLE'],
};

export class GameStateMachine {
  private _phase: GamePhase = 'IDLE';

  get phase(): GamePhase {
    return this._phase;
  }

  canTransition(next: GamePhase): boolean {
    if (this._phase === next) return true;
    return VALID_TRANSITIONS[this._phase]?.includes(next) ?? false;
  }

  transition(next: GamePhase): boolean {
    if (!this.canTransition(next)) {
      return false;
    }
    this._phase = next;
    return true;
  }

  force(next: GamePhase): void {
    this._phase = next;
  }

  canAcceptMovement(): boolean {
    return this._phase === 'READY' || this._phase === 'MOVING';
  }

  canGrab(): boolean {
    return this._phase === 'READY' || this._phase === 'MOVING';
  }
}
