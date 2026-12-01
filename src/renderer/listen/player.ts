// Which player the listener page uses (R-s3). Pure functions, shared by the page and the tests.

export type PlayerKind = 'native' | 'hlsjs';

/**
 * Apple's own player where the browser is Apple's and says it plays HLS (Safari, and every browser on an iPhone
 * or iPad); hls.js wherever Media Source exists; Apple's player as a last resort; else none. A forced kind (test
 * mode only) that is not available gives none.
 */
export function choosePlayer(o: { vendor: string; nativeHls: boolean; mse: boolean; forced: PlayerKind | null }): PlayerKind | null {
  if (o.forced === 'native') return o.nativeHls ? 'native' : null;
  if (o.forced === 'hlsjs') return o.mse ? 'hlsjs' : null;
  if (/Apple/.test(o.vendor) && o.nativeHls) return 'native';
  if (o.mse) return 'hlsjs';
  if (o.nativeHls) return 'native';
  return null;
}

/** An iPhone or iPad browser that is not Safari: they stop their sound in the background. */
export function iosNotSafari(userAgent: string): boolean {
  return /iPhone|iPad|iPod/.test(userAgent) && /CriOS|FxiOS|EdgiOS|OPiOS|GSA\//.test(userAgent);
}
