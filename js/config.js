// Public links. A clinic or legal aid group running its own copy can change these.
export const VERSION = '0.1.2';
export const APP_URL = 'https://larcx-idea.github.io/hours-wallet/';
export const REPO_URL = 'https://github.com/larcx-idea/hours-wallet';
export const ISSUES_URL = 'https://github.com/larcx-idea/hours-wallet/issues';

/**
 * Browsers keep saved data (IndexedDB) per origin, not per folder. When this app
 * runs in a folder of a host (for example https://larcx-idea.github.io/hours-wallet/),
 * every other page on that host shares its storage. Returns that host so the app
 * can say so, or null when the app has the origin to itself (or runs locally).
 */
export function sharedHost(loc) {
  if (!loc || loc.protocol === 'file:') return null;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(loc.hostname || '')) return null;
  const folder = String(loc.pathname || '/').replace(/[^/]*$/, '');
  return folder !== '/' ? loc.host : null;
}
