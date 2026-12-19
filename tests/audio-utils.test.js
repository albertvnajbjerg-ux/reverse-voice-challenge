'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const A = require('../audio-utils.js');

function pattern(length, fn) {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = fn(i);
  return out;
}

test('reverseChannels vender samples om og lader input være urørt', () => {
  const left = Float32Array.from([1, 2, 3, 4]);
  const right = Float32Array.from([10, 20, 30, 40]);
  const reversed = A.reverseChannels([left, right]);

  assert.deepEqual(Array.from(reversed[0]), [4, 3, 2, 1]);
  assert.deepEqual(Array.from(reversed[1]), [40, 30, 20, 10]);
  // Input må ikke være muteret.
  assert.deepEqual(Array.from(left), [1, 2, 3, 4]);
  assert.deepEqual(Array.from(right), [10, 20, 30, 40]);
});

test('at vende to gange giver den oprindelige lyd', () => {
  const channels = [
    pattern(257, (i) => Math.sin(i * 0.13)),
    pattern(257, (i) => Math.cos(i * 0.07) * 0.4)
  ];
  const once = A.reverseChannels(channels);
  const twice = A.reverseChannels(once);

  for (let c = 0; c < channels.length; c++) {
    assert.deepEqual(Array.from(twice[c]), Array.from(channels[c]));
  }
});

test('reverseChannels klarer tomme og enkelte samples', () => {
  assert.equal(A.reverseChannels([new Float32Array(0)])[0].length, 0);
  assert.deepEqual(Array.from(A.reverseChannels([Float32Array.from([0.5])])[0]), [0.5]);
});

test('findTrimRange skærer stilhed væk og beholder lidt luft', () => {
  const sampleRate = 1000;
  const data = new Float32Array(3000);
  // Lyd kun i [1000, 1500).
  for (let i = 1000; i < 1500; i++) data[i] = i % 2 === 0 ? 0.5 : -0.5;

  const range = A.findTrimRange([data], sampleRate, { paddingSeconds: 0.05 });
  assert.equal(range.silent, false);
  assert.equal(range.start, 950); // 1000 - 50 samples padding
  assert.equal(range.end, 1550); // 1500 + 50 samples padding
});

test('findTrimRange markerer en næsten stille optagelse som silent', () => {
  const quiet = new Float32Array(2000).fill(0.0001);
  const range = A.findTrimRange([quiet], 8000);
  assert.equal(range.silent, true);
  assert.equal(range.start, 0);
  assert.equal(range.end, quiet.length);
});

test('findTrimRange håndterer tomme data', () => {
  const range = A.findTrimRange([new Float32Array(0)], 44100);
  assert.deepEqual(range, { start: 0, end: 0, silent: true });
});

test('sliceChannels udsnit holder sig inden for grænserne', () => {
  const data = Float32Array.from([0, 1, 2, 3, 4, 5]);
  assert.deepEqual(Array.from(A.sliceChannels([data], 2, 5)[0]), [2, 3, 4]);
  assert.deepEqual(Array.from(A.sliceChannels([data], -10, 2)[0]), [0, 1]);
  assert.deepEqual(Array.from(A.sliceChannels([data], 4, 999)[0]), [4, 5]);
  assert.equal(A.sliceChannels([data], 5, 2)[0].length, 0);
});

test('computePeaks giver det ønskede antal værdier mellem 0 og 1', () => {
  const channels = [pattern(1000, (i) => Math.sin(i * 0.2))];
  const peaks = A.computePeaks(channels, 32);

  assert.equal(peaks.length, 32);
  peaks.forEach((value) => {
    assert.ok(value >= 0 && value <= 1, `peak ${value} uden for 0..1`);
  });
  assert.ok(Math.max(...peaks) === 1);
});

test('computePeaks: en lyd i starten giver høje bjælker først – og omvendt efter vending', () => {
  const data = new Float32Array(4000);
  for (let i = 0; i < 500; i++) data[i] = 0.8;

  const forward = A.computePeaks([data], 16);
  const reversed = A.computePeaks(A.reverseChannels([data]), 16);

  assert.ok(forward[0] > 0.9);
  assert.equal(forward[15], 0);
  assert.ok(reversed[15] > 0.9);
  assert.equal(reversed[0], 0);
});

test('computePeaks tåler tom lyd', () => {
  const peaks = A.computePeaks([new Float32Array(0)], 8);
  assert.deepEqual(peaks, [0, 0, 0, 0, 0, 0, 0, 0]);
});

test('encodeWav skriver et gyldigt 16-bit PCM WAV-hoved', () => {
  const left = Float32Array.from([0, 0.5, -0.5, 1, -1]);
  const right = Float32Array.from([0.25, -0.25, 0, 0.1, -0.1]);
  const wav = A.encodeWav([left, right], 44100);
  const view = new DataView(wav);
  const text = (offset, length) => {
    let out = '';
    for (let i = 0; i < length; i++) out += String.fromCharCode(view.getUint8(offset + i));
    return out;
  };

  assert.equal(text(0, 4), 'RIFF');
  assert.equal(text(8, 4), 'WAVE');
  assert.equal(text(12, 4), 'fmt ');
  assert.equal(text(36, 4), 'data');
  assert.equal(view.getUint16(20, true), 1); // PCM
  assert.equal(view.getUint16(22, true), 2); // kanaler
  assert.equal(view.getUint32(24, true), 44100);
  assert.equal(view.getUint16(34, true), 16); // bit pr. sample
  assert.equal(view.getUint32(40, true), 5 * 2 * 2); // data bytes
  assert.equal(wav.byteLength, 44 + 20);
  assert.equal(view.getUint32(4, true), wav.byteLength - 8);

  // Samples ligger i rækkefølgen venstre, højre, venstre, højre …
  assert.equal(view.getInt16(44, true), 0);
  assert.ok(Math.abs(view.getInt16(46, true) - 8191) <= 1); // 0.25
  assert.ok(Math.abs(view.getInt16(48, true) - 16383) <= 1); // 0.5
  assert.ok(Math.abs(view.getInt16(50, true) + 8192) <= 1); // -0.25
  assert.ok(Math.abs(view.getInt16(52, true) + 16384) <= 1); // -0.5
});

test('rmsOf er 0 for stilhed og 1 for fuld skala', () => {
  assert.equal(A.rmsOf([new Float32Array(16)]), 0);
  assert.ok(Math.abs(A.rmsOf([new Float32Array(16).fill(1)]) - 1) < 1e-9);
});

test('formatTime formaterer sekunder som minutter:sekunder', () => {
  assert.equal(A.formatTime(0), '0:00');
  assert.equal(A.formatTime(7.9), '0:07');
  assert.equal(A.formatTime(65), '1:05');
  assert.equal(A.formatTime(-3), '0:00');
});
