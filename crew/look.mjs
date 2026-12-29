// Takes a picture of a page with the installed browser, without opening a window, so it can be looked at with Read.
// Use: node crew/look.mjs <page file or http://localhost address> <picture.png> [phone|desktop] [at=17:40] ["tap=Words on the button"] ["type=Label: value"]
// at, tap and type work on an html file: the clock starts at that time, then the taps and typing happen in the order given.
// The picture must go inside a ticket folder. The page must be in that room, or on this computer's localhost.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn, spawnSync } from 'node:child_process'; import { fileURLToPath, pathToFileURL } from 'node:url';

const stop = why => { console.error(`STOP: ${why}`); process.exit(1); };
const isStep = a => /^(at|tap|type)=/.test(a), args = process.argv.slice(2);
const [page, out, size = 'phone', extra] = args.filter(a => !isStep(a));
const steps = args.filter(isStep).map(a => [a.slice(0, a.indexOf('=')), a.slice(a.indexOf('=') + 1)]);
const SIZES = { phone: '500,900', desktop: '1366,900' };
if (!page || !/\.png$/i.test(out || '') || !SIZES[size] || extra) stop('use: look.mjs <page> <picture.png> [phone|desktop] [at=17:40] ["tap=Words on the button"] ["type=Label: value"]');
for (const [k, v] of steps) if (!v.trim() || (k === 'at' && !/^(\d{4}-\d\d-\d\dT)?([01]\d|2[0-3]):[0-5]\d$/.test(v)) || (k === 'type' && !v.includes(':'))) stop(`not understood: ${k}=${v}`);

const real = p => { let d = path.resolve(p), rest = []; while (!fs.existsSync(d)) { rest.unshift(path.basename(d)); d = path.dirname(d); } return path.join(fs.realpathSync.native(d), ...rest); };
const picture = real(out), ticket = /^(.*[\\/]rooms[\\/][^\\/]+)[\\/]tickets[\\/][^\\/]+[\\/]/i.exec(picture);
if (!ticket) stop('the picture must go inside a ticket folder');
let address, file;
if (/^https?:/i.test(page)) {
  const u = new URL(page); if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) || u.username) stop('only pages on this computer (localhost)');
  address = u.href;
} else {
  const f = real(page); if (!f.toLowerCase().startsWith(ticket[1].toLowerCase() + path.sep) || !/\.(html?|svg)$/i.test(f) || !fs.existsSync(f)) stop('the page must be an existing html or svg file in the same room');
  address = pathToFileURL(f).href; file = f;
}
if (steps.length && !/\.html?$/i.test(file || '')) stop('at, tap and type need an html file');
// Runs inside the page. What cannot be found is written across the top of the picture, so it is never missed.
function act(steps) {
  const at = steps.filter(s => s[0] === 'at').pop();
  if (at) {
    const Real = Date, want = new Real(), [d, t] = at[1].includes('T') ? at[1].split('T') : [null, at[1]];
    if (d) { const [y, m, n] = d.split('-').map(Number); want.setFullYear(y, m - 1, n); }
    want.setHours(...t.split(':').map(Number), 0, 0); const shift = want - Real.now();
    window.Date = class extends Real { constructor(...a) { if (a.length) super(...a); else super(Real.now() + shift); } static now() { return Real.now() + shift; } };
  }
  const plain = t => (t || '').replace(/\s+/g, ' ').trim().toLowerCase(), seen = e => e.getClientRects().length > 0;
  const name = e => plain(e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].textContent) || e.innerText || e.value || e.placeholder);
  const pick = (css, words) => { const all = [...document.querySelectorAll(css)].filter(e => seen(e) || e.labels?.length && seen(e.labels[0])), w = plain(words); return all.find(e => name(e) === w) || all.find(e => name(e).includes(w)); };
  const missed = t => { const b = document.createElement('div'); b.textContent = t; b.style.cssText = 'position:fixed;z-index:2147483647;top:0;left:0;right:0;padding:8px;background:#c00;color:#fff;font:16px sans-serif'; document.body.append(b); };
  addEventListener('load', async () => {
    for (const [k, v] of steps) {
      if (k === 'at') continue; await new Promise(r => setTimeout(r, 200));
      if (k === 'tap') { const e = pick('button,a,summary,label,select,input,[role],[onclick]', v); if (!e) { missed('NOT FOUND: tap ' + v); return; } e.scrollIntoView({ block: 'nearest' }); e.focus?.(); e.click(); continue; }
      const i = v.indexOf(':'), e = pick('input,textarea,select', v.slice(0, i)); if (!e) { missed('NOT FOUND: field ' + v.slice(0, i)); return; }
      e.focus(); Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set.call(e, v.slice(i + 1).trim()); for (const n of ['input', 'change']) e.dispatchEvent(new Event(n, { bubbles: true }));
    }
  });
}
const watched = address;
// The way below never ends on a page that draws 3D, so film.mjs takes that picture. It cannot set a clock.
const draws3d = f => { try { const s = fs.readFileSync(f, 'utf8'), scripts = [...s.matchAll(/<script[^>]+src=["']?([^"'\s>]+)/gi)].map(m => m[1]).filter(u => !/^(https?:)?\/\//i.test(u)); return [s, ...scripts.map(u => { try { return fs.readFileSync(path.resolve(path.dirname(f), decodeURIComponent(u.split(/[?#]/)[0])), 'utf8'); } catch { return ''; } })].some(t => /WebGLRenderer|getContext\(\s*["'`]webgl/.test(t)); } catch { return false; } };
const byFilm = () => { const r = spawnSync(process.execPath, [fileURLToPath(new URL('./film.mjs', import.meta.url)), page, out, size, ...args.filter(isStep), 'frames=1'], { encoding: 'utf8', timeout: 100000, windowsHide: true }); if (r.status !== 0 || !fs.existsSync(picture)) stop(String(r.stderr || r.error?.message || 'no picture was made').trim()); console.log(`PICTURE ${picture} (${size}, a page with 3D). Open it with Read. The internet is off for the page.\n${r.stdout.split('\n').slice(1).join('\n')}`.trim()); process.exit(0); };
if (file && draws3d(file)) { if (steps.some(([k]) => k === 'at')) stop('at= cannot be used on a page with 3D'); byFilm(); }
const browser = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(b => fs.existsSync(b)) || stop('no browser found');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'look-'));
let failed;
try {
  fs.mkdirSync(path.dirname(picture), { recursive: true }); fs.rmSync(picture, { force: true });
  if (steps.length) {
    // A copy of the page with the steps in front; its own files are still found beside the original.
    const src = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''), copy = path.join(profile, 'page.html');
    const first = `<base href="${pathToFileURL(path.dirname(file) + path.sep).href}"><script>(${act})(${JSON.stringify(steps).replace(/</g, '\\u003c')})</script>`;
    const head = /<head[^>]*>/i.exec(src) || /<html[^>]*>/i.exec(src) || /<!doctype[^>]*>/i.exec(src), cut = head ? head.index + head[0].length : 0;
    fs.writeFileSync(copy, src.slice(0, cut) + (/<meta[^>]+charset/i.test(src) ? '' : '<meta charset="utf-8">') + first + src.slice(cut)); address = pathToFileURL(copy).href;
  }
  // The browser cannot go narrower than 500, so a phone is a 390 wide frame inside the window.
  if (size === 'phone') {
    const frame = path.join(profile, 'phone.html');
    fs.writeFileSync(frame, `<!doctype html><body style="margin:0;background:#888"><iframe src="${address.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}" style="border:0;width:390px;height:844px;background:#fff"></iframe>`);
    address = pathToFileURL(frame).href;
  }
  // The proxy that leads nowhere keeps the page from reaching the internet; localhost still works.
  const r = spawnSync(browser, ['--headless=new', '--disable-gpu', '--no-first-run', '--hide-scrollbars', '--disable-extensions', '--proxy-server=http://127.0.0.1:9', `--user-data-dir=${profile}`, `--window-size=${SIZES[size]}`, '--virtual-time-budget=4000', `--screenshot=${picture}`, address], { encoding: 'utf8', timeout: 45000, windowsHide: true });
  if (!fs.existsSync(picture)) failed = `no picture was made. ${String(r.error?.message || r.stderr || '').trim().slice(-300)}`;
} finally { try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch { /* the browser may hold it a moment longer */ } }
if (failed && !steps.length && !file) byFilm();
if (failed) stop(failed);
// The user can watch the same page in Orca; nobody waits for that.
spawn(process.execPath, [fileURLToPath(new URL('./show.mjs', import.meta.url)), ticket[1], watched], { detached: true, stdio: 'ignore', windowsHide: true }).on('error', () => {}).unref();
console.log(`PICTURE ${picture} (${size}${steps.map(([k, v]) => `, ${k} ${v}`).join('')}). Open it with Read. The internet is off for the page.`);
