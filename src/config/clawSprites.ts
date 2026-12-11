export interface ClawFrame {
  x: number;
  y: number;
  w: number;
  h: number;
  mountCx: number; // Top-center pivot X relative to frame x
}

export type ClawAnimationName =
  | 'idle'
  | 'closing'
  | 'opening'
  | 'grab'
  | 'lift'
  | 'release'
  | 'shake';

// Exact bounding boxes & top-mount pivots from /assets/claw.png (1536x1024)
export const CLAW_ANIMATIONS: Record<ClawAnimationName, ClawFrame[]> = {
  idle: [
    { x: 185, y: 12, w: 157, h: 130, mountCx: 78.0 },
    { x: 400, y: 12, w: 155, h: 130, mountCx: 78.0 },
    { x: 622, y: 12, w: 154, h: 131, mountCx: 77.0 },
    { x: 847, y: 12, w: 147, h: 131, mountCx: 75.0 },
    { x: 1072, y: 12, w: 148, h: 130, mountCx: 74.5 },
  ],
  closing: [
    { x: 186, y: 165, w: 153, h: 125, mountCx: 76.0 },
    { x: 409, y: 165, w: 145, h: 126, mountCx: 70.5 },
    { x: 634, y: 165, w: 133, h: 127, mountCx: 65.5 },
    { x: 863, y: 165, w: 121, h: 128, mountCx: 59.5 },
    { x: 1095, y: 165, w: 109, h: 129, mountCx: 53.0 },
    { x: 1332, y: 165, w: 102, h: 128, mountCx: 52.0 },
  ],
  opening: [
    { x: 213, y: 315, w: 102, h: 124, mountCx: 50.0 },
    { x: 424, y: 315, w: 113, h: 125, mountCx: 54.5 },
    { x: 635, y: 315, w: 131, h: 122, mountCx: 63.5 },
    { x: 855, y: 315, w: 138, h: 123, mountCx: 68.0 },
    { x: 1076, y: 315, w: 144, h: 124, mountCx: 71.5 },
    { x: 1311, y: 315, w: 150, h: 124, mountCx: 72.5 },
  ],
  grab: [
    { x: 199, y: 465, w: 130, h: 122, mountCx: 64.5 },
    { x: 420, y: 465, w: 126, h: 121, mountCx: 61.0 },
    { x: 640, y: 464, w: 122, h: 123, mountCx: 61.0 },
    { x: 866, y: 465, w: 114, h: 119, mountCx: 57.0 },
    { x: 1095, y: 464, w: 109, h: 122, mountCx: 53.5 },
  ],
  lift: [
    { x: 207, y: 608, w: 112, h: 120, mountCx: 55.5 },
    { x: 427, y: 608, w: 107, h: 120, mountCx: 53.0 },
    { x: 647, y: 608, w: 109, h: 122, mountCx: 54.0 },
    { x: 873, y: 608, w: 107, h: 122, mountCx: 52.0 },
    { x: 1101, y: 608, w: 105, h: 121, mountCx: 49.0 },
  ],
  release: [
    { x: 202, y: 751, w: 118, h: 119, mountCx: 59.5 },
    { x: 417, y: 751, w: 127, h: 120, mountCx: 62.0 },
    { x: 634, y: 752, w: 135, h: 119, mountCx: 66.0 },
    { x: 856, y: 751, w: 141, h: 118, mountCx: 68.5 },
    { x: 1075, y: 752, w: 150, h: 116, mountCx: 74.0 },
    { x: 1310, y: 752, w: 151, h: 117, mountCx: 72.5 },
  ],
  shake: [
    { x: 199, y: 886, w: 127, h: 120, mountCx: 63.0 },
    { x: 420, y: 888, w: 120, h: 118, mountCx: 59.5 },
    { x: 628, y: 888, w: 152, h: 116, mountCx: 74.0 },
    { x: 852, y: 886, w: 146, h: 120, mountCx: 73.0 },
    { x: 1081, y: 886, w: 140, h: 117, mountCx: 68.5 },
    { x: 1311, y: 889, w: 146, h: 117, mountCx: 73.0 },
  ],
};
