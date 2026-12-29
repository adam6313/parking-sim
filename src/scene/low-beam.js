const CUTOFF = -0.57;
const RIGHT_SIDE_RISE = Math.tan((15 * Math.PI) / 180);
const CUTOFF_SHARPNESS = 0.25;
/** 截止線以上的散射光，約 450 燭光（近光燈法規上限 625） */
const STRAY_LIGHT = 0.09;

const gaussian = (x, width) => Math.exp(-0.5 * (x / width) ** 2);
const smoothstep = (edge0, edge1, x) => {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
};

/** 靠右行駛的近光燈：左側水平截止，右側往上斜到與燈同高 */
export const cutoffElevation = (azimuth) =>
  Math.min(0, CUTOFF + Math.max(0, azimuth) * RIGHT_SIDE_RISE);

/** 近光燈往某方向的相對光強（最亮處約為 1）。角度單位是度，azimuth 往右為正，elevation 往上為正 */
export function lowBeamIntensity(azimuth, elevation) {
  const below = cutoffElevation(azimuth) - elevation;
  const hotspot = gaussian(azimuth, 9) * Math.exp(-Math.max(0, below) / 4.5);
  const spread = gaussian(azimuth, 24) * Math.exp(-Math.max(0, below) / 20);
  const beam = 0.6 * hotspot + 0.4 * spread;
  const isBelowCutoff = smoothstep(-CUTOFF_SHARPNESS, CUTOFF_SHARPNESS, below);
  const stray = STRAY_LIGHT * gaussian(azimuth, 22) * gaussian(elevation, 26);
  return Math.max(stray, beam * isBelowCutoff);
}
