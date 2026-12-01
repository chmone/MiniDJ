// Which web permissions the app's pages get. No Electron import: src/main/index.ts gives these to the
// session's permission handlers.

/**
 * The one page that needs permissions: the engine, which records the music from the cable and plays
 * it on the output device the user chose.
 */
const ENGINE_PAGE = 'app://minidj/engine/';

const isEnginePage = (url: string | undefined): boolean => typeof url === 'string' && url.startsWith(ENGINE_PAGE);

/** Choosing the output device the engine plays on (`AudioContext.setSinkId`). */
const SPEAKER_SELECTION = 'speaker-selection';

/** Whether a permission request is granted: only the engine page asking to record audio (no video) or to choose its output device. */
export function allowPermissionRequest(permission: string, details: { requestingUrl?: string; mediaTypes?: readonly string[] }): boolean {
  if (permission === SPEAKER_SELECTION) return isEnginePage(details.requestingUrl);
  const types = details.mediaTypes ?? [];
  return permission === 'media' && isEnginePage(details.requestingUrl) && types.length > 0 && types.every((t) => t === 'audio');
}

/**
 * Whether a permission check answers yes: only the engine page asking about audio input (Chromium
 * asks before it gives the page the input devices' names, which the engine picks the cable by) or
 * about choosing its output device.
 */
export function allowPermissionCheck(permission: string, details: { requestingUrl?: string; mediaType?: string }): boolean {
  if (permission === SPEAKER_SELECTION) return isEnginePage(details.requestingUrl);
  return permission === 'media' && isEnginePage(details.requestingUrl) && details.mediaType === 'audio';
}
