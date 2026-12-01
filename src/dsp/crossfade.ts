/** Raised-cosine ramp: 0 at i = 0, 1 at i >= n. */
export function raisedCosine(i: number, n: number): number {
  return i >= n ? 1 : (1 - Math.cos((Math.PI * i) / n)) / 2;
}
