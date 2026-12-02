// Device preferences that are not part of the account, and small helpers for the settings screens.

const KEY = 'mpc.reduceMotion';

export function reduceMotion(): boolean {
  try { return localStorage.getItem(KEY) === '1'; } catch { return false; }
}

/** Reflect the stored choice on <html>; styles.css switches animations and transitions off under the attribute. */
export function applyReduceMotion(on = reduceMotion()) {
  if (on) document.documentElement.setAttribute('data-reduce-motion', '1');
  else document.documentElement.removeAttribute('data-reduce-motion');
}

export function setReduceMotion(on: boolean) {
  try { if (on) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY); } catch { /* ignore */ }
  applyReduceMotion(on);
}

/** "Chrome, Windows" from a raw user-agent string; null when nothing is recognised. */
export function deviceLabel(ua: string | null): string | null {
  if (!ua) return null;
  const browser = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge'
    : /OPR\/|Opera/.test(ua) ? 'Opera'
    : /SamsungBrowser\//.test(ua) ? 'Samsung Internet'
    : /Firefox\/|FxiOS\//.test(ua) ? 'Firefox'
    : /Chrome\/|CriOS\//.test(ua) ? 'Chrome'
    : /Safari\//.test(ua) ? 'Safari'
    : null;
  const os = /iPhone|iPod/.test(ua) ? 'iPhone'
    : /iPad/.test(ua) ? 'iPad'
    : /Android/.test(ua) ? 'Android'
    : /Windows/.test(ua) ? 'Windows'
    : /Macintosh|Mac OS X/.test(ua) ? 'Mac'
    : /CrOS/.test(ua) ? 'ChromeOS'
    : /Linux/.test(ua) ? 'Linux'
    : null;
  if (!browser && !os) return null;
  return [browser, os].filter(Boolean).join(', ');
}
