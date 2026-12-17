import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright';

const PAGE = new URL('../index.html', import.meta.url).href;
const SHOTS = new URL('./shots/', import.meta.url).pathname;
mkdirSync(SHOTS, { recursive: true });
const results = [];
const ok = (name, cond, extra = '') => results.push(`${cond ? 'PASS' : 'FAIL'}  ${name}${extra ? '  — ' + extra : ''}`);

const browser = await chromium.launch();

async function open(opts = {}, hash = "#skills") {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, ...opts });
  const page = await ctx.newPage();
  const problems = [];
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') problems.push(m.text()); });
  page.on('pageerror', (e) => problems.push(e.message));
  page.on('request', (r) => { if (!r.url().startsWith('file://')) problems.push('external request ' + r.url()); });
  await page.goto(PAGE + hash);
  return { ctx, page, problems };
}
const visible = (page) => page.$$eval('.card:not([hidden]) h3', (n) => n.map((x) => x.textContent));
const statusText = (page) => page.textContent('#status');

// ---------- Light mode: data, search, filter ----------
{
  const { ctx, page, problems } = await open({ colorScheme: 'light' });
  ok('30 cards rendered', (await visible(page)).length === 30);
  ok('5 groups in order', (await page.$$eval('.group h2', (n) => n.map((x) => x.textContent))).join('|') ===
    'apple-design|thermo-nuclear|humanizer|Matt Pocock · Engineering|Matt Pocock · Productivity');
  ok('status shows total', (await statusText(page)) === '30 skills');
  ok('auto tags = 13', (await page.$$('.tag.auto')).length === 13);
  ok('manual tags = 17', (await page.$$('.tag.manual')).length === 17);
  const geometry = () => page.$$eval('.card:not([hidden])', (cs) => cs.map((c) => {
    const r = c.getBoundingClientRect();
    const rel = (sel) => Math.round(c.querySelector(sel).getBoundingClientRect().top - r.top);
    return { h: Math.round(r.height), resumo: rel('.resumo'), tag: rel('.tag'), more: rel('.more'), copy: rel('.copy-cmd') };
  }));
  const same = (arr, k) => new Set(arr.map((x) => x[k])).size === 1;
  const geo = await geometry();
  ok('all cards share one height', same(geo, 'h'), [...new Set(geo.map((x) => x.h))].join(','));
  ok('summary, tags, Copiar and Mais contexto line up in every card', same(geo, 'resumo') && same(geo, 'tag') && same(geo, 'more') && same(geo, 'copy'));
  await page.screenshot({ path: SHOTS + 'light.png' });

  await page.keyboard.press('/');
  ok('"/" focuses search', await page.evaluate(() => document.activeElement.id === 'q'));
  await page.keyboard.type('grill');
  const g = await visible(page);
  ok('search "grill"', g.join(',') === 'grill-with-docs,improve-codebase-architecture,triage,grill-me,grilling', g.join(','));
  await page.keyboard.press('Escape');
  ok('Esc clears search', (await visible(page)).length === 30);

  await page.fill('#q', 'migracao'); // accent-insensitive match on "migração"
  ok('accent-insensitive search', (await visible(page)).includes('wizard'), (await visible(page)).join(','));
  await page.fill('#q', '');

  await page.click('.seg button[data-filter="manual"]');
  ok('filter Manuais = 17', (await visible(page)).length === 17, await statusText(page));
  ok('filtering keeps the card height', (await geometry()).every((x) => x.h === geo[0].h));
  ok('apple-design section hidden under Manuais', await page.$eval('#g-apple-design', (h) => h.closest('section').hidden));
  await page.click('.seg button[data-filter="auto"]');
  ok('filter Automáticas = 13', (await visible(page)).length === 13);
  await page.waitForTimeout(600);
  const thumb = await page.evaluate(() => {
    const t = document.getElementById('seg-thumb').getBoundingClientRect();
    const b = document.querySelector('[data-filter="auto"]').getBoundingClientRect();
    return Math.abs(t.left - b.left) < 1.5 && Math.abs(t.width - b.width) < 1.5;
  });
  ok('segmented thumb settles under active option', thumb);

  await page.fill('#q', 'zzzz');
  ok('empty state shown', await page.isVisible('#empty'), await page.textContent('#empty-msg'));
  await page.click('#clear');
  ok('clear resets', (await visible(page)).length === 30 && (await statusText(page)) === '30 skills');

  // ---------- Expand ----------
  const sel = '[data-id="tdd"]';
  await page.click(`${sel} .more`);
  const samples = [];
  for (let i = 0; i < 40; i++) {
    samples.push(await page.$eval(`${sel} .panel`, (p) => p.getBoundingClientRect().height));
    await page.waitForTimeout(16);
  }
  await page.waitForTimeout(400);
  const after = await page.$eval(`${sel} .panel`, (p) => ({ h: p.style.height, rect: p.getBoundingClientRect().height, full: p.firstChild.getBoundingClientRect().height }));
  const monotonic = samples.every((v, i) => i === 0 || v >= samples[i - 1] - 0.01);
  ok('expand animates without overshoot', monotonic && Math.max(...samples) <= after.full + 0.5, `max ${Math.max(...samples).toFixed(1)} / full ${after.full}`);
  ok('expanded panel rests at height:auto', after.h === 'auto' && Math.abs(after.rect - after.full) < 1);
  ok('aria-expanded true', (await page.getAttribute(`${sel} .more`, 'aria-expanded')) === 'true');
  ok('panel shows path', (await page.textContent(`${sel} .path`)).endsWith('/skills/engineering/tdd/SKILL.md'));
  ok('opening a card leaves the others at the shared height',
    (await page.$$eval(`.card:not([hidden]):not(${sel})`, (cs) => cs.map((c) => Math.round(c.getBoundingClientRect().height)))).every((h) => h === geo[0].h));
  await page.screenshot({ path: SHOTS + 'light-open.png' });
  await page.click(`${sel} .more`);
  await page.waitForTimeout(900);
  ok('collapse returns to 0 and hidden', await page.$eval(`${sel} .panel`, (p) => p.getBoundingClientRect().height === 0 && getComputedStyle(p).visibility === 'hidden'));

  // ---------- Interrupt mid-flight (sampled per frame inside the page) ----------
  const trace = await page.evaluate(async () => {
    const card = document.querySelector('[data-id="prototype"]');
    const btn = card.querySelector('.more');
    const panel = card.querySelector('.panel');
    const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
    const h = () => panel.getBoundingClientRect().height;
    const out = [];
    btn.click();
    for (let i = 0; i < 6; i++) { await frame(); out.push(h()); }
    const atReverse = h();
    btn.click(); // reverse while opening
    for (let i = 0; i < 60; i++) { await frame(); out.push(h()); }
    return { out, atReverse, full: panel.firstChild.offsetHeight };
  });
  const deltas = trace.out.slice(1).map((v, i) => Math.abs(v - trace.out[i]));
  const maxDelta = Math.max(...deltas);
  ok('reversal is mid-flight', trace.atReverse > 1 && trace.atReverse < trace.full - 1, `reversed at ${trace.atReverse.toFixed(1)} of ${trace.full}`);
  ok('reversal has no jump', maxDelta < trace.full * 0.2, `max per-frame change ${maxDelta.toFixed(1)}px`);
  ok('reversal ends closed', trace.out.at(-1) === 0);

  // ---------- Copy command next to the name ----------
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  ok('every card has a copy-command button', (await page.$$('.card .copy-cmd')).length === 30);
  await page.click('[data-id="grill-me"] .copy-cmd');
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  ok('copy-command copies the command', clip === '/mattpocock-skills:grill-me', JSON.stringify(clip));
  ok('copy-command shows feedback', (await page.textContent('[data-id="grill-me"] .copy-cmd')) === 'Copiado');
  await page.waitForTimeout(1700);
  ok('copy-command feedback resets', (await page.textContent('[data-id="grill-me"] .copy-cmd')) === 'Copiar');
  // All 30 cards: the copied text is the slash command for that skill, built from its real name and source.
  const cardCopies = [];
  for (const c of await page.$$('.card')) {
    await (await c.$('.copy-cmd')).click();
    cardCopies.push({ id: await c.getAttribute('data-id'), clip: await page.evaluate(() => navigator.clipboard.readText()) });
  }
  const skillData = await page.evaluate(() => JSON.parse(document.getElementById('skills-data').textContent).skills.map((s) => ({ id: s.id, name: s.name, path: s.path })));
  const expectCmd = (s) => (s.path.includes('/.claude/skills/') ? '/' + s.name
    : s.path.includes('/mattpocock-skills/') ? '/mattpocock-skills:' + s.name : '/humanizer:' + s.name);
  const wrongCards = cardCopies.filter((c) => c.clip !== expectCmd(skillData.find((s) => s.id === c.id)));
  ok('every card copies exactly its skill command', cardCopies.length === 30 && wrongCards.length === 0, JSON.stringify(wrongCards));
  ok('main keeps bottom spacing', (await page.$eval('main', (m) => getComputedStyle(m).paddingBottom)) === '80px');
  await page.$eval('#g-mp-productivity', (e) => e.scrollIntoView());
  await page.evaluate(() => scrollBy(0, -80));
  await page.waitForTimeout(300);
  await page.screenshot({ path: SHOTS + 'copy-cmd.png' });

  ok('no console errors / external requests (light)', problems.length === 0, problems.join(' | '));
  await ctx.close();
}

// ---------- Dark mode ----------
{
  const { ctx, page, problems } = await open({ colorScheme: 'dark' });
  const bg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  ok('dark mode background', bg === 'rgb(0, 0, 0)', bg);
  await page.click('[data-id="humanizer"] .more');
  await page.waitForTimeout(800);
  await page.evaluate(() => scrollTo(0, document.getElementById('toolbar').getBoundingClientRect().top + scrollY + 260));
  await page.waitForTimeout(250);
  ok('toolbar scroll edge appears', await page.$eval('#toolbar', (t) => t.classList.contains('scrolled')));
  await page.screenshot({ path: SHOTS + 'dark-open.png' });
  ok('no console errors (dark)', problems.length === 0, problems.join(' | '));
  await ctx.close();
}

// ---------- Light / dark button ----------
{
  const { ctx, page, problems } = await open({ colorScheme: 'light' });
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  const label = () => page.$eval('#theme', (b) => b.innerText.trim());
  ok('theme follows the system at first', (await page.getAttribute('html', 'data-theme')) === 'light' && (await label()) === 'Modo claro', await label());
  const place = await page.evaluate(() => {
    const b = document.getElementById('theme').getBoundingClientRect();
    const i = document.querySelector('.theme-icon').getBoundingClientRect();
    const tabs = document.getElementById('tabs').getBoundingClientRect();
    const wrap = document.querySelector('.hero').getBoundingClientRect();
    const pad = parseFloat(getComputedStyle(document.querySelector('.hero')).paddingRight);
    return { row: Math.abs((b.top + b.bottom) / 2 - (tabs.top + tabs.bottom) / 2) < 2, right: Math.abs(i.right - (wrap.right - pad)) < 6, icon: [i.width, i.height], inBar: !!document.querySelector('#toolbar #theme') };
  });
  ok('theme button sits on the tabs row, on the right', place.row && place.right && !place.inBar, JSON.stringify(place));
  ok('theme icon is a 44px circle', place.icon[0] === 44 && place.icon[1] === 44, place.icon.join('x'));
  await page.click('#theme');
  await page.waitForTimeout(600);
  ok('theme button switches to dark', (await bg()) === 'rgb(0, 0, 0)' && (await label()) === 'Modo noturno', `${await bg()} ${await label()}`);
  await page.screenshot({ path: SHOTS + 'theme-dark.png' });
  await page.reload();
  ok('dark choice survives a reload', (await page.getAttribute('html', 'data-theme')) === 'dark');
  await page.click('#theme');
  await page.waitForTimeout(600);
  ok('back to the system theme clears the saved choice',
    (await page.getAttribute('html', 'data-theme')) === 'light' && (await page.evaluate(() => localStorage.getItem('theme'))) === null);
  ok('no console errors (theme)', problems.length === 0, problems.join(' | '));
  await ctx.close();
}

// ---------- Install trail + tabs ----------
{
  const { ctx, page, problems } = await open({ colorScheme: 'light' }, '');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const selected = () => page.$eval('[role="tab"][aria-selected="true"]', (b) => b.dataset.tab);
  ok('trail is the first tab on a fresh visit', (await selected()) === 'trilha' && (await page.isVisible('#steps')) && !(await page.isVisible('#toolbar')));
  // Progress dock: beside the title at first, then pinned 16px from the top while scrolling.
  const dockGeo = () => page.evaluate(() => {
    const d = document.getElementById('progress-dock');
    const h1 = [...document.querySelectorAll('.hero-variant')].find((v) => !v.classList.contains('is-off') && v.querySelector('h1')).querySelector('h1');
    const a = d.getBoundingClientRect(), b = h1.getBoundingClientRect();
    return { hidden: d.hidden, has: !!d.querySelector('#progress-text') && d.querySelector('#progress-text').checkVisibility(),
      vsHidden: d.querySelector('[data-guide="vscode"]')?.hidden, dCenter: a.top + a.height / 2, hCenter: b.top + b.height / 2, top: a.top,
      right: Math.round(innerWidth - a.right), wrapRight: Math.round(innerWidth - document.querySelector('.hero').getBoundingClientRect().right + parseFloat(getComputedStyle(document.querySelector('.hero')).paddingRight)) };
  });
  ok('no progress card before the first step is concluded', await page.evaluate(() => document.getElementById('progress-dock').hidden &&
    !document.querySelector('.progress[data-guide="trilha"]').checkVisibility()));
  await page.click('[data-step="instalar"] .done-btn');
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(300);
  const g0 = await dockGeo();
  ok('PC: the trail progress sits on the title line, at the right edge', !g0.hidden && g0.has && g0.vsHidden && Math.abs(g0.dCenter - g0.hCenter) < 2 && Math.abs(g0.right - g0.wrapRight) < 2, JSON.stringify(g0));
  await page.evaluate(() => scrollTo(0, 2500));
  await page.waitForTimeout(150);
  const g1 = await dockGeo();
  ok('PC: the progress follows the scroll, pinned near the top', !g1.hidden && g1.top === 16, JSON.stringify(g1));
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(150);
  const x = await page.$eval('#progress-reset', (b) => ({ text: b.textContent.trim(), label: b.getAttribute('aria-label'), color: getComputedStyle(b).color, svg: !!b.querySelector('svg') }));
  ok('Recomeçar is a gray ×, named for screen readers', x.text === '' && x.svg && x.label.startsWith('Recomeçar') && (() => { const c = x.color.match(/\d+/g).slice(0, 3).map(Number); return Math.max(...c) - Math.min(...c) < 30; })(), JSON.stringify(x));
  await page.click('#progress-reset');
  await page.waitForTimeout(200);
  ok('the × clears the progress and the card goes away', await page.evaluate(() => document.getElementById('progress-dock').hidden &&
    !document.querySelector('[data-step="instalar"]').classList.contains('is-done')));
  const hero = () => page.evaluate(() => {
    const on = [...document.querySelectorAll('.hero-variant')].filter((x) => getComputedStyle(x).visibility === 'visible');
    return { h1: on.map((v) => v.querySelector('h1')?.textContent).filter(Boolean).join('|'), chips: on.flatMap((v) => [...v.querySelectorAll('.stats li')].map((li) => li.textContent)),
      levels: on.flatMap((v) => [...v.querySelectorAll('#level button')].map((b) => b.textContent + (b.getAttribute('aria-pressed') === 'true' ? '*' : ''))), title: document.title,
      tabsTop: document.getElementById('tabs').getBoundingClientRect().top + scrollY, visibleH1s: [...document.querySelectorAll('h1')].filter((h) => h.checkVisibility({ visibilityProperty: true })).length };
  });
  const heroTrail = await hero();
  ok('trail opens in Avançado, with its own title and the level picker', heroTrail.h1 === 'Instalação rápida' && heroTrail.title.startsWith('Instalação rápida') &&
    heroTrail.levels.join() === 'Avançado*,Detalhado' && heroTrail.chips.length === 0 && heroTrail.visibleH1s === 1, JSON.stringify(heroTrail));
  const stepView = () => page.$eval('[data-step="criar"]', (s) => {
    const shown = (sel) => [...s.querySelectorAll(sel)].filter((e) => e.checkVisibility()).length;
    return { does: shown('.does'), why: shown('.why'), facts: shown('.fact'), warn: shown('.fact.warn'), machine: shown('.machine'), wins: shown('.win') };
  });
  const adv = await stepView();
  ok('Avançado: one line of what it does, one signal, the window', adv.does === 1 && adv.why === 0 && adv.facts === 1 && adv.warn === 1 && adv.machine === 0 && adv.wins === 2, JSON.stringify(adv));
  const textHeight = () => page.$$eval('#steps .step-text', (n) => n.reduce((a, e) => a + e.offsetHeight, 0));
  const advHeight = await textHeight();
  await page.click('#level [data-level="iniciante"]');
  await page.waitForTimeout(400);
  const ini = await stepView();
  const heroIni = await hero();
  ok('Detalhado: the full explanation', ini.does === 0 && ini.why === 1 && ini.facts >= 3 && ini.wins === 2, JSON.stringify(ini));
  ok('Detalhado changes the header, not the tabs position', heroIni.h1 === 'Instalação passo a passo' && Math.abs(heroIni.tabsTop - heroTrail.tabsTop) < 0.5, JSON.stringify(heroIni));
  ok('Avançado is the compact one (step texts)', advHeight < (await textHeight()) * 0.7);
  const levelThumb = await page.evaluate(() => {
    const t = document.getElementById('level-thumb').getBoundingClientRect(), b = document.querySelector('#level [data-level="iniciante"]').getBoundingClientRect();
    return Math.abs(t.left - b.left) < 1.5 && Math.abs(t.width - b.width) < 1.5;
  });
  ok('level thumb settles under the chosen level', levelThumb);
  await page.reload();
  ok('chosen level survives a reload', (await hero()).h1 === 'Instalação passo a passo');
  await page.click('#level [data-level="avancado"]');
  const titles = await page.$$eval('#steps .step h3', (n) => n.map((x) => x.textContent));
  ok('6 steps in order', titles.join('|') === 'Instalar o Claude Code|Criar um projeto novo|Conectar ao VS Code|Trabalhar com segurança|Instalar as skills|Usar a primeira skill', titles.join('|'));
  const here = () => page.$$eval('#steps .step.is-current', (n) => n.map((x) => x.dataset.step));
  ok('"Você está aqui" starts at step 1', (await here()).join() === 'instalar');
  ok('every step has Pronto quando, Segurança and an official source',
    await page.$$eval('#steps .step', (steps) => steps.every((s) => s.querySelector('.fact.ready') && s.querySelector('.fact.safe') &&
      [...s.querySelectorAll('.sources a')].length && [...s.querySelectorAll('.sources a')].every((a) => /^https:\/\/(code\.claude\.com\/docs\/|code\.visualstudio\.com\/docs\/|git-scm\.com\/book\/)/.test(a.href)))));
  ok('version output in the window is this machine’s', (await page.$eval('[data-step="instalar"] .t-out', (e) => e.firstChild.textContent)).endsWith('(Claude Code)'));
  const win = await page.$eval('.win', (w) => getComputedStyle(w).backgroundColor);
  ok('code windows stay dark in light mode', win === 'rgb(29, 29, 31)', win);
  // Every Copiar must put exactly one runnable command on the clipboard: the one on its line.
  const expected = await page.evaluate(() => JSON.parse(document.getElementById('skills-data').textContent)
    .trail.passos.flatMap((p) => p.janelas.flatMap((w) => (w.linhas ?? []).filter((l) => l.cmd).map((l) => l.cmd))));
  const copied = [];
  for (const b of await page.$$('#steps .line-copy')) { await b.click(); copied.push(await page.evaluate(() => navigator.clipboard.readText())); }
  ok('trail: one Copiar per command, each copies exactly its command', copied.length === expected.length && copied.every((c, i) => c === expected[i]) &&
    copied.every((c) => !c.includes('\n') && !/^(~ %|>)/.test(c)), JSON.stringify(copied));
  ok('trail: batch only for version checks', (await page.$$('#steps .step-copy')).length === 1);
  ok('step 1: claude --version runs in a new terminal window, as the docs say',
    (await page.$$eval('[data-step="instalar"] .win', (w) => w.map((x) => x.getAttribute('aria-label')))).join('|') === 'Terminal — conferir|Terminal — zsh|Terminal — zsh · janela nova');
  const clip = copied[2];
  ok('install Copiar is the official command', clip === 'curl -fsSL https://claude.ai/install.sh | bash', JSON.stringify(clip));
  const writes = copied.find((c) => c.endsWith('> .claude/settings.json)')) ?? '';
  ok('the settings command writes valid JSON with the deny rules', (() => { try { return JSON.parse(writes.match(/'(.*)'/)[1]).permissions.deny.includes('Read(./.env)'); } catch { return false; } })(), writes);
  ok('files are written by commands: no Copiar on the editor windows', (await page.$$('#steps [data-kind="editor"] .win-copy')).length === 0);

  await page.click('[data-step="instalar"] .done-btn');
  await page.waitForTimeout(900);
  const prog = await page.evaluate(() => ({
    text: document.getElementById('progress-text').textContent,
    now: document.getElementById('progress-track').getAttribute('aria-valuenow'),
    fill: new DOMMatrix(getComputedStyle(document.getElementById('progress-fill')).transform).a,
  }));
  ok('Concluí updates the progress to 1 de 6', prog.text.includes('1 de 6') && prog.now === '1' && Math.abs(prog.fill - 1 / 6) < 0.01, JSON.stringify(prog));
  ok('"Você está aqui" moves to step 2', (await here()).join() === 'criar');
  await page.screenshot({ path: SHOTS + 'trail.png' });
  await page.reload();
  ok('progress survives a reload', (await page.$$eval('#steps .step.is-done', (n) => n.map((x) => x.dataset.step))).join() === 'instalar');
  // Concluding a later step concludes the ones before it; only the last keeps its button.
  await page.$eval('[data-step="seguranca"] .done-btn', (b) => b.scrollIntoView({ block: 'center' }));
  const beforeY = await page.$eval('[data-step="seguranca"] .done-btn', (b) => b.getBoundingClientRect().top);
  await page.click('[data-step="seguranca"] .done-btn');
  await page.waitForTimeout(300);
  const afterY = await page.$eval('[data-step="seguranca"] .done-btn', (b) => b.getBoundingClientRect().top);
  ok('the clicked step stays put while the steps above shrink', Math.abs(afterY - beforeY) < 2, `${beforeY} → ${afterY}`);
  await page.click('[data-step="seguranca"] .done-btn');
  await page.waitForTimeout(300);
  const doneState = () => page.$$eval('#steps .step', (steps) => steps.map((s) => (s.classList.contains('is-done') ? 'D' : '-') + (s.querySelector('.done-btn').hidden ? '' : 'b')).join(' '));
  await page.click('[data-step="seguranca"] .done-btn');
  await page.waitForTimeout(300);
  ok('Concluí on step 4 concludes steps 1–4; only step 4 shows “Concluído”', (await doneState()) === 'D Ds Ds Db -b -b'.replace(/s/g, ''), await doneState());
  ok('the step after the last concluded one is “Você está aqui”', (await here()).join() === 'skills');
  const tidy = await page.$$eval('#steps .step', (steps) => steps.map((s) => [...s.querySelectorAll('.facts, .machine, .todo-line')].filter((x) => x.checkVisibility()).length));
  ok('concluded steps hide Pronto quando, Atenção and the rest; open steps keep them', tidy.slice(0, 4).every((n) => n === 0) && tidy.slice(4).every((n) => n > 0), JSON.stringify(tidy));
  await page.click('[data-step="seguranca"] .done-btn');
  await page.waitForTimeout(300);
  ok('“Concluído” on the last one undoes only it; the button moves to step 3', (await doneState()) === 'D D Db -b -b -b', await doneState());
  await page.click('[data-step="vscode"] .done-btn');
  await page.click('[data-step="criar"] .done-btn');
  await page.waitForTimeout(300);
  // The green ✓ undoes its step and every one after it.
  await page.click('[data-step="skills"] .done-btn');
  await page.waitForTimeout(300);
  await page.$eval('[data-step="vscode"] .step-node', (n) => n.scrollIntoView({ block: 'center' }));
  const nodeBefore = await page.$eval('[data-step="vscode"] .step-node', (n) => ({ y: n.getBoundingClientRect().top, label: n.getAttribute('aria-label'), disabled: n.disabled }));
  await page.click('[data-step="vscode"] .step-node');
  await page.waitForTimeout(300);
  const nodeAfter = await page.$eval('[data-step="vscode"] .step-node', (n) => n.getBoundingClientRect().top);
  ok('the ✓ of step 3 undoes steps 3–5 and keeps 1–2', (await doneState()) === 'D Db -b -b -b -b' && nodeBefore.label === 'Desmarcar o passo 3 e os seguintes' && !nodeBefore.disabled, await doneState() + ' ' + JSON.stringify(nodeBefore));
  ok('the clicked ✓ stays under the pointer', Math.abs(nodeAfter - nodeBefore.y) < 2, `${nodeBefore.y} → ${nodeAfter}`);
  ok('an open step’s number is not a button', await page.$eval('[data-step="usar"] .step-node', (n) => n.disabled && n.getAttribute('aria-hidden') !== null));
  await page.click('[data-step="criar"] .step-node'); // ✓ of the last concluded step: undoes only it
  await page.waitForTimeout(300);
  ok('undoing step by step goes back to 1 de 6', (await doneState()) === 'Db -b -b -b -b -b' && (await page.textContent('#progress-text')).includes('1 de 6'), await doneState());

  await page.focus('#tab-trilha');
  await page.keyboard.press('ArrowRight');
  ok('arrow keys move between tabs (Trilha → GitHub)', (await selected()) === 'github' && (await page.evaluate(() => document.activeElement.id)) === 'tab-github');
  await page.keyboard.press('ArrowRight');
  ok('arrow keys move between tabs (GitHub → VS Code)', (await selected()) === 'vscode' && (await page.evaluate(() => document.activeElement.id)) === 'tab-vscode');
  await page.keyboard.press('ArrowRight');
  ok('arrow keys move between tabs (VS Code → Verificação)', (await selected()) === 'verificacao' && (await page.evaluate(() => document.activeElement.id)) === 'tab-verificacao');
  await page.keyboard.press('ArrowRight');
  ok('arrow keys move between tabs (Verificação → Skills)', (await selected()) === 'skills' && (await page.evaluate(() => document.activeElement.id)) === 'tab-skills');
  await page.waitForTimeout(500);
  const thumbOk = await page.evaluate(() => {
    const t = document.getElementById('tabs-thumb').getBoundingClientRect();
    const b = document.getElementById('tab-skills').getBoundingClientRect();
    return Math.abs(t.left - b.left) < 1.5 && Math.abs(t.width - b.width) < 1.5;
  });
  ok('tab thumb settles under the active tab', thumbOk);
  const heroSkills = await hero();
  ok('skills tab has its own title and numbers', heroSkills.h1 === 'Skills instaladas' && heroSkills.title.startsWith('Skills instaladas') &&
    heroSkills.chips.join('|') === '30 skills|13 automáticas|17 manuais|5 origens' && heroSkills.visibleH1s === 1, JSON.stringify(heroSkills.chips));
  ok('switching tabs does not move the tabs', Math.abs(heroSkills.tabsTop - heroTrail.tabsTop) < 0.5, `${heroTrail.tabsTop} → ${heroSkills.tabsTop}`);
  ok('Skills tab shows the toolbar and the cards', (await page.isVisible('#toolbar')) && (await visible(page)).length === 30 && !(await page.isVisible('#steps')));
  ok('Skills tab: no floating progress', await page.evaluate(() => document.getElementById('progress-dock').hidden));
  await page.goto(PAGE);
  ok('last tab is remembered', (await selected()) === 'skills');
  await page.goto(PAGE + '#trilha');
  await page.click('#go-skills');
  ok('the trail ends by opening the GitHub tab', (await selected()) === 'github' && (await page.evaluate(() => location.hash)) === '#github');
  const atStart = () => page.evaluate(() => {
    const h1 = [...document.querySelectorAll('.hero-variant:not(.is-off) h1')][0];
    return { y: scrollY, h1: h1?.textContent, h1Top: Math.round(h1?.getBoundingClientRect().top ?? -1), focus: document.activeElement.id };
  });
  const s1 = await atStart();
  ok('the next guide opens at its beginning: title on screen, focus on its tab', s1.y === 0 && s1.h1 === 'Seu repositório no GitHub' && s1.h1Top > 0 && s1.focus === 'tab-github', JSON.stringify(s1));
  await page.click('#gh-go-skills');
  ok('the GitHub guide ends by opening the VS Code tab', (await selected()) === 'vscode' && (await page.evaluate(() => location.hash)) === '#vscode');
  await page.waitForTimeout(300);
  const s1b = await atStart();
  ok('the VS Code guide opens at its beginning', s1b.y === 0 && s1b.h1 === 'Claude Code no VS Code' && s1b.h1Top > 0 && s1b.focus === 'tab-vscode', JSON.stringify(s1b));

  // ---------- VS Code tab ----------
  await page.waitForTimeout(400);
  const vs = await page.evaluate(() => {
    const steps = [...document.querySelectorAll('#vs-steps .step')];
    const marksOk = steps.every((s) => {
      const legend = s.querySelectorAll('.marks li').length;
      const onScreen = s.querySelectorAll('.win .mark').length;
      return legend === onScreen;
    });
    return {
      h1: [...document.querySelectorAll('.hero-variant')].filter((v) => getComputedStyle(v).visibility === 'visible').map((v) => v.querySelector('h1')?.textContent).filter(Boolean).join(),
      titles: steps.map((s) => s.querySelector('h3').textContent),
      kinds: [...document.querySelectorAll('#vs-steps .win')].map((w) => w.dataset.kind),
      marksOk,
      ext: document.querySelector('#vs-steps [data-step="extensao"] .vsc-ext-page')?.textContent ?? '',
      repos: [...document.querySelectorAll('#vs-steps .gh-url')].map((u) => u.textContent),
      bg: getComputedStyle(document.querySelector('#vs-steps .vsc-body')).backgroundColor,
      trailVisible: !!document.getElementById('steps').checkVisibility(),
    };
  });
  ok('VS Code tab: own header and 7 steps', vs.h1 === 'Claude Code no VS Code' && vs.titles.length === 7 && !vs.trailVisible, JSON.stringify(vs.titles));
  ok('VS Code tab: VS Code screens and one GitHub window per plugin repo', vs.kinds.filter((k) => k === 'vscode').length === 6 &&
    vs.repos.join() === 'github.com/mattpocock/skills,github.com/blader/humanizer', JSON.stringify(vs.repos));
  ok('every numbered marker on a screen has its line in the legend', vs.marksOk);
  ok('extension screen shows this machine’s extension', vs.ext.includes('Claude Code for VS Code') && vs.ext.includes('Anthropic') && /v2\.\d+\.\d+/.test(vs.ext), vs.ext);
  ok('screens stay dark in light mode', vs.bg === 'rgb(31, 31, 31)', vs.bg);
  await page.click('#vs-steps [data-step="revisar"] .win-copy');
  ok('diff copies a request instead of replacing settings', (await page.evaluate(() => navigator.clipboard.readText())) === 'Bloqueie a leitura do .env neste projeto.');
  await page.click('#vs-steps [data-step="extensao"] .done-btn');
  await page.waitForTimeout(700);
  ok('VS Code guide has its own progress', (await page.textContent('#vs-progress-text')).includes('1 de 7') && (await page.textContent('#progress-text')).includes('de 6'));
  await page.click('#vs-go-skills');
  ok('the VS Code guide ends by opening the Verificação tab', (await selected()) === 'verificacao' && (await page.evaluate(() => location.hash)) === '#verificacao');
  await page.waitForTimeout(300);
  const s1c = await atStart();
  ok('the Verificação opens at its beginning', s1c.y === 0 && s1c.h1 === 'Do pedido ao site no ar' && s1c.h1Top > 0 && s1c.focus === 'tab-verificacao', JSON.stringify(s1c));

  // ---------- Verificação tab ----------
  const vf = await page.evaluate(() => {
    const steps = [...document.querySelectorAll('#vf-steps .step')];
    return {
      titles: steps.map((s) => s.querySelector('h3').textContent),
      marks: steps.map((s) => ({ id: s.dataset.step, onScreen: [...s.querySelectorAll('.win .mark')].map((m) => m.textContent).join(),
        legend: [...s.querySelectorAll('.marks li .mark')].map((m) => m.textContent).join() })),
      mode: document.querySelector('#vf-steps [data-step="planejar"] .cc-mode')?.textContent,
      diffCopy: [...document.querySelectorAll('#vf-steps [data-step="construir"] .win-copy')].map((b) => b.title).join(),
      pages: document.querySelector('#vf-steps [data-step="publicar"] .gh-url')?.textContent,
      live: document.querySelector('#vf-steps .gh-live')?.textContent ?? '',
      who: [...document.querySelectorAll('#vf-steps .gh-commit .gh-who')].map((w) => w.textContent),
      copies: [...document.querySelectorAll('#vf-steps .line-copy')].length,
      cmds: [...document.querySelectorAll('#vf-steps .cmd-line')].length,
      chips: [...document.querySelectorAll('#stats-verificacao li')].map((li) => li.textContent),
      others: !!document.getElementById('vs-steps').checkVisibility(),
    };
  });
  ok('Verificação tab: own header and 5 steps', vf.titles.join('|') === 'Pedir em palavras, no Plan mode|Aprovar e revisar o código|Ver funcionando e ajustar|Revisar e fazer o commit|Publicar no GitHub Pages' && !vf.others && vf.chips[0] === '5 passos', JSON.stringify(vf.titles));
  // Recreated VS Code screens number by place on the screen, not by reading order: compare as sets.
  for (const m of vf.marks) m.onScreen = m.onScreen.split(',').sort((a, b) => a - b).join();
  ok('Verificação tab: every step numbers its screens 1..n and the legend matches', vf.marks.every((m) => m.onScreen && m.onScreen === m.legend &&
    m.onScreen === Array.from({ length: m.onScreen.split(',').length }, (_, i) => i + 1).join()), JSON.stringify(vf.marks));
  ok('Verificação tab: the request is made in plan mode', vf.mode === '⏸ plan mode on', vf.mode);
  ok('Verificação tab: the screen copies the request, not the code Claude writes; one Copiar per command', vf.diffCopy === 'Copiar o pedido: aprovado, pode seguir com o plano' && vf.copies === vf.cmds && vf.cmds === 8, `${vf.diffCopy} ${vf.copies}/${vf.cmds}`);
  ok('Verificação tab: Settings → Pages screen with the site address', vf.pages === 'github.com/seu-usuario/meu-projeto/settings/pages' && vf.live.includes('https://seu-usuario.github.io/meu-projeto/'), vf.live);
  ok('Verificação tab: manual commit has only one author', vf.who.length === 2 && vf.who.every((w) => !w.includes('claude')), JSON.stringify(vf.who));
  await page.click('#vf-steps [data-step="planejar"] .done-btn');
  await page.waitForTimeout(700);
  ok('Verificação has its own progress', (await page.textContent('#vf-progress-text')).includes('1 de 5') && (await page.textContent('#vs-progress-text')).includes('1 de 7'));
  for (const id of ['planejar', 'construir', 'publicar']) {
    await page.$eval(`#vf-steps [data-step="${id}"]`, (e) => e.scrollIntoView());
    await page.waitForTimeout(250);
    await page.screenshot({ path: SHOTS + `verificacao-${id}.png` });
  }
  await page.click('#vf-go-skills');
  ok('"Ver as 30 skills" opens the Skills tab', (await selected()) === 'skills' && (await page.evaluate(() => location.hash)) === '#skills');
  await page.waitForTimeout(300);
  const s2 = await atStart();
  ok('"Ver as 30 skills" opens the Skills tab at its beginning', s2.y === 0 && s2.h1 === 'Skills instaladas' && s2.h1Top > 0 && s2.focus === 'tab-skills', JSON.stringify(s2));

  // ---------- GitHub tab ----------
  await page.goto(PAGE + '#github');
  await page.waitForTimeout(400);
  const gh = await page.evaluate(() => {
    const steps = [...document.querySelectorAll('#gh-steps .step')];
    return {
      titles: steps.map((s) => s.querySelector('h3').textContent),
      marks: steps.map((s) => ({ id: s.dataset.step, onScreen: [...s.querySelectorAll('.win .mark')].map((m) => m.textContent).join(),
        legend: [...s.querySelectorAll('.marks li .mark')].map((m) => m.textContent).join() })),
      screens: [...document.querySelectorAll('#gh-steps .gh-url')].map((u) => u.textContent),
      coauthor: [...document.querySelectorAll('#gh-steps .gh-commit .gh-who')].map((w) => w.textContent),
      machines: document.querySelectorAll('#gh-steps .machine').length,
      chips: [...document.querySelectorAll('#stats-github li')].map((li) => li.textContent),
      others: !!document.getElementById('vs-steps').checkVisibility(),
    };
  });
  ok('GitHub tab: own header and 7 steps', gh.titles.length === 7 && !gh.others, JSON.stringify(gh.titles));
  ok('GitHub tab: every step numbers its screens 1..n and the legend matches', gh.marks.every((m) => !m.onScreen || (m.onScreen === m.legend &&
    m.onScreen === Array.from({ length: m.onScreen.split(',').length }, (_, i) => i + 1).join())), JSON.stringify(gh.marks));
  ok('GitHub tab: Emails and Commits screens', gh.screens.join() === 'github.com/settings/emails,github.com/seu-usuario/meu-projeto/commits', JSON.stringify(gh.screens));
  ok('GitHub tab: commits before (with claude) and after (only you)', gh.coauthor.length === 2 && gh.coauthor[0].includes('and claude') && !gh.coauthor[1].includes('claude'), JSON.stringify(gh.coauthor));
  ok('GitHub tab: "Nesta máquina" lines and chips', gh.machines >= 3 && gh.chips[0] === '7 passos', JSON.stringify(gh.chips));
  const attr = await page.$eval('#gh-steps [data-step="autoria"]', (s) => ({
    copy: s.querySelectorAll('[data-kind="editor"] .win-copy').length, ask: s.querySelector('.win[data-kind="sessao"] .cc-input')?.textContent ?? '' }));
  ok('attribution: asked in words, and no Copiar over a settings.json that holds the plugins', attr.copy === 0 && attr.ask.includes('sem apagar o resto'), JSON.stringify(attr));
  await page.click('#gh-steps [data-step="conectar"] .done-btn');
  await page.waitForTimeout(700);
  ok('GitHub guide has its own progress', (await page.textContent('#gh-progress-text')).includes('1 de 7') && (await page.textContent('#vs-progress-text')).includes('1 de 7'));
  await page.screenshot({ path: SHOTS + 'github.png' });
  for (const id of ['email', 'autoria', 'recusado']) {
    await page.$eval(`#gh-steps [data-step="${id}"]`, (e) => e.scrollIntoView());
    await page.waitForTimeout(250);
    await page.screenshot({ path: SHOTS + `github-${id}.png` });
  }

  await page.goto(PAGE + '#trilha');
  await page.keyboard.press('/');
  ok('"/" jumps to the search, even from the trail', (await selected()) === 'skills' && (await page.evaluate(() => document.activeElement.id)) === 'q');
  const trailMarks = await page.$$eval('#steps .step', (steps) => steps.map((s) => ({
    id: s.dataset.step, onScreen: [...s.querySelectorAll('.win .mark')].map((m) => m.textContent).join(),
    legend: [...s.querySelectorAll('.marks li .mark')].map((m) => m.textContent).join() })));
  ok('trail: every step numbers its screens 1..n and the legend matches', trailMarks.every((m) => m.onScreen && m.onScreen === m.legend &&
    m.onScreen === Array.from({ length: m.onScreen.split(',').length }, (_, i) => i + 1).join()), JSON.stringify(trailMarks));
  const sessions = await page.$$eval('#steps .win[data-kind="sessao"]', (w) => w.map((x) => x.querySelector('.cc-head').textContent + ' | ' + x.querySelector('.cc-mode').textContent));
  ok('trail: session screens show this machine’s version, model and mode', sessions.length === 3 && sessions.every((t) => /v2\.\d+\.\d+/.test(t) && t.includes('opus') && t.endsWith('| Manual')), JSON.stringify(sessions));
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto(PAGE + '#trilha');
  await page.click('[data-step="criar"] .win[data-kind="sessao"] .win-copy');
  ok('a request to Claude is copied, never typed', (await page.evaluate(() => navigator.clipboard.readText())) === 'crie um README.md com o objetivo deste projeto');
  ok('the permission demo has nothing to copy', (await page.$$('[data-step="seguranca"] .win[data-kind="sessao"] .win-copy')).length === 0);
  ok('trail: the permission prompt uses the documented wording', (await page.textContent('[data-step="seguranca"] .cc-perm')).includes('Do you want to proceed?'));
  ok('no console errors / external requests (trail)', problems.length === 0, problems.join(' | '));
  await ctx.close();
}
{
  const { ctx, page } = await open({ colorScheme: 'dark' }, '#trilha');
  await page.$eval('[data-step="seguranca"]', (e) => e.scrollIntoView());
  await page.waitForTimeout(300);
  await page.screenshot({ path: SHOTS + 'trail-dark.png' });
  await page.goto(PAGE + '#github');
  await page.$eval('#gh-steps [data-step="email"]', (e) => e.scrollIntoView());
  await page.waitForTimeout(300);
  await page.screenshot({ path: SHOTS + 'github-dark.png' });
  await page.goto(PAGE + '#verificacao');
  await page.$eval('#vf-steps [data-step="publicar"]', (e) => e.scrollIntoView());
  await page.waitForTimeout(300);
  await page.screenshot({ path: SHOTS + 'verificacao-dark.png' });
  await ctx.close();
}

// ---------- Reduced motion + reduced transparency ----------
{
  const { ctx, page, problems } = await open({ reducedMotion: 'reduce' });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.click('[data-id="tdd"] .more');
  const st = await page.$eval('[data-id="tdd"] .panel', (p) => ({ h: p.style.height, tf: p.firstChild.style.transform, tr: getComputedStyle(p.firstChild).transitionProperty }));
  ok('reduced motion: opens instantly, no transform', st.h === 'auto' && st.tf === '', JSON.stringify(st));
  ok('reduced motion: content cross-fades', st.tr.includes('opacity'), st.tr);
  ok('no console errors (reduced)', problems.length === 0, problems.join(' | '));
  await ctx.close();
}
{
  const { ctx, page } = await open();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'reduce' }] });
  const bf = await page.$eval('#toolbar', (t) => getComputedStyle(t).backdropFilter);
  ok('reduced transparency: no blur', bf === 'none', bf);
  await ctx.close();
}

// ---------- macOS | Windows ----------
{
  const { ctx, page, problems } = await open({ colorScheme: 'light' }, '#trilha');
  const osState = () => page.evaluate(() => ({
    os: document.documentElement.dataset.os,
    pressed: [...document.querySelectorAll('#os button')].map((b) => b.dataset.os + ':' + b.getAttribute('aria-pressed')).join(),
    first: document.querySelector('#steps .cmd-text')?.textContent ?? '',
    prompt: document.querySelector('#steps .t-prompt')?.textContent,
    titles: [...document.querySelectorAll('#steps .win-title')].slice(0, 2).map((t) => t.textContent),
    kbd: [...document.querySelectorAll('.trail .key')].map((k) => k.textContent),
    note: !document.getElementById('os-note').hidden,
    progress: document.getElementById('progress-text').textContent,
    nivel: document.querySelector('.hero-variant[data-nivel="avancado"] p').textContent,
  }));
  const beside = await page.evaluate(() => {
    const o = document.getElementById('os').getBoundingClientRect(), t = document.getElementById('theme').getBoundingClientRect();
    return Math.abs((o.top + o.height / 2) - (t.top + t.height / 2)) < 4 && o.right <= t.left + 1 && t.right > innerWidth - 120;
  });
  ok('system switch sits beside the theme button, top right', beside);
  const mac = await osState();
  ok('this Mac opens the macOS commands', mac.os === 'mac' && mac.pressed === 'mac:true,win:false' && mac.first.includes('git --version') && mac.prompt === '~ % ' && !mac.note, JSON.stringify(mac));
  await page.click('[data-step="instalar"] .done-btn');
  await page.click('#os [data-os="win"]');
  await page.waitForTimeout(400);
  const win = await osState();
  ok('Windows: PowerShell commands, prompt and window titles', win.os === 'win' && win.pressed === 'mac:false,win:true' && win.first.includes('git --version') &&
    win.prompt === 'PS> ' && win.titles[0].startsWith('PowerShell'), JSON.stringify(win));
  ok('Windows: ⌘ shortcuts become Ctrl', win.kbd.length > 0 && win.kbd.every((k) => k.startsWith('Ctrl+Shift+')), JSON.stringify(win.kbd));
  ok('Windows: the header says PowerShell, and says the flow was tested on a Mac', win.nivel.startsWith('Abra o PowerShell') && win.note);
  ok('switching system keeps the progress', win.progress.includes('1 de 6') && (await page.$$('#steps .step.is-done')).length === 1, win.progress);
  const winCmds = await page.$$eval('.trail .cmd-text', (n) => n.map((x) => [...x.childNodes].filter((c) => !c.classList?.contains('mark')).map((c) => c.textContent).join('').replace(/^PS> |^> /, '')));
  ok('Windows: no macOS command left in any guide', !winCmds.some((c) => /^(brew|open |curl |echo |mkdir -p)/.test(c)) &&
    winCmds.some(c => c.includes('Add-Content -Path .gitignore') && c.includes('.env')) && winCmds.includes('start "$HOME\\Projetos\\meu-projeto\\index.html"') && winCmds.includes('winget install --id GitHub.cli --source winget'), JSON.stringify(winCmds.filter((c) => /^(brew|open|curl|echo|mkdir)/.test(c))));
  const copyBtn = await page.$('#steps [data-step="instalar"] [aria-label*="winget install"]');
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await copyBtn.click();
  ok('Windows: Copiar copies the PowerShell command', (await page.evaluate(() => navigator.clipboard.readText())) === 'winget install --id Git.Git -e --source winget');
  await page.screenshot({ path: SHOTS + 'windows-trail.png' });
  await page.goto(PAGE + '#vscode');
  ok('Windows: choice is remembered, and the VS Code screens say Ctrl', (await osState()).os === 'win' && (await page.textContent('#vs-steps')).includes('Ctrl+Enter to commit'));
  await page.goto(PAGE + '#skills');
  ok('Windows note is not on the Skills tab', (await osState()).note === false);
  await page.focus('#os [data-os="win"]');
  await page.keyboard.press('ArrowLeft');
  ok('arrow keys switch the system back to macOS', (await osState()).os === 'mac' && (await page.evaluate(() => document.activeElement.dataset.os)) === 'mac');
  ok('no console errors (system switch)', problems.length === 0, problems.join(' | '));
  await ctx.close();
}

// ---------- Narrow screen ----------
{
  const { ctx, page, problems } = await open({ viewport: { width: 390, height: 844 }, colorScheme: 'light' });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
  ok('mobile: no horizontal overflow', !overflow);
  await page.goto(PAGE + '#skills');
  ok('mobile: the tabs row scrolls to show the chosen tab', await page.evaluate(() => {
    const t = document.getElementById('tabs').getBoundingClientRect(), b = document.getElementById('tab-skills').getBoundingClientRect();
    return b.left >= t.left - 1 && b.right <= t.right + 1;
  }));
  await page.goto(PAGE + '#trilha');
  ok('mobile: nothing concluded, no progress card and no empty space', await page.evaluate(() => getComputedStyle(document.getElementById('trail-head')).display === 'none'));
  await page.evaluate(() => localStorage.setItem('trilha-concluidos', JSON.stringify(['instalar'])));
  await page.reload();
  ok('mobile: progress stays at the top of the trail, no floating card', await page.evaluate(() =>
    document.getElementById('progress-dock').hidden && !!document.querySelector('#trail-head .progress') && document.querySelector('#trail-head .progress').checkVisibility()));
  await page.screenshot({ path: SHOTS + 'mobile.png' });
  await page.goto(PAGE + '#github');
  ok('mobile: GitHub tab has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.$eval('#gh-steps [data-step="email"] .win', (e) => e.scrollIntoView());
  await page.screenshot({ path: SHOTS + 'github-mobile.png' });
  await page.goto(PAGE + '#verificacao');
  ok('mobile: Verificação tab has no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.$eval('#vf-steps [data-step="publicar"] .win', (e) => e.scrollIntoView());
  await page.screenshot({ path: SHOTS + 'verificacao-mobile.png' });
  await page.click('#os [data-os="win"]');
  ok('mobile: system switch fits, no horizontal overflow', await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.getElementById('os').getBoundingClientRect().right <= innerWidth));
  await page.evaluate(() => scrollTo(0, 0));
  await page.waitForTimeout(700);
  const top = await page.evaluate(() => {
    const t = document.getElementById('tabs-thumb').getBoundingClientRect(), s = document.querySelector('#tabs [aria-selected="true"]').getBoundingClientRect();
    const th = document.getElementById('theme').getBoundingClientRect(), o = document.getElementById('os').getBoundingClientRect();
    return { thumb: Math.abs(t.left - s.left) < 1.5, oneRow: Math.abs((th.top + th.height / 2) - (o.top + o.height / 2)) < 4 && th.height < 60, name: document.querySelector('#theme .theme-label').getBoundingClientRect().width <= 1 && document.querySelector('#theme .theme-label').textContent.length > 0 };
  });
  ok('mobile: tab highlight under the chosen tab; system and theme on one row, theme named for screen readers', top.thumb && top.oneRow && top.name, JSON.stringify(top));
  await page.screenshot({ path: SHOTS + 'windows-mobile.png' });
  ok('mobile: GitHub settings screens hide their sidebar', await page.$$eval('.gh-side', (n) => n.filter((x) => x.checkVisibility()).length === 0));
  ok('no console errors (mobile)', problems.length === 0, problems.join(' | '));
  await ctx.close();
}

// Exercise every copy control, including hidden examples, without using the OS clipboard.
for (const os of ['mac','win']) {
  const { ctx, page } = await open({ reducedMotion: 'reduce' }, '#codex');
  await page.click('#os [data-os="' + os + '"]');
  const result = await page.evaluate(async () => {
    const errors = [];
    let last = '', count = 0, batches = 0;
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async text => { last = text; } } });
    for (const b of document.querySelectorAll('.line-copy, .win-copy, .copy-cmd, .copy')) {
      const frame = b.closest('.win'), card = b.closest('.card');
      let expected;
      if (b.matches('.line-copy')) expected = b.closest('.cmd-line').querySelector('.cmd-value').textContent;
      else if (b.matches('.step-copy')) {
        const lines = [...frame.querySelectorAll('.cmd-value')].map(el => el.textContent);
        expected = lines.join('\n');
        batches++;
        if (lines.length < 2 || frame.dataset.kind !== 'terminal' || /login|auth |install|push|commit|--force|reset|permission|[;&|]/.test(expected)) errors.push('unsafe batch');
      } else if (b.matches('.copy-cmd')) expected = card.querySelector('.cmd').textContent.split(' ')[0];
      else if (b.matches('.copy')) expected = card.querySelector('.prompt p').textContent;
      else expected = b.title.replace(/^Copiar o pedido: /, '');
      last = null;
      b.click();
      await Promise.resolve();
      if (!expected || last !== expected) errors.push(b.title || b.getAttribute('aria-label'));
      count++;
    }
    navigator.clipboard.writeText = async () => { throw Error('denied'); };
    document.execCommand = () => false;
    const btn = document.querySelector('.step-copy');
    btn.click();
    await new Promise(resolve => setTimeout(resolve, 0));
    if (btn.textContent !== 'Falhou') errors.push('false success');
    return { count, batches, errors };
  });
  ok('All copy controls ' + os, result.count > 100 && result.batches === 6 && !result.errors.length, JSON.stringify(result));
  await ctx.close();
}

// The two optional paths must work directly, without completing the original trail.
for (const width of [390, 900, 1440]) {
  const { ctx, page, problems } = await open({ viewport: { width, height: 900 }, deviceScaleFactor: 1, reducedMotion: 'reduce' }, '#codex');
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  ok('Codex: direct link and layout ' + width, await page.isVisible('#panel-codex') && await fits());
  await page.screenshot({ path: SHOTS + 'codex-' + width + '.png' });
  await page.click('#level [data-level="iniciante"]');
  ok('Codex: safety notes ' + width, await page.isVisible('#codex-steps .safe'));
  await page.locator('#codex-steps .done-btn').first().click();
  await page.click('#os [data-os="win"]');
  ok('Codex: Windows and progress ' + width, (await page.innerText('#codex-steps')).includes('npm install -g @openai/codex') && await page.isVisible('#codex-steps .is-done'));
  await page.click('#tab-juntos');
  ok('Juntos: no shared progress ' + width, await page.isVisible('#panel-juntos') && !await page.isVisible('#juntos-steps .is-done') && await fits());
  await page.click('#os [data-os="mac"]');
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await page.waitForFunction(() => document.documentElement.dataset.os === 'mac' && document.querySelector('#os [data-os="mac"]').getAttribute('aria-pressed') === 'true');
  await page.screenshot({ path: SHOTS + 'juntos-' + width + '.png' });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.click('[aria-label="Copiar o comando /codex:review --wait"]');
  ok('Juntos: exact clipboard ' + width, await page.evaluate(() => navigator.clipboard.readText()) === '/codex:review --wait');
  ok('Unique DOM IDs ' + width, await page.evaluate(() => {
    const ids = [...document.querySelectorAll('[id]')].map(e => e.id);
    return new Set(ids).size === ids.length;
  }));
  ok('Juntos: review command and no network ' + width, await page.isVisible('[aria-label="Copiar o comando /codex:review --wait"]') && problems.length === 0, problems.join(' | '));
  await ctx.close();
}
await browser.close();
console.log(results.join('\n'));
if (results.some((r) => r.startsWith('FAIL'))) process.exit(1);
