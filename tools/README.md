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
| `trilha.json` | Os 6 passos da aba "Trilha de instalação", em dois níveis: **Avançado** (padrão: `faz` + um `sinal`, que é "ok" ou "atencao") e **Detalhado** (`porque`, `pronto`, `seguranca`, `seDerErrado`). Textos, comandos (conferidos na doc oficial em code.claude.com) e fontes. Os comandos de plugin, a versão e o bloco "Nesta máquina" o build gera a partir dos arquivos de configuração (`machine()` em `lib.mjs`). |
| `vscode.json` | Os 7 passos da aba "VS Code": textos, a legenda de cada tela (`marcas`, uma linha por marcador numerado) e fontes. As telas do VS Code e do GitHub são recriadas em HTML. A extensão, os repositórios dos plugins e os arquivos de cada um vêm desta máquina (`machine()`), e o `check` confere que batem. |
| `github.json` | Os 7 passos da aba "GitHub": conectar, e-mail privado, autoria só sua (`attribution`), repositório e o ciclo de pull, commit e push. Fontes só da doc do GitHub, do git e do Claude Code. O "Nesta máquina" vem de `machine()`, que lê o `~/.gitconfig`, o `~/.config/gh/hosts.yml` e o `~/.claude/settings.json` e guarda só sim ou não: o e-mail nunca vai para a página, e o `check` para se algum e-mail pessoal aparecer nela. |
| `codex.json` | Cinco passos para usar o Codex no terminal e no editor, conferir o login e importar skills selecionadas. |
| `juntos.json` | Cinco passos para coordenar sessões independentes ou integrar o Codex ao Claude Code pelo plugin opcional da OpenAI. |
| `verificacao.json` | Demonstração em cinco passos, da revisão à publicação manual no Pages. O agente sugere a mensagem e a pessoa faz o commit. |
| macOS e Windows | Os guias usam `win` para substituir campos e `so` para filtrar linhas. O navegador confere os textos e as cópias nos dois sistemas. A execução local foi validada no macOS. |
| `zero.mjs` | Ensaio do Git no macOS com identidade fictícia, sem token nem instalação. Depois de revisar os comandos, rode `node tools/zero.mjs "$(mktemp -d)"` na raiz. Use `--plan win` para só listar o roteiro do Windows. |
| `template.html` | A página (HTML, CSS e JS). Os dados entram no lugar de `__DATA__`. |
| `build.mjs` | Junta o frontmatter com o `pt.json` e grava o `../index.html`. |
| `check.mjs` | Confere o HTML gerado contra os SKILL.md: nomes, tipos, comandos e caminhos. |
| `e2e.mjs` | Testes num navegador headless (busca, filtros, animação, preferências do sistema). |

As abas **Codex** e **Juntos** compartilham a escolha de nível da trilha. Cada uma mantém o próprio progresso. Para conferir as novas abas, abra `index.html#codex` e `index.html#juntos` no navegador. Os exemplos são estáticos. O botão Copiar só transfere o comando para a área de transferência.

O catálogo inclui apenas as skills e os marketplaces públicos selecionados em `tools/lib.mjs`. Instalar um plugin adicional ou uma skill pessoal não autoriza a inclusão na página. O arquivo gerado contém a quantidade de regras de restrição, sem seus valores. Ao adicionar uma fonte, confira o diff dos dados públicos e rode `npm run check` e `npm run e2e` dentro de `tools`.

O repositório é público. Por isso, o build grava os caminhos da pasta pessoal como `~/…` (`tilde()` em `lib.mjs`), e o `check` para se o caminho real da pasta pessoal aparecer na página.

Os caminhos dos plugins têm versão fixa em `lib.mjs` (`mattpocock-skills/1.3.1`, `humanizer/4.0.0`). Quando um plugin for atualizado, ajuste esses caminhos e o caminho do `plugin.json` em `build.mjs`.

## Testes no navegador (opcional)

```sh
npm install
npx playwright install chromium
npm run e2e     # as capturas de tela ficam em tools/shots/
```

## Copiar etapa

Marque uma janela de terminal com `copiarEtapa: true` somente para consultas independentes. Cadastre a sequência exata em `validateBatches`. O build rejeita qualquer variação que não esteja nessa lista. A cópia une as linhas com uma quebra entre elas, sem enviar Enter no fim. O conteúdo copiado é texto puro. Logins, permissões, comandos de chat, instalações, commits e publicações ficam fora dos grupos.
