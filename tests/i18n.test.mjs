import { test } from 'node:test';
import assert from 'node:assert/strict';
import { STRINGS, t } from '../js/i18n.js';
import { LETTERS, LETTER_ORDER } from '../js/templates.js';
import { ENTRY_TYPES } from '../js/ledger.js';
import { federal } from './helpers/fixtures.mjs';
import { readText } from './helpers/fixtures.mjs';

test('English and Spanish have the same keys and no empty strings', () => {
  const en = Object.keys(STRINGS.en).sort();
  const es = Object.keys(STRINGS.es).sort();
  assert.deepEqual(es, en);
  for (const lang of ['en', 'es']) for (const [k, v] of Object.entries(STRINGS[lang])) assert.ok(v.trim(), `${lang}.${k} is empty`);
});

test('placeholders match between languages', () => {
  const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
  for (const k of Object.keys(STRINGS.en)) assert.equal(vars(STRINGS.es[k]), vars(STRINGS.en[k]), k);
});

test('every literal key used in the code exists', () => {
  const src = ['js/app.js', 'js/packet.js'].map(readText).join('\n');
  const used = new Set([...src.matchAll(/\bt\(['"]([a-z0-9_]+)['"]/g)].map((m) => m[1]));
  assert.ok(used.size > 100);
  for (const k of used) assert.ok(k in STRINGS.en, `missing key ${k}`);
});

test('every dynamic key family is complete', () => {
  const need = [
    ...ENTRY_TYPES.flatMap((tp) => [`type_${tp}`, `type_${tp}_help`, `tshort_${tp}`, `f_source_${tp}`, `ph_source_${tp}`]),
    'f_pay_job', 'f_pay_gig',
    ...LETTER_ORDER.map((id) => `letter_${id}`),
    ...['not_subject', 'likely_exempt', 'hardship', 'path', 'check', 'likely_subject', 'incomplete'].map((s) => `st_${s}`),
    ...['verified', 'partial', 'unverified'].map((s) => `state_status_${s}`),
    ...['months', 'log', 'screener', 'packet', 'navigator'].map((s) => `tab_${s}`),
    ...['date', 'source', 'amount', 'hours_too_many'].map((s) => `err_${s}`),
    ...['supervisor', 'no_proof', 'expenses_exceed'].map((s) => `warn_${s}`),
    ...[1, 2, 3, 4, 5].map((n) => `nav_tip_${n}`),
    ...new Set(federal().questions.map((q) => `sec_${q.section}`)),
    'yes', 'no', 'unsure', 'mode_renewal', 'mode_application', 'f_hours', 'f_hours_gig', 'f_hours_school',
    'group_not_subject', 'group_exempt', 'group_hardship', 'group_paths', 'group_maybe', 'window_none_renewal', 'window_none_application',
  ];
  for (const k of need) assert.ok(k in STRINGS.en, `missing key ${k}`);
});

test('letter templates have the same shape in both languages', () => {
  for (const id of LETTER_ORDER) {
    const en = LETTERS.en[id];
    const es = LETTERS.es[id];
    assert.ok(en && es, id);
    assert.equal(es.blocks.length, en.blocks.length, id);
    en.blocks.forEach((b, i) => {
      assert.equal(es.blocks[i].t, b.t, `${id} block ${i}`);
      if (b.items) assert.equal(es.blocks[i].items.length, b.items.length, `${id} block ${i} items`);
      if (b.items && b.t === 'fields') assert.deepEqual(es.blocks[i].items.map((x) => x.key), b.items.map((x) => x.key));
      if (b.cols) assert.equal(es.blocks[i].cols.length, b.cols.length);
    });
  }
});

// Regression (review): the federal-baseline window said "needs at least 1" while counting every month.
test('window wording matches what is counted, and the screener does not say "see results" when nothing matched', () => {
  for (const lang of ['en', 'es']) {
    const s = t('window_need_any', { total: 6 }, lang);
    assert.match(s, /6/);
    assert.doesNotMatch(s, /\b1\b/);
  }
  assert.equal(t('window_need_any', { total: 6 }, 'en'), 'needs all 6 to be safe (your state has not said how many)');
  assert.doesNotMatch(t('st_incomplete', {}, 'en'), /see results/);
});

test('interpolation and fallback', () => {
  assert.equal(t('countdown_days', { n: 5 }, 'es'), '5 días');
  assert.equal(t('no_such_key', {}, 'es'), 'no_such_key');
});
