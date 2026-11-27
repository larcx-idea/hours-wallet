import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Pdf, jpegInfo, toWinAnsi } from '../js/pdf.js';
import { encodeQR } from '../js/qr.js';
import { JPEG_RGB, JPEG_GRAY_PROGRESSIVE, checkXref } from './helpers/fixtures.mjs';

test('reads JPEG size from baseline and progressive files', () => {
  assert.deepEqual(jpegInfo(JPEG_RGB), { width: 4, height: 3, components: 3 });
  assert.deepEqual(jpegInfo(JPEG_GRAY_PROGRESSIVE), { width: 5, height: 2, components: 1 });
  assert.throws(() => jpegInfo(new Uint8Array([0x89, 0x50, 0x4e, 0x47])), /Not a JPEG/);
});

test('Spanish characters map to WinAnsi; unsupported ones become ?', () => {
  assert.deepEqual(toWinAnsi('ñá¿'), [0xf1, 0xe1, 0xbf]);
  assert.deepEqual(toWinAnsi('“x” – •'), [0x93, 0x78, 0x94, 0x20, 0x96, 0x20, 0x95]);
  assert.deepEqual(toWinAnsi('漢'), [63]);
  assert.deepEqual(toWinAnsi('é'), [0x65], 'stray combining marks are dropped');
});

test('writes a structurally valid PDF with text, shapes, images and a QR code', () => {
  const pdf = new Pdf({ title: 'Prueba (año)' });
  pdf.addPage();
  pdf.text('Hello (world) \\ back', 72, 72, { size: 14, bold: true });
  pdf.text('Información del año', 72, 100);
  pdf.rect(72, 120, 100, 20, { fill: [0.9, 0.9, 0.9], stroke: [0, 0, 0] });
  pdf.line(72, 150, 300, 150, { dash: [2, 2] });
  pdf.image({ bytes: JPEG_RGB }, 72, 160, 40, 30);
  pdf.image({ bytes: JPEG_RGB }, 120, 160, 40, 30);
  pdf.addPage();
  pdf.image({ bytes: JPEG_GRAY_PROGRESSIVE }, 72, 72, 50, 20);
  pdf.qr(encodeQR('https://example.org/').modules, 72, 120, 100);
  const bytes = pdf.output();
  const head = Buffer.from(bytes.slice(0, 8)).toString('latin1');
  assert.equal(head, '%PDF-1.4');
  const { objects, text } = checkXref(bytes);
  assert.ok(objects >= 9);
  assert.match(text, /\/Count 2/);
  assert.equal((text.match(/\/Subtype \/Image/g) || []).length, 2, 'identical images are embedded once');
  assert.match(text, /\/ColorSpace \/DeviceGray/);
  assert.match(text, /\(Hello \\\(world\\\) \\\\ back\) Tj/);
  assert.match(text, /\(Informaci\\363n del a\\361o\) Tj/);
  assert.match(text, /\/Title \(Prueba \\\(a\\361o\\\)\)/);
  assert.ok(text.trimEnd().endsWith('%%EOF'));
});

test('stream lengths match their content', () => {
  const pdf = new Pdf();
  pdf.addPage();
  pdf.text('Length check', 50, 50);
  const text = Buffer.from(pdf.output()).toString('latin1');
  const re = /<< \/Length (\d+) >>\nstream\n/g;
  let m;
  let n = 0;
  while ((m = re.exec(text))) {
    const start = m.index + m[0].length;
    assert.equal(text.slice(start + Number(m[1]), start + Number(m[1]) + 10), '\nendstream');
    n++;
  }
  assert.ok(n >= 1);
});

test('wrapping respects width and explicit newlines, and breaks long words', () => {
  const pdf = new Pdf();
  const lines = pdf.wrap('one two three four five six seven eight nine ten', 80, 10);
  assert.ok(lines.length > 1);
  for (const l of lines) assert.ok(pdf.widthOf(l, 10) <= 80, l);
  assert.deepEqual(pdf.wrap('a\nb', 500, 10), ['a', 'b']);
  const long = pdf.wrap('x'.repeat(100), 50, 10);
  assert.ok(long.length > 2);
  for (const l of long) assert.ok(pdf.widthOf(l, 10) <= 50);
  assert.ok(pdf.widthOf('W', 10, true) > pdf.widthOf('i', 10, true));
});
