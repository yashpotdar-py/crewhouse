// Fills in a master page: {{house}}, {{home}}, {{node}}, {{assistant}}, {{tone}} and {{word.<name>}}, from running/config.json and running/theme.json.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const slash = p => String(p).replace(/\\/g, '/'), json = f => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return {}; } };
export function render(text, root, more = {}) {
  const cfg = json(path.join(root, 'running', 'config.json')), theme = json(path.join(root, 'running', 'theme.json'));
  const has = { house: slash(path.resolve(root)), home: slash(process.env.HOUSE_HOME || os.homedir()), node: slash(cfg.node || process.execPath), assistant: theme.assistant || 'the assistant', tone: theme.tone || '', ...more };
  for (const [k, v] of Object.entries(theme.words || {})) has[`word.${k}`] = v;
  return text.replace(/\{\{([\w.]+)\}\}/g, (all, k) => has[k] ?? all);
}
