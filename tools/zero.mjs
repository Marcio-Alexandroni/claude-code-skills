// Offline rehearsal. Use an empty parent directory or --plan win.
import { readFileSync, writeFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const DATA = JSON.parse(html.match(/id="skills-data">([\s\S]*?)<\/script>/)[1]);

// Needs a person, a browser, a remote that this test does not create, or runs inside Claude.
const HUMAN = [
  [/^claude( --permission-mode plan)?$/, 'abre o Claude: login e pedidos são feitos por uma pessoa'],
  [/^(gh |curl |brew |irm |winget |claude --version|.*--install-extension |.*SetEnvironmentVariable|.*\.zshrc|git config user\.)/, 'instalação, acesso externo ou consulta pessoal'],
  [/^gh repo (create|clone|edit)\b/, 'criaria ou mudaria um repositório de verdade (testado à parte)'],
  [/^gh api (-X POST )?"repos\/\{owner\}/, 'precisa do repositório no GitHub (testado à parte)'],
  [/^git (push|pull|fetch|diff main origin|status -sb)\b/, 'precisa do repositório no GitHub (testado à parte)'],
  [/^open |^start |^code "/, 'abre uma janela: confere-se só o caminho'],
];
// What Claude writes between steps, emulated so the next commands find it.
const CLAUDE_DOES = {
  'trail:criar': ['README.md', '# meu-projeto\n'],
  'verificacao:construir': ['index.html', '<!DOCTYPE html>\n<title>Relógio</title>\n'],
  'verificacao:enviar': ['commit', 'Adiciona página com relógio ao vivo'],
};

export function plan(os) {
  const d = os === 'win' ? DATA.win : DATA;
  const out = [];
  for (const k of ['trail', 'github', 'verificacao']) for (const p of d[k].passos) {
    for (const w of p.janelas.filter((x) => x.tipo === 'terminal')) {
      // Scenarios that need a remote with other commits: covered by the real test on GitHub.
      if (k === 'github' && ['ciclo', 'recusado'].includes(p.id)) continue;
      const cmds = (w.linhas ?? []).filter((l) => l.cmd).map((l) => {
        const why = HUMAN.find(([re]) => re.test(l.cmd))?.[1];
        return why ? { cmd: l.cmd, skip: why } : { cmd: l.cmd };
      });
      if (cmds.length) out.push({ guide: k, step: p.id, title: w.titulo, cmds });
    }
    const emu = CLAUDE_DOES[`${k}:${p.id}`];
    if (emu) out.push({ guide: k, step: p.id, claude: emu });
  }
  return out;
}

if (process.argv[2] === '--plan') {
  console.log(JSON.stringify(plan(process.argv[3] ?? 'mac'), null, 1));
  process.exit(0);
}

const parent = process.argv[2];
if (!parent) throw new Error('Informe uma pasta vazia.');
mkdirSync(parent, { recursive: true });
if (readdirSync(parent).length) throw new Error('Use uma pasta vazia. Nenhum arquivo foi apagado.');
const H = mkdtempSync(join(parent, 'local-'));
const results = [];
const ok = (name, cond, extra = '') => { const r = `${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`; results.push(r); console.log(r); };
const project = join(H, 'Projetos', 'meu-projeto');
const env = { HOME: H, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TERM: 'xterm-256color', SHELL: '/bin/zsh', LANG: 'pt_BR.UTF-8', USER: process.env.USER };
// Only the two profile lookups needed by the identity example.
const profile = [
  'gh() { case "$*" in',
  '  "api user --jq .name // .login") echo "Test Author" ;;',
  '  "api user --jq .id,.login") echo 123; echo test-user ;;',
  '  *) return 1 ;;',
  'esac; }',
].join('\n');


for (const w of plan('mac')) {
  if (w.claude) { // Claude writes a file in the project, as asked in words on the page
    if (w.claude[0] === 'commit') {
      for (const a of [['add', '--', 'index.html'], ['commit', '-qm', w.claude[1]]]) execFileSync('git', a, { cwd: project, env });
      console.log(`\n# ${w.guide} ${w.step}: commit manual (simulado)`);
    } else {
      writeFileSync(join(project, w.claude[0]), w.claude[1]);
      console.log(`\n# ${w.guide} ${w.step}: o Claude cria ${w.claude[0]} (simulado)`);
    }
    continue;
  }
  console.log(`\n# ${w.guide} ${w.step} · ${w.title} · janela nova`);
  const script = profile + '\n' + w.cmds.map((c, i) => c.skip ? ':' : c.cmd + '\nprint -r -- "<<< $? ' + i + '"').join('\n');
  const r = spawnSync('/bin/zsh', ['-f', '-c', script], { cwd: H, env, encoding: 'utf8', timeout: 10000 });
  const text = (r.stdout + r.stderr).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '');
  console.log(text.split('\n').filter((l) => !/^\s*[#=]{2,}|%\s*$/.test(l)).slice(-25).join('\n'));
  for (const [i, c] of w.cmds.entries()) {
    if (c.skip) continue;
    const m = text.match(new RegExp(`<<< (\\d+) ${i}\\b`));
    ok(`${w.guide} ${w.step}: ${c.cmd}`, m && m[1] === '0', m ? `saída ${m[1]}` : 'não terminou');
  }
}

// ---------- Where everything went ----------
const sh = (cmd, cwd = project) => spawnSync('/bin/zsh', ['-f', '-c', cmd], { cwd, env, encoding: 'utf8' }).stdout.trim();
ok('a pasta do projeto é ~/Projetos/meu-projeto', existsSync(join(project, '.git')));
ok('o projeto está na branch main', sh('git symbolic-ref --short HEAD') === 'main');
writeFileSync(join(project, '.env'), 'SEGREDO=123\n');
ok('o git ignora o .env', sh('git check-ignore .env') === '.env');
const settings = JSON.parse(readFileSync(join(project, '.claude', 'settings.json'), 'utf8'));
ok('.claude/settings.json do projeto bloqueia o .env', settings.permissions.deny.join() === 'Read(./.env),Read(./.env.*)');
const skill = readFileSync(join(H, '.claude', 'skills', 'minha-skill', 'SKILL.md'), 'utf8');
ok('~/.claude/skills/minha-skill/SKILL.md com nome e descrição', /^---\nname: minha-skill\ndescription: .+\n---\n/.test(skill), JSON.stringify(skill.slice(0, 40)));
const fixtureEmail = '123+test-user@users.noreply.github.com';
ok('e-mail local privado', sh('git config --local user.email') === fixtureEmail);
ok('identidade local simulada', sh('git config --local user.name') === 'Test Author');
ok('sem coautoria', !/^co-authored-by:/im.test(sh('git log --format=%B')));
for (const file of ['docs/handoff.md', '.env.local', '.dev.vars']) ok('ignorado ' + file, sh('git check-ignore ' + file) === file);
ok('o primeiro commit sai com esse e-mail', sh('git log -1 --format=%ae') === fixtureEmail);
const shown = DATA.verificacao.passos.find((p) => p.id === 'publicar').janelas[0].linhas.find((l) => 'out' in l && l.out.includes('.gitignore')).out;
ok('git ls-files mostra o que a Verificação mostra', sh('git ls-files') === shown, sh('git ls-files').split('\n').join());
// Nothing of the project landed in the home folder.
const stray = ['.gitignore', '.git', 'README.md', 'index.html', 'meu-projeto', 'gh.zip'].filter((n) => existsSync(join(H, n)));
const homeSettings = existsSync(join(H, '.claude', 'settings.json')) ? JSON.parse(readFileSync(join(H, '.claude', 'settings.json'), 'utf8')) : {};
ok('nada do projeto caiu na pasta pessoal', stray.length === 0 && !homeSettings.permissions?.deny, stray.join() || 'limpa');

console.log('\n' + results.filter((r) => r.startsWith('FAIL')).join('\n'));
console.log(`${results.filter((r) => r.startsWith('PASS')).length} PASS · ${results.filter((r) => r.startsWith('FAIL')).length} FAIL`);
console.log('pulado (feito por uma pessoa ou testado à parte):\n' + [...new Set(plan('mac').flatMap((w) => (w.cmds ?? []).filter((c) => c.skip).map((c) => `  ${c.cmd} — ${c.skip}`)))].join('\n'));
process.exit(results.some((r) => r.startsWith('FAIL')) ? 1 : 0);
