import type { CSSProperties } from 'react';
import { durationParts } from './summary.ts';

/** A duration with its units set small, as used in the figures on Mirror's pages. */
export function DurationFigure({
  ms,
  className,
  style,
}: {
  ms: number;
  className?: string;
  style?: CSSProperties;
}) {
  return (
    <>
      {durationParts(ms).map((part) => (
        <span key={part.unit}>
          <span className={className} style={style}>
            {part.value}
          </span>
          <span className="unit">{part.unit}</span>
        </span>
      ))}
    </>
  );
}
