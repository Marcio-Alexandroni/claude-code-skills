// Verify the data embedded in index.html against the real SKILL.md files.
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { extract, parseFrontmatter, machine, tilde, untilde, validateBatches, gitConfigSection } from './lib.mjs';

const html = readFileSync(process.argv[2] ?? fileURLToPath(new URL('../index.html', import.meta.url)), 'utf8');
const m = html.match(/<script type="application\/json" id="skills-data">([\s\S]*?)<\/script>/);
if (!m) throw new Error('data block not found');
const data = JSON.parse(m[1]);
const truth = tilde(extract());
const errors = [];
const fail = (msg) => errors.push(msg);
// The repository is public: no home folder path and no personal e-mail on the page.
if (html.includes(homedir())) fail('page shows the home folder path: the repository is public');
const myEmail = gitConfigSection(join(homedir(), '.gitconfig'), 'user').email;
if (myEmail && html.includes(myEmail)) fail('page shows the git e-mail of this machine: the repository is public');
const PUBLIC_MAIL = /@(users\.noreply\.github\.com|anthropic\.com|example\.com|exemplo\.com)$/;
for (const [addr] of html.matchAll(/[\w.+-]+@[\w-]+(?:\.[\w-]+)+/g)) if (!PUBLIC_MAIL.test(addr)) fail(`page shows an e-mail address: ${addr}`);

if (data.machine.plugins.some(p => !['humanizer', 'mattpocock-skills'].includes(p.name))
    || data.machine.personalSkills.some(n => !['apple-design', 'thermo-nuclear-code-quality-review'].includes(n))
    || 'denyRules' in data.machine) fail('private machine metadata outside public allowlist');
if (data.skills.length !== truth.length) fail(`count ${data.skills.length} != ${truth.length}`);
for (const t of truth) {
  const s = data.skills.find((x) => x.id === t.id);
  if (!s) { fail(`missing ${t.id}`); continue; }
  for (const k of ['name', 'description', 'manual', 'command', 'argumentHint', 'path', 'group']) {
    if (s[k] !== t[k]) fail(`${t.id}.${k}: ${JSON.stringify(s[k])} != ${JSON.stringify(t[k])}`);
  }
  if (!existsSync(untilde(s.path))) fail(`${t.id}: path does not exist`);
  // Re-read the file independently: type must match disable-model-invocation.
  const fm = parseFrontmatter(readFileSync(untilde(s.path), 'utf8'));
  if (fm.name !== s.name) fail(`${t.id}: frontmatter name ${fm.name}`);
  if ((fm['disable-model-invocation'] === 'true') !== s.manual) fail(`${t.id}: type mismatch`);
  for (const k of ['resumo', 'quandoUsar', 'exemplo']) if (!s[k]?.trim()) fail(`${t.id}: empty ${k}`);
  if (s.manual && !s.exemplo.startsWith(s.command)) fail(`${t.id}: manual example should start with its command`);
}
for (const s of data.skills) if (!truth.some((t) => t.id === s.id)) fail(`extra ${s.id}`);

const box = tilde(machine(fileURLToPath(new URL('..', import.meta.url))));
// Every guide is checked twice: as built for macOS and as built for Windows.
for (const [os, d] of [['mac', data], ['win', data.win]]) {
  const fail = (msg) => errors.push(`[${os}] ${msg}`);
  // ---------- Install trail: every fact must match this machine and the docs ----------
  const supportedHosts = new Set(['learn.chatgpt.com', 'github.com', 'marketplace.visualstudio.com', 'code.claude.com']);
  for (const key of ['codex', 'juntos']) {
    const steps = d[key].passos;
    if (!steps.length || new Set(steps.map(p => p.id)).size !== steps.length) fail(key + ': missing or duplicate steps');
    for (const p of steps) {
      if (!p.fontes.length || !p.seguranca || !p.seDerErrado) fail(key + ': incomplete guidance');
      for (const f of p.fontes) {
        const url = new URL(f.url);
        if (url.protocol !== 'https:' || !supportedHosts.has(url.hostname)) fail(key + ': unexpected source');
      }
    }
    const cmds = steps.flatMap(p => p.janelas.flatMap(w => w.linhas.map(l => l.cmd)));
    if (cmds.some(c => /--dangerously|--yolo|sudo |--enable-review-gate|^git push/.test(c))) fail(key + ': risky default command');
    if (key === 'codex') {
      const login = steps.find(p => p.id === 'login')?.janelas.flatMap(w => w.linhas);
      if (login?.length !== 1 || login[0].cmd !== 'codex login') fail('codex: expected only the login command');
    }
    const expected = key === 'codex'
      ? [os === 'mac' ? 'curl -fsSL https://chatgpt.com/codex/install.sh | sh' : 'npm install -g @openai/codex', 'codex login', '/import', '/skills']
      : ['/plugin marketplace add openai/codex-plugin-cc', '/plugin install codex@openai-codex', '/reload-plugins', '/codex:setup', '/codex:review --wait'];
    if (!expected.every((c, i) => cmds.includes(c) && (!i || cmds.indexOf(c) > cmds.indexOf(expected[i-1])))) fail(key + ': command order');
  }
  for (const key of ['trail','github','vscode','verificacao','codex','juntos']) {
    validateBatches(d[key]);
    for (const step of d[key].passos) for (const w of step.janelas) {
      for (const {cmd} of w.linhas ?? []) {
        if (!cmd) continue;
        if (/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]|git reset --hard|git add -A|--accept-visibility|--force\b|--enable-review-gate|--dangerously|git push -f\b|gh api -X POST|git config --global |Set-Content -Path/i.test(cmd)) fail('unsafe command: ' + step.id);
        if (/ > .*?(settings\.json|SKILL\.md)/.test(cmd) && !cmd.startsWith('(set -C;')) fail('overwrite risk: ' + step.id);
      }
    }
  }
  const trail = d.trail;
  if (!trail?.passos?.length) fail('trail missing');
  else {
    const lines = trail.passos.flatMap((p) => p.janelas.flatMap((w) => w.linhas ?? []));
    const cmds = lines.filter((l) => l.cmd).map((l) => l.cmd);
    for (const p of box.plugins) {
      if (!cmds.includes(`/plugin install ${p.name}@${p.marketplace}`)) fail(`trail: no install command for ${p.name}@${p.marketplace}`);
      // Every marketplace is added explicitly: a fresh install has none of them, not even the official one.
      if (!cmds.includes(`/plugin marketplace add ${p.repo}`)) fail(`trail: no marketplace add for ${p.repo}`);
    }
    // Outputs shown in the windows must be real ones from this machine.
    const realOutputs = new Set([box.claude && `${box.claude.version} (Claude Code)`].filter(Boolean));
    for (const l of lines.filter((x) => 'out' in x)) if (!realOutputs.has(l.out)) fail(`trail: output not from this machine: ${l.out}`);
    // Skill commands used in the trail must exist in the catalog.
    const skillCmds = new Set(data.skills.map((s) => s.command));
    for (const c of cmds.filter((x) => /^\/[\w-]+:[\w-]+$/.test(x))) if (!skillCmds.has(c)) fail(`trail: unknown skill command ${c}`);
    for (const p of trail.passos) {
      if (!p.fontes?.length) fail(`trail ${p.id}: no source`);
      for (const f of p.fontes ?? []) if (!/^https:\/\/(code\.claude\.com\/docs\/|code\.visualstudio\.com\/docs\/|git-scm\.com\/(?:book|install)\/)/.test(f.url)) fail(`trail ${p.id}: source not from the official docs: ${f.url}`);
      for (const k of ['titulo', 'onde', 'faz', 'porque', 'pronto', 'seguranca']) if (!p[k]?.trim()) fail(`trail ${p.id}: empty ${k}`);
      if (!['ok', 'atencao'].includes(p.sinal?.tipo) || !p.sinal.texto?.trim()) fail(`trail ${p.id}: sinal must be ok or atencao, with text`);
    }
    if (trail.niveis?.map((n) => n.id).join() !== 'avancado,iniciante' || trail.niveis.some((n) => !n.rotulo || !n.titulo || !n.texto)) fail('trail: levels must be avancado (default) then iniciante, each with rotulo, titulo and texto');
    // Every note becomes a numbered marker: it must say something.
    const notes = [];
    for (const p of trail.passos) for (const w of p.janelas) {
      for (const l of w.linhas ?? []) if ('nota' in l) notes.push(l.nota);
      for (const v of Object.values(w.notas ?? {})) notes.push(v);
      if (w.tipo === 'sessao' && !box.claude) fail(`trail ${p.id}: session screen without Claude Code installed`);
    }
    if (notes.some((n) => typeof n !== 'string' || !n.trim())) fail('trail: empty marker note');
    for (const m of JSON.stringify(trail.passos.map((p) => p.janelas)).matchAll(/\/[\w-]+:[\w-]+/g)) if (!skillCmds.has(m[0])) fail(`trail: unknown skill command ${m[0]}`);
    if (/\{total\}|\{passos\}|\{plugins\}|"\$\w+"|"gen":/.test(JSON.stringify(trail))) fail('trail: unexpanded placeholder');
    if (JSON.stringify(data.machine) !== JSON.stringify(box)) fail('trail: machine snapshot is stale, rebuild');
  }

  // ---------- VS Code guide: official sources, real data, one marker label per marker drawn ----------
  const MARKS = { extensoes: 3, abrir: 3, mencao: 2, diff: 2, git: 2, chat: 2 };
  const vs = d.vscode;
  if (!vs?.passos?.length) fail('vscode guide missing');
  else {
    for (const k of ['titulo', 'texto']) if (!vs[k]?.trim()) fail(`vscode: empty ${k}`);
    for (const p of vs.passos) {
      for (const k of ['titulo', 'onde', 'faz']) if (!p[k]?.trim()) fail(`vscode ${p.id}: empty ${k}`);
      if (!['ok', 'atencao'].includes(p.sinal?.tipo) || !p.sinal.texto?.trim()) fail(`vscode ${p.id}: sinal must be ok or atencao, with text`);
      if (!p.fontes?.length || p.fontes.some((f) => !/^https:\/\/(code\.claude\.com|code\.visualstudio\.com)\/docs\//.test(f.url))) fail(`vscode ${p.id}: sources must be official docs`);
      for (const w of p.janelas) {
        if (w.tipo === 'vscode' && (p.marcas?.length ?? 0) !== MARKS[w.tela]) fail(`vscode ${p.id}: screen ${w.tela} draws ${MARKS[w.tela]} markers, marcas has ${p.marcas?.length ?? 0}`);
        if (w.tipo === 'vscode' && w.tela === 'extensoes' && !box.extension) fail('vscode: extension screen but no extension installed');
        if (w.tipo === 'github' && !box.plugins.some((x) => x.name === w.plugin && x.source)) fail(`vscode: GitHub window for unknown plugin ${w.plugin}`);
        if (w.gen) fail(`vscode ${p.id}: unexpanded window`);
      }
    }
    const shown = vs.passos.flatMap((p) => p.janelas).filter((w) => w.tipo === 'github').map((w) => w.plugin);
    for (const p of box.plugins.filter((x) => x.source)) if (!shown.includes(p.name)) fail(`vscode: no GitHub window for ${p.name}`);
    const skillCmds = new Set(data.skills.map((s) => s.command));
    for (const m of JSON.stringify(vs).matchAll(/\/[\w-]+:[\w-]+/g)) if (!skillCmds.has(m[0])) fail(`vscode: unknown skill command ${m[0]}`);
  }

  // ---------- GitHub guide: sources from GitHub, git or Claude Code docs; placeholders only ----------
  const gh = d.github;
  const GH_SOURCES = /^https:\/\/(code\.claude\.com\/docs\/|docs\.github\.com\/|cli\.github\.com\/|git-scm\.com\/docs\/)/;
  if (!gh?.passos?.length) fail('github guide missing');
  else {
    for (const k of ['titulo', 'texto']) if (!gh[k]?.trim()) fail(`github: empty ${k}`);
    for (const p of gh.passos) {
      for (const k of ['titulo', 'onde', 'faz']) if (!p[k]?.trim()) fail(`github ${p.id}: empty ${k}`);
      if (!['ok', 'atencao'].includes(p.sinal?.tipo) || !p.sinal.texto?.trim()) fail(`github ${p.id}: sinal must be ok or atencao, with text`);
      if (!p.fontes?.length || p.fontes.some((f) => !GH_SOURCES.test(f.url))) fail(`github ${p.id}: sources must be GitHub, git or Claude Code docs`);
      for (const w of p.janelas) {
        if (w.tipo === 'github' && !['emails', 'commits'].includes(w.tela)) fail(`github ${p.id}: unknown GitHub screen ${w.tela}`);
        if (w.tipo === 'editor') try { JSON.parse(w.codigo); } catch { fail(`github ${p.id}: ${w.titulo} is not valid JSON`); }
      }
    }
    // The attribution shown must turn off the trailer and the PR text in every version (docs: settings-reference#attribution).
    const attr = gh.passos.flatMap((p) => p.janelas).find((w) => w.tipo === 'editor' && w.titulo === '~/.claude/settings.json');
    const a = attr && JSON.parse(attr.codigo).attribution;
    if (!(a?.commit === '' && a?.pr === '')) fail('github: attribution must set commit and pr to empty strings');
    // Machine lines must match this machine.
    if (JSON.stringify(data.machine.github) !== JSON.stringify(box.github)) fail('github: machine snapshot is stale, rebuild');
  }

  // ---------- Verificação: same rules as the GitHub guide, plus the screens it draws ----------
  const vf = d.verificacao;
  if (!vf?.passos?.length) fail('verificacao guide missing');
  else {
    for (const k of ['titulo', 'texto']) if (!vf[k]?.trim()) fail(`verificacao: empty ${k}`);
    for (const p of vf.passos) {
      for (const k of ['titulo', 'onde', 'faz']) if (!p[k]?.trim()) fail(`verificacao ${p.id}: empty ${k}`);
      if (!['ok', 'atencao'].includes(p.sinal?.tipo) || !p.sinal.texto?.trim()) fail(`verificacao ${p.id}: sinal must be ok or atencao, with text`);
      if (!p.fontes?.length || p.fontes.some((f) => !GH_SOURCES.test(f.url))) fail(`verificacao ${p.id}: sources must be GitHub, git or Claude Code docs`);
      for (const w of p.janelas) {
        if (w.tipo === 'github' && !['commits', 'pages'].includes(w.tela)) fail(`verificacao ${p.id}: unknown GitHub screen ${w.tela}`);
        if (w.tipo === 'vscode' && (p.marcas?.length ?? 0) !== MARKS[w.tela]) fail(`verificacao ${p.id}: screen ${w.tela} draws ${MARKS[w.tela]} markers, marcas has ${p.marcas?.length ?? 0}`);
        // Claude writes the code in this guide: nothing to copy from the screen.
        if (w.tipo === 'vscode' && w.tela === 'diff' && !w.semCopiar) fail(`verificacao ${p.id}: the diff offers Copiar for code Claude writes`);
        if (w.tipo === 'github' && w.commits?.some((c) => c.claude)) fail(`verificacao ${p.id}: a commit shows Claude as co-author after the GitHub guide turned it off`);
      }
    }
  }

  // ---------- The whole flow: what one guide promises, the next one must not contradict ----------
  {
    const cmdsOf = (g) => g.passos.flatMap((p) => p.janelas.flatMap((w) => (w.linhas ?? []).filter((l) => l.cmd).map((l) => ({ step: p.id, cmd: l.cmd }))));
    const trailCmds = cmdsOf(d.trail), ghCmds = cmdsOf(d.github);
    // Guides run in tab order; the tabs must be in this order on the page.
    const tabOrder = [...html.matchAll(/role="tab" id="tab-(\w+)"/g)].map((m) => m[1]).join();
    if (tabOrder !== 'trilha,github,vscode,verificacao,skills,codex,juntos') fail(`flow: tabs must be Trilha, GitHub, VS Code, Verificação, Skills, Codex, Juntos (got ${tabOrder})`);
    const vfCmds = cmdsOf(d.verificacao).map((c) => c.cmd);
    const vfAt = (re) => vfCmds.findIndex((c) => re.test(c));
    if (vfAt(/^claude --permission-mode plan$/) !== vfAt(/^claude\b/)) fail('flow: the Verificação does not start in Plan mode');
    const files = vfAt(/^git ls-files$/);
    if (files < 0 || vfAt(/^gh api .*pages.*--jq/) <= files) fail('flow: check files before Pages');
    const publish = d.verificacao.passos.find((p) => p.janelas.some((w) => w.tela === 'pages'));
    if (publish?.sinal.tipo !== 'atencao' || !/público/.test(publish.sinal.texto)) fail('flow: the publish step must warn that public means anyone reads it');
    for (const g of [d.verificacao, d.vscode]) {
      const chats = g.passos.flatMap(p => p.janelas.flatMap(w => w.chat ?? []));
      if (!chats.some(m => m.de === 'voce' && /não faça commit nem push/i.test(m.texto))) fail('flow: human commit required');
    }
    if (/\bmaster\b/.test(JSON.stringify(d.verificacao))) fail('flow: the Verificação mentions master');
    // No commit before the GitHub guide sets the author and turns off the co-author.
    if (trailCmds.some((c) => /^git commit\b/.test(c.cmd))) fail('flow: the trail commits before the GitHub guide signs the commits');
    const firstCommit = ghCmds.findIndex((c) => /^git commit\b/.test(c.cmd));
    const stepIdx = (id) => d.github.passos.findIndex((p) => p.id === id);
    const commitStep = firstCommit < 0 ? -1 : stepIdx(ghCmds[firstCommit].step);
    if (commitStep < 0) fail('flow: the GitHub guide never makes the first commit');
    if (!ghCmds.some((c) => c.cmd.includes('git config --local user.email')) || stepIdx('identidade') > commitStep) fail('flow: the e-mail must be set before the first commit');
    if (stepIdx('autoria') > commitStep) fail('flow: attribution must be off before the first commit');
    // gh repo create --push needs a commit to push.
    const create = ghCmds.findIndex((c) => c.cmd.startsWith('gh repo create'));
    if (create >= 0 && create < firstCommit) fail('flow: gh repo create --push runs before any commit');
    // The branch is main everywhere: git init names it, the GitHub guide shows origin/main.
    const init = trailCmds.find((c) => c.cmd.startsWith('git init'));
    if (init && init.cmd !== 'git init -b main') fail(`flow: "${init.cmd}" names the branch master on this git; use git init -b main`);
    if (/\bmaster\b/.test(JSON.stringify([d.trail.passos, d.github.passos, d.vscode.passos]))) fail('flow: a guide mentions master');
    // A personal skill shown in the trail comes with its SKILL.md, or it does not exist.
    for (const p of d.trail.passos) for (const w of p.janelas) for (const l of w.linhas ?? []) {
      const m = l.cmd?.match(/^mkdir (?:-p |-Force )?~\/\.claude\/skills\/([\w-]+)$/);
      if (m && !p.janelas.some((x) => x.tipo === 'editor' && x.titulo === `~/.claude/skills/${m[1]}/SKILL.md`)) fail(`flow: skill folder ${m[1]} without its SKILL.md`);
    }
    // A fresh install needs the PATH line before claude --version works in a new window (tested).
    const pathLine = os === 'win'
      ? (c) => c.cmd.includes('SetEnvironmentVariable') && c.cmd.includes('.local\\bin') // docs: troubleshoot-install
      : (c) => c.cmd.includes('.local/bin') && c.cmd.includes('.zshrc');
    if (!trailCmds.some(pathLine)) fail('flow: no PATH line after the installer');
    if (!trailCmds.some(c => ['.gitignore', '.env', '.dev.vars*', 'docs/handoff.md'].every(k => c.cmd.includes(k)))) fail('missing local exclusions');
    // Windows PowerShell 5.1 writes >> as UTF-16, which git does not read as a .gitignore.
    if (os === 'win' && trailCmds.some((c) => />>/.test(c.cmd))) fail('flow: >> in PowerShell writes UTF-16; use Add-Content');
    // settings.json already holds the plugins by the GitHub guide: never offer to paste a whole file over it.
    const attrWin = d.github.passos.flatMap((p) => p.janelas).find((w) => w.tipo === 'editor' && w.titulo === '~/.claude/settings.json');
    if (attrWin && !attrWin.semCopiar) fail('flow: the attribution editor offers Copiar over a settings.json that already holds the plugins');
    // Each system gets only its own commands.
    const allCmds = ['trail', 'github', 'vscode', 'verificacao', 'codex', 'juntos'].flatMap((k) => cmdsOf(d[k]).map((c) => c.cmd));
    const foreign = os === 'win' ? /^(brew|open|curl|unzip|printf|echo|mkdir -p)\b/ : /^(winget|irm|start|code|Add-Content|Set-Content|\$currentPath)\b|^\[|^mkdir -Force/;
    for (const c of allCmds.filter((x) => foreign.test(x))) fail(`flow: ${c} is not a ${os === 'win' ? 'Windows' : 'macOS'} command`);
    // Copy and paste only: no command asks the person to replace a placeholder.
  for (const c of allCmds.filter((x) => /seu-usuario|Seu Nome|123\+|\{\w+\}(?!\/)/.test(x.replace(/\{owner\}|\{repo\}/g, '')))) fail(`flow: "${c}" has to be edited before pasting`);
  // Right folder whatever the window: a command that acts on the project comes after cd ~/Projetos/meu-projeto in its own window.
  const PROJECT_CMD = /^(git (?:add|commit|push|pull|status|fetch|diff|reset|remote|ls-files|init)\b|gh repo create .*--source=\.|gh api .*\{owner\}|echo .*>> \.gitignore|Add-Content -Path \.gitignore|mkdir (?:-p |-Force )?\.claude$|echo .*> \.claude\/|Set-Content -Path \.claude\/|claude(?: --permission-mode plan)?$)/;
  for (const k of ['trail', 'github', 'verificacao']) for (const p of d[k].passos) for (const w of p.janelas) {
    if (w.tipo !== 'terminal') continue;
    let inProject = false;
    for (const l of w.linhas ?? []) {
      if (l.cmd === 'cd ~/Projetos/meu-projeto') inProject = true;
      else if (l.cmd && PROJECT_CMD.test(l.cmd) && !inProject) fail(`flow: ${k} ${p.id}: "${l.cmd}" runs in whatever folder the window is in; cd ~/Projetos/meu-projeto first`);
    }
  }
  // A file the guide wants is written by a command (or by Claude, asked in words): never "copy this into a file".
  for (const k of ['trail', 'github']) for (const p of d[k].passos) for (const w of p.janelas.filter((x) => x.tipo === 'editor')) {
    const name = w.titulo.split('/').pop();
    const written = p.janelas.some((x) => (x.linhas ?? []).some((l) => l.cmd?.includes(name)) || (x.tipo === 'sessao' && x.pedido?.includes(name)));
    if (!w.semCopiar || !written) fail(`flow: ${k} ${p.id}: ${w.titulo} must be written by a command or a request, not copied into a file by hand`);
  }
  // The trail promises only what someone else can install: the plugins' skills.
    const promised = d.trail.niveis.map((n) => n.texto.match(/(\d+) skills/)?.[1]).filter(Boolean).map(Number);
    const plugins = data.skills.filter((s) => s.command.includes(':')).length;
    if (promised.some((n) => n !== plugins)) fail(`flow: the trail promises ${promised} skills, the plugins give ${plugins}`);
  }
}

if (/(?:src|href)\s*=\s*["']?https?:/i.test(html) || /@import|url\(\s*["']?http/i.test(html)) fail('external resource reference found');

const auto = data.skills.filter((s) => !s.manual).length;
if (errors.length) { console.error('FAIL\n' + errors.join('\n')); process.exit(1); }
console.log(`OK · ${data.skills.length} skills · ${auto} automáticas · ${data.skills.length - auto} manuais · trilha com ${data.trail.passos.length} passos · VS Code com ${data.vscode.passos.length} · GitHub com ${data.github.passos.length} · Verificação com ${data.verificacao.passos.length} · sem recursos externos`);
