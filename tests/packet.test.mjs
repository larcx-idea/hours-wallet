import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildPacket, buildBlankLog, money, moneyShort } from '../js/packet.js';
import { effectiveRules, screen } from '../js/rules-engine.js';
import { makeDemoData } from '../js/demo.js';
import { monthsToShow } from '../js/ledger.js';
import { encodeQR } from '../js/qr.js';
import { LETTER_ORDER } from '../js/templates.js';
import { federal, state, JPEG_RGB, checkXref, pdfTextContent } from './helpers/fixtures.mjs';

function demoPacket(lang, extra = {}) {
  const { entries, settings } = makeDemoData('2026-11-27');
  // Give two entries a photo so the photo pages are exercised.
  entries[2].attachmentIds = ['p1'];
  entries[8].attachmentIds = ['p2'];
  const images = new Map([['p1', { bytes: JPEG_RGB }], ['p2', { bytes: JPEG_RGB }]]);
  const eff = effectiveRules(federal(), state('IN'));
  return buildPacket({
    lang, eff, entries, months: monthsToShow(entries), letters: LETTER_ORDER, images,
    screenResult: screen(settings.answers, eff), name: 'Sam Rivera', today: '2026-11-27', ...extra,
  });
}

test('English packet: cover, one page per month, photos, letters', () => {
  const res = demoPacket('en');
  checkXref(res.bytes);
  const text = pdfTextContent(res.bytes);
  assert.equal(res.photos, 2);
  assert.ok(res.pages >= 12, `${res.pages} pages`);
  for (const s of ['Medicaid work requirement: proof packet', 'Summary by month', 'September 2026', 'Met by income',
    'Not legal advice', 'Proof photos', 'Photo #1', 'Caregiver attestation', 'Employer statement of hours worked',
    'Corner Market', 'Eastside Food Pantry', 'Maria Lopez', 'Self-employment and gig work statement',
    'Indiana · Healthy Indiana Plan (HIP)', 'income of at least $580 (federal minimum wage x 80 hours)',
    'Serious or complex medical condition', `Page 1 of ${res.pages}`, 'person’s own records']) {
    assert.ok(text.includes(s), `contains "${s}"`);
  }
});

test('Spanish packet uses Spanish text and accents', () => {
  const text = pdfTextContent(demoPacket('es').bytes);
  for (const s of ['Requisito de trabajo de Medicaid: paquete de comprobantes', 'Declaración de cuidador', 'Cumplido por ingresos', 'Página 1 de']) {
    assert.ok(text.includes(s), `contains "${s}"`);
  }
  assert.ok(!text.includes('Summary by month'));
});

test('bilingual packet has both languages and photos once', () => {
  const both = demoPacket('both');
  const en = demoPacket('en');
  const es = demoPacket('es');
  const text = pdfTextContent(both.bytes);
  assert.ok(text.includes('Summary by month') && text.includes('Resumen por mes'));
  assert.equal(both.photos, 2);
  assert.equal((text.match(/Photo #1:/g) || []).length, 1);
  assert.ok(both.pages > en.pages && both.pages >= en.pages + es.pages - 2);
});

test('volunteer and employer letters are prefilled per organization', () => {
  const text = pdfTextContent(demoPacket('en').bytes);
  assert.equal(text.split('Community service hours: supervisor verification').length - 1, 1);
  assert.ok(text.includes('(555) 010-0142'));
});

test('a month marked exempt shows its reason', () => {
  const text = pdfTextContent(demoPacket('en', { notes: { '2026-11': { reason: 'pregnant_postpartum', text: 'Due Dec 2' } } }).bytes);
  assert.ok(text.includes('Marked exempt or hardship: Pregnant or postpartum: Due Dec 2'));
});

// Regression (review): a hardship option Indiana has not said it offers was labeled as covering the month.
test('a month marked with an unconfirmed hardship option says it is not confirmed', () => {
  const text = pdfTextContent(demoPacket('en', { notes: { '2026-11': { reason: 'inpatient', text: 'Nov 2-6' } } }).bytes);
  assert.ok(text.includes('Marked as hardship or another reason: Short-term hardship: hospital or facility stay: Nov 2-6. It is not confirmed that the state accepts this reason.'));
  assert.ok(text.includes('Marked, not confirmed'));
  assert.ok(!text.includes('Marked exempt or hardship:'));
  const es = pdfTextContent(demoPacket('es', { notes: { '2026-11': { reason: 'other', text: 'x' } } }).bytes);
  assert.ok(es.includes('No está confirmado que el estado acepte esta razón'));
});

test('blank navigator log: QR code, organization, both languages', () => {
  const url = 'https://larcx-idea.github.io/hours-wallet/';
  const res = buildBlankLog({ lang: 'both', pages: 2, url, org: 'Eastside Health Center', qr: encodeQR(url) });
  checkXref(res.bytes);
  const text = pdfTextContent(res.bytes);
  assert.equal(res.pages, 4);
  assert.ok(text.includes('Monthly hours log') && text.includes('Registro mensual de horas'));
  assert.ok(text.includes('Help from: Eastside Health Center'));
  assert.ok(text.includes('80 hours OR $580 a month'));
  assert.ok(text.includes(url));
  const raw = Buffer.from(res.bytes).toString('latin1');
  assert.ok((raw.match(/ re/g) || []).length > 100, 'QR modules drawn as vector squares');
});

test('money formatting', () => {
  assert.equal(money(1234.5), '$1,234.50');
  assert.equal(money(0), '$0.00');
  assert.equal(moneyShort(580), '$580');
  assert.equal(moneyShort(580.5), '$580.50');
});

// Regression: an exempt parent with no entries could not make a packet at all.
test('letters-only packet: no months, just the caregiver letter', () => {
  const eff = effectiveRules(federal());
  const screenResult = screen({ age: '31', child13: 'yes' }, eff);
  const res = buildPacket({ lang: 'both', eff, entries: [], months: [], letters: screenResult.letters, images: new Map(), screenResult, name: 'Ana', today: '2026-11-27' });
  checkXref(res.bytes);
  const text = pdfTextContent(res.bytes);
  assert.match(text, /Caregiver attestation/);
  assert.match(text, /Declaración de cuidador/);
  assert.match(text, /Letters only/);
  assert.match(text, /Solo cartas/);
  assert.doesNotMatch(text, /Summary by month/);
  assert.equal(res.photos, 0);
  assert.ok(res.pages >= 4, `${res.pages} pages`);
});

test('school enrollment letter is prefilled with the school name', () => {
  const { entries } = makeDemoData('2026-11-27');
  const eff = effectiveRules(federal());
  const res = buildPacket({ lang: 'en', eff, entries, months: ['2026-08'], letters: ['school_enrollment'], screenResult: null, name: '', today: '2026-11-27' });
  // The prefilled value is drawn just above its field label, between "Student name" and "School or program".
  assert.match(pdfTextContent(res.bytes), /Student name City Community College School or program/);
});
