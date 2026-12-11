import React, { useEffect, useRef } from 'react';
import type { GamePhase, GrabResultPayload } from '../../shared/protocol.ts';
import { audioManager } from '../game/AudioManager.ts';
import {
  ClawController,
  PLAYFIELD_METRICS,
  nyToDepthScale,
  nyToFloorY,
  nxToScreenX,
} from '../game/ClawController.ts';
import { GameStateMachine } from '../game/GameState.ts';
import { GrabSystem } from '../game/GrabSystem.ts';
import { PlushieManager, type PlushieInstance } from '../game/PlushieManager.ts';

export interface GameEngineHandle {
  applyInput: (x: number, y: number) => void;
  triggerGrab: () => void;
  startRound: () => void;
  onControllerDisconnected: () => void;
  onControllerConnected: () => void;
  resetCabinet: () => void;
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
}

interface ClawCanvasProps {
  coins: number;
  costPerPlay: number;
  score: number;
  onSpendCoin: () => boolean;
  onGrabComplete: (result: Omit<GrabResultPayload, 'coinsRemaining' | 'totalScore'>) => void;
  onPhaseChange: (phase: GamePhase) => void;
  engineRef: React.MutableRefObject<GameEngineHandle | null>;
}

const SPARKLE_COLORS = ['#ffd166', '#ff6b9d', '#6fffe9', '#ffffff', '#c084fc'];

export const ClawCanvas: React.FC<ClawCanvasProps> = ({
  coins,
  costPerPlay,
  score,
  onSpendCoin,
  onGrabComplete,
  onPhaseChange,
  engineRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const coinsRef = useRef(coins);
  const scoreRef = useRef(score);
  const costRef = useRef(costPerPlay);
  coinsRef.current = coins;
  scoreRef.current = score;
  costRef.current = costPerPlay;

  const callbacksRef = useRef({ onSpendCoin, onGrabComplete, onPhaseChange });
  callbacksRef.current = { onSpendCoin, onGrabComplete, onPhaseChange };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const plushieImg = new Image();
    plushieImg.src = '/assets/thu.png';
    const clawImg = new Image();
    clawImg.src = '/assets/claw.png';

    const stateMachine = new GameStateMachine();
    stateMachine.force('WAITING_FOR_PLAYER');

    const claw = new ClawController();
    const plushieManager = new PlushieManager();
    plushieManager.spawnInitial(14);
    const grabSystem = new GrabSystem();

    const particles: Particle[] = [];
    let grabbedPlushie: PlushieInstance | null = null;
    let willSlip = false;
    let slippedAlready = false;
    let phaseTimer = 0;
    let awardClaimedThisTurn = false;
    let lastReportedPhase: GamePhase = stateMachine.phase;

    const setPhase = (next: GamePhase) => {
      if (stateMachine.transition(next)) {
        if (lastReportedPhase !== next) {
          lastReportedPhase = next;
          callbacksRef.current.onPhaseChange(next);
        }
      }
    };

    const spawnSparkles = (cx: number, cy: number, count = 20) => {
      for (let i = 0; i < count; i++) {
        const angle = (Math.PI * 2 * i) / count + Math.random() * 0.4;
        const speed = 55 + Math.random() * 110;
        particles.push({
          x: cx,
          y: cy,
          vx: Math.cos(angle) * speed,
          vy: Math.sin(angle) * speed - 40,
          life: 0.7 + Math.random() * 0.5,
          maxLife: 1.2,
          color: SPARKLE_COLORS[i % SPARKLE_COLORS.length],
          size: 3 + Math.floor(Math.random() * 3),
        });
      }
    };

    const beginGrabSequence = () => {
      if (!stateMachine.canGrab()) return;
      if (coinsRef.current < costRef.current) {
        setPhase('GAME_OVER');
        return;
      }
      if (!callbacksRef.current.onSpendCoin()) {
        setPhase('GAME_OVER');
        return;
      }

      claw.stopImmediately();
      grabbedPlushie = null;
      willSlip = false;
      slippedAlready = false;
      awardClaimedThisTurn = false;
      phaseTimer = 0;

      audioManager.playCoinInserted();
      claw.setAnimation('opening', false, 14);
      setPhase('CLOSING'); // lowering + preparing to grab
    };

    engineRef.current = {
      applyInput(x: number, y: number) {
        if (!stateMachine.canAcceptMovement()) return;
        claw.setInput(x, y);
        if (Math.abs(x) > 0.08 || Math.abs(y) > 0.08) {
          if (stateMachine.phase === 'READY') {
            setPhase('MOVING');
          }
          audioManager.playMoveTick();
        }
      },
      triggerGrab() {
        beginGrabSequence();
      },
      startRound() {
        if (
          stateMachine.phase === 'WAITING_FOR_PLAYER' ||
          stateMachine.phase === 'RESULT' ||
          stateMachine.phase === 'GAME_OVER' ||
          stateMachine.phase === 'IDLE'
        ) {
          if (coinsRef.current < costRef.current) {
            setPhase('GAME_OVER');
          } else {
            plushieManager.replenishTo(14);
            setPhase('READY');
          }
        }
      },
      onControllerDisconnected() {
        claw.stopImmediately();
        if (
          stateMachine.phase === 'READY' ||
          stateMachine.phase === 'MOVING' ||
          stateMachine.phase === 'RESULT'
        ) {
          setPhase('DISCONNECTED');
        }
      },
      onControllerConnected() {
        claw.stopImmediately();
        if (
          stateMachine.phase === 'WAITING_FOR_PLAYER' ||
          stateMachine.phase === 'DISCONNECTED' ||
          stateMachine.phase === 'IDLE'
        ) {
          if (coinsRef.current < costRef.current) {
            setPhase('GAME_OVER');
          } else {
            setPhase('READY');
          }
        }
      },
      resetCabinet() {
        claw.stopImmediately();
        claw.nx = 0.5;
        claw.ny = 0.5;
        claw.dropProgress = 0;
        claw.setAnimation('idle', true, 10);
        grabbedPlushie = null;
        plushieManager.spawnInitial(14);
        if (stateMachine.phase !== 'WAITING_FOR_PLAYER') {
          setPhase('READY');
        }
      },
    };

    let rafId = 0;
    let lastTime = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;

      // Update game logic
      const phase = stateMachine.phase;
      phaseTimer += dt;

      if (phase === 'READY' || phase === 'MOVING') {
        claw.setAnimation('idle', true, 8);
        const moving = claw.updateMovement(dt);
        if (!moving && phase === 'MOVING') {
          setPhase('READY');
        }
      } else if (phase === 'CLOSING') {
        // Lower claw down to pit
        claw.dropProgress = Math.min(1, claw.dropProgress + dt * 1.65);
        if (claw.dropProgress >= 1) {
          claw.setAnimation('closing', false, 14);
          audioManager.playClawClose();
          const evaluation = grabSystem.evaluateGrab(claw, plushieManager);
          grabbedPlushie = evaluation.plushie;
          willSlip = evaluation.willSlip;
          if (grabbedPlushie) {
            grabbedPlushie.state = 'GRABBED';
          }
          phaseTimer = 0;
          setPhase('GRABBING');
        }
      } else if (phase === 'GRABBING') {
        if (claw.animDone || phaseTimer > 0.45) {
          if (grabbedPlushie) {
            grabbedPlushie.state = 'LIFTING';
            claw.setAnimation('lift', true, 10);
            audioManager.playGrabSuccess();
          } else {
            claw.setAnimation('shake', false, 12);
            audioManager.playGrabFailed();
          }
          phaseTimer = 0;
          setPhase('LIFTING');
        }
      } else if (phase === 'LIFTING') {
        claw.dropProgress = Math.max(0, claw.dropProgress - dt * 1.25);

        // If carrying a plushie that slips mid-lift
        if (grabbedPlushie && willSlip && !slippedAlready && claw.dropProgress < 0.48) {
          slippedAlready = true;
          grabbedPlushie.state = 'IDLE';
          grabbedPlushie.nx = claw.nx;
          grabbedPlushie.ny = claw.ny;
          plushieManager.syncPositionsFromNormalized(grabbedPlushie);
          plushieManager.bumpPlushie(grabbedPlushie, 3.2);
          grabbedPlushie = null;
          claw.setAnimation('shake', false, 12);
          audioManager.playGrabFailed();
        }

        if (grabbedPlushie) {
          grabbedPlushie.state = 'CARRIED';
          const { gripX, gripY } = claw.getScreenPosition();
          grabbedPlushie.screenX = gripX;
          grabbedPlushie.screenY = gripY + grabbedPlushie.height * 0.46;
          grabbedPlushie.nx = claw.nx;
          grabbedPlushie.ny = claw.ny;
          grabbedPlushie.tiltAngle = claw.swayAngle * 1.6;
        }

        if (claw.dropProgress <= 0) {
          if (grabbedPlushie) {
            phaseTimer = 0;
            setPhase('RETURNING');
          } else {
            // Missed or slipped: show result and return to READY
            if (!awardClaimedThisTurn) {
              awardClaimedThisTurn = true;
              callbacksRef.current.onGrabComplete({
                success: false,
                points: 0,
              });
            }
            claw.setAnimation('idle', true, 8);
            phaseTimer = 0;
            setPhase('RESULT');
          }
        }
      } else if (phase === 'RETURNING') {
        // Move claw smoothly toward prize chute
        const dx = PLAYFIELD_METRICS.CHUTE_NX - claw.nx;
        const dy = PLAYFIELD_METRICS.CHUTE_NY - claw.ny;
        const dist = Math.hypot(dx, dy);
        const returnSpeed = 0.55;

        if (dist > 0.015) {
          const stepDist = Math.min(dist, returnSpeed * dt);
          claw.nx += (dx / dist) * stepDist;
          claw.ny += (dy / dist) * stepDist;
          claw.swayAngle = -(dx / dist) * 0.08;
        } else {
          claw.nx = PLAYFIELD_METRICS.CHUTE_NX;
          claw.ny = PLAYFIELD_METRICS.CHUTE_NY;
          claw.swayAngle = 0;
          claw.setAnimation('release', false, 12);
          if (grabbedPlushie) {
            grabbedPlushie.state = 'RELEASED';
            grabbedPlushie.fallVelY = 40;
            audioManager.playPrizeFalling();
          }
          phaseTimer = 0;
          setPhase('RELEASING');
        }

        if (grabbedPlushie) {
          const { gripX, gripY } = claw.getScreenPosition();
          grabbedPlushie.screenX = gripX;
          grabbedPlushie.screenY = gripY + grabbedPlushie.height * 0.46;
          grabbedPlushie.nx = claw.nx;
          grabbedPlushie.ny = claw.ny;
          grabbedPlushie.tiltAngle = claw.swayAngle * 1.4;
        }
      } else if (phase === 'RELEASING') {
        if (claw.animDone || phaseTimer > 0.55) {
          if (!awardClaimedThisTurn && grabbedPlushie) {
            awardClaimedThisTurn = true;
            const won = grabbedPlushie;
            spawnSparkles(
              nxToScreenX(PLAYFIELD_METRICS.CHUTE_NX),
              nyToFloorY(PLAYFIELD_METRICS.CHUTE_NY) - 30,
              24
            );
            audioManager.playCollectionReward();
            callbacksRef.current.onGrabComplete({
              success: true,
              plushieId: won.def.id,
              plushieName: won.def.name,
              rarity: won.def.rarity,
              points: won.def.points,
            });
          }
          grabbedPlushie = null;
          claw.setAnimation('idle', true, 8);
          phaseTimer = 0;
          setPhase('RESULT');
        }
      } else if (phase === 'RESULT') {
        if (phaseTimer > 2.2) {
          plushieManager.replenishTo(14);
          if (coinsRef.current < costRef.current) {
            setPhase('GAME_OVER');
          } else {
            setPhase('READY');
          }
        }
      }

      const isShaking =
        phase === 'LIFTING' && grabbedPlushie !== null && willSlip && claw.dropProgress < 0.72;
      claw.updateAnimation(dt, isShaking);
      plushieManager.update(dt);

      // Update particles
      for (let i = particles.length - 1; i >= 0; i--) {
        const pt = particles[i];
        pt.x += pt.vx * dt;
        pt.y += pt.vy * dt;
        pt.vy += 180 * dt;
        pt.life -= dt;
        if (pt.life <= 0) {
          particles.splice(i, 1);
        }
      }

      // --- RENDER ---
      renderCabinet(
        ctx,
        now,
        claw,
        plushieManager,
        clawImg,
        plushieImg,
        particles,
        coinsRef.current,
        scoreRef.current,
        stateMachine.phase
      );

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);

    return () => {
      cancelAnimationFrame(rafId);
      engineRef.current = null;
    };
  }, [engineRef]);

  return (
    <canvas
      ref={canvasRef}
      width={PLAYFIELD_METRICS.WIDTH}
      height={PLAYFIELD_METRICS.HEIGHT}
      className="cabinet-canvas"
    />
  );
};

function renderCabinet(
  ctx: CanvasRenderingContext2D,
  now: number,
  claw: ClawController,
  plushieManager: PlushieManager,
  clawImg: HTMLImageElement,
  plushieImg: HTMLImageElement,
  particles: Particle[],
  coins: number,
  score: number,
  phase: GamePhase
): void {
  const W = PLAYFIELD_METRICS.WIDTH;
  const H = PLAYFIELD_METRICS.HEIGHT;
  ctx.imageSmoothingEnabled = false;

  // 1. Outer arcade frame
  ctx.fillStyle = '#ff6b9d';
  ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#c9184a';
  ctx.fillRect(6, 6, W - 12, H - 12);

  // 2. Top Marquee (y: 8..84)
  ctx.fillStyle = '#241744';
  ctx.fillRect(14, 12, W - 28, 70);
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 12, W - 28, 70);

  // Blinking marquee bulbs
  const blinkPhase = Math.floor(now / 300) % 2;
  for (let bx = 22; bx <= W - 22; bx += 18) {
    const lit = ((bx / 18) | 0) % 2 === blinkPhase;
    ctx.fillStyle = lit ? '#ffd166' : '#59428a';
    ctx.fillRect(bx - 2, 16, 4, 4);
    ctx.fillRect(bx - 2, 74, 4, 4);
  }

  ctx.fillStyle = '#ff9ebb';
  ctx.font = 'bold 17px "Press Start 2P", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('PLUSHIE GRAB', W / 2, 49);
  ctx.fillStyle = '#6fffe9';
  ctx.font = '9px "Press Start 2P", monospace';
  ctx.fillText('GRAB • COLLECT • CUDDLE', W / 2, 66);

  // 3. Glass Playfield Background (y: 88..500)
  const grad = ctx.createLinearGradient(0, 88, 0, 500);
  grad.addColorStop(0, '#1c1638');
  grad.addColorStop(0.7, '#2d225a');
  grad.addColorStop(1, '#3b2c73');
  ctx.fillStyle = grad;
  ctx.fillRect(20, 88, W - 40, 412);

  // Back wall cute pixel stars
  ctx.fillStyle = 'rgba(255, 255, 255, 0.25)';
  const starCoords = [
    [52, 132],
    [112, 162],
    [186, 124],
    [255, 152],
    [302, 128],
    [82, 224],
    [224, 210],
    [292, 240],
  ];
  for (const [sx, sy] of starCoords) {
    ctx.fillRect(sx, sy, 3, 3);
  }

  // Pit floor perspective trapezoid
  ctx.fillStyle = '#4a3880';
  ctx.beginPath();
  ctx.moveTo(32, PLAYFIELD_METRICS.PIT_BACK_Y - 10);
  ctx.lineTo(W - 32, PLAYFIELD_METRICS.PIT_BACK_Y - 10);
  ctx.lineTo(W - 20, 500);
  ctx.lineTo(20, 500);
  ctx.closePath();
  ctx.fill();

  // Floor checker stripes
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.lineWidth = 1;
  for (let row = 0; row <= 4; row++) {
    const y = PLAYFIELD_METRICS.PIT_BACK_Y - 10 + row * 26;
    ctx.beginPath();
    ctx.moveTo(24, y);
    ctx.lineTo(W - 24, y);
    ctx.stroke();
  }

  // Front-left Prize Chute box
  ctx.fillStyle = '#150e28';
  ctx.fillRect(28, 418, 72, 76);
  ctx.strokeStyle = '#ffd166';
  ctx.lineWidth = 3;
  ctx.strokeRect(28, 418, 72, 76);
  ctx.fillStyle = '#ffd166';
  ctx.font = '8px "Press Start 2P", monospace';
  ctx.fillText('PRIZE', 64, 434);
  ctx.fillStyle = '#0b0716';
  ctx.fillRect(36, 442, 56, 44);

  // Target reticle on floor when aiming
  if (phase === 'READY' || phase === 'MOVING') {
    const targetX = nxToScreenX(claw.nx);
    const targetY = nyToFloorY(claw.ny);
    const rScale = nyToDepthScale(claw.ny);
    ctx.strokeStyle = 'rgba(111, 255, 233, 0.75)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.ellipse(targetX, targetY - 2, 16 * rScale, 7 * rScale, 0, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 4. Gantry Rail at top
  ctx.fillStyle = '#8b80b5';
  ctx.fillRect(22, PLAYFIELD_METRICS.GANTRY_Y - 6, W - 44, 10);
  ctx.fillStyle = '#d8d2f2';
  ctx.fillRect(22, PLAYFIELD_METRICS.GANTRY_Y - 6, W - 44, 3);

  // Claw carriage on gantry
  const clawPos = claw.getScreenPosition();
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(clawPos.x - 14, PLAYFIELD_METRICS.GANTRY_Y - 10, 28, 16);
  ctx.strokeStyle = '#120b24';
  ctx.lineWidth = 2;
  ctx.strokeRect(clawPos.x - 14, PLAYFIELD_METRICS.GANTRY_Y - 10, 28, 16);

  // 5. Depth-sorted entities: plushies + claw
  const activePlushies = plushieManager.getActivePlushies();
  type RenderItem =
    | { kind: 'plushie'; depth: number; plushie: PlushieInstance }
    | { kind: 'claw'; depth: number };

  const renderQueue: RenderItem[] = activePlushies.map((p) => ({
    kind: 'plushie',
    depth: p.state === 'CARRIED' || p.state === 'RELEASED' ? claw.ny + 0.01 : p.ny,
    plushie: p,
  }));
  renderQueue.push({ kind: 'claw', depth: claw.ny });
  renderQueue.sort((a, b) => a.depth - b.depth);

  for (const item of renderQueue) {
    if (item.kind === 'plushie') {
      const p = item.plushie;
      // Soft ground shadow for IDLE plushies
      if (p.state === 'IDLE') {
        ctx.fillStyle = 'rgba(12, 8, 24, 0.38)';
        ctx.beginPath();
        ctx.ellipse(p.screenX, p.screenY - 2, p.width * 0.36, 5 * p.scale, 0, 0, Math.PI * 2);
        ctx.fill();
      }
      if (plushieImg.complete && plushieImg.naturalWidth > 0) {
        ctx.save();
        ctx.globalAlpha = p.opacity;
        ctx.translate(p.screenX, p.screenY);
        ctx.rotate(p.tiltAngle);
        ctx.drawImage(
          plushieImg,
          p.def.sprite.x,
          p.def.sprite.y,
          p.def.sprite.w,
          p.def.sprite.h,
          -p.width / 2,
          -p.height,
          p.width,
          p.height
        );
        ctx.restore();
      }
    } else {
      // Draw steel cable from gantry to claw mount
      ctx.strokeStyle = '#cbd5e1';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(clawPos.x, PLAYFIELD_METRICS.GANTRY_Y + 6);
      ctx.lineTo(clawPos.x, clawPos.mountY + 4);
      ctx.stroke();

      // Draw claw sprite frame with exact top-mount pivot
      if (clawImg.complete && clawImg.naturalWidth > 0) {
        const frame = claw.getCurrentFrame();
        const scale = claw.getRenderScale();
        const drawW = frame.w * scale;
        const drawH = frame.h * scale;
        const pivotX = frame.mountCx * scale;

        ctx.save();
        ctx.translate(clawPos.x, clawPos.mountY);
        ctx.rotate(claw.swayAngle);
        ctx.drawImage(
          clawImg,
          frame.x,
          frame.y,
          frame.w,
          frame.h,
          -pivotX,
          0,
          drawW,
          drawH
        );
        ctx.restore();
      }
    }
  }

  // 6. Glass shine & cabinet side pillars
  ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.beginPath();
  ctx.moveTo(26, 92);
  ctx.lineTo(74, 92);
  ctx.lineTo(40, 290);
  ctx.lineTo(26, 290);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = '#ff9ebb';
  ctx.lineWidth = 4;
  ctx.strokeRect(20, 88, W - 40, 412);

  // 7. Particles
  for (const pt of particles) {
    ctx.fillStyle = pt.color;
    ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
    ctx.fillRect(pt.x - pt.size / 2, pt.y - pt.size / 2, pt.size, pt.size);
  }
  ctx.globalAlpha = 1;

  // 8. Bottom Cabinet Apron (y: 504..632)
  ctx.fillStyle = '#241744';
  ctx.fillRect(14, 506, W - 28, 120);
  ctx.strokeStyle = '#ff9ebb';
  ctx.lineWidth = 3;
  ctx.strokeRect(14, 506, W - 28, 120);

  // Digital Coin & Score readout on cabinet
  ctx.fillStyle = '#120b24';
  ctx.fillRect(26, 518, 146, 40);
  ctx.fillRect(188, 518, 146, 40);
  ctx.strokeStyle = '#5e548e';
  ctx.lineWidth = 2;
  ctx.strokeRect(26, 518, 146, 40);
  ctx.strokeRect(188, 518, 146, 40);

  ctx.textAlign = 'left';
  ctx.fillStyle = '#b8b2d8';
  ctx.font = '8px "Press Start 2P", monospace';
  ctx.fillText('COINS', 36, 533);
  ctx.fillText('SCORE', 198, 533);

  ctx.fillStyle = '#ffd166';
  ctx.font = '13px "Press Start 2P", monospace';
  ctx.fillText(String(coins).padStart(2, '0'), 36, 551);
  ctx.fillStyle = '#6fffe9';
  ctx.fillText(String(score).padStart(5, '0'), 198, 551);

  // Prize dispenser flap at bottom
  ctx.fillStyle = '#140e24';
  ctx.fillRect(28, 568, 138, 46);
  ctx.strokeStyle = '#ffd166';
  ctx.strokeRect(28, 568, 138, 46);
  ctx.fillStyle = '#ffd166';
  ctx.textAlign = 'center';
  ctx.font = '8px "Press Start 2P", monospace';
  ctx.fillText('PUSH PRIZE DOOR', 97, 595);

  // Decorative coin slot
  ctx.fillStyle = '#140e24';
  ctx.fillRect(216, 572, 92, 38);
  ctx.strokeStyle = '#ff6b9d';
  ctx.strokeRect(216, 572, 92, 38);
  ctx.fillStyle = '#ff9ebb';
  ctx.fillRect(258, 581, 8, 20);
  ctx.fillStyle = '#ffd166';
  ctx.font = '7px "Press Start 2P", monospace';
  ctx.fillText('1 COIN/PLAY', 262, 622);
}
