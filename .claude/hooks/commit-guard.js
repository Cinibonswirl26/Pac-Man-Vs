#!/usr/bin/env node
// PreToolUse hook (Bash): before a `git commit`, enforce the hard rules in CLAUDE.md.
//   1. No game data: disc images, extracted assets, RAM dumps, or any big new binary.
//   2. No console or brand names added to the code or UI.
//   3. When code changed, `npm test` must pass.
// Looks at what `git add -A` would commit (staged, modified and untracked files), since the add often runs in the
// same command as the commit. Exit 2 blocks the command and tells Claude why; anything else lets it through.
'use strict';
const { execFileSync, spawnSync } = require('child_process');
const fs = require('fs'), path = require('path');

let input = '';
try { input = fs.readFileSync(0, 'utf8'); } catch (e) { process.exit(0); }
let cmd = '';
try { cmd = (JSON.parse(input).tool_input || {}).command || ''; } catch (e) { process.exit(0); }
if (!/\bgit\b[^|;&]*\bcommit\b/.test(cmd)) process.exit(0);

const ROOT = path.resolve(__dirname, '..', '..');
const git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'ignore'] });
let files;
try {
  files = new Set([...git('diff', '--cached', '--name-only').split('\n'), ...git('ls-files', '-m', '-o', '--exclude-standard').split('\n')].filter(Boolean));
} catch (e) { process.exit(0); }   // not a repository we can read: leave it to git

const problems = [];

// 1. Game data
const DATA = /\.(iso|ciso|gcm|gcz|rvz|wbfs|nkit|wia|dol|elf|rel|arc|rarc|szs|bmd|bdl|bck|btk|brk|btp|bpk|bca|bva|blo|bfn|bti|tpl|jpa|jpc|afc|adp|aw|baa|bms|bas|aaf|thp|gba|agb|sav|ram|dump|raw|wav|ogg|mp3)$/i;
const MAX_NEW = 1 << 20;
for (const f of files) {
  const p = path.join(ROOT, f);
  if (DATA.test(f)) { problems.push(`game data or a dump: ${f}`); continue; }
  let tracked = true;
  try { git('cat-file', '-e', 'HEAD:' + f); } catch (e) { tracked = false; }
  try { if (!tracked && fs.statSync(p).size > MAX_NEW) problems.push(`new file over 1 MB (game data?): ${f}`); } catch (e) { /* deleted */ }
}

// 2. Brand names in code and UI (docs may name the original; code and UI may not)
const CODE = /^(client|shared|server|host|android|test)\/.*\.(js|mjs|cjs|java|kt|kts|html|css|xml|json|gradle|py|sh|cmd)$/;
const BRAND = /\b(nintendo|game ?cube|game ?boy|gba|gcn|dolphin|namco|bandai)\b/i;
const codeFiles = [...files].filter(f => CODE.test(f));
const added = [];
if (codeFiles.length) try {   // (with no paths, git diff would cover every file)
  for (const l of git('diff', 'HEAD', '-U0', '--', ...codeFiles).split('\n')) if (l.startsWith('+') && !l.startsWith('+++')) added.push(l.slice(1));
} catch (e) { /* a file new to the repo: read below */ }
for (const f of codeFiles) {
  try { git('cat-file', '-e', 'HEAD:' + f); } catch (e) { try { added.push(...fs.readFileSync(path.join(ROOT, f), 'utf8').split('\n')); } catch (e2) { /* deleted */ } }
}
const hits = [...new Set(added.map(l => (l.match(BRAND) || [])[0]).filter(Boolean))];
if (hits.length) problems.push(`console or brand names added to code/UI: ${hits.join(', ')} (say "handheld"; keep code and UI generic)`);

// 3. Tests, when code changed
if (!problems.length && [...files].some(f => CODE.test(f) || f === 'package.json')) {
  if (!fs.existsSync(path.join(ROOT, 'node_modules'))) problems.push('node_modules is missing: run `npm install`, then commit again');
  else {
    const r = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['test'], { cwd: ROOT, encoding: 'utf8', timeout: 300000, shell: process.platform === 'win32' });
    if (r.status !== 0) {
      const out = ((r.stdout || '') + (r.stderr || '')).split('\n').filter(l => /FAIL|Error|failed/i.test(l)).slice(0, 20).join('\n');
      problems.push('`npm test` failed:\n' + (out || ((r.stdout || '') + (r.stderr || '')).split('\n').slice(-20).join('\n')));
    }
  }
}

if (problems.length) {
  process.stderr.write('Commit blocked by .claude/hooks/commit-guard.js (CLAUDE.md hard rules):\n- ' + problems.join('\n- ') + '\n');
  process.exit(2);
}
process.exit(0);
