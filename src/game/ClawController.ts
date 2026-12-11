import { CLAW_ANIMATIONS, type ClawAnimationName, type ClawFrame } from '../config/clawSprites.ts';

export const PLAYFIELD_METRICS = {
  WIDTH: 360,
  HEIGHT: 640,
  GANTRY_Y: 98,
  MIN_X: 58,
  MAX_X: 302,
  PIT_BACK_Y: 392,
  PIT_FRONT_Y: 482,
  CHUTE_NX: 0.1,
  CHUTE_NY: 0.76,
};

export function nxToScreenX(nx: number): number {
  return PLAYFIELD_METRICS.MIN_X + nx * (PLAYFIELD_METRICS.MAX_X - PLAYFIELD_METRICS.MIN_X);
}

export function nyToFloorY(ny: number): number {
  return (
    PLAYFIELD_METRICS.PIT_BACK_Y +
    ny * (PLAYFIELD_METRICS.PIT_FRONT_Y - PLAYFIELD_METRICS.PIT_BACK_Y)
  );
}

export function nyToDepthScale(ny: number): number {
  return 0.8 + ny * 0.24;
}

export class ClawController {
  // Normalized coordinates [0..1]
  nx = 0.5;
  ny = 0.5;
  vx = 0;
  vy = 0;

  // Input vector [-1..1]
  inputX = 0;
  inputY = 0;

  // Vertical drop [0 = top rail, 1 = bottom of pit]
  dropProgress = 0;

  // Animation state
  animName: ClawAnimationName = 'idle';
  animTime = 0;
  animSpeed = 10; // frames per second
  animLoop = true;
  animDone = false;

  // Visual sway & shake
  swayAngle = 0;
  shakeOffsetX = 0;

  private readonly maxSpeed = 0.68; // normalized units per second
  private readonly accel = 4.2;
  private readonly friction = 8.5;

  setInput(x: number, y: number): void {
    this.inputX = Math.max(-1, Math.min(1, x));
    this.inputY = Math.max(-1, Math.min(1, y));
  }

  clearInput(): void {
    this.inputX = 0;
    this.inputY = 0;
  }

  stopImmediately(): void {
    this.inputX = 0;
    this.inputY = 0;
    this.vx = 0;
    this.vy = 0;
  }

  setAnimation(name: ClawAnimationName, loop = true, speed = 11): void {
    if (this.animName !== name) {
      this.animName = name;
      this.animTime = 0;
      this.animDone = false;
    }
    this.animLoop = loop;
    this.animSpeed = speed;
  }

  updateMovement(dt: number): boolean {
    const deadzone = 0.08;
    const ix = Math.abs(this.inputX) < deadzone ? 0 : this.inputX;
    const iy = Math.abs(this.inputY) < deadzone ? 0 : this.inputY;

    if (ix !== 0) {
      this.vx += ix * this.accel * dt;
    } else {
      this.vx -= this.vx * Math.min(1, this.friction * dt);
      if (Math.abs(this.vx) < 0.005) this.vx = 0;
    }

    if (iy !== 0) {
      this.vy += iy * this.accel * dt;
    } else {
      this.vy -= this.vy * Math.min(1, this.friction * dt);
      if (Math.abs(this.vy) < 0.005) this.vy = 0;
    }

    // Clamp velocity
    const speed = Math.hypot(this.vx, this.vy);
    if (speed > this.maxSpeed) {
      this.vx = (this.vx / speed) * this.maxSpeed;
      this.vy = (this.vy / speed) * this.maxSpeed;
    }

    this.nx += this.vx * dt;
    this.ny += this.vy * dt;

    // Clamp to cabinet bounds
    if (this.nx <= 0) {
      this.nx = 0;
      if (this.vx < 0) this.vx = 0;
    } else if (this.nx >= 1) {
      this.nx = 1;
      if (this.vx > 0) this.vx = 0;
    }

    if (this.ny <= 0) {
      this.ny = 0;
      if (this.vy < 0) this.vy = 0;
    } else if (this.ny >= 1) {
      this.ny = 1;
      if (this.vy > 0) this.vy = 0;
    }

    // Subtle sway based on horizontal velocity
    const targetSway = -this.vx * 0.14;
    this.swayAngle += (targetSway - this.swayAngle) * Math.min(1, 10 * dt);

    return Math.abs(this.vx) > 0.01 || Math.abs(this.vy) > 0.01;
  }

  updateAnimation(dt: number, isShaking = false): void {
    const frames = CLAW_ANIMATIONS[this.animName];
    if (!this.animDone) {
      this.animTime += dt * this.animSpeed;
      if (this.animTime >= frames.length) {
        if (this.animLoop) {
          this.animTime %= frames.length;
        } else {
          this.animTime = frames.length - 1;
          this.animDone = true;
        }
      }
    }

    if (isShaking) {
      this.shakeOffsetX = Math.sin(performance.now() * 0.06) * 2.5;
    } else {
      this.shakeOffsetX = 0;
    }
  }

  getCurrentFrame(): ClawFrame {
    const frames = CLAW_ANIMATIONS[this.animName];
    const idx = Math.min(frames.length - 1, Math.max(0, Math.floor(this.animTime)));
    return frames[idx];
  }

  getRenderScale(): number {
    return 0.54 * nyToDepthScale(this.ny);
  }

  getScreenPosition(): { x: number; mountY: number; gripX: number; gripY: number } {
    const x = nxToScreenX(this.nx) + this.shakeOffsetX;
    const topMountY = PLAYFIELD_METRICS.GANTRY_Y + 20;
    const floorY = nyToFloorY(this.ny);
    const scale = this.getRenderScale();
    const bottomMountY = floorY - 78 * scale;
    const mountY = topMountY + this.dropProgress * (bottomMountY - topMountY);

    return {
      x,
      mountY,
      gripX: x,
      gripY: mountY + 86 * scale,
    };
  }
}
