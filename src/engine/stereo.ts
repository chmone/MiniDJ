/**
 * Fills the first `frames` of l and r from planar channels: mono goes to both sides, channels past
 * the second are ignored and no channels give silence. Allocates nothing.
 */
export function toStereo(planes: Float32Array[], frames: number, l: Float32Array, r: Float32Array): void {
  const a = planes[0];
  const b = planes[1] ?? a;
  if (!a || !b) {
    l.fill(0, 0, frames);
    r.fill(0, 0, frames);
    return;
  }
  for (let i = 0; i < frames; i++) {
    l[i] = a[i]!;
    r[i] = b[i]!;
  }
}
