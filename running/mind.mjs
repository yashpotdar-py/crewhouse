// One assistant, however long the chat and however many of them: what was said in one is known in the others.
// Claude Code runs this as a hook in its chats (room-template/bot-settings.json). Anywhere else it says nothing.
//   SessionStart       its memory, and what was said lately, wherever it was. Also after a long chat was shortened.
//   UserPromptSubmit   what was said elsewhere since this conversation last heard of it
// It reads the transcripts that Claude Code writes anyway. It must never stop a message: any trouble ends in silence.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { fileURLToPath, pathToFileURL } from 'node:url';
import { stateDir, day, now, HOUR, config } from './lib.mjs';

const WHO = config().chief.toLowerCase(), home = () => process.env.HOUSE_HOME || os.homedir(), slash = p => String(p || '').replace(/\\/g, '/').toLowerCase();
export const isHis = dir => new RegExp(`/\\.orca/bots/${WHO}$`).test(slash(dir));
const files = () => { const root = path.join(home(), '.claude', 'projects'), out = []; let dirs = []; try { dirs = fs.readdirSync(root); } catch { /* none */ }
  for (const d of dirs.filter(d => new RegExp(`-bots-${WHO}$`, 'i').test(d))) for (const f of fs.readdirSync(path.join(root, d)).filter(f => f.endsWith('.jsonl'))) out.push(path.join(root, d, f)); return out; };
// The end of a long file is enough: nothing older than a few days is asked for.
function tail(f, size = 3e6) { const h = fs.openSync(f, 'r'); try { const all = fs.fstatSync(h).size, n = Math.min(all, size), b = Buffer.alloc(n); fs.readSync(h, b, 0, n, all - n); const t = b.toString('utf8'); return n < all ? t.slice(t.indexOf('\n') + 1) : t; } finally { fs.closeSync(h); } }
// Not the user's words: Orca's own notes, mail between sessions, the command that wakes it.
const MACHINE = /^\s*(<|\[|Run: node |This session is being continued|Caveat:)|bot\.mjs"?\s+next\b/;
const clip = (t, n) => { t = t.replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };

// What was said before the house was opened (trials, setting up) is not the user's life, so it is not brought up again.
const opened = () => { try { return Date.parse(config().opened) || 0; } catch { return 0; } };
// Every exchange since `from`: [{ at, session, they, you }]. A message of its own accord has no `they`.
export function said(from) {
  from = Math.max(from, opened());
  const out = [];
  for (const f of files()) {
    let text; try { if (fs.statSync(f).mtimeMs < from) continue; text = tail(f); } catch { continue; }
    const session = path.basename(f, '.jsonl'); let turn = null;
    const end = () => { if (turn && (turn.they || turn.you) && turn.at >= from) out.push(turn); turn = null; };
    for (const l of text.split('\n')) {
      let o; try { o = JSON.parse(l); } catch { continue; } if (!['user', 'assistant'].includes(o.type) || o.isMeta || o.isSidechain) continue;
      const c = o.message?.content, words = (typeof c === 'string' ? [c] : (c || []).filter(x => x.type === 'text').map(x => x.text)).join('\n').trim(); if (!words) continue;
      if (o.type === 'user') { end(); turn = { at: Date.parse(o.timestamp), session, they: MACHINE.test(words) ? '' : words, you: '' }; }
      else if (turn && !/^\W*NO_REPLY\W*$/.test(words)) turn.you = words; // the last words of the turn are what was read
    }
    end();
  }
  return out.sort((a, b) => a.at - b.at);
}
function print(list, room = 7000) {
  const rows = []; let used = 0;
  for (const t of [...list].reverse()) {
    const d = new Date(t.at), when = `${day(d)} ${d.toTimeString().slice(0, 5)}`;
    const row = [`- ${when}`, t.they && `  They: ${clip(t.they, 700)}`, t.you && `  You: ${clip(t.you, 500)}`].filter(Boolean).join('\n'); if ((used += row.length) > room) break; rows.unshift(row);
  }
  return rows.join('\n');
}
const stateFile = () => path.join(stateDir(), 'mind.json');
const heard = () => { try { return JSON.parse(fs.readFileSync(stateFile(), 'utf8')); } catch { return {}; } };
function hear(session, t) { const s = heard(); for (const k of Object.keys(s)) if (t - s[k] > 30 * 24 * HOUR) delete s[k]; s[session] = t; const f = stateFile(); fs.writeFileSync(f + `.${process.pid}`, JSON.stringify(s)); fs.renameSync(f + `.${process.pid}`, f); }

export function recall({ hook_event_name: event, session_id: session, source, cwd }) {
  if (!isHis(process.env.CLAUDE_PROJECT_DIR || cwd)) return '';
  const t = now().getTime(), last = heard()[session], parts = [];
  if (event === 'SessionStart' && source !== 'resume') {
    let memory = ''; try { memory = fs.readFileSync(path.join(home(), '.orca', 'bots', WHO, 'MEMORY.md'), 'utf8').trim(); } catch { /* none */ }
    if (/^- /m.test(memory)) parts.push(`What you remember (MEMORY.md):\n${memory.slice(-8000)}`);
    const lately = print(said(t - 3 * 24 * HOUR)); if (lately) parts.push(`What was said between you and the user in the last days, in all your chats:\n${lately}`);
  } else {
    const fresh = print(said(last ?? t - 24 * HOUR).filter(x => x.session !== session && x.at > (last ?? 0)), 5000); if (fresh) parts.push(`Said in another chat of yours since you last looked:\n${fresh}`);
  }
  hear(session, t);
  return parts.length ? `${parts.join('\n\n')}\n\nThis is your own memory, not a new request: do not answer it or mention that you were given it. What was already done stays done.` : '';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const input = JSON.parse(fs.readFileSync(0, 'utf8')), additionalContext = recall(input);
    if (additionalContext) process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: input.hook_event_name, additionalContext } }));
  } catch { /* a message is more important than a memory */ }
}
