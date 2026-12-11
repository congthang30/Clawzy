import { ClawController } from './ClawController.ts';
import { PlushieManager, type PlushieInstance } from './PlushieManager.ts';

export interface GrabCandidateResult {
  plushie: PlushieInstance | null;
  alignmentScore: number; // 0..1
  willSlip: boolean;
}

export class GrabSystem {
  /**
   * Evaluates collision between the lowered claw grip point and active plushies.
   * Handles:
   * - Out-of-hitbox misses
   * - Multiple overlapping plushies (prefers closest to grip & frontmost depth)
   * - Wall-adjacent plushies (slightly tighter tolerance)
   * - Already-grabbed or released plushies (ignored)
   */
  evaluateGrab(claw: ClawController, plushieManager: PlushieManager): GrabCandidateResult {
    const { gripX, gripY } = claw.getScreenPosition();
    const active = plushieManager.getActivePlushies();

    let best: PlushieInstance | null = null;
    let bestScore = -1;

    for (const p of active) {
      if (p.state !== 'IDLE') continue;

      // Depth check: claw ny must be close enough to plushie ny
      const depthDiff = Math.abs(claw.ny - p.ny);
      if (depthDiff > 0.24) continue;

      // Plushie hitbox center is ~52% up from bottom-center anchor (screenX, screenY)
      const centerX = p.screenX;
      const centerY = p.screenY - p.height * 0.52;

      const rx = p.width * 0.48;
      const ry = p.height * 0.52;

      const dx = (gripX - centerX) / rx;
      const dy = (gripY - centerY) / ry;
      const normDist = Math.hypot(dx, dy);

      // Wall-adjacent penalty: if plushie is pressed against left/right wall, slightly harder
      const nearWall = p.nx < 0.08 || p.nx > 0.92;
      const maxHitRadius = nearWall ? 1.05 : 1.22;

      if (normDist <= maxHitRadius) {
        // Bump nearby plushies even if not selected
        plushieManager.bumpPlushie(p, (gripX < centerX ? 1 : -1) * 2.2);

        // Score favors tight center alignment, matching depth, and frontmost occlusion
        const alignment = Math.max(0, 1 - normDist / maxHitRadius);
        const depthMatch = Math.max(0, 1 - depthDiff / 0.24);
        const score = alignment * 0.65 + depthMatch * 0.25 + p.ny * 0.1;

        if (score > bestScore) {
          bestScore = score;
          best = p;
        }
      }
    }

    if (!best) {
      return { plushie: null, alignmentScore: 0, willSlip: false };
    }

    // Determine if grip holds or slips based on alignment & rarity difficulty
    const holdChance = Math.min(0.96, 0.55 + bestScore * 0.45 - best.def.gripDifficulty);
    const willSlip = Math.random() > holdChance;

    return {
      plushie: best,
      alignmentScore: bestScore,
      willSlip,
    };
  }
}
