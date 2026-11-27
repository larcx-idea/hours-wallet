import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeBackup, readBackup, prepareRestore, cleanSettings, bytesToBase64, base64ToBytes } from '../js/backup.js';
import { memoryStore } from '../js/store.js';
import { makeDemoData } from '../js/demo.js';
import { JPEG_RGB } from './helpers/fixtures.mjs';

test('base64 round-trip for binary data', () => {
  const bytes = new Uint8Array(70000).map((_, i) => (i * 31) % 256);
  assert.deepEqual(base64ToBytes(bytesToBase64(bytes)), bytes);
});

test('backup file round-trips entries, settings and photos', async () => {
  const { entries, settings } = makeDemoData('2026-11-27');
  const attachments = [{ id: 'a1', entryId: entries[0].id, blob: new Blob([JPEG_RGB], { type: 'image/jpeg' }), width: 4, height: 3 }];
  const file = JSON.parse(JSON.stringify(await makeBackup({ entries, attachments, settings }, new Date('2026-11-27T12:00:00Z'))));
  assert.equal(file.app, 'hours-wallet');
  assert.equal(file.exported_at, '2026-11-27T12:00:00.000Z');
  const back = readBackup(file);
  assert.deepEqual(back.entries, entries);
  assert.deepEqual(back.settings, settings);
  assert.equal(back.attachments[0].width, 4);
  assert.deepEqual(new Uint8Array(await back.attachments[0].blob.arrayBuffer()), JPEG_RGB);
});

test('rejects files that are not backups', () => {
  assert.throws(() => readBackup({ app: 'other' }), /Not a Hours Wallet backup/);
  assert.throws(() => readBackup({ app: 'hours-wallet', version: 99, entries: [], attachments: [] }), /newer/);
  assert.throws(() => readBackup(null));
});

test('memory store works like the IndexedDB store', async () => {
  const s = memoryStore();
  await s.put('entries', { id: 'x', v: 1 });
  await s.put('settings', { key: 'settings', value: { lang: 'es' } });
  assert.deepEqual(await s.get('entries', 'x'), { id: 'x', v: 1 });
  assert.equal((await s.all('entries')).length, 1);
  assert.deepEqual((await s.get('settings', 'settings')).value, { lang: 'es' });
  await s.del('entries', 'x');
  assert.equal((await s.all('entries')).length, 0);
});

// Regression: a backup that passed readBackup but held a bad entry used to wipe
// the log, because the stores were cleared before each entry was checked.
test('restore: a damaged backup is rejected before anything is cleared', () => {
  const bad = [
    { app: 'hours-wallet', version: 1, entries: [null], attachments: [] },
    { app: 'hours-wallet', version: 1, entries: ['text'], attachments: [] },
    { app: 'hours-wallet', version: 1, entries: [{ type: 'job', date: '2026-11-02', source: 'Shop', pay: 1e308 }], attachments: [] },
    { app: 'hours-wallet', version: 1, entries: [{ type: 'job', date: 'not a date', source: 'Shop', hours: 4 }], attachments: [] },
    { app: 'hours-wallet', version: 1, entries: [{ type: 'job', date: '2026-11-02', source: '', hours: 4 }], attachments: [] },
    { app: 'hours-wallet', version: 1, entries: [], attachments: [null] },
    { app: 'hours-wallet', version: 1, entries: [], attachments: [{ id: 'a1' }] },
    // The app never writes negative numbers; one in a file means it was damaged or edited.
    { app: 'hours-wallet', version: 1, entries: [{ type: 'job', date: '2026-11-02', source: 'Shop', hours: 10, pay: -500 }], attachments: [] },
    { app: 'hours-wallet', version: 1, entries: [{ type: 'job', date: '2026-11-02', source: 'Shop', hours: -5, pay: 50 }], attachments: [] },
  ];
  for (const file of bad) assert.throws(() => prepareRestore(file), undefined, JSON.stringify(file));
});

test('restore: the app flow keeps the current log when the backup is damaged', async () => {
  // Mirrors js/app.js restore(): prepare first, and only clear + write if that worked.
  const store = memoryStore();
  const { entries } = makeDemoData('2026-11-27');
  for (const en of entries.slice(0, 6)) await store.put('entries', en);
  const attempt = async (file) => {
    const data = prepareRestore(file);
    for (const s of ['entries', 'attachments']) await store.clear(s);
    for (const en of data.entries) await store.put('entries', en);
  };
  await assert.rejects(attempt({ app: 'hours-wallet', version: 1, entries: [null], attachments: [] }));
  assert.equal((await store.all('entries')).length, 6, 'all 6 entries are still there');
});

test('restore: a good backup comes back cleaned, including demo data', async () => {
  const { entries, settings } = makeDemoData('2026-11-27');
  const file = JSON.parse(JSON.stringify(await makeBackup({ entries, attachments: [], settings })));
  const data = prepareRestore(file);
  assert.equal(data.entries.length, entries.length);
  assert.deepEqual(data.entries.map((e) => e.id), entries.map((e) => e.id));
  assert.equal(data.settings.state, 'IN');
  assert.equal(data.settings.answers.age, '34');
  // Odd shapes in an edited file become safe defaults instead of crashing the app later.
  const odd = prepareRestore({ app: 'hours-wallet', version: 1, entries: [{ type: 'job', date: '2026-11-02', source: 'Shop', hours: 4, createdAt: 5, id: 7, attachmentIds: [1, 'a'] }], attachments: [], settings: { answers: null, monthNotes: 'x', packet: { months: 'x' }, mode: 'other', renewalDate: 'soon' } });
  assert.equal(typeof odd.entries[0].createdAt, 'string');
  assert.equal(typeof odd.entries[0].id, 'string');
  assert.deepEqual(odd.entries[0].attachmentIds, ['a']);
  assert.deepEqual(odd.settings.answers, {});
  assert.deepEqual(odd.settings.monthNotes, {});
  assert.deepEqual(odd.settings.packet.months, []);
  assert.equal(odd.settings.mode, 'renewal');
  assert.equal(odd.settings.renewalDate, '');
  assert.deepEqual(cleanSettings(null).answers, {});
  // The demo's packet preset (language only) survives a backup, so the restored demo still makes a bilingual packet.
  assert.deepEqual(data.settings.packet, { lang: 'both' });
});
