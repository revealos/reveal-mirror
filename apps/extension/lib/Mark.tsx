/**
 * The Reveal mark: a long horizontal bar with angled ends crossed by a narrow vertical diamond.
 * Drawn from the master artwork (1254 units square). At small sizes the bar and diamond are given
 * a minimum width so they stay visible; at large sizes they match the artwork.
 */
const CX = 626.5;
const TOP = 398;
const BOTTOM = 874;
const BASE = 649;
const HALF = 396.5;
/** Horizontal run of each angled end per unit of bar height. */
const SLANT = 78 / 18;
const VIEW = { x: 220, y: 388, w: 814, h: 496 };

export function markPath(bar = 18, spike = 32): string {
  const top = BASE - bar;
  const inner = HALF - SLANT * bar;
  const h = spike / 2;
  const pts: [number, number][] = [
    [CX, TOP],
    [CX + h, top],
    [CX + inner, top],
    [CX + HALF, BASE],
    [CX + h, BASE],
    [CX, BOTTOM],
    [CX - h, BASE],
    [CX - HALF, BASE],
    [CX - inner, top],
    [CX - h, top],
  ];
  return `M${pts.map(([x, y]) => `${x} ${y}`).join('L')}Z`;
}

/** The mark alone, in the current text colour, `width` CSS pixels wide. */
export function Mark({ width, className }: { width: number; className?: string }) {
  const unitsPerPx = VIEW.w / width;
  return (
    <svg
      className={className}
      width={width}
      height={(width * VIEW.h) / VIEW.w}
      viewBox={`${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`}
      aria-hidden="true"
    >
      <path
        d={markPath(Math.max(18, unitsPerPx * 1.1), Math.max(32, unitsPerPx * 2.2))}
        fill="currentColor"
      />
    </svg>
  );
}

/**
 * The mark and the product name, as used at the top of every page. With `byline`, the maker's
 * name goes under it, for pages people may see before they know where Mirror comes from.
 */
export function Lockup({
  size = 'normal',
  byline = false,
}: {
  size?: 'normal' | 'large';
  byline?: boolean;
}) {
  return (
    <span className={`lockup${size === 'large' ? ' large' : ''}`}>
      <span className="lockup-tile">
        <Mark width={size === 'large' ? 24 : 20} />
      </span>
      {byline ? (
        <span className="lockup-name">
          <span className="wordmark">Mirror</span>
          <span className="byline">by Reveal</span>
        </span>
      ) : (
        <span className="wordmark">Mirror</span>
      )}
    </span>
  );
}

/** Shows whether Mirror is counting time: the mark, breathing while on, still and grey when off. */
export function LiveMark({ on, colour }: { on: boolean; colour: string }) {
  return (
    <span className={`live-mark${on ? ' on' : ''}`} style={{ color: colour }}>
      <Mark width={16} />
    </span>
  );
}
