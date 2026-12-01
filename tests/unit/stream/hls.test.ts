import { expect, test } from 'vitest';
import { id3Timestamp, KEEP_SEGMENTS, packedMp3, PLAYLIST_SEGMENTS, SegmentStore, TICKS_PER_SEGMENT } from '../../../src/stream/hls';

const OWNER = [...'com.apple.streaming.transportStreamTimestamp'].map((c) => c.charCodeAt(0));
const mp3 = (n: number) => Uint8Array.from([0xff, 0xfb, 0xd4, n]);
const add = (s: SegmentStore, epoch: number, n: number, gap = false) => s.add({ epoch, gap, bytes: mp3(n) });
const head = ['#EXTM3U', '#EXT-X-VERSION:3', '#EXT-X-TARGETDURATION:1'];
const entry = (seq: number) => ['#EXTINF:1.008,', `s/abc/${seq}.mp3?l=S1`];

test('the timestamp tag is 73 bytes: an ID3v2.4 header and one PRIV frame holding 33 bits of 90 kHz', () => {
  expect([...id3Timestamp(90720)]).toEqual([0x49, 0x44, 0x33, 4, 0, 0, 0, 0, 0, 0x3f, 0x50, 0x52, 0x49, 0x56, 0, 0, 0, 0x35, 0, 0, ...OWNER, 0, 0, 0, 0, 0, 0, 0x01, 0x62, 0x60]);
  expect([...id3Timestamp(2 ** 33 - 1).subarray(65)]).toEqual([0, 0, 0, 1, 0xff, 0xff, 0xff, 0xff]);
  expect([...id3Timestamp(2 ** 33 + 5).subarray(65)]).toEqual([0, 0, 0, 0, 0, 0, 0, 5]);
  expect(TICKS_PER_SEGMENT).toBe(90720); expect([PLAYLIST_SEGMENTS, KEEP_SEGMENTS]).toEqual([10, 60]);
});
test('packed MP3 is the timestamp tag, then the frames', () => {
  expect([packedMp3.extension, packedMp3.contentType]).toEqual(['mp3', 'audio/mpeg']);
  expect(packedMp3.write(mp3(9), 181440)).toEqual(Uint8Array.from([...id3Timestamp(181440), ...mp3(9)]));
});
test('segments are numbered from 0, each stamped on one running count', () => {
  const s = new SegmentStore({ streamId: 'abc' });
  expect([add(s, 7, 0), add(s, 7, 1), add(s, 8, 2)]).toEqual([0, 1, 2]);
  expect(s.get(2)).toEqual({ seq: 2, bytes: packedMp3.write(mp3(2), 2 * 90720), discontinuity: true });
  expect(s.get(3)).toBeUndefined(); expect(s.count).toBe(3);
});
test('the playlist lists the last 10, with the session in every address', () => {
  const s = new SegmentStore({ streamId: 'abc' }); for (let i = 0; i < 12; i++) add(s, 7, i);
  expect(s.playlist('S1')).toBe([...head, '#EXT-X-MEDIA-SEQUENCE:2', ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11].flatMap(entry), ''].join('\n'));
  expect(new SegmentStore({ streamId: 'abc' }).playlist('S1')).toBe([...head, '#EXT-X-MEDIA-SEQUENCE:0', ''].join('\n'));
});
test('a new epoch or a gap starts a discontinuity, and the discontinuity sequence counts tags that scrolled off', () => {
  const s = new SegmentStore({ streamId: 'abc' }); [1, 1, 2, 2, 2].forEach((e, i) => add(s, e, i, i === 3));
  expect(s.playlist('S1')).toBe([...head, '#EXT-X-MEDIA-SEQUENCE:0', ...entry(0), ...entry(1), '#EXT-X-DISCONTINUITY', ...entry(2), '#EXT-X-DISCONTINUITY', ...entry(3), ...entry(4), ''].join('\n'));
  for (let i = 5; i < 12; i++) add(s, 2, i);  // listed: 2..11
  expect(s.playlist('S1').split('\n').slice(3, 6)).toEqual(['#EXT-X-MEDIA-SEQUENCE:2', '#EXT-X-DISCONTINUITY', '#EXTINF:1.008,']);
  add(s, 2, 12);                              // listed: 3..12, the tag on 2 scrolled off
  expect(s.playlist('S1').split('\n').slice(3, 6)).toEqual(['#EXT-X-MEDIA-SEQUENCE:3', '#EXT-X-DISCONTINUITY-SEQUENCE:1', '#EXT-X-DISCONTINUITY']);
  for (let i = 13; i < 15; i++) add(s, 2, i); // listed: 5..14
  expect(s.playlist('S1')).toBe([...head, '#EXT-X-MEDIA-SEQUENCE:5', '#EXT-X-DISCONTINUITY-SEQUENCE:2', ...[5, 6, 7, 8, 9, 10, 11, 12, 13, 14].flatMap(entry), ''].join('\n'));
});
test('it keeps 60 segments and no more', () => {
  const s = new SegmentStore({ streamId: 'abc' }); for (let i = 0; i < 70; i++) add(s, 7, i);
  expect(s.count).toBe(60); expect(s.get(9)).toBeUndefined(); expect(s.get(10)?.seq).toBe(10); expect(s.get(69)?.seq).toBe(69);
});
test('the end goes into the playlist, and nothing is added after it', () => {
  const s = new SegmentStore({ streamId: 'abc' }); add(s, 7, 0); s.end();
  expect(s.ended).toBe(true); expect(s.playlist('S1').endsWith('#EXT-X-ENDLIST\n')).toBe(true);
  expect(add(s, 7, 1)).toBe(-1); expect(s.count).toBe(1);
});
test('a stream id is 16 hex digits and differs each time', () => {
  const a = new SegmentStore(), b = new SegmentStore(); expect(a.streamId).toMatch(/^[0-9a-f]{16}$/); expect(a.streamId).not.toBe(b.streamId);
});
test('after a day and more, timestamps wrap at 2^33 and the store stays at 60 segments', () => {
  const s = new SegmentStore({ streamId: 'abc' }); for (let i = 0; i < 94688; i++) add(s, 7, i & 0xff);
  expect(s.count).toBe(60); expect([...s.get(94687)!.bytes.subarray(65, 73)]).toEqual([0, 0, 0, 0, 0, 0x01, 0x11, 0xa0]); // 94687 × 90720 − 2^33 = 70048
  expect(s.playlist('S1').split('\n')[3]).toBe('#EXT-X-MEDIA-SEQUENCE:94678');
});
