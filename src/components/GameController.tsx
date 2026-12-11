import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ConnectionStatus,
  GameSyncState,
  GrabResultPayload,
  ServerToClientMessage,
} from '../../shared/protocol.ts';
import { audioManager } from '../game/AudioManager.ts';

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

function vibrate(pattern: number | number[]): void {
  if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
    try {
      navigator.vibrate(pattern);
    } catch {
      // Ignore if blocked
    }
  }
}

export const GameController: React.FC = () => {
  const initialRoom =
    new URLSearchParams(window.location.search).get('room')?.trim().toUpperCase() || '';

  const [roomInput, setRoomInput] = useState(initialRoom);
  const [activeRoom, setActiveRoom] = useState(initialRoom);
  const [connStatus, setConnStatus] = useState<ConnectionStatus>(
    initialRoom ? 'CONNECTING' : 'DISCONNECTED'
  );
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [gameState, setGameState] = useState<GameSyncState>({
    phase: 'WAITING_FOR_PLAYER',
    coins: 0,
    score: 0,
    costPerPlay: 1,
    collectedCount: 0,
    lastResult: null,
  });
  const [resultBanner, setResultBanner] = useState<GrabResultPayload | null>(null);
  const [grabPressed, setGrabPressed] = useState(false);

  // Joystick visual state
  const [knobOffset, setKnobOffset] = useState({ x: 0, y: 0 });
  const joystickRef = useRef<HTMLDivElement | null>(null);
  const activePointerId = useRef<number | null>(null);
  const wasMovingRef = useRef(false);
  const lastSentInputAt = useRef(0);
  const lastSentVec = useRef({ x: 0, y: 0 });

  const wsRef = useRef<WebSocket | null>(null);
  const seqRef = useRef(1);
  const manualDisconnectRef = useRef(false);

  const nextSeq = () => seqRef.current++;

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const connectToRoom = useCallback((roomId: string) => {
    const cleanRoom = roomId.trim().toUpperCase();
    if (!cleanRoom) return;

    manualDisconnectRef.current = false;
    setErrorMsg('');
    setConnStatus('CONNECTING');
    setActiveRoom(cleanRoom);

    // Update URL without reloading
    const url = new URL(window.location.href);
    url.searchParams.set('room', cleanRoom);
    window.history.replaceState({}, '', url.toString());
  }, []);

  useEffect(() => {
    if (!activeRoom) return;

    let closed = false;
    let reconnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;

    const openSocket = () => {
      if (closed || manualDisconnectRef.current) return;
      setConnStatus((prev) => (prev === 'DISCONNECTED' ? 'RECONNECTING' : 'CONNECTING'));

      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        const storedToken =
          sessionStorage.getItem(`plushie_ctrl_token_${activeRoom}`) || undefined;
        ws.send(
          JSON.stringify({
            type: 'controller:join',
            roomId: activeRoom,
            controllerToken: storedToken,
          })
        );
        heartbeatTimer = window.setInterval(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }));
          }
        }, 10_000);
      };

      ws.onmessage = (ev) => {
        let msg: ServerToClientMessage;
        try {
          msg = JSON.parse(ev.data) as ServerToClientMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'room:joined_controller':
            sessionStorage.setItem(`plushie_ctrl_token_${msg.roomId}`, msg.controllerToken);
            seqRef.current = 1;
            setConnStatus('CONNECTED');
            setErrorMsg('');
            setGameState(msg.gameState);
            break;
          case 'game:state':
            setGameState(msg.state);
            break;
          case 'game:grab_result':
            setResultBanner(msg.result);
            if (msg.result.success) {
              vibrate([40, 40, 80]);
              audioManager.playGrabSuccess();
            } else {
              vibrate(110);
              audioManager.playGrabFailed();
            }
            window.setTimeout(() => setResultBanner(null), 2400);
            break;
          case 'room:expired':
            setConnStatus('ROOM_EXPIRED');
            setErrorMsg(msg.reason);
            sessionStorage.removeItem(`plushie_ctrl_token_${activeRoom}`);
            manualDisconnectRef.current = true;
            break;
          case 'room:error':
            setErrorMsg(msg.message);
            if (msg.code === 'ROOM_OCCUPIED') {
              setConnStatus('DISCONNECTED');
              manualDisconnectRef.current = true;
            }
            break;
          default:
            break;
        }
      };

      ws.onclose = () => {
        if (heartbeatTimer !== null) {
          window.clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        if (!closed && !manualDisconnectRef.current) {
          setConnStatus('RECONNECTING');
          reconnectTimer = window.setTimeout(openSocket, 1800);
        }
      };
    };

    openSocket();

    return () => {
      closed = true;
      if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [activeRoom]);

  const isConnected = connStatus === 'CONNECTED';
  const canMove =
    isConnected && (gameState.phase === 'READY' || gameState.phase === 'MOVING');
  const canGrab = canMove && gameState.coins >= gameState.costPerPlay;

  const emitJoystickInput = useCallback(
    (nx: number, ny: number, force = false) => {
      if (!activeRoom || !isConnected) return;
      const now = performance.now();
      const isZero = nx === 0 && ny === 0;
      const sameAsLast =
        Math.abs(nx - lastSentVec.current.x) < 0.02 &&
        Math.abs(ny - lastSentVec.current.y) < 0.02;

      if (!force) {
        if (isZero && lastSentVec.current.x === 0 && lastSentVec.current.y === 0) {
          return; // Do not spam idle zero messages
        }
        if (!isZero && (sameAsLast || now - lastSentInputAt.current < 32)) {
          return;
        }
      }

      lastSentInputAt.current = now;
      lastSentVec.current = { x: nx, y: ny };
      sendWs({
        type: 'controller:input',
        roomId: activeRoom,
        x: Number(nx.toFixed(3)),
        y: Number(ny.toFixed(3)),
        seq: nextSeq(),
        ts: Date.now(),
      });
    },
    [activeRoom, isConnected, sendWs]
  );

  const updateJoystickFromPointer = (clientX: number, clientY: number) => {
    const el = joystickRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxRadius = rect.width * 0.34;

    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > maxRadius) {
      dx = (dx / dist) * maxRadius;
      dy = (dy / dist) * maxRadius;
    }

    setKnobOffset({ x: dx, y: dy });

    const nx = dx / maxRadius;
    const ny = dy / maxRadius;
    const active = Math.hypot(nx, ny) > 0.08;
    if (active && !wasMovingRef.current) {
      vibrate(15);
    }
    wasMovingRef.current = active;
    emitJoystickInput(active ? nx : 0, active ? ny : 0);
  };

  const resetJoystick = () => {
    activePointerId.current = null;
    wasMovingRef.current = false;
    setKnobOffset({ x: 0, y: 0 });
    emitJoystickInput(0, 0, true);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    audioManager.unlock();
    if (!canMove) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointerId.current = e.pointerId;
    updateJoystickFromPointer(e.clientX, e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId || !canMove) return;
    updateJoystickFromPointer(e.clientX, e.clientY);
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activePointerId.current !== e.pointerId) return;
    resetJoystick();
  };

  const handleGrab = () => {
    audioManager.unlock();
    if (!canGrab || !activeRoom) return;
    setGrabPressed(true);
    window.setTimeout(() => setGrabPressed(false), 160);
    vibrate(35);
    resetJoystick();
    sendWs({
      type: 'controller:grab',
      roomId: activeRoom,
      seq: nextSeq(),
      ts: Date.now(),
    });
  };

  const handleStart = () => {
    audioManager.unlock();
    if (!isConnected || !activeRoom) return;
    vibrate(25);
    sendWs({
      type: 'controller:start',
      roomId: activeRoom,
      seq: nextSeq(),
      ts: Date.now(),
    });
  };

  const handleDisconnect = () => {
    manualDisconnectRef.current = true;
    resetJoystick();
    if (activeRoom) {
      sendWs({ type: 'controller:disconnect', roomId: activeRoom });
      sessionStorage.removeItem(`plushie_ctrl_token_${activeRoom}`);
    }
    wsRef.current?.close();
    setConnStatus('DISCONNECTED');
    setActiveRoom('');
  };

  const statusDotClass =
    connStatus === 'CONNECTED'
      ? 'connected'
      : connStatus === 'CONNECTING' || connStatus === 'RECONNECTING'
      ? 'waiting'
      : 'disconnected';

  return (
    <div className="controller-shell">
      {/* Header */}
      <header className="controller-header">
        <div>
          <div className="pixel-font" style={{ fontSize: 11, color: 'var(--accent-pink)' }}>
            PLUSHIE GRAB
          </div>
          <div style={{ fontSize: 15, color: 'var(--text-muted)' }}>
            ROOM: <strong style={{ color: 'var(--accent-mint)' }}>{activeRoom || 'NONE'}</strong>
          </div>
        </div>
        <div className="status-pill" style={{ fontSize: 8 }}>
          <span className={`status-dot ${statusDotClass}`} />
          <span>{connStatus}</span>
        </div>
      </header>

      {/* If not connected to a room, show Room Join form */}
      {!activeRoom || connStatus === 'ROOM_EXPIRED' || connStatus === 'DISCONNECTED' ? (
        <div
          style={{
            background: '#231942',
            border: '3px solid #5e548e',
            borderRadius: 14,
            padding: 18,
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
            textAlign: 'center',
          }}
        >
          <div className="pixel-font" style={{ fontSize: 12, color: 'var(--accent-yellow)' }}>
            CONNECT TO MACHINE
          </div>
          {errorMsg && (
            <div style={{ color: '#f87171', fontSize: 18 }}>{errorMsg}</div>
          )}
          <input
            type="text"
            value={roomInput}
            onChange={(e) => setRoomInput(e.target.value.toUpperCase())}
            placeholder="ENTER ROOM ID"
            maxLength={8}
            className="pixel-font"
            style={{
              padding: '12px',
              fontSize: 16,
              textAlign: 'center',
              background: '#120b24',
              color: 'var(--accent-mint)',
              border: '3px solid #5e548e',
              borderRadius: 8,
              textTransform: 'uppercase',
            }}
          />
          <button
            className="pixel-btn"
            onClick={() => connectToRoom(roomInput)}
            disabled={!roomInput.trim()}
          >
            JOIN ROOM
          </button>
        </div>
      ) : (
        <>
          {/* Coins, Score & Result Bar */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div className="stat-grid">
              <div className="stat-box">
                <div className="stat-label">COINS</div>
                <div className="stat-value">{gameState.coins}</div>
              </div>
              <div className="stat-box">
                <div className="stat-label">SCORE</div>
                <div className="stat-value" style={{ color: 'var(--accent-mint)' }}>
                  {gameState.score}
                </div>
              </div>
            </div>

            <div
              style={{
                minHeight: 38,
                background: '#17102c',
                border: '2px solid #41376b',
                borderRadius: 8,
                padding: '6px 10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                textAlign: 'center',
                fontSize: 18,
              }}
            >
              {connStatus === 'RECONNECTING' ? (
                <span style={{ color: 'var(--accent-yellow)' }}>
                  Connection lost. Reconnecting...
                </span>
              ) : resultBanner ? (
                resultBanner.success ? (
                  <span style={{ color: '#4ade80' }}>
                    CAUGHT {resultBanner.plushieName}! +{resultBanner.points} PTS
                  </span>
                ) : (
                  <span style={{ color: '#f87171' }}>MISSED! Try again!</span>
                )
              ) : gameState.coins < gameState.costPerPlay ? (
                <span style={{ color: '#f87171' }}>OUT OF COINS! Add coins on Display.</span>
              ) : (
                <span style={{ color: 'var(--text-muted)' }}>
                  STATE: <strong style={{ color: '#fff' }}>{gameState.phase}</strong>
                </span>
              )}
            </div>
          </div>

          {/* Large Touch Joystick */}
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
            <div
              ref={joystickRef}
              className="joystick-zone"
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUpOrCancel}
              onPointerCancel={handlePointerUpOrCancel}
              style={{ opacity: canMove ? 1 : 0.45 }}
            >
              <div
                className="joystick-knob"
                style={{
                  transform: `translate(${knobOffset.x}px, ${knobOffset.y}px)`,
                }}
              />
            </div>
            <div style={{ fontSize: 16, color: 'var(--text-muted)' }}>
              DRAG JOYSTICK TO AIM (X / DEPTH)
            </div>
          </div>

          {/* Action Buttons */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <button
              className={`grab-btn ${grabPressed ? 'pressed' : ''}`}
              disabled={!canGrab}
              onClick={handleGrab}
            >
              GRAB!
            </button>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
              <button
                className="pixel-btn mint"
                disabled={!isConnected}
                onClick={handleStart}
              >
                START
              </button>
              <button className="pixel-btn secondary" onClick={handleDisconnect}>
                DISCONNECT
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
};
