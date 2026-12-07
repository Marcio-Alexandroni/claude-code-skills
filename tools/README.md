# tools/: gerar o painel de skills

Estes scripts geram o `../index.html` a partir dos SKILL.md instalados no Claude Code.

## Atualizar depois de instalar ou remover skills

```sh
cd tools
npm run list    # mostra as skills encontradas e o tipo de cada uma
npm run build   # gera ../index.html e confere com os SKILL.md
```

Se uma skill nova não tiver entrada em `pt.json`, o `build` para e diz qual falta. Acrescente nesse arquivo o `resumo`, o `quandoUsar` e o `exemplo` em português, tirados da `description` da skill, e rode o build de novo.

## Arquivos

| Arquivo | Para que serve |
|---|---|
| `lib.mjs` | Sabe onde procurar os SKILL.md e lê o frontmatter. **Para incluir uma origem nova, edite `sources()`.** |
| `pt.json` | Textos em português de cada skill, que eu escrevi. Todo o resto vem dos arquivos. |
| `trilha.json` | Os 6 passos da aba "Trilha de instalação", em dois níveis: **Avançado** (padrão: `faz` + um `sinal`, que é "ok" ou "atencao") e **Iniciante** (`porque`, `pronto`, `seguranca`, `seDerErrado`). Textos, comandos (conferidos na doc oficial em code.claude.com) e fontes. Os comandos de plugin, a versão e o bloco "Nesta máquina" o build gera a partir dos arquivos de configuração (`machine()` em `lib.mjs`). |
| `vscode.json` | Os 7 passos da aba "VS Code": textos, a legenda de cada tela (`marcas`, uma linha por marcador numerado) e fontes. As telas do VS Code e do GitHub são recriadas em HTML. A extensão, os repositórios dos plugins e os arquivos de cada um vêm desta máquina (`machine()`), e o `check` confere que batem. |
| `github.json` | Os 7 passos da aba "GitHub": conectar, e-mail privado, autoria só sua (`attribution`), repositório e o ciclo de pull, commit e push. Fontes só da doc do GitHub, do git e do Claude Code. O "Nesta máquina" vem de `machine()`, que lê o `~/.gitconfig`, o `~/.config/gh/hosts.yml` e o `~/.claude/settings.json` e guarda só sim ou não: o e-mail nunca vai para a página, e o `check` para se algum e-mail pessoal aparecer nela. |
| `verificacao.json` | Os 5 passos da aba "Verificação": um projeto de verdade, do pedido no Plan mode ao site no GitHub Pages. Testado num repositório real: o Plan mode não cria arquivos, o commit pedido "na main" sai só com o seu nome (sem "na main", o Claude propõe uma branch). O `check` confere a ordem `git ls-files` → público → Pages e o aviso de que público é público. |
| macOS e Windows | Os guias são escritos para o macOS. Qualquer objeto pode ter `win`, só com os campos que mudam no Windows, e uma linha com `so: "mac"` ou `so: "win"` existe só naquele sistema. O `forOS()` do `lib.mjs` também troca ⌘ por Ctrl e Terminal por PowerShell. O build gera as duas versões, e o `check` roda as regras do fluxo nas duas: o PATH da doc, `Add-Content` em vez de `>>` (no Windows PowerShell, `>>` grava em UTF-16) e nenhum comando do outro sistema. A versão Windows vem das docs oficiais e foi testada num Windows real (GitHub Actions, `windows-latest`, Windows PowerShell 5.1): instalador, as duas linhas do PATH, `claude --version` numa janela nova, `mkdir ~/…`, `git init -b main`, `Add-Content` (e a contraprova: com `>>` o git não ignora o `.env`), `git config`, o commit e as aspas do `gh api`. Ficaram de fora o login, o VS Code e o Plan mode, que precisam de uma pessoa: esses foram testados no Mac. |
| `zero.mjs` | O guia do zero, só copiando e colando: lê os comandos da própria página e roda cada janela num Terminal novo, numa pasta pessoal vazia e com o PATH de um Mac sem Homebrew (`node tools/zero.mjs <pasta vazia>`). No fim, confere se tudo ficou em `~/Projetos/meu-projeto` e se nada caiu na pasta pessoal. O que precisa de uma pessoa (os logins, as janelas do VS Code, o que o Claude escreve) fica de fora e é listado. Com `--plan win`, gera o mesmo roteiro para o Windows, que roda no GitHub Actions. |
| `template.html` | A página (HTML, CSS e JS). Os dados entram no lugar de `__DATA__`. |
| `build.mjs` | Junta o frontmatter com o `pt.json` e grava o `../index.html`. |
| `check.mjs` | Confere o HTML gerado contra os SKILL.md: nomes, tipos, comandos e caminhos. |
| `e2e.mjs` | Testes num navegador headless (busca, filtros, animação, preferências do sistema). |

O repositório é público. Por isso, o build grava os caminhos da pasta pessoal como `~/…` (`tilde()` em `lib.mjs`), e o `check` para se o caminho real da pasta pessoal aparecer na página.

Os caminhos dos plugins têm versão fixa em `lib.mjs` (`mattpocock-skills/1.3.1`, `humanizer/4.0.0`). Quando um plugin for atualizado, ajuste esses caminhos e o caminho do `plugin.json` em `build.mjs`.

## Testes no navegador (opcional)

```sh
npm install
npx playwright install chromium
npm run e2e     # as capturas de tela ficam em tools/shots/
```
