import React, { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ConnectionStatus,
  GamePhase,
  GameSyncState,
  GrabResultPayload,
  ServerToClientMessage,
} from '../../shared/protocol.ts';
import { PLUSHIE_CATALOG, RARITY_CONFIG } from '../config/plushies.ts';
import { audioManager } from '../game/AudioManager.ts';
import { CollectionManager } from '../game/CollectionManager.ts';
import { ClawCanvas, type GameEngineHandle } from './ClawCanvas.tsx';
import { PlushieSprite } from './PlushieSprite.tsx';

const COST_PER_PLAY = 1;

function getWsUrl(): string {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}/ws`;
}

export const GameDisplay: React.FC = () => {
  const collectionMgrRef = useRef<CollectionManager>(new CollectionManager());
  const engineRef = useRef<GameEngineHandle | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const [roomId, setRoomId] = useState<string>('');
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [controllerUrl, setControllerUrl] = useState<string>('');
  const [connStatus, setConnStatus] = useState<ConnectionStatus>('WAITING');
  const [phase, setPhase] = useState<GamePhase>('WAITING_FOR_PLAYER');

  const [coins, setCoins] = useState<number>(() => collectionMgrRef.current.getCoins());
  const [score, setScore] = useState<number>(() => collectionMgrRef.current.getScore());
  const [collection, setCollection] = useState<Record<string, number>>(() =>
    collectionMgrRef.current.getCollection()
  );
  const [lastResult, setLastResult] = useState<GrabResultPayload | null>(null);
  const [showResultBanner, setShowResultBanner] = useState(false);

  const [muted, setMuted] = useState(false);
  const [bgmOn, setBgmOn] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [collectionOpen, setCollectionOpen] = useState(false);

  const roomIdRef = useRef(roomId);
  roomIdRef.current = roomId;

  const coinsRef = useRef(coins);
  coinsRef.current = coins;
  const scoreRef = useRef(score);
  scoreRef.current = score;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const lastResultRef = useRef(lastResult);
  lastResultRef.current = lastResult;

  const sendWs = useCallback((payload: unknown) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }, []);

  const syncGameState = useCallback(
    (override?: Partial<GameSyncState>) => {
      if (!roomIdRef.current) return;
      const state: GameSyncState = {
        phase: override?.phase ?? phaseRef.current,
        coins: override?.coins ?? coinsRef.current,
        score: override?.score ?? scoreRef.current,
        costPerPlay: COST_PER_PLAY,
        collectedCount:
          override?.collectedCount ?? collectionMgrRef.current.getTotalCollectedCount(),
        lastResult:
          override?.lastResult !== undefined ? override.lastResult : lastResultRef.current,
      };
      sendWs({
        type: 'game:state',
        roomId: roomIdRef.current,
        state,
      });
    },
    [sendWs]
  );

  const fetchQrForRoom = useCallback(async (id: string) => {
    try {
      const res = await fetch(
        `/api/qr?room=${encodeURIComponent(id)}&clientHost=${encodeURIComponent(window.location.host)}`
      );
      if (!res.ok) return;
      const data = (await res.json()) as { url: string; dataUrl: string };
      setQrDataUrl(data.dataUrl);
      setControllerUrl(data.url);
    } catch {
      // Ignore transient network errors
    }
  }, []);

  const createRoom = useCallback(() => {
    audioManager.unlock();
    setConnStatus('WAITING');
    sendWs({ type: 'host:create_room' });
  }, [sendWs]);

  // Connect WebSocket on mount
  useEffect(() => {
    let closed = false;
    let reconnectTimer: number | null = null;
    let heartbeatTimer: number | null = null;

    const connect = () => {
      if (closed) return;
      const ws = new WebSocket(getWsUrl());
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(JSON.stringify({ type: 'host:create_room' }));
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
          case 'room:created':
            setRoomId(msg.roomId);
            setConnStatus(msg.connectionStatus);
            fetchQrForRoom(msg.roomId);
            break;
          case 'room:player_connected':
            setConnStatus('CONNECTED');
            engineRef.current?.onControllerConnected();
            break;
          case 'room:player_disconnected':
            setConnStatus('DISCONNECTED');
            engineRef.current?.onControllerDisconnected();
            break;
          case 'room:expired':
            setConnStatus('ROOM_EXPIRED');
            engineRef.current?.onControllerDisconnected();
            break;
          case 'game:input':
            engineRef.current?.applyInput(msg.x, msg.y);
            break;
          case 'game:grab_started':
            engineRef.current?.triggerGrab();
            break;
          case 'game:start_requested':
            engineRef.current?.startRound();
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
        if (!closed) {
          setConnStatus('RECONNECTING');
          reconnectTimer = window.setTimeout(connect, 2000);
        }
      };
    };

    connect();

    return () => {
      closed = true;
      if (heartbeatTimer !== null) window.clearInterval(heartbeatTimer);
      if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [fetchQrForRoom]);

  // Keep controller synced whenever phase, coins, or score changes
  useEffect(() => {
    syncGameState();
  }, [phase, coins, score, syncGameState]);

  const handleSpendCoin = useCallback((): boolean => {
    const ok = collectionMgrRef.current.spendCoins(COST_PER_PLAY);
    if (!ok) return false;
    const nextCoins = collectionMgrRef.current.getCoins();
    setCoins(nextCoins);
    return true;
  }, []);

  const handleGrabComplete = useCallback(
    (raw: Omit<GrabResultPayload, 'coinsRemaining' | 'totalScore'>) => {
      if (raw.success && raw.plushieId) {
        collectionMgrRef.current.recordCatch(raw.plushieId, raw.points);
        setScore(collectionMgrRef.current.getScore());
        setCollection(collectionMgrRef.current.getCollection());
      }
      const payload: GrabResultPayload = {
        ...raw,
        coinsRemaining: collectionMgrRef.current.getCoins(),
        totalScore: collectionMgrRef.current.getScore(),
      };
      setLastResult(payload);
      setShowResultBanner(true);
      window.setTimeout(() => setShowResultBanner(false), 2100);

      if (roomIdRef.current) {
        sendWs({
          type: 'game:grab_result',
          roomId: roomIdRef.current,
          result: payload,
        });
      }
      syncGameState({
        lastResult: payload,
        coins: payload.coinsRemaining,
        score: payload.totalScore,
        collectedCount: collectionMgrRef.current.getTotalCollectedCount(),
      });
    },
    [sendWs, syncGameState]
  );

  const handlePhaseChange = useCallback((nextPhase: GamePhase) => {
    setPhase(nextPhase);
  }, []);

  const handleAddCoins = () => {
    audioManager.unlock();
    audioManager.playCoinInserted();
    const next = collectionMgrRef.current.addCoins(5);
    setCoins(next);
    if (phase === 'GAME_OVER') {
      engineRef.current?.startRound();
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    audioManager.setMuted(next);
  };

  const handleToggleBgm = () => {
    audioManager.unlock();
    const next = audioManager.toggleBgm();
    setBgmOn(next);
  };

  const statusDotClass =
    connStatus === 'CONNECTED'
      ? 'connected'
      : connStatus === 'WAITING' || connStatus === 'CONNECTING' || connStatus === 'RECONNECTING'
      ? 'waiting'
      : 'disconnected';

  const statusLabel =
    connStatus === 'WAITING'
      ? 'WAITING FOR PLAYER'
      : connStatus === 'CONNECTED'
      ? 'PLAYER CONNECTED'
      : connStatus;

  const totalCollected = Object.values(collection).reduce((s, n) => s + n, 0);

  // Close mobile modals on Escape
  useEffect(() => {
    if (!settingsOpen && !collectionOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSettingsOpen(false);
        setCollectionOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsOpen, collectionOpen]);

  return (
    <div className="display-shell" onClick={() => audioManager.unlock()}>
      {/* MOBILE TOP BAR (visible <= 820px) */}
      <header className="mobile-topbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <span className={`status-dot ${statusDotClass}`} title={statusLabel} />
          <div className="mobile-stat-pill">
            <span style={{ color: 'var(--text-muted)' }}>C:</span>
            <span style={{ color: 'var(--accent-yellow)' }}>{coins}</span>
            <span style={{ color: 'var(--text-muted)', marginLeft: 4 }}>S:</span>
            <span style={{ color: 'var(--accent-mint)' }}>{score}</span>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <button
            className="pixel-btn mint"
            style={{ padding: '7px 9px', fontSize: 9 }}
            onClick={() => {
              setSettingsOpen(false);
              setCollectionOpen(true);
            }}
            aria-expanded={collectionOpen}
            aria-label="Open collection"
          >
            PRIZES {Object.keys(collection).length}/16
          </button>
          <button
            className="pixel-btn secondary"
            style={{ padding: '7px 9px', fontSize: 9 }}
            onClick={() => {
              setCollectionOpen(false);
              setSettingsOpen(true);
            }}
            aria-expanded={settingsOpen}
            aria-label="Open settings"
          >
            SETTINGS
          </button>
        </div>
      </header>

      {/* LEFT PANEL / MOBILE SETTINGS MODAL: Room, QR, Stats, Controls */}
      <div
        className={`mobile-modal-backdrop ${settingsOpen ? 'is-open' : ''}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) setSettingsOpen(false);
        }}
      >
        <aside className="side-panel settings-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="pixel-font" style={{ fontSize: 12, color: 'var(--accent-pink)' }}>
              PLUSHIE GRAB
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="pixel-font" style={{ fontSize: 9, color: 'var(--text-muted)' }}>
                {phase}
              </span>
              <button
                className="pixel-btn mobile-only-close"
                style={{ padding: '5px 8px', fontSize: 9 }}
                onClick={() => setSettingsOpen(false)}
                aria-label="Close settings"
              >
                ✕
              </button>
            </div>
          </div>

        <div className="status-pill">
          <span className={`status-dot ${statusDotClass}`} />
          <span>{statusLabel}</span>
        </div>

        <div className="stat-grid">
          <div className="stat-box">
            <div className="stat-label">COINS</div>
            <div className="stat-value">{coins}</div>
          </div>
          <div className="stat-box">
            <div className="stat-label">SCORE</div>
            <div className="stat-value" style={{ color: 'var(--accent-mint)' }}>
              {score}
            </div>
          </div>
        </div>

        {/* QR & Room Connection Box */}
        <div
          style={{
            background: '#17102c',
            border: '2px solid #41376b',
            borderRadius: 10,
            padding: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div className="pixel-font" style={{ fontSize: 9, color: 'var(--text-muted)' }}>
            PHONE CONTROLLER
          </div>
          <div className="room-code-box">{roomId || '------'}</div>
          {qrDataUrl && (
            <div className="qr-card">
              <img
                src={qrDataUrl}
                alt="Scan to open Plushie Grab controller"
                style={{ width: '100%', maxWidth: 156, height: 'auto', aspectRatio: '1 / 1', display: 'block' }}
              />
              <span
                style={{
                  color: '#1e1b4b',
                  fontSize: 12,
                  fontWeight: 700,
                  wordBreak: 'break-all',
                  textAlign: 'center',
                }}
              >
                {controllerUrl}
              </span>
            </div>
          )}
          <div style={{ fontSize: 16, lineHeight: 1.25, color: 'var(--text-muted)' }}>
            1. Connect phone to the same Wi-Fi.
            <br />
            2. Scan QR or open URL & enter Room ID.
            <br />
            3. Use Joystick + GRAB on your phone!
          </div>
          <button className="pixel-btn secondary" onClick={createRoom}>
            CREATE ROOM
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button className="pixel-btn mint" onClick={handleAddCoins}>
            +5 COINS
          </button>
          <button
            className="pixel-btn"
            onClick={() => engineRef.current?.resetCabinet()}
          >
            REFILL
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <button className="pixel-btn secondary" onClick={handleToggleMute}>
            {muted ? 'UNMUTE' : 'MUTE SFX'}
          </button>
          <button className="pixel-btn secondary" onClick={handleToggleBgm}>
            {bgmOn ? 'BGM: ON' : 'BGM: OFF'}
          </button>
        </div>
        </aside>
      </div>

      {/* CENTER: 9:16 Pixel-Art Claw Machine */}
      <main className="cabinet-stage">
        <ClawCanvas
          coins={coins}
          costPerPlay={COST_PER_PLAY}
          score={score}
          onSpendCoin={handleSpendCoin}
          onGrabComplete={handleGrabComplete}
          onPhaseChange={handlePhaseChange}
          engineRef={engineRef}
        />

        {showResultBanner && lastResult && (
          <div className="result-banner">
            {lastResult.success && lastResult.plushieId ? (
              <>
                <div
                  className="pixel-font"
                  style={{ fontSize: 12, color: 'var(--accent-yellow)', marginBottom: 8 }}
                >
                  CATCH SUCCESS!
                </div>
                <div style={{ display: 'flex', justifyContent: 'center', margin: '6px 0' }}>
                  <PlushieSprite plushieId={lastResult.plushieId} size={76} />
                </div>
                <div className="pixel-font" style={{ fontSize: 11, marginBottom: 6 }}>
                  {lastResult.plushieName}
                </div>
                {lastResult.rarity && (
                  <span
                    className="pixel-font"
                    style={{
                      fontSize: 8,
                      padding: '3px 8px',
                      borderRadius: 6,
                      background: RARITY_CONFIG[lastResult.rarity].bg,
                      color: RARITY_CONFIG[lastResult.rarity].color,
                      border: `1px solid ${RARITY_CONFIG[lastResult.rarity].color}`,
                    }}
                  >
                    {RARITY_CONFIG[lastResult.rarity].label}
                  </span>
                )}
                <div
                  className="pixel-font"
                  style={{ fontSize: 12, color: 'var(--accent-mint)', marginTop: 8 }}
                >
                  +{lastResult.points} PTS
                </div>
              </>
            ) : (
              <>
                <div
                  className="pixel-font"
                  style={{ fontSize: 12, color: '#f87171', marginBottom: 6 }}
                >
                  SO CLOSE!
                </div>
                <div style={{ fontSize: 20, color: 'var(--text-muted)' }}>
                  The claw missed! Try aiming right over the center.
                </div>
              </>
            )}
          </div>
        )}
      </main>

      {/* RIGHT PANEL / MOBILE COLLECTION MODAL: Plushie Collection */}
      <div
        className={`mobile-modal-backdrop ${collectionOpen ? 'is-open' : ''}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) setCollectionOpen(false);
        }}
      >
        <aside className="side-panel">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <span className="pixel-font" style={{ fontSize: 11, color: 'var(--accent-yellow)' }}>
              COLLECTION
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="pixel-font" style={{ fontSize: 10, color: 'var(--accent-mint)' }}>
                {Object.keys(collection).length}/16 ({totalCollected})
              </span>
              <button
                className="pixel-btn mobile-only-close"
                style={{ padding: '5px 8px', fontSize: 9 }}
                onClick={() => setCollectionOpen(false)}
                aria-label="Close collection"
              >
                ✕
              </button>
            </div>
          </div>

        <div className="collection-grid">
          {PLUSHIE_CATALOG.map((p) => {
            const count = collection[p.id] || 0;
            const rarityStyle = RARITY_CONFIG[p.rarity];
            return (
              <div
                key={p.id}
                className={`collection-slot ${count > 0 ? 'owned' : ''}`}
                title={`${p.name} (${p.rarity}) - ${p.points} pts`}
              >
                {count > 0 && <span className="collection-count">x{count}</span>}
                <PlushieSprite plushieId={p.id} size={46} dimmed={count === 0} />
                <span
                  className="pixel-font"
                  style={{
                    fontSize: 6,
                    color: count > 0 ? rarityStyle.color : '#64748b',
                    marginTop: 2,
                    textAlign: 'center',
                  }}
                >
                  {p.rarity.slice(0, 4).toUpperCase()}
                </span>
              </div>
            );
          })}
        </div>

        <div
          style={{
            background: '#150e28',
            border: '2px solid #41376b',
            borderRadius: 8,
            padding: 10,
            fontSize: 16,
            lineHeight: 1.3,
            color: 'var(--text-muted)',
          }}
        >
          <div className="pixel-font" style={{ fontSize: 9, color: '#fff', marginBottom: 6 }}>
            RARITY TIERS
          </div>
          {(['Common', 'Uncommon', 'Rare', 'Epic', 'Legendary'] as const).map((r) => (
            <div
              key={r}
              style={{ display: 'flex', justifyContent: 'space-between', color: RARITY_CONFIG[r].color }}
            >
              <span>{r}</span>
              <span>{PLUSHIE_CATALOG.find((x) => x.rarity === r)?.points}+ pts</span>
            </div>
          ))}
        </div>
        </aside>
      </div>
    </div>
  );
};
