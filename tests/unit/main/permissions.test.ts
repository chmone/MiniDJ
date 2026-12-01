import { expect, test } from 'vitest';
import { allowPermissionCheck, allowPermissionRequest } from '../../../src/main/permissions';

// The final review, M8: every permission was granted to every page and origin. Only the engine page
// needs one: to record the music from the cable, audio input only.

const ENGINE = 'app://minidj/engine/index.html';

test('the engine page may record audio, and nothing else is granted to any page', () => {
  expect(allowPermissionRequest('media', { requestingUrl: ENGINE, mediaTypes: ['audio'] })).toBe(true);
  expect(allowPermissionRequest('media', { requestingUrl: ENGINE, mediaTypes: ['audio', 'video'] })).toBe(false);
  expect(allowPermissionRequest('media', { requestingUrl: ENGINE, mediaTypes: ['video'] })).toBe(false);
  expect(allowPermissionRequest('media', { requestingUrl: ENGINE, mediaTypes: [] })).toBe(false);
  expect(allowPermissionRequest('media', { requestingUrl: ENGINE })).toBe(false);
  expect(allowPermissionRequest('media', { requestingUrl: 'app://minidj/hud/index.html', mediaTypes: ['audio'] })).toBe(false);
  expect(allowPermissionRequest('media', { requestingUrl: 'https://example.com/engine/', mediaTypes: ['audio'] })).toBe(false);
  expect(allowPermissionRequest('media', { requestingUrl: 'app://minidj.evil/engine/index.html', mediaTypes: ['audio'] })).toBe(false);
  for (const p of ['notifications', 'geolocation', 'clipboard-read', 'display-capture', 'openExternal', 'fullscreen', 'midi', 'unknown']) {
    expect(allowPermissionRequest(p, { requestingUrl: ENGINE, mediaTypes: ['audio'] })).toBe(false);
  }
});

test('a permission check says yes only to the engine page asking about audio input, which lists the devices by name', () => {
  expect(allowPermissionCheck('media', { requestingUrl: ENGINE, mediaType: 'audio' })).toBe(true);
  expect(allowPermissionCheck('media', { requestingUrl: ENGINE, mediaType: 'video' })).toBe(false);
  expect(allowPermissionCheck('media', { requestingUrl: 'app://minidj/hud/index.html', mediaType: 'audio' })).toBe(false);
  expect(allowPermissionCheck('media', { mediaType: 'audio' })).toBe(false);
  expect(allowPermissionCheck('clipboard-sanitized-write', { requestingUrl: ENGINE })).toBe(false);
});

test('the engine page may choose its output device; no other page may', () => {
  expect(allowPermissionRequest('speaker-selection', { requestingUrl: ENGINE })).toBe(true); expect(allowPermissionCheck('speaker-selection', { requestingUrl: ENGINE })).toBe(true);
  expect(allowPermissionRequest('speaker-selection', { requestingUrl: 'app://minidj/settings/index.html' })).toBe(false);
  expect(allowPermissionCheck('speaker-selection', { requestingUrl: 'app://minidj/hud/index.html' })).toBe(false); expect(allowPermissionCheck('speaker-selection', {})).toBe(false);
});
