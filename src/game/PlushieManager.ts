import {
  pickWeightedPlushie,
  type PlushieDefinition,
} from '../config/plushies.ts';
import { nyToDepthScale, nyToFloorY, nxToScreenX } from './ClawController.ts';

export type PlushieState =
  | 'IDLE'
  | 'SELECTED'
  | 'GRABBED'
  | 'LIFTING'
  | 'CARRIED'
  | 'RELEASED'
  | 'COLLECTED';

export interface PlushieInstance {
  uid: string;
  def: PlushieDefinition;
  nx: number; // 0..1 horizontal
  ny: number; // 0..1 depth (0=back, 1=front)
  screenX: number;
  screenY: number; // bottom-center anchor
  scale: number;
  width: number;
  height: number;
  state: PlushieState;
  tiltAngle: number;
  tiltVel: number;
  fallVelY: number;
  fallOffsetY: number;
  opacity: number;
}

export class PlushieManager {
  plushies: PlushieInstance[] = [];
  private uidCounter = 1;

  spawnInitial(count = 14): void {
    this.plushies = [];
    this.replenishTo(count);
  }

  replenishTo(targetCount = 14): void {
    let attempts = 0;
    while (this.getActivePlushies().length < targetCount && attempts < 200) {
      attempts++;
      const nx = 0.08 + Math.random() * 0.84;
      const ny = 0.08 + Math.random() * 0.84;

      // Avoid spawning inside the front-left prize chute
      if (nx < 0.28 && ny > 0.56) continue;

      // Avoid tight stacking on top of existing plushies
      const tooClose = this.getActivePlushies().some((p) => {
        const dx = p.nx - nx;
        const dy = p.ny - ny;
        return Math.hypot(dx, dy) < 0.14;
      });
      if (tooClose && attempts < 140) continue;

      const def = pickWeightedPlushie();
      const baseDrawHeight = 56;
      const aspect = def.sprite.w / def.sprite.h;
      const width = baseDrawHeight * aspect;
      const height = baseDrawHeight;

      const scale = nyToDepthScale(ny);
      const instance: PlushieInstance = {
        uid: `plush_${this.uidCounter++}`,
        def,
        nx,
        ny,
        screenX: nxToScreenX(nx),
        screenY: nyToFloorY(ny),
        scale,
        width: width * scale,
        height: height * scale,
        state: 'IDLE',
        tiltAngle: (Math.random() - 0.5) * 0.08,
        tiltVel: 0,
        fallVelY: 0,
        fallOffsetY: 0,
        opacity: 1,
      };
      this.plushies.push(instance);
    }
  }

  getActivePlushies(): PlushieInstance[] {
    return this.plushies.filter((p) => p.state !== 'COLLECTED');
  }

  syncPositionsFromNormalized(p: PlushieInstance): void {
    p.scale = nyToDepthScale(p.ny);
    const baseDrawHeight = 56;
    const aspect = p.def.sprite.w / p.def.sprite.h;
    p.width = baseDrawHeight * aspect * p.scale;
    p.height = baseDrawHeight * p.scale;
    p.screenX = nxToScreenX(p.nx);
    p.screenY = nyToFloorY(p.ny);
  }

  bumpPlushie(p: PlushieInstance, impulse: number): void {
    p.tiltVel += impulse;
  }

  update(dt: number): void {
    for (const p of this.plushies) {
      if (p.state === 'COLLECTED') continue;

      // Spring-damper for tilt wobble
      const springK = 28;
      const damping = 5.5;
      p.tiltVel += (-springK * p.tiltAngle - damping * p.tiltVel) * dt;
      p.tiltAngle += p.tiltVel * dt;

      if (p.state === 'RELEASED') {
        p.fallVelY += 780 * dt;
        p.screenY += p.fallVelY * dt;
        p.opacity = Math.max(0, p.opacity - dt * 1.4);
        if (p.screenY > 525 || p.opacity <= 0.02) {
          p.state = 'COLLECTED';
        }
      }
    }

    // Remove collected plushies from array
    this.plushies = this.plushies.filter((p) => p.state !== 'COLLECTED');
  }
}
