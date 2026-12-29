// Draws the tree or the desks. Which of the two is written in the file that was opened: "tree" or "desks".
import { T } from './theme.js';
import { ROLE, scene, happened, lastDay, doing, many, clock, when, dayName, told } from './state.js';
const W = T.words, big = T.look === 'tree' && await import('./tree.js');

const PATH = { you: 'M12 12.500a4.200 4.200 0 1 0 0-8.400 4.200 4.200 0 0 0 0 8.400zM4.500 20.500c.8-4 3.800-5.800 7.500-5.800s6.700 1.800 7.500 5.800', shard: 'M19.500 9.500A8 8 0 1 1 13 4.100M15.500 3l5 5-4 1.500z', advocate: 'M12 3c3.200 4 5 6.200 5 9.800a5 5 0 0 1-10 0C7 9.200 8.800 7 12 3zM12 12c1.200 1.500 1.700 2.300 1.700 3.300a1.700 1.700 0 0 1-3.400 0c0-1 .5-1.800 1.700-3.300zM8 21h8', researcher: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.300 15.300 20.500 20.500', planner: 'M12 5.500 6.500 20M12 5.500 17.500 20M12 5.500V3M8.700 14.500c2.200 1.200 4.400 1.200 6.600 0', architect: 'M4 20V9l8-5 8 5v11M4 20h16M8 20v-7a4 4 0 0 1 8 0v7', designer: 'M2.800 12S6.200 6.300 12 6.300 21.200 12 21.200 12 17.800 17.700 12 17.700 2.800 12 2.800 12zM12 9.500a2.500 2.500 0 1 0 0 5 2.500 2.500 0 0 0 0-5z', writer: 'M20 4c-7 0-12 4.500-13.500 11L5 20M20 4c0 6-4 10.500-11.500 11M10 12.500 15 8', engineer: 'M4.500 6h10.500l4.500 3.500H12v2H7v-2C5.500 9 4.700 7.800 4.500 6zM9.500 11.500V20M7 20h5', reviewer: 'M12 4v16M8 20h8M5 7h14M5 7l-2.700 6.500h5.400zM19 7l-2.700 6.500h5.400z', served: 'M12 4 20 12 12 20 4 12zM9 12l2.200 2.200L15.200 10' };
const ico = n => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${PATH[n]}"/></svg>`;
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const $ = s => document.querySelector(s), set = (el, h) => { if (el._h !== h) { el.innerHTML = h; el._h = h; } }, still = matchMedia('(prefers-reduced-motion:reduce)').matches;
// Where rooms hang, first come first served: as parts of the width and height of the sky.
const HANG = [[.15, .58], [.85, .6], [.35, .72], [.67, .73], [.24, .36], [.78, .34], [.1, .8], [.9, .82]];

// What each desk is for, said only while nobody has worked today.
const DESK = { you: 'Questions for you land here.', shard: `Leads one ${W.room} and chooses who goes next.`, advocate: 'Speaks for the person who will use it.', researcher: 'Finds out, from pages really read.', planner: 'Turns a wish into steps that can be checked.', architect: 'Decides a structure that has to last.', designer: 'Decides how it looks and feels.', writer: 'Finds the words people will read.', engineer: 'Builds it and tests it.', reviewer: 'Judges it with fresh eyes and sends back what is wrong.', served: 'What is ready for you.' };

let view = 'desks', data = null, S = null, pick = null, day = null, cut = 0, play = false, ticker = 0;

const kind = s => s.need || s.permit ? 'need' : s.done ? 'done' : s.still ? 'still' : s.who ? 'work' : '';
const asks = s => s.permit ? `It asks for your permission. Open its ${s.room.cli ? 'session' : 'chat'} and press Allow or Deny.` : s.text || `Open its ${s.room.cli ? 'session' : 'chat'} in Orca to read the question.`;

function draw() {
  if (!data) return;
  S = scene(data, { now: Date.now(), past: day && day.slice(0, cut) });
  $('#tree').hidden = view !== 'tree'; $('#desks').hidden = view !== 'desks';
  (view === 'tree' ? tree : desks)();
  $('#replay').hidden = !day; if (day) { const e = day[cut - 1]; $('#cut').max = day.length; $('#cut').value = cut; $('#pause').textContent = cut >= day.length ? 'Again' : play ? 'Pause' : 'Play'; $('#replay time').textContent = `${dayName(e.at)}, ${clock(e.at)}`; }
  const past = lastDay(happened(data.rooms));
  for (const b of document.querySelectorAll('.again')) { b.hidden = !!day || past.length < 2 || S.open.some(s => s.who && !s.need && !s.still); b.textContent = past.length ? `Watch ${dayName(past[0].at)} again` : ''; }
}

const headline = () => { const n = S.need[0];
  if (n) return ['need', S.need.length > 1 ? `${many(S.need.length, '', 'tickets wait for you')}` : n.permit ? `${n.room.name} asks for permission` : `${n.room.name} asks you`, (S.need.length > 1 ? S.need.map(s => s.room.name).join(', ') + '.' : asks(n)) + (S.work.length ? ` Meanwhile ${many(S.work.length, 'ticket is', 'tickets are').toLowerCase()} being worked on.` : '')];
  const last = S.events.at(-1), quiet = S.still.length ? `${many(S.still.length, 'ticket has', 'tickets have')} stopped for now and will be woken again.` : S.wait.length ? `${many(S.wait.length, 'ticket is', 'tickets are')} about to start.` : last && S.live ? `Nothing needs you. Last at work: ${when(last.at, S.now)}.` : `Nothing needs you. Tell ${T.assistant} what you want, and follow it here.`;
  return ['', S.work.length ? many(new Set(S.work.map(s => s.room.id)).size, `${W.room} is at work`, `${W.rooms} are at work`) : 'All is quiet', S.work.length ? `Nothing needs you.${S.served.length ? ` ${many(S.served.length, 'ticket', 'tickets')} ${W.done.toLowerCase()} ${S.live ? 'today' : 'so far'}.` : ''}` : quiet]; };

function tree() {
  const [c, head, small] = headline(), hung = S.rooms.slice(0, HANG.length), at = Object.fromEntries(hung.map((r, i) => [r.id, { x: HANG[i][0], y: HANG[i][1] }]));
  $('#tree').classList.toggle('fresh', !S.events.length); $('#say').className = c; set($('#say .big'), esc(head)); set($('#say p'), esc(small)); big.grow(at);
  const cur = S.rooms.find(r => r.id === pick) || S.need[0]?.room || S.work[0]?.room || S.rooms.find(r => r.main) || S.rooms.find(r => r.id === S.events.at(-1)?.room) || S.rooms[0], s = cur && (cur.main || cur.last);
  set($('#labels'), hung.map(r => { const m = r.main, more = r.open.length - 1;
    return `<button class="rl ${m ? kind(m) : ''} ${r === cur ? 'on' : ''}" data-pick="${esc(r.id)}"><b>${esc(r.lead || r.name)}</b><span class="now">${r.lead ? `${esc(r.name)}: ` : ''}${m ? `${m.open && !m.need && !m.permit && !m.still && m.who ? `${ROLE[m.holder]}, ` : ''}${doing(m)}` : 'at rest'}${more > 0 ? ` · ${more} more` : ''}</span><span class="job">${m ? esc(m.t.title) : ''}</span></button>`; }).join(''));
  for (const el of $('#labels').children) { const p = at[el.dataset.pick]; el.style.left = p.x * 100 + '%'; el.style.top = p.y * 100 + '%'; }
  $('#crew').hidden = !s; if (s) crew(cur, s); feed();
}

function crew(r, s) {
  set($('#crew header b'), esc(s.t.title)); set($('#crew header span'), esc([r.name, s.round > 1 && `round ${s.round}`, s.open && s.who ? `${doing(s)} since ${when(s.since, S.now)}` : s.at && `${doing(s)} ${S.live ? when(s.at, S.now) : clock(s.at)}`].filter(Boolean).join(' · ')));
  const b = $('#crew .enter'); b.hidden = !S.live || !r.cli; b.dataset.go = s.t.id;
  const L = $('#line'), key = s.t.id + s.t.crew.join(); if (L._k !== key) { L._k = key; L.innerHTML = s.t.crew.map(c => `<div class="st" data-c="${c}"><i>${ico(c)}</i>${ROLE[c]}</div>`).join('') + '<div id="bead"></div>'; }
  const h = s.done ? 'served' : s.dropped ? null : s.holder; for (const e of L.querySelectorAll('.st')) { const c = e.dataset.c; e.className = 'st ' + (h === c ? s.done ? 'done' : s.need || s.permit ? 'need' : s.still ? 'seen' : 'act' : s.seen.has(c) ? 'seen' : ''); }
  const a = h && L.querySelector(`[data-c="${h}"]`), d = $('#bead'); d.style.opacity = a && s.open && !s.still ? 1 : 0; if (a) d.style.left = a.offsetLeft + a.offsetWidth / 2 + 'px';
  const text = s.permit ? '' : s.text;
  set($('#quote'), (text ? `“${esc(text)}”` : s.need || s.permit ? esc(asks(s)) : '') + (s.need && S.live ? `<small>${s.t.ask?.choices.length ? esc(s.t.ask.choices.join('  /  ')) + '<br>' : ''}Answer in ${esc(T.assistant)}’s chat, or in its own ${r.cli ? 'session' : 'chat'}.</small>` : ''));
}

function feed() {
  const by = {}, rows = []; for (const e of S.events) { const p = by[e.t]; by[e.t] = e; if (e.k !== 'home') rows.push([e, p]); }
  const list = rows.slice(-60).reverse(), name = Object.fromEntries(S.rooms.map(r => [r.id, r.name])); let on = S.live ? new Date(S.now).toDateString() : '';
  set($('#feed ol'), list.map(([e, p]) => { const d = new Date(e.at).toDateString(), head = d !== on ? `<li class="day">${dayName(e.at)}</li>` : ''; on = d; const [a, m, b] = told(e, p);
    return `${head}<li class="${e.k}"><div class="w"><span><b>${esc(a)}</b>${m ? ` <span class="m">${m}</span>` : ''}${b ? ` <b>${esc(b)}</b>` : ''}</span><time>${clock(e.at)}</time></div><div class="x">${esc(name[e.room])}${e.x && e.k !== 'call' ? `: ${esc(e.x)}` : ''}</div></li>`; }).join(''));
}

// Everyone has a desk. A ticket lies on the desk of whoever has it now, and what they said stays there.
function desks() {
  const n = S.need.length, days = S.events.filter(e => e.at >= S.today), base = ['you', 'shard', 'advocate', 'planner', 'designer', 'engineer', 'reviewer', 'served'], used = new Set([...S.open.map(s => s.holder), ...days.filter(e => e.x && e.k !== 'call').map(e => e.who)]);
  let all = Object.keys(ROLE).filter(c => base.includes(c) || used.has(c)); if (all.length > 8) all = all.filter(c => used.has(c) || ['you', 'shard', 'served'].includes(c));
  const hd = $('#desks header'), [c, head, small] = headline(), name = Object.fromEntries(S.rooms.map(r => [r.id, r.name]));
  hd.className = c; set(hd.querySelector('b'), esc(n || !S.work.length ? head : `${many(S.work.length, 'ticket is', 'tickets are')} on the desks`)); set(hd.querySelector('span'), esc(small));
  const was = {}; for (const e of document.querySelectorAll('.card')) was[e.dataset.go] = e.getBoundingClientRect();
  const desk = s => s.done ? 'served' : s.need || s.permit ? 'you' : s.holder || 'shard';
  const wide = [], idle = !S.open.length && !days.length; $('#desks').classList.toggle('idle', idle);
  set($('#cols'), all.map(c => { const cs = (c === 'served' ? S.served : S.open.filter(s => desk(s) === c)), said = days.filter(e => e.who === c && e.x && !['call', 'home', 'served', 'dropped', 'open'].includes(e.k) && !cs.some(s => s.t.id === e.t && s.at === e.at)).reverse().slice(0, 20);
    // A desk nobody uses today is narrow, so that the busy ones are in sight.
    wide.push(cs.length ? 'minmax(150px,1.3fr)' : said.length ? 'minmax(128px,1fr)' : 'minmax(104px,.55fr)');
    return `<section class="desk ${cs.length ? c === 'you' ? 'need' : c === 'served' ? '' : 'busy' : ''}"><h2>${ico(c)}${ROLE[c]}</h2><div class="cards">${cs.slice(0, 4).map(s => `<button class="card ${kind(s)}" data-go="${esc(s.t.id)}"><small>${esc(s.room.name)} ${s.t.n}${s.round > 1 ? `, round ${s.round}` : ''}</small><b>${esc(s.t.title)}</b><em>${s.need || s.permit ? esc(asks(s)) : s.done ? clock(s.at) : `${doing(s)}${s.who ? `, since ${when(s.since, S.now)}` : ''}`}</em></button>`).join('')}${cs.length > 4 ? `<p>and ${cs.length - 4} more</p>` : ''}</div>${idle ? `<p class="is">${DESK[c]}</p>` : ''}<ol>${said.map(e => `<li><time>${clock(e.at)} ${esc(name[e.room])}</time>${esc(e.x)}</li>`).join('')}</ol></section>`; }).join(''));
  $('#cols').style.gridTemplateColumns = wide.join(' ');
  if (!still) for (const e of document.querySelectorAll('.card')) { const a = was[e.dataset.go], b = e.getBoundingClientRect(); if (a?.width && Math.hypot(a.left - b.left, a.top - b.top) > 4) e.animate([{ transform: `translate(${a.left - b.left}px,${a.top - b.top}px)`, zIndex: 5 }, { transform: 'none', zIndex: 5 }], { duration: 900, easing: 'cubic-bezier(.6,0,.2,1)' }); }
}

// ---------- watching a day again ----------
const halt = () => { clearInterval(ticker); ticker = 0; play = false; };
function run() { halt(); play = true; ticker = setInterval(() => { if (cut >= day.length) { halt(); } else cut++; draw(); }, 1300); draw(); }
function leave() { halt(); day = null; pick = null; draw(); }

document.addEventListener('click', async e => {
  const el = e.target.closest('button'); if (!el) return;
  if (el.matches('.again')) { day = lastDay(happened(data.rooms)).filter(e => e.k !== 'home'); cut = 1; pick = null; run(); }
  else if (el.id === 'now') leave(); else if (el.id === 'pause') { if (play) { halt(); draw(); } else { if (cut >= day.length) cut = 1; run(); } }
  else if (el.dataset.pick) { pick = el.dataset.pick; draw(); }
  else if (el.id === 'issues') ask('issues'); else if (el.dataset.go && !day) ask('go', { id: el.dataset.go });
});
$('#cut').addEventListener('input', e => { halt(); cut = +e.target.value; draw(); });
addEventListener('resize', draw);

// ---------- Orca ----------
const lost = m => { $('#lost').hidden = !m; $('#lost').textContent = m || ''; };
async function ask(name, input = {}) { try { const r = await orca.plugin.request(name, input); lost(r?.sorry); return r; } catch (e) { lost(`That did not work: ${e.message || e.code}`); } }
let seen = '', missed = 0;
async function look() {
  if (document.hidden && data) return;
  try { const r = await orca.plugin.request('look', { seen }); missed = 0; if (r) { seen = r.seen; data = r.data; lost(); draw(); } else if (!$('#lost').hidden && !data) lost(); }
  catch (e) { if (++missed === 3) lost(`I cannot read the ${W.rooms} right now, so this may be out of date. ${e.message || e.code || ''}`); }
}
// The plain look follows Orca, light or dark; the tree brings its own evening.
function dress() { document.body.dataset.t = big ? 'evening' : orca.theme?.colorScheme === 'light' ? 'light' : 'dark'; draw(); }
document.title = T.title; $('#feed h2').textContent = `Word from the ${W.rooms}`;
orca.on('theme', dress); dress();
orca.document.onDidChange(d => { view = big && d.content?.text?.trim() !== 'desks' ? 'tree' : 'desks'; draw(); });
await look(); setInterval(look, 2000); setInterval(() => { if (!document.hidden && !day) draw(); }, 30000);

let shown = 0; (function frame(t) {
  requestAnimationFrame(frame); if (view !== 'tree' || !S || document.hidden || t - shown < 32 || still && shown) return; shown = t;
  big.motes(t, Object.fromEntries(S.rooms.map(r => [r.id, r.main && kind(r.main)])), still);
})(0);
