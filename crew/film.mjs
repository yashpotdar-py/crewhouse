// Films a page while it is used, so that movement can be judged: a sheet of small pictures in order, and how smoothly it ran.
//   node crew/film.mjs <page file or http://localhost address> <picture.png> [phone|desktop] [step ...] [frames=12] [close=2] [reduced]
// Steps, in order: "tap=Words on it" "hover=Words on it" "type=Label: value" "key=Enter" "scroll=900" (or -900) "drag=50,50>80,40" (per cent of the screen) "wait=800"
// close=2: the sheet shows only the first 700 ms after step 2, to see how a movement begins and ends. reduced: as for somebody who asked for less movement.
// frames=1: no sheet, but one large picture of how it stands after the last step.
// The same limits as look.mjs: the picture inside a ticket folder, the page in that room or on this computer, no internet.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawn } from 'node:child_process'; import { pathToFileURL } from 'node:url';

const stop = why => { console.error(`STOP: ${why}`); process.exit(1); };
const STEP = /^(tap|hover|type|key|scroll|drag|wait)=(.+)$/, OPTION = /^(frames|close)=(\d+)$/, argv = process.argv.slice(2);
const steps = argv.map(a => STEP.exec(a)).filter(Boolean).map(m => [m[1], m[2].trim()]), option = Object.fromEntries(argv.map(a => OPTION.exec(a)).filter(Boolean).map(m => [m[1], +m[2]]));
const reduced = argv.includes('reduced'), [page, out, size = 'desktop', extra] = argv.filter(a => !STEP.test(a) && !OPTION.test(a) && a !== 'reduced');
const SIZE = { phone: [390, 844], desktop: [1366, 860] }[size], count = Math.min(option.frames || 12, 30);
if (!page || !/\.png$/i.test(out || '') || !SIZE || extra) stop('use: film.mjs <page> <picture.png> [phone|desktop] ["tap=Words"] ["hover=Words"] ["type=Label: value"] [key=Enter] [scroll=900] ["drag=50,50>80,40"] [wait=800] [frames=12] [close=2] [reduced]');
for (const [k, v] of steps) if (k === 'type' && !v.includes(':') || ['scroll', 'wait'].includes(k) && !/^-?\d{1,5}$/.test(v) || k === 'drag' && !/^\d{1,3},\d{1,3}>\d{1,3},\d{1,3}$/.test(v)) stop(`not understood: ${k}=${v}`);
if (option.close && !steps[option.close - 1]) stop(`there is no step ${option.close}`);

const real = p => { let d = path.resolve(p), rest = []; while (!fs.existsSync(d)) { rest.unshift(path.basename(d)); d = path.dirname(d); } return path.join(fs.realpathSync.native(d), ...rest); };
const picture = real(out), ticket = /^(.*[\\/]rooms[\\/][^\\/]+)[\\/]tickets[\\/][^\\/]+[\\/]/i.exec(picture); if (!ticket) stop('the picture must go inside a ticket folder');
let address;
if (/^https?:/i.test(page)) { const u = new URL(page); if (!['localhost', '127.0.0.1', '[::1]'].includes(u.hostname) || u.username) stop('only pages on this computer (localhost)'); address = u.href; }
else { const f = real(page); if (!f.toLowerCase().startsWith(ticket[1].toLowerCase() + path.sep) || !/\.(html?|svg)$/i.test(f) || !fs.existsSync(f)) stop('the page must be an existing html or svg file in the same room'); address = pathToFileURL(f).href; }
const browser = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(b => fs.existsSync(b)) || stop('no browser found');

const nap = ms => new Promise(r => setTimeout(r, ms));
// Counts inside the page: the time between two drawn frames, and what jumped without being touched.
const COUNT = `(() => { const w = window.__film = { gaps: [], shifts: [] }; let last = 0; const tick = t => { if (last) w.gaps.push([t, t - last]); last = t; requestAnimationFrame(tick); }; requestAnimationFrame(tick);
  try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) w.shifts.push([e.startTime, e.value, (e.sources || []).map(s => s.node && (s.node.id ? '#' + s.node.id : (s.node.className && typeof s.node.className === 'string' ? '.' + s.node.className.split(' ')[0] : s.node.nodeName.toLowerCase()))).filter(Boolean).slice(0, 3).join(' ')]); }).observe({ type: 'layout-shift', buffered: true }); } catch {} })()`;
const FIND = (css, words) => `(() => { const plain = t => (t || '').replace(/\\s+/g, ' ').trim().toLowerCase(), w = plain(${JSON.stringify(words)}), name = e => plain(e.getAttribute('aria-label') || (e.labels && e.labels[0] && e.labels[0].textContent) || e.innerText || e.textContent || e.value || e.placeholder);
  const all = [...document.querySelectorAll(${JSON.stringify(css)})].filter(e => e.getClientRects().length), e = all.find(e => name(e) === w) || all.filter(e => name(e).includes(w)).sort((a, b) => name(a).length - name(b).length)[0]; if (!e) return null;
  const at = e.getBoundingClientRect(); if (at.top < 0 || at.bottom > innerHeight) e.scrollIntoView({ block: 'center', behavior: 'instant' }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`;

const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'film-')), child = spawn(browser, ['--headless=new', '--no-first-run', '--hide-scrollbars', '--disable-extensions', '--enable-unsafe-swiftshader', '--mute-audio', '--proxy-server=http://127.0.0.1:9', `--user-data-dir=${profile}`, '--remote-debugging-port=0', `--window-size=${SIZE}`, 'about:blank'], { stdio: 'ignore', windowsHide: true });
const late = setTimeout(() => { child.kill(); stop('it took longer than 90 seconds'); }, 90_000);
let failed, said = [];
try {
  const portFile = path.join(profile, 'DevToolsActivePort'); for (let i = 0; !fs.existsSync(portFile) && i < 150; i++) await nap(100);
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0], tab = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'), ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('the browser does not answer')); });
  let n = 0; const waiting = new Map(), hear = {}; ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id) { const w = waiting.get(d.id); waiting.delete(d.id); d.error ? w.no(new Error(d.error.message)) : w.ok(d.result); } else hear[d.method]?.(d.params); };
  const send = (method, params = {}) => new Promise((ok, no) => { waiting.set(++n, { ok, no }); ws.send(JSON.stringify({ id: n, method, params })); }), value = async e => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.value;
  const wrong = new Set(); hear['Runtime.exceptionThrown'] = p => wrong.add((p.exceptionDetails.exception?.description || p.exceptionDetails.text).split('\n')[0]); hear['Log.entryAdded'] = p => { if (p.entry.level === 'error') wrong.add(`${p.entry.text} ${p.entry.url || ''}`.trim().slice(0, 200)); };
  for (const d of ['Page', 'Runtime', 'Log']) await send(`${d}.enable`);
  const view = (w, h, mobile) => send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
  await view(...SIZE, size === 'phone'); await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: reduced ? 'reduce' : 'no-preference' }] }); const counter = await send('Page.addScriptToEvaluateOnNewDocument', { source: COUNT });
  const mouse = (type, x, y, more = {}) => send('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' && !more.buttons ? 'none' : 'left', clickCount: type === 'mouseMoved' ? 0 : 1, ...more });

  // Goes through the steps once. Says when each began, in the page's own time.
  const play = async () => {
    const loaded = new Promise(r => { hear['Page.loadEventFired'] = r; }); await send('Page.navigate', { url: address }); await Promise.race([loaded, nap(15000)]); const marks = [[0, 'opened']]; await nap(1200);
    for (const [k, v] of steps) {
      marks.push([await value('performance.now()'), `${k} ${v}`]);
      if (k === 'wait') await nap(Math.min(+v, 15000));
      else if (k === 'key') for (const type of ['keyDown', 'keyUp']) await send('Input.dispatchKeyEvent', { type, key: v, code: v, windowsVirtualKeyCode: { Enter: 13, Escape: 27, Tab: 9, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40 }[v] || v.toUpperCase().charCodeAt(0), ...(type === 'keyDown' && (v.length === 1 || v === 'Enter') ? { text: v === 'Enter' ? '\r' : v } : {}) });
      else if (k === 'scroll') { const parts = Math.max(8, Math.round(Math.abs(+v) / 60)); for (let i = 0; i < parts; i++) { await send('Input.dispatchMouseEvent', { type: 'mouseWheel', x: SIZE[0] / 2, y: SIZE[1] / 2, deltaX: 0, deltaY: +v / parts }); await nap(16); } }
      else if (k === 'drag') { const [a, b] = v.split('>').map(p => p.split(',').map((q, i) => q / 100 * SIZE[i])); await mouse('mouseMoved', ...a); await mouse('mousePressed', ...a); for (let i = 1; i <= 20; i++) { await mouse('mouseMoved', a[0] + (b[0] - a[0]) * i / 20, a[1] + (b[1] - a[1]) * i / 20, { buttons: 1 }); await nap(16); } await mouse('mouseReleased', ...b); }
      else { const i = v.indexOf(':'), where = await value(k === 'type' ? FIND('input,textarea,select,[contenteditable]', v.slice(0, i)) : FIND(k === 'tap' ? 'button,a,summary,label,select,input,[role],[onclick],[tabindex]' : '*', v)); if (!where) { const it = `NOT FOUND: ${k} ${v}`; if (!said.includes(it)) said.push(it); continue; }
        await mouse('mouseMoved', ...where); if (k !== 'hover') { await mouse('mousePressed', ...where); await mouse('mouseReleased', ...where); } if (k === 'type') await send('Input.insertText', { text: v.slice(i + 1).trim() }); }
      await nap(k === 'wait' ? 0 : 900);
    }
    marks.push([await value('performance.now()'), 'end']); return marks;
  };

  // Once to count, without a camera, which would slow it down; once to film.
  await send('Page.navigate', { url: address }); await nap(1500); // a cold browser stutters by itself
  const marks = await play(), film = await value('window.__film') || { gaps: [], shifts: [] }, between = (list, a, b) => list.filter(([t]) => t >= a && t < b);
  const lines = marks.slice(0, -1).map(([from, name], i) => { const g = between(film.gaps, from + (i ? 0 : 300), marks[i + 1][0]).map(x => x[1]).sort((a, b) => a - b); if (!g.length) return `${i}. ${name}: no frames drawn`; const slow = g.filter(x => x > 34).length; return `${i}. ${name}: ${Math.round(1000 / g[g.length >> 1])} pictures a second, longest wait ${Math.round(g.at(-1))} ms${slow ? `, ${slow} hitch${slow > 1 ? 'es' : ''} over 34 ms` : ', smooth'}`; });
  const jumps = film.shifts.filter(s => s[1] > 0.01).map(s => `${Math.round(s[0])} ms: ${s[2] || 'something'} jumped (${s[1].toFixed(2)})`);
  const shots = []; hear['Page.screencastFrame'] = p => { shots.push([p.metadata.timestamp * 1000, p.data]); send('Page.screencastFrameAck', { sessionId: p.sessionId }).catch(() => {}); };
  await send('Page.startScreencast', { format: 'jpeg', quality: 82, maxWidth: SIZE[0], maxHeight: SIZE[1] }); const marks2 = await play(), zero = await value('performance.timeOrigin'); await send('Page.stopScreencast'); await nap(150); const still = count === 1 && Buffer.from((await send('Page.captureScreenshot', { format: 'png' })).data, 'base64');
  const [a, b] = option.close ? [marks2[option.close][0], marks2[option.close][0] + 700] : [0, marks2.at(-1)[0]], cells = [];
  for (let i = 0; i < count; i++) { const t = a + (b - a) * (i + (option.close ? 0 : 0.5)) / (option.close ? count - 1 : count), s = shots.filter(x => x[0] - zero <= t + 8).at(-1); if (s && s[0] >= zero - 50) cells.push([t, s[1], marks2.filter(m => m[0] <= t).at(-1)[1]]); }
  if (!cells.length) throw new Error('no pictures came from the page');
  if (count === 1) { fs.mkdirSync(path.dirname(picture), { recursive: true }); fs.writeFileSync(picture, still); }
  else {
  const cols = size === 'phone' ? Math.min(6, cells.length) : Math.min(3, cells.length), wide = size === 'phone' ? 300 : 620, tall = Math.round(wide * SIZE[1] / SIZE[0]), rows = Math.ceil(cells.length / cols), html = `<body style="margin:0;background:#777;font:14px sans-serif;display:grid;grid-template-columns:repeat(${cols},${wide}px);gap:8px;padding:8px">${cells.map(([t, d, m]) => `<div style="background:#fff"><div style="padding:3px 6px;height:18px;overflow:hidden;white-space:nowrap">${Math.round(t)} ms · ${m.replace(/[<&]/g, '')}</div><img src="data:image/jpeg;base64,${d}" style="display:block;width:${wide}px;height:${tall}px"></div>`).join('')}`;
  const w = cols * (wide + 8) + 8, h = rows * (tall + 32) + 8; await send('Page.removeScriptToEvaluateOnNewDocument', counter); await send('Page.navigate', { url: 'about:blank' }); await nap(200); await view(w, h, false); await send('Page.setDocumentContent', { frameId: (await send('Page.getFrameTree')).frameTree.frame.id, html }); await value('Promise.all([...document.images].map(i => i.decode())).then(() => 1)');
  const shot = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 0, width: w, height: h, scale: 1 } }); fs.mkdirSync(path.dirname(picture), { recursive: true }); fs.writeFileSync(picture, Buffer.from(shot.data, 'base64'));
  }
  said.push(...lines, ...(jumps.length ? ['Jumped by itself:', ...jumps.slice(0, 6)] : []), ...(wrong.size ? ['Errors in the page:', ...[...wrong].slice(0, 6)] : []));
} catch (e) { failed = e.message; } finally { clearTimeout(late); child.kill(); await nap(300); try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 250 }); } catch { /* the browser may hold it a moment longer */ } }
if (failed) stop(failed);
console.log(`FILM ${picture} (${size}, read from left to right). Open it with Read. The internet was off for the page.\n${said.join('\n')}`); process.exit(0);
