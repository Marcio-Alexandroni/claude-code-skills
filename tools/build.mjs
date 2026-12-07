import { readFileSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { homedir } from 'node:os';
import { extract, machine, tilde, forOS } from './lib.mjs';

const here = (f) => new URL('./' + f, import.meta.url);
const HOME = homedir();
const pt = JSON.parse(readFileSync(here('pt.json'), 'utf8'));
const mp = JSON.parse(readFileSync(join(HOME, '.claude/plugins/cache/claude-plugins-official/mattpocock-skills/1.3.1/.claude-plugin/plugin.json'), 'utf8'));
const hum = JSON.parse(readFileSync(join(HOME, '.claude/plugins/cache/humanizer/humanizer/4.0.0/.claude-plugin/plugin.json'), 'utf8'));

const groups = [
  { id: 'apple-design', title: 'apple-design', source: 'Skill pessoal · ~/.claude/skills/apple-design' },
  { id: 'thermo-nuclear', title: 'thermo-nuclear', source: 'Skill pessoal · ~/.claude/skills/thermo-nuclear-code-quality-review' },
  { id: 'humanizer', title: 'humanizer', source: `Plugin ${hum.name} ${hum.version} · ${hum.author.name}` },
  { id: 'mp-engineering', title: 'Matt Pocock · Engineering', source: `Plugin ${mp.name} ${mp.version} · ${mp.author.name}` },
  { id: 'mp-productivity', title: 'Matt Pocock · Productivity', source: `Plugin ${mp.name} ${mp.version} · ${mp.author.name}` },
];

const raw = extract();
const missing = raw.filter((s) => !pt[s.id]).map((s) => s.id);
const extra = Object.keys(pt).filter((id) => !raw.some((s) => s.id === id));
if (missing.length || extra.length) throw new Error(`pt.json mismatch — missing: ${missing} extra: ${extra}`);

const order = groups.map((g) => g.id);
const skills = raw
  .map((s) => ({ ...s, ...pt[s.id] }))
  .sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group) || a.name.localeCompare(b.name));

/* ---------- Install trail: texts from trilha.json, facts from this machine ---------- */
const PROJECT = fileURLToPath(new URL('..', import.meta.url));
const box = machine(PROJECT);
const OFFICIAL = 'claude-plugins-official'; // not there on a fresh install (tested): the trail adds it, and adding it again changes nothing
const values = { claudeVersionOutput: box.claude ? `${box.claude.version} (Claude Code)` : null };

// Install commands generated from installed_plugins.json + known_marketplaces.json.
function pluginCommands() {
  const lines = [];
  const official = box.plugins.filter((p) => p.marketplace === OFFICIAL);
  if (official.length) lines.push({ cmd: `/plugin marketplace add ${official[0].repo}`, nota: 'adiciona o marketplace oficial da Anthropic. Se ele já estiver lá, nada muda' });
  for (const p of official) {
    lines.push({ cmd: `/plugin install ${p.name}@${p.marketplace}`, nota: `instala o ${p.name} do marketplace oficial da Anthropic` });
  }
  for (const p of box.plugins.filter((x) => x.marketplace !== OFFICIAL)) {
    lines.push({ cmd: `/plugin marketplace add ${p.repo}`, nota: `adiciona o marketplace do ${p.name}: o repositório ${p.repo} no GitHub` });
    lines.push({ cmd: `/plugin install ${p.name}@${p.marketplace}`, nota: `instala o ${p.name} desse marketplace` });
  }
  return lines;
}

// "Nesta máquina": what is already true here (ok) or still worth doing (ok: false).
const here_ = {
  instalar: () => box.claude
    ? { ok: true, texto: `Claude Code ${box.claude.version}, pelo instalador nativo (${box.claude.bin}).` }
    : { ok: false, texto: 'Claude Code não encontrado em ~/.local/bin/claude.' },
  vscode: () => box.vscodeExtension
    ? { ok: true, texto: `Extensão Claude Code ${box.vscodeExtension} instalada no VS Code.` }
    : { ok: false, texto: 'A extensão do Claude Code ainda não está no VS Code.' },
  seguranca: () => box.denyRules.length
    ? { ok: true, texto: `${box.denyRules.length} regra(s) deny configurada(s); modo de permissão: ${box.permissionMode}.` }
    : { ok: false, texto: `Modo de permissão ${box.permissionMode === 'default' ? 'padrão, que pede aprovação' : box.permissionMode}, mas ainda sem regras deny: vale criar o .claude/settings.json acima.` },
  skills: () => box.plugins.length
    ? { ok: true, texto: `${box.plugins.map((p) => `${p.name} ${p.version}`).join(' · ')} · ${box.personalSkills.length} skills pessoais.` }
    : { ok: false, texto: 'Nenhum plugin instalado ainda.' },
  usar: () => box.agentSkillsSection
    ? { ok: true, texto: 'Este projeto já tem a seção “Agent skills” no CLAUDE.md.' }
    : { ok: false, texto: 'Este projeto ainda não tem a seção “Agent skills” no CLAUDE.md.' },
};

// The GitHub CLI the Mac commands download: the version installed here, so the link is one that exists.
const ghVersion = execFileSync('gh', ['--version'], { encoding: 'utf8' }).match(/gh version (\d+\.\d+\.\d+)/)[1];
const raw_ = (f) => JSON.parse(readFileSync(here(f), 'utf8').replaceAll('{ghVersion}', ghVersion));
// Every guide is built twice: for macOS (the default) and for Windows (its `win` fields).
function guidesFor(os) {
  const trilha = forOS(raw_('trilha.json'), os);
  const expandLine = (l) => {
    if (l.gen === 'pluginCommands') return pluginCommands();
    if (l.out?.startsWith('$')) { const v = values[l.out.slice(1)]; return v ? [{ ...l, out: v }] : []; }
    return [l];
  };
  const trail = {
    ...trilha,
    // {plugins}: what someone else gets by following the trail (personal skills live only on this machine).
    niveis: trilha.niveis.map((n) => ({ ...n, texto: n.texto.replace('{total}', String(skills.length)).replace('{passos}', String(trilha.passos.length))
      .replace('{plugins}', String(skills.filter((s) => s.command.includes(':')).length)) })),
    passos: trilha.passos.map((p) => ({
      ...p,
      janelas: p.janelas.map((w) => (w.linhas ? { ...w, linhas: w.linhas.flatMap(expandLine) } : w)),
      maquina: here_[p.id]?.() ?? null,
    })),
  };

  /* ---------- VS Code guide: texts from vscode.json, screens filled from this machine ---------- */
  const vs = forOS(raw_('vscode.json'), os);
  // One GitHub window per installed plugin whose code lives in a GitHub repository.
  const expandScreen = (w) => (w.gen === 'pluginRepos'
    ? box.plugins.filter((p) => p.source).map((p) => ({ tipo: 'github', plugin: p.name }))
    : [w]);
  const vscode = { ...vs, passos: vs.passos.map((p) => ({ ...p, janelas: p.janelas.flatMap(expandScreen) })) };

  /* ---------- GitHub guide: texts from github.json, "Nesta máquina" from config files ---------- */
  const gh = box.github;
  const ghHere = {
    conectar: () => gh.ghConnected
      ? { ok: true, texto: 'o GitHub CLI já está conectado ao github.com.' }
      : { ok: false, texto: 'o GitHub CLI ainda não está conectado: rode os comandos acima.' },
    identidade: () => gh.gitEmailPrivate === true
      ? { ok: true, texto: 'o e-mail global do git já é o endereço privado do GitHub.' }
      : gh.gitEmailPrivate === false
        ? { ok: false, texto: 'o e-mail global do git ainda é um endereço pessoal: os próximos commits vão mostrá-lo. Rode o segundo comando acima.' }
        : { ok: false, texto: 'o git ainda não tem e-mail global.' },
    autoria: () => gh.claudeCoAuthor
      ? { ok: false, texto: 'o ~/.claude/settings.json ainda não tem attribution: o Claude aparece como coautor dos commits.' }
      : { ok: true, texto: 'attribution já está no ~/.claude/settings.json: os commits saem só com o seu nome.' },
    repositorio: () => gh.repo
      ? { ok: true, texto: `esta pasta já está ligada a github.com/${gh.repo}.` }
      : null,
  };
  const ghGuide = forOS(raw_('github.json'), os);
  const github = { ...ghGuide, passos: ghGuide.passos.map((p) => ({ ...p, maquina: ghHere[p.id]?.() ?? null })) };

  /* ---------- Verificação: one real project, from Plan mode to GitHub Pages (tested on a real repository) ---------- */
  const verificacao = forOS(raw_('verificacao.json'), os);
  return { trail, vscode, github, verificacao };
}

const data = { generatedAt: new Date().toISOString(), groups, skills, ...guidesFor('mac'), win: guidesFor('win'), machine: box };
const json = JSON.stringify(tilde(data)).replace(/</g, '\\u003c');
const html = readFileSync(here('template.html'), 'utf8').replace('__DATA__', () => json);
const out = process.argv[2] ?? fileURLToPath(new URL('../index.html', import.meta.url));
writeFileSync(out, html);
console.log(`wrote ${out} (${skills.length} skills, ${(html.length / 1024).toFixed(1)} KB)`);
