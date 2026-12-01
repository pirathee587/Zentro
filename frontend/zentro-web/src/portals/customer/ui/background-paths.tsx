import { memo } from 'react';

/**
 * 21st.dev "Background Paths", adapted without per-path animation (it caused flicker in the design):
 * the 36 paths are generated once at module load and only the whole SVG layer drifts (CSS transform).
 * Geometry, stroke widths and opacities are copied from the design HTML.
 */
const PATHS = [1, -1].flatMap((pos) => {
  const out: { d: string; width: string; opacity: string }[] = [];
  for (let i = 0; i < 36; i += 2) {
    out.push({
      d: `M-${380 - i * 5 * pos} -${189 + i * 6}C-${380 - i * 5 * pos} -${189 + i * 6} -${312 - i * 5 * pos} ${216 - i * 6} ${152 - i * 5 * pos} ${343 - i * 6}C${616 - i * 5 * pos} ${470 - i * 6} ${684 - i * 5 * pos} ${875 - i * 6} ${684 - i * 5 * pos} ${875 - i * 6}`,
      width: (0.5 + i * 0.03).toFixed(2),
      opacity: (0.08 + i * 0.012).toFixed(3),
    });
  }
  return out;
});

export const BackgroundPaths = memo(function BackgroundPaths() {
  return (
    <div className="sw-bg-paths" aria-hidden="true">
      <svg viewBox="0 0 696 316" preserveAspectRatio="xMidYMid slice" focusable="false">
        {PATHS.map((path, index) => <path key={index} d={path.d} strokeWidth={path.width} strokeOpacity={path.opacity} />)}
      </svg>
    </div>
  );
});
