import { readFileSync, writeFileSync } from 'node:fs';

/** Writes a stereo 16-bit PCM WAV file. */
export function writeWav(path: string, sampleRate: number, l: Float32Array, r: Float32Array): void {
  const frames = Math.min(l.length, r.length);
  const dataBytes = frames * 4;
  const b = Buffer.alloc(44 + dataBytes);
  b.write('RIFF', 0, 'ascii');
  b.writeUInt32LE(36 + dataBytes, 4);
  b.write('WAVE', 8, 'ascii');
  b.write('fmt ', 12, 'ascii');
  b.writeUInt32LE(16, 16); // fmt chunk size
  b.writeUInt16LE(1, 20); // PCM
  b.writeUInt16LE(2, 22); // channels
  b.writeUInt32LE(sampleRate, 24);
  b.writeUInt32LE(sampleRate * 4, 28); // bytes per second
  b.writeUInt16LE(4, 32); // bytes per frame
  b.writeUInt16LE(16, 34); // bits per sample
  b.write('data', 36, 'ascii');
  b.writeUInt32LE(dataBytes, 40);
  const pcm = (x: number) => Math.max(-32768, Math.min(32767, Math.round(x * 32767)));
  for (let i = 0; i < frames; i++) {
    b.writeInt16LE(pcm(l[i]!), 44 + i * 4);
    b.writeInt16LE(pcm(r[i]!), 46 + i * 4);
  }
  writeFileSync(path, b);
}

/**
 * Ten seconds at 44100 Hz: 100, 1000 and 8000 Hz at −20 dBFS on both channels, plus 440 Hz at
 * −20 dBFS on the left only and 620 Hz at −20 dBFS on the right only.
 */
export function testSignal(path: string): void {
  const rate = 44100;
  const frames = 10 * rate;
  const amp = 10 ** (-20 / 20);
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  const w = (hz: number, i: number) => amp * Math.sin((2 * Math.PI * hz * i) / rate);
  for (let i = 0; i < frames; i++) {
    const both = w(100, i) + w(1000, i) + w(8000, i);
    l[i] = both + w(440, i);
    r[i] = both + w(620, i);
  }
  writeWav(path, rate, l, r);
}

/** Reads a canonical 44-byte 16-bit stereo PCM WAV: the header's fields and every whole frame in the file. */
export function readWav(path: string): { riffSize: number; format: number; channels: number; sampleRate: number; byteRate: number; blockAlign: number; bits: number; dataSize: number; fileSize: number; l: Float32Array; r: Float32Array } {
  const b = readFileSync(path);
  const frames = Math.max(0, Math.floor((b.length - 44) / 4));
  const l = new Float32Array(frames);
  const r = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    l[i] = b.readInt16LE(44 + i * 4) / 32767;
    r[i] = b.readInt16LE(46 + i * 4) / 32767;
  }
  return {
    riffSize: b.readUInt32LE(4), format: b.readUInt16LE(20), channels: b.readUInt16LE(22), sampleRate: b.readUInt32LE(24),
    byteRate: b.readUInt32LE(28), blockAlign: b.readUInt16LE(32), bits: b.readUInt16LE(34), dataSize: b.readUInt32LE(40),
    fileSize: b.length, l, r,
  };
}
