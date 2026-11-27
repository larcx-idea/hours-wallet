// QR encoder checks against published reference values. (The browser test
// additionally decodes a generated code with the platform barcode reader
// when the browser offers one.)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rsEncode, formatBits, versionBits, alignmentPositions, dataCapacity, encodeQR, qrSvg } from '../js/qr.js';

test('Reed-Solomon matches the ISO example ("HELLO WORLD", 1-M)', () => {
  const data = [32, 91, 11, 120, 209, 114, 220, 77, 67, 64, 236, 17, 236, 17, 236, 17];
  assert.deepEqual(rsEncode(data, 10), [196, 35, 39, 119, 235, 215, 231, 226, 93, 23]);
});

test('format information for level M matches the standard table', () => {
  const expected = ['101010000010010', '101000100100101', '101111001111100', '101101101001011', '100010111111001', '100000011001110', '100111110010111', '100101010100000'];
  expected.forEach((bits, mask) => assert.equal(formatBits(mask).toString(2).padStart(15, '0'), bits, `mask ${mask}`));
});

test('version information and alignment positions', () => {
  assert.equal(versionBits(7), 0x07c94);
  assert.equal(versionBits(10), 0x0a4d3);
  assert.deepEqual(alignmentPositions(1), []);
  assert.deepEqual(alignmentPositions(2), [6, 18]);
  assert.deepEqual(alignmentPositions(7), [6, 22, 38]);
  assert.deepEqual(alignmentPositions(10), [6, 28, 50]);
  assert.equal(dataCapacity(1), 16);
  assert.equal(dataCapacity(10), 216);
});

test('encodes a URL with finder, timing and dark-module structure', () => {
  const url = 'https://larcx-idea.github.io/hours-wallet/';
  const qr = encodeQR(url);
  assert.equal(qr.version, 3);
  assert.equal(qr.size, 29);
  const m = qr.modules;
  const finderRow = [true, true, true, true, true, true, true];
  assert.deepEqual(m[0].slice(0, 7), finderRow);
  assert.deepEqual(m[0].slice(qr.size - 7), finderRow);
  assert.deepEqual(m[qr.size - 1].slice(0, 7), finderRow);
  assert.deepEqual(m[2].slice(0, 7), [true, false, true, true, true, false, true]);
  for (let i = 8; i < qr.size - 8; i++) {
    assert.equal(m[6][i], i % 2 === 0);
    assert.equal(m[i][6], i % 2 === 0);
  }
  assert.equal(m[qr.size - 8][8], true, 'dark module');
  // Both copies of the format information agree.
  const a = [];
  const b = [];
  for (let i = 0; i <= 5; i++) a.push(m[i][8]);
  a.push(m[7][8], m[8][8], m[8][7]);
  for (let i = 9; i < 15; i++) a.push(m[8][14 - i]);
  for (let i = 0; i < 8; i++) b.push(m[8][qr.size - 1 - i]);
  for (let i = 8; i < 15; i++) b.push(m[qr.size - 15 + i][8]);
  assert.deepEqual(a, b);
  const bits = a.reduce((acc, v, i) => acc | ((v ? 1 : 0) << i), 0);
  assert.equal(bits, formatBits(qr.mask));
});

test('larger payloads pick larger versions and add version information', () => {
  const qr = encodeQR(`https://example.org/${'x'.repeat(150)}`);
  assert.ok(qr.version >= 7);
  assert.equal(qr.size, 17 + 4 * qr.version);
  assert.throws(() => encodeQR('x'.repeat(3000)), /too long/);
});

test('SVG output has a quiet zone and escapes the label', () => {
  const svg = qrSvg(encodeQR('hi'), { label: '<b>"x"</b>' });
  assert.match(svg, /viewBox="0 0 29 29"/);
  assert.ok(!svg.includes('<b>'));
});
