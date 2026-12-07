// From zero, copy and paste only: runs the guide's Mac commands, exactly as the page shows them,
// in an empty home folder. Each guide window is a new Terminal window (a new login shell that
// starts in the home folder), with the PATH of a Mac without Homebrew.
//
//   node tools/zero.mjs <empty folder to use as home>     run the Mac commands here
//   node tools/zero.mjs --plan win                        print the Windows plan (for the Windows runner)
//
// What a person does by hand is left out and listed: the Claude and GitHub logins (GitHub uses this
// machine's token instead), the VS Code windows, and what Claude writes (emulated with files).
import { readFileSync, writeFileSync, existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const DATA = JSON.parse(html.match(/id="skills-data">([\s\S]*?)<\/script>/)[1]);

// Needs a person, a browser, a remote that this test does not create, or runs inside Claude.
const HUMAN = [
  [/^claude( --permission-mode plan)?$/, 'abre o Claude: login e pedidos são feitos por uma pessoa'],
  [/^gh auth login\b/, 'login pelo navegador: aqui o gh usa o token desta máquina'],
  [/^gh repo (create|clone|edit)\b/, 'criaria ou mudaria um repositório de verdade (testado à parte)'],
  [/^gh api (-X POST )?"repos\/\{owner\}/, 'precisa do repositório no GitHub (testado à parte)'],
  [/^git (push|pull|fetch|reset --hard origin|diff main origin|status -sb)\b/, 'precisa do repositório no GitHub (testado à parte)'],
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

const H = process.argv[2];
if (!H) { console.error('uso: node tools/zero.mjs <pasta vazia>'); process.exit(2); }
rmSync(H, { recursive: true, force: true });
mkdirSync(H, { recursive: true });
const token = execFileSync('gh', ['auth', 'token'], { encoding: 'utf8' }).trim();
const results = [];
const ok = (name, cond, extra = '') => { const r = `${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`; results.push(r); console.log(r); };
const project = join(H, 'Projetos', 'meu-projeto');
const env = { HOME: H, PATH: '/usr/bin:/bin:/usr/sbin:/sbin', TERM: 'xterm-256color', SHELL: '/bin/zsh', LANG: 'pt_BR.UTF-8', USER: process.env.USER };
let loggedIn = false;

for (const w of plan('mac')) {
  if (w.claude) { // Claude writes a file in the project, as asked in words on the page
    if (w.claude[0] === 'commit') {
      for (const a of [['add', '-A'], ['commit', '-qm', w.claude[1]]]) execFileSync('git', a, { cwd: project, env });
      console.log(`\n# ${w.guide} ${w.step}: o Claude faz o commit (simulado)`);
    } else {
      writeFileSync(join(project, w.claude[0]), w.claude[1]);
      console.log(`\n# ${w.guide} ${w.step}: o Claude cria ${w.claude[0]} (simulado)`);
    }
    continue;
  }
  console.log(`\n# ${w.guide} ${w.step} · ${w.title} · janela nova`);
  if (w.cmds.some((c) => /^gh auth login\b/.test(c.cmd))) loggedIn = true;
  // One pasted command at a time, in one shell: exactly the text on the page.
  const script = w.cmds.map((c, i) => c.skip ? `print -r -- ${JSON.stringify(`>>> pulado: ${c.cmd} (${c.skip})`)}`
    : `print -r -- ${JSON.stringify('>>> ' + c.cmd)}\n${c.cmd}\nprint -r -- "<<< $? ${i}"`).join('\n');
  const r = spawnSync('/bin/zsh', ['-l', '-i', '-c', script], { cwd: H, env: { ...env, ...(loggedIn ? { GH_TOKEN: token } : {}) }, encoding: 'utf8', timeout: 600000 });
  const text = (r.stdout + r.stderr).replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, '');
  console.log(text.split('\n').filter((l) => !/^\s*[#=]{2,}|%\s*$/.test(l)).slice(-25).join('\n'));
  for (const [i, c] of w.cmds.entries()) {
    if (c.skip) continue;
    const m = text.match(new RegExp(`<<< (\\d+) ${i}\\b`));
    ok(`${w.guide} ${w.step}: ${c.cmd}`, m && m[1] === '0', m ? `saída ${m[1]}` : 'não terminou');
  }
}

// ---------- Where everything went ----------
const sh = (cmd, cwd = project) => spawnSync('/bin/zsh', ['-l', '-i', '-c', cmd], { cwd, env: { ...env, GH_TOKEN: token }, encoding: 'utf8' }).stdout.trim();
ok('a pasta do projeto é ~/Projetos/meu-projeto', existsSync(join(project, '.git')));
ok('o projeto está na branch main', sh('git symbolic-ref --short HEAD') === 'main');
writeFileSync(join(project, '.env'), 'SEGREDO=123\n');
ok('o git ignora o .env', sh('git check-ignore .env') === '.env');
const settings = JSON.parse(readFileSync(join(project, '.claude', 'settings.json'), 'utf8'));
ok('.claude/settings.json do projeto bloqueia o .env', settings.permissions.deny.join() === 'Read(./.env),Read(./.env.*)');
const skill = readFileSync(join(H, '.claude', 'skills', 'minha-skill', 'SKILL.md'), 'utf8');
ok('~/.claude/skills/minha-skill/SKILL.md com nome e descrição', /^---\nname: minha-skill\ndescription: .+\n---\n/.test(skill), JSON.stringify(skill.slice(0, 40)));
ok('o gh que ficou é o da guia, em ~/.local/bin', sh('command -v gh', H) === join(H, '.local/bin/gh'), sh('command -v gh', H));
ok('o claude responde numa janela nova', /\(Claude Code\)/.test(sh('claude --version', H)));
ok('a extensão do Claude Code está no VS Code', existsSync(join(H, '.vscode', 'extensions')) && readdirSync(join(H, '.vscode', 'extensions')).some((n) => n.startsWith('anthropic.claude-code-')));
const realEmail = execFileSync('git', ['config', '--global', 'user.email'], { encoding: 'utf8' }).trim();
ok('o e-mail do git é o endereço privado desta conta, sem digitar', sh('git config --global user.email', H) === realEmail && realEmail.endsWith('@users.noreply.github.com'));
ok('o nome do git veio da conta', sh('git config --global user.name', H).length > 0);
ok('o primeiro commit sai com esse e-mail', sh('git log -1 --format=%ae') === realEmail);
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
