// Shared: locate installed SKILL.md files and parse top-level frontmatter keys.
import { readFileSync, existsSync, readdirSync, readlinkSync } from 'node:fs';
import { join, dirname, basename } from 'node:path';
import { homedir } from 'node:os';

const HOME = homedir();
const MP = join(HOME, '.claude/plugins/cache/claude-plugins-official/mattpocock-skills/1.3.1');
const HUM = join(HOME, '.claude/plugins/cache/humanizer/humanizer/4.0.0');

// The page is public: paths under the home folder are written as ~/…, so the
// username never leaves this machine. untilde() turns them back into real paths.
export const tilde = (v) => JSON.parse(JSON.stringify(v).split(HOME + '/').join('~/'));
export const untilde = (p) => p.replace(/^~(?=\/)/, HOME);

function unquote(v) {
  v = v.trim();
  if (v.startsWith('"') && v.endsWith('"')) return JSON.parse(v);
  if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
  return v;
}

export function parseFrontmatter(text) {
  const lines = text.split('\n');
  if (lines[0].trim() !== '---') throw new Error('no frontmatter');
  const end = lines.indexOf('---', 1);
  const body = lines.slice(1, end);
  const out = {};
  for (let i = 0; i < body.length; i++) {
    const m = body[i].match(/^([A-Za-z][\w-]*):\s*(.*)$/);
    if (!m) continue; // nested / continuation lines
    const [, key, rest] = m;
    if (rest === '|' || rest === '>') {
      const block = [];
      while (i + 1 < body.length && (/^\s+/.test(body[i + 1]) || body[i + 1] === '')) block.push(body[++i].trim());
      out[key] = block.filter(Boolean).join(rest === '|' ? ' ' : ' ');
    } else if (rest === '') {
      out[key] = null; // mapping (e.g. metadata) — ignored
    } else {
      out[key] = unquote(rest);
    }
  }
  return out;
}

export function sources() {
  const list = [
    { group: 'apple-design', file: join(HOME, '.claude/skills/apple-design/SKILL.md'), prefix: '' },
    { group: 'thermo-nuclear', file: join(HOME, '.claude/skills/thermo-nuclear-code-quality-review/SKILL.md'), prefix: '' },
    { group: 'humanizer', file: join(HUM, 'SKILL.md'), prefix: 'humanizer:' },
  ];
  const plugin = JSON.parse(readFileSync(join(MP, '.claude-plugin/plugin.json'), 'utf8'));
  for (const rel of plugin.skills) {
    const group = rel.includes('/engineering/') ? 'mp-engineering' : rel.includes('/productivity/') ? 'mp-productivity' : null;
    if (!group) throw new Error('unexpected skill path ' + rel);
    list.push({ group, file: join(MP, rel, 'SKILL.md'), prefix: 'mattpocock-skills:' });
  }
  return list;
}

export function extract() {
  return sources().map(({ group, file, prefix }) => {
    if (!existsSync(file)) throw new Error('missing ' + file);
    const fm = parseFrontmatter(readFileSync(file, 'utf8'));
    const manual = fm['disable-model-invocation'] === 'true';
    return {
      id: fm.name,
      group,
      name: fm.name,
      description: fm.description,
      manual,
      command: '/' + prefix + fm.name,
      argumentHint: fm['argument-hint'] ?? null,
      path: file,
    };
  });
}

/* ---------- This machine's real setup, for the install trail ----------
   Reads configuration files only: nothing is executed and no credentials are
   touched. Every value shown under "Nesta máquina" comes from here. */
const readJSON = (file) => (existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null);

export function machine(projectDir) {
  // Native installer: ~/.local/bin/claude -> ~/.local/share/claude/versions/<version>
  let claude = null;
  try {
    const target = readlinkSync(join(HOME, '.local/bin/claude'));
    claude = {
      version: basename(target),
      native: target.includes('/.local/share/claude/versions/'),
      bin: '~/.local/bin/claude',
    };
  } catch { /* not installed with the native installer */ }

  const extDir = join(HOME, '.vscode/extensions');
  const extVersions = existsSync(extDir)
    ? readdirSync(extDir).map((n) => n.match(/^anthropic\.claude-code-(\d+\.\d+\.\d+)/)?.[1]).filter(Boolean)
    : [];
  const vscodeExtension = extVersions.sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).pop() ?? null;
  // The extension's own manifest: name, publisher and description as the Extensions view shows them.
  const extDirName = vscodeExtension && readdirSync(extDir).find((n) => n.startsWith(`anthropic.claude-code-${vscodeExtension}`));
  const manifest = extDirName ? readJSON(join(extDir, extDirName, 'package.json')) : null;
  const extension = manifest && {
    version: manifest.version,
    displayName: manifest.displayName,
    publisher: manifest.publisher,
    description: manifest.description,
    vscode: manifest.engines?.vscode ?? null,
  };

  const known = readJSON(join(HOME, '.claude/plugins/known_marketplaces.json')) ?? {};
  const installed = readJSON(join(HOME, '.claude/plugins/installed_plugins.json'))?.plugins ?? {};
  // Files that exist only in the local install, never in the repository.
  const LOCAL_ONLY = new Set(['.in_use', 'node_modules', '.git']);
  // Only these two public catalogs belong in the Claude installation trail.
  // The optional Codex integration has its own guide. Never publish private plugin metadata.
  const publicPlugins = new Map([
    ['mattpocock-skills@claude-plugins-official', 'anthropics/claude-plugins-official'],
    ['humanizer@humanizer', 'blader/humanizer'],
  ]);
  const plugins = Object.entries(installed).filter(([key]) => publicPlugins.has(key)).map(([key, [entry]]) => {
    const [name, marketplace] = key.split('@');
    if (known[marketplace]?.source?.repo !== publicPlugins.get(key)) throw new Error('Unexpected marketplace for ' + name);
    const manifest = readJSON(join(entry.installPath, '.claude-plugin/plugin.json')) ?? {};
    const repoUrl = typeof manifest.repository === 'string' ? manifest.repository : manifest.repository?.url;
    const tree = existsSync(entry.installPath)
      ? readdirSync(entry.installPath, { withFileTypes: true })
        .filter((d) => !LOCAL_ONLY.has(d.name))
        .map((d) => ({ name: d.name, dir: d.isDirectory() }))
        .sort((a, b) => (b.dir - a.dir) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }))
      : [];
    return {
      name, marketplace, version: entry.version,
      repo: known[marketplace]?.source?.repo ?? null,
      source: repoUrl?.match(/github\.com\/([^/]+\/[^/.]+)/)?.[1] ?? null, // where the plugin's code lives
      description: manifest.description ?? null,
      license: manifest.license ?? null,
      sha: entry.gitCommitSha ?? null,
      tree,
    };
  });

  const settings = readJSON(join(HOME, '.claude/settings.json')) ?? {};
  const project = readJSON(join(projectDir, '.claude/settings.json')) ?? {};
  const denyRules = [...(settings.permissions?.deny ?? []), ...(project.permissions?.deny ?? [])];

  const skillsDir = join(HOME, '.claude/skills');
  const personalSkills = existsSync(skillsDir)
    ? ['apple-design', 'thermo-nuclear-code-quality-review'].filter((d) => existsSync(join(skillsDir, d, 'SKILL.md'))).sort()
    : [];

  const claudeMd = join(projectDir, 'CLAUDE.md');
  const agentSkillsSection = existsSync(claudeMd) && /^## Agent skills$/m.test(readFileSync(claudeMd, 'utf8'));

  // GitHub guide. Only yes/no answers leave this function: never the e-mail itself.
  const gitUser = gitConfigSection(join(HOME, '.gitconfig'), 'user');
  const remote = gitConfigSection(join(projectDir, '.git/config'), 'remote "origin"').url ?? '';
  const ghHosts = join(HOME, '.config/gh/hosts.yml');
  const attribution = settings.attribution;
  const github = {
    ghConnected: existsSync(ghHosts) && /^github\.com:/m.test(readFileSync(ghHosts, 'utf8')),
    gitName: Boolean(gitUser.name),
    // null: no global e-mail; true: GitHub's private address; false: a personal address
    gitEmailPrivate: gitUser.email ? gitUser.email.endsWith('@users.noreply.github.com') : null,
    claudeCoAuthor: !(attribution === false
      || (attribution?.commit === '' && attribution?.pr === '')
      || (attribution === undefined && settings.includeCoAuthoredBy === false)),
    repo: remote.match(/github\.com[:/]([^/]+\/[^/]+?)(?:\.git)?$/)?.[1] ?? null,
  };

  return {
    claude,
    vscodeExtension,
    extension,
    plugins,
    model: project.model ?? settings.model ?? null,
    permissionMode: project.permissions?.defaultMode ?? settings.permissions?.defaultMode ?? 'default',
    denyRuleCount: denyRules.length,
    personalSkills,
    agentSkillsSection,
    github,
  };
}

// Keys of one [section] of a git config file (~/.gitconfig, .git/config). Read, never run.
export function gitConfigSection(file, section) {
  const out = {};
  if (!existsSync(file)) return out;
  let inside = false;
  for (const raw of readFileSync(file, 'utf8').split('\n')) {
    const line = raw.trim();
    const head = line.match(/^\[(.+)\]$/);
    if (head) { inside = head[1].trim() === section; continue; }
    const kv = inside && line.match(/^([\w-]+)\s*=\s*(.*)$/);
    if (kv) out[kv[1].toLowerCase()] = kv[2].replace(/^"(.*)"$/, '$1');
  }
  return out;
}

/* ---------- One guide, two systems ----------
   A guide is written for macOS. Any object may carry `win`: the fields that differ on Windows.
   An object with `so: "mac"` or `so: "win"` (a line, a window) exists only on that system.
   On Windows, ⌘ shortcuts become Ctrl and the Terminal becomes PowerShell. */
const winText = (s) => s
  .replace(/⌘⇧([A-Z])/g, 'Ctrl+Shift+$1')
  .replace(/⌘(Enter|[A-Z])\b/g, 'Ctrl+$1')
  .replace(/^Terminal — zsh\b/, 'PowerShell')
  .replace(/^Terminal\b/, 'PowerShell');
export function forOS(x, os) {
  if (Array.isArray(x)) return x.filter((v) => !(v && typeof v === 'object' && v.so && v.so !== os)).map((v) => forOS(v, os));
  if (x && typeof x === 'object') {
    const { win, so, ...rest } = x;
    const merged = os === 'win' && win ? { ...rest, ...win } : rest;
    return Object.fromEntries(Object.entries(merged).map(([k, v]) => [k, forOS(v, os)]));
  }
  return typeof x === 'string' && os === 'win' ? winText(x) : x;
}

// Exact, ordered batches only. New shell commands are single-copy by default.
export function validateBatches(guide) {
  const safe = [
    ['git --version', 'claude --version'],
    ['git config user.name', 'git config user.email'],
    ['git -C ~/Projetos/meu-projeto status -sb', 'git -C ~/Projetos/meu-projeto log --oneline --left-right HEAD...origin/main', 'git -C ~/Projetos/meu-projeto diff --stat HEAD origin/main'],
    ['node --version', 'claude --version', 'codex --version', 'claude plugin list'],
    ['git status --short --untracked-files=all', 'git diff --stat'],
    ['git status -sb', 'git diff --stat'],
  ];
  for (const step of guide.passos) for (const w of step.janelas) {
    if (!w.copiarEtapa) continue;
    if (w.tipo !== 'terminal' || !safe.some(cmds => cmds.length === w.linhas.length &&
        cmds.every((cmd, i) => w.linhas[i].cmd === cmd))) throw new Error('Unsafe batch in ' + step.id);
  }
}
