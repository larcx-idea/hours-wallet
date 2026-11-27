// Static checks on the shipped files: offline cache covers everything, no
// third-party scripts, a strict Content-Security-Policy, a valid manifest.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, existsSync, statSync } from 'node:fs';
import { readText, readJSON } from './helpers/fixtures.mjs';

const root = new URL('../', import.meta.url);
const list = (dir) => readdirSync(new URL(dir, root)).map((f) => `${dir}${f}`);

test('index.html loads only same-origin files that exist', () => {
  const html = readText('index.html');
  const refs = [...html.matchAll(/(?:src|href)="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(refs.length >= 5);
  for (const r of refs) {
    assert.ok(!/^(https?:)?\/\//.test(r), `external reference ${r}`);
    assert.ok(existsSync(new URL(r, root)), `missing ${r}`);
  }
});

test('Content-Security-Policy blocks other hosts', () => {
  const html = readText('index.html');
  const csp = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  assert.match(csp, /default-src 'self'/);
  assert.match(csp, /connect-src 'self'/);
  assert.match(csp, /script-src 'self'(;|$)/);
  assert.ok(!csp.includes('unsafe-inline') && !csp.includes('unsafe-eval'));
});

test('no network APIs or third-party hosts in app code', () => {
  for (const f of list('js/')) {
    const src = readText(f);
    assert.ok(!/XMLHttpRequest|sendBeacon|navigator\.sendBeacon|new WebSocket|EventSource/.test(src), `${f} uses a network API`);
    const fetches = [...src.matchAll(/fetch\(([^)]*)\)/g)].map((m) => m[1]);
    for (const arg of fetches) assert.ok(!/https?:/.test(arg), `${f} fetches ${arg}`);
    assert.ok(!/<script[^>]+src=["']https?:/.test(src));
  }
  const app = readText('js/app.js');
  assert.ok(!/analytics|gtag|telemetry/i.test(app), 'no analytics');
});

test('service worker precaches every app file, and every precached file exists', () => {
  const sw = readText('sw.js');
  const assets = JSON.parse(sw.match(/const ASSETS = (\[[\s\S]*?\]);/)[1].replace(/'/g, '"').replace(/,\s*\]/, ']'));
  const required = ['index.html', 'manifest.webmanifest', 'css/app.css', ...list('js/'), 'rules/index.json', 'rules/federal.json', ...list('rules/states/'), ...list('icons/')];
  for (const f of required) assert.ok(assets.includes(f), `sw.js does not cache ${f}`);
  for (const f of assets) if (f !== './') assert.ok(existsSync(new URL(f, root)), `sw.js caches missing file ${f}`);
});

test('rules index lists every state file', () => {
  const index = readJSON('rules/index.json');
  const files = list('rules/states/').map((f) => f.replace('rules/', ''));
  assert.deepEqual(index.states.map((s) => s.file).sort(), files.sort());
});

test('manifest is installable', () => {
  const m = readJSON('manifest.webmanifest');
  assert.equal(m.display, 'standalone');
  assert.equal(m.start_url, './');
  for (const size of ['192x192', '512x512']) assert.ok(m.icons.some((i) => i.sizes === size && i.type === 'image/png'), size);
  for (const i of m.icons) assert.ok(statSync(new URL(i.src, root)).size > 100, i.src);
});

test('local server serves the app with correct types and refuses paths outside the folder', async () => {
  const { makeServer } = await import('../scripts/serve.mjs');
  const server = makeServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const home = await fetch(`${base}/?demo=1`);
    assert.equal(home.status, 200);
    assert.match(home.headers.get('content-type'), /text\/html/);
    assert.match((await fetch(`${base}/js/app.js`)).headers.get('content-type'), /javascript/);
    assert.match((await fetch(`${base}/manifest.webmanifest`)).headers.get('content-type'), /manifest\+json/);
    assert.equal((await fetch(`${base}/%2e%2e%2foutside.txt`)).status, 403);
    assert.equal((await fetch(`${base}/missing.html`)).status, 404);
    const bad = await fetch(`${base}/%E0%A4%A`);
    assert.equal(bad.status, 400, 'bad percent-encoding is a 400, not a 500 with a stack message');
    assert.doesNotMatch(await bad.text(), /URIError/);
  } finally {
    server.close();
  }
});

test('repository files are present', () => {
  for (const f of ['README.md', 'LICENSE', 'CONTRIBUTING.md', '.github/workflows/ci.yml', '.github/workflows/pages.yml', 'package.json']) {
    assert.ok(existsSync(new URL(f, root)), f);
  }
  assert.match(readText('LICENSE'), /MIT License[\s\S]*larcx-idea contributors/);
  const readme = readText('README.md');
  assert.match(readme, /not legal advice/i);
  assert.match(readme, /Built with AI agents \(Claude Code\) as part of the larcx-idea open-source factory/);
  assert.match(readme, /Feedback wanted/);
});

// Privacy (review): on GitHub Pages every project of an organization shares one origin, and so one IndexedDB.
test('the app knows when it shares its web address with other pages', async () => {
  const { sharedHost } = await import('../js/config.js');
  const loc = (href) => { const u = new URL(href); return { protocol: u.protocol, hostname: u.hostname, host: u.host, pathname: u.pathname }; };
  assert.equal(sharedHost(loc('https://larcx-idea.github.io/hours-wallet/')), 'larcx-idea.github.io');
  assert.equal(sharedHost(loc('https://larcx-idea.github.io/hours-wallet/index.html?demo=1')), 'larcx-idea.github.io');
  assert.equal(sharedHost(loc('https://hours.example.org/')), null, 'own origin');
  assert.equal(sharedHost(loc('https://hours.example.org/index.html')), null);
  assert.equal(sharedHost(loc('http://localhost:8080/')), null);
  assert.equal(sharedHost(loc('http://127.0.0.1:8080/sub/')), null, 'local development');
  assert.equal(sharedHost({ protocol: 'file:', hostname: '', host: '', pathname: '/Users/x/index.html' }), null);
});

// Regression (review): README quickstart step 3 promised a bilingual packet, but the demo made an English one.
test('README quickstart matches the demo', async () => {
  const { makeDemoData } = await import('../js/demo.js');
  const readme = readText('README.md');
  const step3 = readme.match(/^3\. \*\*Packet\*\*.*$/m);
  assert.ok(step3, 'quickstart has a Packet step');
  if (/bilingual|English and Spanish/i.test(step3[0])) assert.equal(makeDemoData('2026-11-27').settings.packet.lang, 'both');
  assert.match(readme, /delete everything/i);
});
