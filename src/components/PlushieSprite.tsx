import React from 'react';
import { getPlushieById } from '../config/plushies.ts';

interface PlushieSpriteProps {
  plushieId: string;
  size?: number;
  dimmed?: boolean;
}

export const PlushieSprite: React.FC<PlushieSpriteProps> = ({
  plushieId,
  size = 44,
  dimmed = false,
}) => {
  const def = getPlushieById(plushieId);
  if (!def) return null;

  const { x, y, w, h } = def.sprite;
  const maxDim = Math.max(w, h);
  const scale = size / maxDim;
  const sheetW = 512 * scale;
  const sheetH = 512 * scale;

  return (
    <div
      style={{
        width: size,
        height: size,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        filter: dimmed ? 'grayscale(1) brightness(0.38)' : 'none',
      }}
      title={def.name}
    >
      <div
        className="pixelated"
        style={{
          width: w * scale,
          height: h * scale,
          backgroundImage: 'url(/assets/thu.png)',
          backgroundRepeat: 'no-repeat',
          backgroundSize: `${sheetW}px ${sheetH}px`,
          backgroundPosition: `${-x * scale}px ${-y * scale}px`,
          flexShrink: 0,
        }}
      />
    </div>
  );
};
