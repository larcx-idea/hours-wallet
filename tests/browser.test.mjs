// Headless check: load the real app in Chrome, run its built-in self-test
// (?selftest=1), and verify that nothing is requested from any other host.
// Skips when Chrome is not installed, unless REQUIRE_BROWSER=1 (CI sets it).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeServer } from '../scripts/serve.mjs';
import { findChrome, launchChrome } from './helpers/chrome.mjs';
import { JPEG_RGB } from './helpers/fixtures.mjs';
import { makeBackup } from '../js/backup.js';
import { makeDemoData } from '../js/demo.js';

const chrome = findChrome();
const required = process.env.REQUIRE_BROWSER === '1';

async function withApp(fn) {
  const requested = [];
  const server = makeServer(undefined, (url) => requested.push(url.pathname));
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  let browser;
  try {
    browser = await launchChrome(chrome);
  } catch (err) {
    server.close(); // otherwise the open server keeps the test process alive forever
    throw err;
  }
  const offsite = [];
  const errors = [];
  browser.on((msg) => {
    if (msg.method === 'Network.requestWillBeSent') {
      const u = msg.params.request.url;
      if (!u.startsWith(origin) && !/^(blob|data):/.test(u)) offsite.push(u);
    }
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(`${msg.params.entry.text} ${msg.params.entry.url || ''}`);
  });
  try {
    for (const domain of ['Network', 'Runtime', 'Log', 'Page']) await browser.send(`${domain}.enable`);
    await fn({ browser, origin, offsite, errors, requested });
  } finally {
    await browser.close();
    server.close();
  }
}

const skip = !chrome && !required ? 'Chrome not found (set CHROME_BIN to run the browser check)' : false;

/** Count records in one store of the app's IndexedDB database, from inside the page. */
const countStore = (browser, store, db = 'hours-wallet') => browser.evaluate(`new Promise((resolve, reject) => {
  const r = indexedDB.open('${db}');
  r.onsuccess = () => { const d = r.result; const q = d.transaction('${store}').objectStore('${store}').count(); q.onsuccess = () => { resolve(q.result); d.close(); }; q.onerror = () => reject(q.error); };
  r.onerror = () => reject(r.error);
})`);

async function setFiles(browser, selector, files) {
  const { root } = await browser.send('DOM.getDocument');
  const { nodeId } = await browser.send('DOM.querySelector', { nodeId: root.nodeId, selector });
  await browser.send('DOM.setFileInputFiles', { nodeId, files });
}

/** Read the saved settings record from the app's IndexedDB database. */
const readSettings = (browser, db = 'hours-wallet') => browser.evaluate(`new Promise((resolve, reject) => {
  const r = indexedDB.open('${db}');
  r.onsuccess = () => { const d = r.result; const q = d.transaction('settings').objectStore('settings').get('settings'); q.onsuccess = () => { resolve(q.result ? q.result.value : null); d.close(); }; q.onerror = () => reject(q.error); };
  r.onerror = () => reject(r.error);
})`);

/** Fill the Log form for a paid job and press Save. */
async function fillJob(browser, { date, source, hours, pay }) {
  await browser.evaluate(`(() => {
    const set = (id, v) => { document.querySelector(id).value = v; };
    set('#f-date', ${JSON.stringify(date)}); set('#f-source', ${JSON.stringify(source)}); set('#f-hours', ${JSON.stringify(String(hours))}); set('#f-pay', ${JSON.stringify(String(pay))});
    document.querySelector('.entry-form [type=submit]').click();
  })()`);
}

test('in-browser self-test passes, with no requests to any other host', { skip, timeout: 120000 }, async () => {
  assert.ok(chrome, 'REQUIRE_BROWSER=1 but no Chrome/Chromium was found; set CHROME_BIN');
  await withApp(async ({ browser, origin, offsite, errors, requested }) => {
    await browser.send('Page.navigate', { url: `${origin}/?selftest=1&today=2026-11-27` });
    const status = await browser.waitFor('document.body && document.body.dataset.selftest', 90000);
    const report = await browser.evaluate("document.getElementById('selftest-report')?.textContent || ''");
    console.log(report);
    assert.equal(status, 'pass', report);
    assert.deepEqual(offsite, [], 'the app must not contact any other host');
    assert.deepEqual(errors, [], 'no console errors or exceptions');
    assert.ok(requested.includes('/rules/federal.json'), 'rules were loaded from the same origin');
  });
});

test('a new user can log a gig entry with a photo, screen, build a packet, reload, delete', { skip, timeout: 120000 }, async () => {
  assert.ok(chrome);
  const dir = mkdtempSync(join(tmpdir(), 'hw-photo-'));
  const photo = join(dir, 'earnings.jpg');
  writeFileSync(photo, JPEG_RGB);
  try {
    await withApp(async ({ browser, origin, offsite, errors }) => {
      await browser.send('Page.setDownloadBehavior', { behavior: 'deny' });
      await browser.send('Page.navigate', { url: `${origin}/?today=2026-11-27#log` });
      await browser.waitFor("document.querySelector('.entry-form')");
      await browser.evaluate("[...document.querySelectorAll('.chip-btn')].find((b) => b.textContent.startsWith('Gig')).click()");
      await browser.waitFor("document.querySelector('#f-expenses')");
      await browser.evaluate(`(() => {
        const set = (id, v) => { document.querySelector(id).value = v; };
        set('#f-date', '2026-11-20'); set('#f-source', 'Delivery app'); set('#f-pay', '640'); set('#f-expenses', '40'); set('#f-hours', '30');
      })()`);
      const { root } = await browser.send('DOM.getDocument');
      const { nodeId } = await browser.send('DOM.querySelector', { nodeId: root.nodeId, selector: '#f-photos' });
      await browser.send('DOM.setFileInputFiles', { nodeId, files: [photo] });
      await browser.waitFor("document.querySelectorAll('.entry-form .thumb').length === 1");
      await browser.evaluate("document.querySelector('.entry-form [type=submit]').click()");
      await browser.waitFor("document.querySelectorAll('.entry').length === 1", 20000);
      assert.equal(await browser.evaluate("document.querySelectorAll('.entry .thumbs img').length"), 1, 'photo saved with the entry');
      assert.match(await browser.evaluate("document.querySelector('.card.compact').innerText"), /Met by income/, '$640 - $40 = $600');

      await browser.evaluate("location.hash = 'screener'");
      await browser.waitFor("document.querySelector('input[name=q-child13]')");
      await browser.evaluate("document.querySelector('input[name=q-child13][value=yes]').click()");
      await browser.waitFor("document.querySelector('#screen-results').innerText.includes('likely exempt')");

      await browser.evaluate("location.hash = 'packet'");
      await browser.waitFor("document.querySelector('.make-action button')");
      await browser.evaluate("document.querySelector('.make-action button').click()");
      await browser.waitFor("document.querySelector('#packet-status').innerText.includes('ready')", 20000);

      await browser.send('Page.navigate', { url: `${origin}/?today=2026-11-27#months` });
      await browser.waitFor("document.querySelectorAll('.month').length >= 1");
      assert.match(await browser.evaluate('document.body.innerText'), /November 2026[\s\S]*Met by income/, 'data survives a reload');

      await browser.evaluate("location.hash = 'log'");
      await browser.waitFor("document.querySelectorAll('.entry').length === 1");
      await browser.evaluate("window.confirm = () => true; document.querySelector('.entry .danger').click()");
      await browser.waitFor("document.querySelectorAll('.entry').length === 0");
      assert.deepEqual(offsite, []);
      assert.deepEqual(errors, []);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('demo mode renders months, meters and the cure timer', { skip, timeout: 120000 }, async () => {
  assert.ok(chrome);
  await withApp(async ({ browser, origin, offsite, errors }) => {
    await browser.send('Page.navigate', { url: `${origin}/?demo=1&today=2026-11-27#months` });
    await browser.waitFor("document.querySelectorAll('.month').length >= 4", 60000);
    const text = await browser.evaluate('document.body.innerText');
    assert.match(text, /Demo mode/);
    assert.match(text, /Met by income/);
    assert.match(text, /21 days left/, 'notice 9 days ago leaves 21 days');
    assert.match(text, /Covered so far/, 'Indiana needs 3 of 6 months; the demo has 3');
    assert.match(text, /34 days/);
    assert.match(text, /checks every 3 months/, 'Indiana check_every_months is shown');
    assert.match(text, /These rules start on January 1, 2027/, 'months before the start date are flagged');
    assert.match(text, /needs review/, 'Indiana window assumption is tagged');

    // Regression: the demo kept the dates from its first load, so later visits showed stale countdowns.
    await browser.send('Page.navigate', { url: `${origin}/?demo=1&today=2026-12-15#months` });
    await browser.waitFor("document.body.innerText.includes('December 15') || document.body.innerText.includes('January 18, 2027')", 60000);
    const later = await browser.evaluate('document.body.innerText');
    assert.match(later, /34 days/, 'the demo is rebuilt for the new day');
    assert.match(later, /21 days left/);

    // Regression: on a 360px screen the "Exemptions" tab label was cut off.
    await browser.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true });
    await browser.evaluate('new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))');
    const clipped = () => browser.evaluate("[...document.querySelectorAll('.tab span')].filter((s) => s.scrollWidth > s.clientWidth + 0.5).map((s) => s.textContent)");
    assert.deepEqual(await clipped(), [], 'no tab label is cut off at 360px (English)');
    await browser.evaluate("document.querySelector('.top-actions button').click()");
    await browser.waitFor("document.querySelector('nav').textContent.includes('Exenciones')");
    assert.deepEqual(await clipped(), [], 'no tab label is cut off at 360px (Spanish)');
    assert.equal(await browser.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), true, 'no sideways scroll');
    assert.deepEqual(offsite, []);
    assert.deepEqual(errors, []);
  });
});

// Regression: an exempt parent with no entries hit "Log some entries first." and a disabled Create PDF button.
test('an exempt parent with nothing logged can make a letters-only packet', { skip, timeout: 120000 }, async () => {
  assert.ok(chrome);
  await withApp(async ({ browser, origin, offsite, errors }) => {
    await browser.send('Page.setDownloadBehavior', { behavior: 'deny' });
    await browser.send('Page.navigate', { url: `${origin}/?today=2026-11-27#screener` });
    await browser.waitFor("document.querySelector('#q-age')");
    await browser.evaluate("(() => { const a = document.querySelector('#q-age'); a.value = '31'; a.dispatchEvent(new Event('change')); })()");
    await browser.evaluate("document.querySelector('input[name=q-child13][value=yes]').click()");
    await browser.waitFor("document.querySelector('#screen-results').innerText.includes('likely exempt')");
    await browser.evaluate("document.querySelector('#screen-results button.btn-primary').click()");
    await browser.waitFor("document.querySelector('.make-action button')");
    assert.equal(await browser.evaluate("document.querySelector('.make-action button').disabled"), false, 'Create PDF is enabled');
    assert.equal(await browser.evaluate("[...document.querySelectorAll('.checks label')].find((l) => l.textContent.includes('Caregiver attestation')).querySelector('input').checked"), true, 'caregiver letter is ticked');
    assert.match(await browser.evaluate('document.querySelector("main").innerText'), /You can still make a packet with just the letters/);
    await browser.evaluate("document.querySelector('.make-action button').click()");
    await browser.waitFor("document.querySelector('#packet-status').innerText.includes('ready')", 20000);
    assert.equal(await countStore(browser, 'entries'), 0);
    assert.deepEqual(offsite, []);
    assert.deepEqual(errors, []);
  });
});

// Regression: restoring {"app":"hours-wallet","version":1,"entries":[null],"attachments":[]} wiped every entry.
test('a damaged backup never touches the log, and a good restore asks first', { skip, timeout: 120000 }, async () => {
  assert.ok(chrome);
  const dir = mkdtempSync(join(tmpdir(), 'hw-backup-'));
  const badFile = join(dir, 'bad.json');
  const goodFile = join(dir, 'good.json');
  writeFileSync(badFile, JSON.stringify({ app: 'hours-wallet', version: 1, entries: [null], attachments: [] }));
  const demo = makeDemoData('2026-11-27');
  writeFileSync(goodFile, JSON.stringify(await makeBackup({ entries: demo.entries, attachments: [], settings: demo.settings })));
  try {
    await withApp(async ({ browser, origin, offsite, errors }) => {
      await browser.send('Page.navigate', { url: `${origin}/?today=2026-11-27#log` });
      await browser.waitFor("document.querySelector('.entry-form')");
      await fillJob(browser, { date: '2026-11-03', source: 'Corner Market', hours: 20, pay: 250 });
      await browser.waitFor("document.querySelectorAll('.entry').length === 1", 20000);
      await fillJob(browser, { date: '2026-11-10', source: 'Corner Market', hours: 22, pay: 275 });
      await browser.waitFor("document.querySelectorAll('.entry').length === 2", 20000);

      await browser.evaluate("location.hash = 'months'");
      await browser.waitFor("document.querySelector('#restore-file')");
      await setFiles(browser, '#restore-file', [badFile]);
      await browser.waitFor("document.querySelector('#toast').textContent.includes('Nothing was changed')");
      assert.equal(await countStore(browser, 'entries'), 2, 'damaged backup: both entries kept');

      await browser.evaluate("window.confirm = (m) => { window.__asked = m; return false; }");
      await setFiles(browser, '#restore-file', [goodFile]);
      await browser.waitFor('window.__asked');
      assert.match(await browser.evaluate('window.__asked'), /13 entries/);
      assert.equal(await countStore(browser, 'entries'), 2, 'cancelled restore: nothing replaced');

      await browser.evaluate("window.confirm = () => true");
      await setFiles(browser, '#restore-file', [goodFile]);
      await browser.waitFor("document.querySelector('#toast').textContent.includes('Backup restored')");
      assert.equal(await countStore(browser, 'entries'), 13, 'confirmed restore replaces the log');

      await browser.send('Page.navigate', { url: `${origin}/?today=2026-11-27#months` });
      await browser.waitFor("document.querySelectorAll('.month').length >= 4");
      assert.match(await browser.evaluate('document.body.innerText'), /Indiana/);
      assert.deepEqual(offsite, []);
      assert.deepEqual(errors, []);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Regressions: pay "1e308" was saved as $Infinity; age -5 said "may not apply"; an unreadable
// photo showed a raw English browser error and left already-shrunk photos orphaned.
test('bad amounts, bad ages and unreadable photos are caught without saving anything', { skip, timeout: 120000 }, async () => {
  assert.ok(chrome);
  const dir = mkdtempSync(join(tmpdir(), 'hw-heic-'));
  const good = join(dir, 'stub.jpg');
  const heic = join(dir, 'IMG_0001.heic');
  writeFileSync(good, JPEG_RGB);
  writeFileSync(heic, Buffer.from('not really an image, just bytes a browser cannot decode'));
  try {
    await withApp(async ({ browser, origin, offsite, errors }) => {
      await browser.send('Page.navigate', { url: `${origin}/?today=2026-11-27#log` });
      await browser.waitFor("document.querySelector('.entry-form')");
      await fillJob(browser, { date: '2026-11-03', source: 'Corner Market', hours: 10, pay: '1e308' });
      await browser.waitFor("document.querySelector('.form-errors').innerText.includes('too large')");
      await fillJob(browser, { date: '1900-01-01', source: 'Corner Market', hours: 10, pay: 100 });
      await browser.waitFor("document.querySelector('.form-errors').innerText.includes('Check the year')");
      assert.equal(await countStore(browser, 'entries'), 0);

      await setFiles(browser, '#f-photos', [good, heic]);
      await browser.waitFor("document.querySelectorAll('.entry-form .thumb').length === 2");
      await fillJob(browser, { date: '2026-11-03', source: 'Corner Market', hours: 10, pay: 125 });
      await browser.waitFor("document.querySelector('.form-errors').innerText.includes('IMG_0001.heic')", 20000);
      assert.match(await browser.evaluate("document.querySelector('.form-errors').innerText"), /screenshot/);
      assert.equal(await countStore(browser, 'attachments'), 0, 'no orphaned photos');
      assert.equal(await countStore(browser, 'entries'), 0);
      assert.equal(await browser.evaluate("document.querySelectorAll('.entry-form .thumb').length"), 1, 'the unreadable photo was taken off the list');
      await browser.evaluate("document.querySelector('.entry-form [type=submit]').click()");
      await browser.waitFor("document.querySelectorAll('.entry').length === 1", 20000);
      assert.equal(await countStore(browser, 'attachments'), 1, 'the good photo was saved with the entry');

      await browser.evaluate("location.hash = 'screener'");
      await browser.waitFor("document.querySelector('#q-age')");
      await browser.evaluate("(() => { const a = document.querySelector('#q-age'); a.value = '-5'; a.dispatchEvent(new Event('change')); })()");
      await browser.waitFor("document.querySelector('#q-age-err').textContent.includes('0 to 120')");
      const results = await browser.evaluate("document.querySelector('#screen-results').innerText");
      assert.doesNotMatch(results, /may not apply/);
      assert.match(results, /Answer the remaining questions/);
      assert.deepEqual(offsite, []);
      assert.deepEqual(errors, []);
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// Regressions (review): README step 3 promised a bilingual demo packet but the demo made an English one;
// months marked "high-unemployment county" in Indiana (an option Indiana has not said it offers) counted
// as covered ("you have 6"); and the federal window said "needs at least 1" while counting every month.
test('demo: bilingual packet, unconfirmed hardship marks are not counted, honest federal wording', { skip, timeout: 120000 }, async () => {
  assert.ok(chrome);
  await withApp(async ({ browser, origin, offsite, errors }) => {
    await browser.send('Page.setDownloadBehavior', { behavior: 'deny' });
    await browser.send('Page.navigate', { url: `${origin}/?demo=1&today=2026-11-27#packet` });
    await browser.waitFor("document.querySelector('.make-action button')", 60000);
    assert.equal(await browser.evaluate("document.querySelector('input[name=p-lang][value=both]').checked"), true, 'the demo packet is set to both languages');
    // The CSP blocks fetch() of blob: URLs, so keep a handle on the PDF blob as it is made.
    await browser.evaluate("(() => { const make = URL.createObjectURL; URL.createObjectURL = (b) => { if (b && b.type === 'application/pdf') window.__pdfBlob = b; return make.call(URL, b); }; })()");
    await browser.evaluate("document.querySelector('.make-action button').click()");
    await browser.waitFor("document.querySelector('#packet-status').innerText.includes('ready')", 30000);
    const pdfText = await browser.evaluate("window.__pdfBlob.arrayBuffer().then((b) => new TextDecoder('latin1').decode(b))");
    assert.ok(pdfText.startsWith('%PDF-'));
    assert.ok(pdfText.includes('(Summary by month)') && pdfText.includes('(Resumen por mes)'), 'the PDF has English and Spanish');

    await browser.evaluate("location.hash = 'months'");
    await browser.waitFor("document.querySelector('#ex-2026-06')");
    assert.match(await browser.evaluate("document.querySelector('#ex-2026-06 option[value=unemployment_county]').textContent"), /ask your state/);
    for (const m of ['2026-06', '2026-07', '2026-11']) {
      await browser.evaluate(`(() => { const s = document.querySelector('#ex-${m}'); s.value = 'unemployment_county'; s.dispatchEvent(new Event('change')); })()`);
      await browser.waitFor(`document.querySelector('#ex-${m}') && document.querySelector('#ex-${m}').value === 'unemployment_county'`);
    }
    await browser.waitFor("document.querySelector('.window').innerText.includes('3 more marked')");
    const win = await browser.evaluate("document.querySelector('.window').innerText");
    assert.match(win, /you have 3/);
    assert.doesNotMatch(win, /you have 6/);
    assert.equal(await browser.evaluate("[...document.querySelectorAll('.month .pill')].filter((p) => p.textContent === 'Marked, not confirmed').length"), 3);
    assert.match(await browser.evaluate("document.querySelector('#months-dyn').innerText"), /We do not know whether your state accepts this reason/);

    await browser.evaluate("(() => { const s = document.querySelector('#f-state'); s.value = 'US'; s.dispatchEvent(new Event('change')); })()");
    await browser.waitFor("document.querySelector('#f-state').value === 'US' && document.querySelector('.window')");
    const fed = await browser.evaluate("document.querySelector('.window').innerText");
    assert.match(fed, /needs all 6 to be safe/);
    assert.doesNotMatch(fed, /at least 1/);
    assert.deepEqual(offsite, []);
    assert.deepEqual(errors, []);
  });
});

// Regressions (review): "Delete everything" only appeared once entries existed, so a screener-only user had
// no full wipe; a tribal exemption (no letter) led to an empty packet; pay -500 was saved as $0.
test('screener-only data can be deleted, no dead-end packet button, negative numbers are errors', { skip, timeout: 120000 }, async () => {
  assert.ok(chrome);
  await withApp(async ({ browser, origin, offsite, errors }) => {
    await browser.send('Page.navigate', { url: `${origin}/?today=2026-11-27#months` });
    await browser.waitFor("document.querySelector('.card.data')");
    assert.equal(await browser.evaluate("Boolean(document.querySelector('.card.data .btn-danger'))"), false, 'nothing saved yet, nothing to delete');

    await browser.evaluate("location.hash = 'screener'");
    await browser.waitFor("document.querySelector('input[name=q-tribal]')");
    await browser.evaluate("document.querySelector('input[name=q-tribal][value=yes]').click()");
    await browser.waitFor("document.querySelector('#screen-results').innerText.includes('likely exempt')");
    assert.equal(await browser.evaluate("Boolean(document.querySelector('#screen-results button.btn-primary'))"), false, 'no "Make my packet" leading to an empty packet');
    assert.match(await browser.evaluate("document.querySelector('#screen-results').innerText"), /Hours Wallet has no letter for this/);

    await browser.evaluate("location.hash = 'packet'");
    await browser.waitFor("document.querySelector('#p-name')");
    await browser.evaluate("(() => { const n = document.querySelector('#p-name'); n.value = 'Test Person'; n.dispatchEvent(new Event('change')); })()");
    for (let i = 0; i < 50 && (await readSettings(browser))?.name !== 'Test Person'; i++) await new Promise((r) => setTimeout(r, 100));
    assert.equal((await readSettings(browser)).name, 'Test Person');
    await browser.evaluate("location.hash = 'months'");
    await browser.waitFor("document.querySelector('.card.data .btn-danger')");
    assert.equal((await readSettings(browser)).answers.tribal, 'yes');
    await browser.evaluate("window.confirm = () => true; document.querySelector('.card.data .btn-danger').click()");
    await browser.waitFor("document.querySelector('#toast').textContent.includes('Deleted')");
    const after = await readSettings(browser);
    assert.deepEqual(after.answers, {}, 'screener answers deleted');
    assert.equal(after.name, '', 'name deleted');

    await browser.evaluate("location.hash = 'log'");
    await browser.waitFor("document.querySelector('.entry-form')");
    await fillJob(browser, { date: '2026-11-03', source: 'Corner Market', hours: 10, pay: -500 });
    await browser.waitFor("document.querySelector('.form-errors').innerText.includes('below zero')");
    assert.equal(await browser.evaluate('document.activeElement && document.activeElement.id'), 'f-pay');
    await fillJob(browser, { date: '2026-11-03', source: 'Corner Market', hours: -5, pay: '' });
    await browser.waitFor("document.querySelector('.form-errors').innerText.includes('below zero')");
    assert.doesNotMatch(await browser.evaluate("document.querySelector('.form-errors').innerText"), /Add hours or pay/);
    assert.equal(await countStore(browser, 'entries'), 0, 'nothing saved');
    assert.deepEqual(offsite, []);
    assert.deepEqual(errors, []);
  });
});
