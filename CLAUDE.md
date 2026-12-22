# IDLEhub

Antes se chamava PokeAFK Multi. A pasta de dados (`PokeAFK Multi`), o `appId`, o repositório e, no Mac, o `app.setName` mantêm o nome antigo de propósito: trocar perde logins ou a atualização automática.

App de desktop (Electron) que abre até 4 contas do jogo https://pokeafk.io/ numa única janela, cada uma com sessão isolada (`persist:conta1`..`persist:conta4`). **Um único código para Mac e Windows**: o mesmo visual (vidro, cor citrus `#B5D65A`, ícone da pokébola) e as mesmas funções nos dois. O código decide o que muda por sistema com `process.platform` / `window.plataforma`.

O usuário não programa: rode os comandos você mesmo, explique só o que ele precisa fazer, e escreva tudo (respostas e textos da interface) em **português do Brasil**.

## Regras que não podem ser quebradas

1. **Nada de automação dentro do jogo depois do login.** O pokeafk.io tem anti-bot (descarta eventos não `isTrusted`, conta e manda ao servidor, procura extensões de bot). Não crie auto-compra, auto-venda, cliques no jogo, macros, nem tente contornar a detecção (`sendInputEvent` ou qualquer outro meio). A função antiga "Vender e repor" foi removida de propósito. As únicas ações automáticas permitidas: clicar em "Jogar" / "Continuar como" e preencher o login **antes** de o jogo conectar, e recarregar a página (igual ao botão de recarregar).
2. **Senhas**: o Claude não vê nem digita as senhas. O usuário digita no diálogo do app; elas ficam criptografadas com `safeStorage` em `credenciais.json` (Chaves do macOS / DPAPI do Windows).
3. Não mover itens nem dinheiro entre as contas, nem mexer no Mercado de jogadores.
4. O jogo permite até 4 contas por IP. O usuário usa **as mesmas 4 contas** no Mac e no PC, mas **não com os dois apps abertos ao mesmo tempo** (um derrubaria o login do outro).

## Preferências do usuário

- **Sem avisos/popups ao abrir o app.**
- Ao gerar instalador novo, o anterior é apagado (o `npm run dist` já faz isso).
- Suba a versão em `package.json` a cada instalador novo.
- Ao testar, nunca use a pasta de dados real com o app aberto: faça um script que dá `require('./main.js')` e depois `app.setPath('userData', '<pasta temporária>')`.

## Arquivos

- `main.js`: processo principal (janela, vidro por sistema, credenciais, registro, memória, cache do jogo).
- `preload.js`: pontes seguras para a página (`creds`, `registro`, `energia`, `memoria`, `sistema`, `plataforma`).
- `index.html`: toda a interface (CSS + JS). Classes `body.mac` / `body.win` para o que muda por sistema.
- `valoridle.js`: barra lateral de jogos e aba do VALOR IDLE (https://valoridle.com.br): 4 contas (`persist:valor1`..`valor4`, limite do jogo por rede), em grade 2×2, como o PokeAFK; o botão de focar, ou o botão da conta na barra lateral, põe uma em tela cheia. Botão direito num jogo da barra lateral liga e desliga todas as contas dele (fecha as páginas). O jogo fora da tela fica escondido e sem desenhar. Os termos do jogo proíbem robôs: o app só faz o login, o "Jogar" da entrada e lê o que está na tela (o código do jogo é fechado numa função, sem estado global em memória; o save, porém, é JSON legível no `localStorage`). Uma conta joga em um lugar por vez: não clicar sozinho em "Jogar aqui". Login por e-mail e senha (o do Google não é suportado pelo login automático).
- `valor-otimizador.js`, `valor-save.js`, `valor-otimizador.html`: otimizador de time e builds do VALOR IDLE, painel à esquerda (botão "Otimizar" na aba do jogo). **Só leitura:** lê o save (`localStorage`, chave `valor-idle-save-v1[:sufixo]`) da página de cada conta pelo processo principal, conferindo a sessão `persist:valorN`; guarda a cópia em `valor-otimizador/contaN-save.json` na pasta de dados. Nunca gravar no save, clicar no jogo ou aplicar a recomendação sozinho. Em construção por etapas (ver o plano no Gargântua).
  - `valor-otimizacao.js`: busca de farm e passar de fase (time, itens, conjuntos, habilidades e pets) sobre a conta; modo de nível "nivelado" como padrão, filtro de uma raridade abaixo, escolha final com 6 sementes iguais e nunca pior que o time de hoje.
  - Pets: cada herói usa um pet (`h.pt`, id em `S.pets`), um pet por herói. O jogo aplica os bônus (`petApply`, no `09n0_excore`): linhas do herói (dano, vida, redução de dano, cura, escudo, crítico, dano em chefes, que contam no poder) e de equipe (EXP, ouro, movimento: vale a maior do time, `petTeam`, e não contam no poder). O `petMap` do jogo mora num arquivo de interface; o motor define um que lê o `S.pets` da cópia do save. Configuração: `pt: {heroiId: petId|null}` ou `ptAuto: 'poder'|'xp'|'ouro'` (o motor reparte); `opcoesPets`, `topPets` e `petIdeal` (pet de compra, linhas pelo poder) dão os candidatos, e a luta decide.
  - Foto da campanha (`fotos` em `valor-motor-pagina.js`): como o servidor do jogo (`campTeamPack`), cada herói leva o pet (`petTrustOf`) e a foto guarda os modificadores de `CAMP_MD_KEEP` (EXP, ouro e os de pet). O valor de `CAMP_MD_KEEP` é lido do arquivo atual do jogo (`09m0_stcore`) pelo `valor-motor.js` (`objetoNoJogo`). Até 2026-12-20 a foto ia sem eles, e o acessório de EXP não contava na luta.
  - `valor-ideal.js`: "Time ideal". Opção "Só o time de hoje" (`soTime`): os 5 heróis de hoje nos níveis de hoje, mudando itens, conjuntos, habilidades e pets. Itens e pets "os meus" ou "comprar" na raridade escolhida; com itens de compra, um passo final mantém o item que o herói já usa quando ele rende o mesmo (até 2% a menos). Heróis e itens que a conta não tem são montados com as tabelas do jogo (`genHero`/`genItem` sem sorteio, qualidade fixa). Modo "o mais forte possível": eliminatória chefe a chefe (fase 10 de cada mundo, todas as dificuldades) sobre todas as combinações em volta dos fixos; acima de 2.000, corta o mais fraco da função com mais opções.
  - Análise rápida (`analisarBuild` na página do motor): sem luta, pelo `heroCalc`; a última fica em `valor-otimizador/contaN-analise.json` para comparar.
  - `valor-motor.js` + `valor-motor-pagina.js`: o motor é o código do próprio jogo. A lista de arquivos vem do manifesto `var M = [...]` da página inicial (plano B: arquivos que a página da conta baixou), confirmada por sondas; **nenhum hash fixo no código**. Roda numa janela escondida por conta (partição `valor-motor-N`, só memória, toda a rede bloqueada). Nomes que faltam ao motor são criados vazios, numa janela nova a cada rodada. `valor-motor-pagina.js` só chama funções do jogo; nunca recriar regra de batalha à mão.
  - Simulação: `campSim` do próprio jogo com a "foto" do time (`rkSnapTeam(rkPackTeam(...))`, do `07o1_pfxmap`, o 14º arquivo). Nomes que só a luta pede (ex.: `STEP`) têm o valor lido dos arquivos atuais do jogo (`valorNoJogo`); os de tela ficam vazios. XP e ouro por hora usam `xpFrontMul`, `campRwOf` e `campRwMul` do jogo; eventos e bênçãos vêm do servidor e não entram.
- `escuta.js`, `monitor.js`, `calculos.js`, `monitor.html`, `preload-monitor.js`: janela Monitor. **Só escuta** o que o jogo recebe (a conexão fica num worker); nunca enviar mensagens ao jogo nem usar `Runtime.enable`.
- Trocar contas de lugar na grade (`ativarTroca` no `index.html`): arrastar a barra de uma conta sobre outra. Só muda o CSS `order`, guardado em `pokeafk:ordem` / `valoridle:ordem`. Nunca mover a `webview` no documento: ela recarrega e a conta desloga.
- "Liberar RAM" (botão no topo; `mem:limpar` em `main.js`): coleta de lixo e aviso de pouca memória pelo depurador, sem recarregar nem desconectar (sem `Runtime.enable`). Se uma conta seguir acima do limite (o das Configurações ou 1 GB), oferece recarregar só ela, por clique.
- Modo simples (botão no topo): esconde as contas com `visibility: hidden` (mantém o tamanho) e liga o `setBackgroundThrottling` de cada uma, para o jogo parar de desenhar sem parar de rodar. Não fechar as páginas nem usar a caça offline: o jogo tem que continuar conectado.
- `dados-jogo.json`: preços, nomes e curva de XP do jogo; o app atualiza a própria cópia quando o jogo muda (`coletar-dados.js`); `npx electron scripts/dados-jogo.js` refaz a que vai junto.
- `hunts.js`, `hunts-calculo.js`, `hunts.html`, `preload-hunts.js`: painel "Melhores hunts" (XP, dinheiro e os dois). Usa o que o Monitor escuta. A estimativa é a do próprio jogo: o código do site roda numa janela escondida **sem login** e as funções são achadas pelo formato (`exportarFuncoes`). Só lê; nunca trocar de caçada pelo usuário.
- Barra lateral (`index.html`): o nome do jogo (AFK, VALOR) mostra as 4 contas juntas; os botões 1 a 4 abrem cada conta em tela cheia e, clicados de novo, voltam para as 4. A barra do topo fica só com ferramentas.
- `ferramentas.js`, `ferramentas-pagina.js`, `ferramentas.html`, `preload-ferramentas.js`: Box das contas, calculadora, comparador e Ginásios e Liga, no padrão de telas do LightDeck (dados à esquerda, resultado à direita, cartões com sprites e cores por tipo). Usa o que o Monitor escuta e o código do jogo na janela escondida do Hunts (`rodar` em `hunts-calculo.js`); os times dos líderes vêm dos arquivos do site. Nada vai para servidor.
- `ginasio-luta.js`: simulação da luta de ginásio e Liga (função pura, testável no Node; `ferramentas-pagina.js` a injeta na janela do jogo). Segue as regras do guia do jogo: sem troca no meio da luta, o próximo só entra quando o atual desmaia, sem espécie repetida, até o nível do treinador (ou Faixa do Sensei), 3 minutos, desvio dos líderes e shinies deles com ×1,1. Dela saem a ordem de entrada, o nível que o time precisa e as sugestões de compra (espécies das caçadas e evoluções, IV 15, folga de 15% de vida). Ordem das regiões: a da janela GINÁSIOS (Kanto, Johto, Hoenn).
- `conforto.js`: atalhos (Ctrl/Cmd + 1 a 4, G, R, M). A bandeja (segundo plano) saiu em 2026-12-21, a pedido do usuário: só escondia a janela, sem reduzir o consumo; para economizar, use o Modo simples. As lives continuam abrindo no navegador do computador; **não há janela de lives nem coleta de baú ou resgate da Twitch** (decisão do usuário).
- Arte: os sprites dos Pokémon e os retratos dos líderes são os do próprio jogo, carregados do site (nada é copiado para o repositório).
- `diagnostico.js` (`Diagnostico do monitor.bat`): anota os campos recebidos, para investigar mudanças do jogo.
- `build/icon.svg`: ícone original; `build/icon-1024.png` (Mac) e `build/icon.png` (256, Windows) são gerados dele.
- `scripts/build.js`: gera o instalador do sistema atual (`.dmg` e `-mac.zip` arm64 no Mac, `.exe` NSIS x64 no Windows) em `instalador/`.
- Pasta de dados (logins, configurações, `registro.txt`): `~/Library/Application Support/PokeAFK Multi` no Mac, `%APPDATA%\PokeAFK Multi` no Windows. Fica fora do código, então cada computador mantém os seus logins.

## Como atualizar e gerar o instalador

```
git pull
npm install
npm run dist
```

- Mac: `instalador/IDLEhub-<versão>-arm64.dmg`. Instalar: fechar o app (Cmd+Q), abrir o .dmg, arrastar para Aplicativos, "Substituir". No Mac o Node fica em `~/.local/node/bin` (pôr no PATH).
- Windows: `instalador/IDLEhub-Setup-<versão>.exe`. Instalar: fechar o app e rodar o instalador por cima (mantém logins e configurações).
- Para rodar sem instalar: `Abrir IDLEhub.command` (Mac) ou `Abrir IDLEhub.bat` (Windows).

## Mudanças nos dois computadores e atualização automática

O código fica no repositório **público** https://github.com/albertojr1995/pokeafk-multi (não há senhas nem dados pessoais nele; os logins ficam só em cada computador). Os apps instalados conferem a cada hora (e 30 s depois de abrir) a versão mais nova publicada ali e mostram no topo o botão **"Atualizar para X"**; nas Configurações há "Verificar agora". Mac: baixa o `.zip`, troca o app em Aplicativos e reabre. Windows: baixa o `Setup.exe` e instala em modo silencioso, reabrindo o app.

Antes de mexer em qualquer coisa: `git pull`.

**Para lançar uma versão nova** (depois de testar):
1. Suba a versão em `package.json` (ex.: 1.3.0 → 1.3.1).
2. `git add -A`, commit com mensagem em português explicando a mudança.
3. `git tag v1.3.1` (igual à versão do package.json) e `git push origin main v1.3.1`.
4. O GitHub Actions (`.github/workflows/lancar-versao.yml`) gera **só o instalador do Windows** (`.exe`) e publica a versão, uns 3 minutos depois. **O Mac não é gerado na nuvem** (a máquina Mac do GitHub demorava ou não vinha); ele é enviado do próprio Mac com `npm run publicar-mac` (veja "Atualizar o Mac" abaixo). Acompanhe com `gh run watch` ou `gh run list`. Se falhar, corrija, suba a versão de novo e repita (não reaproveite uma tag que já foi usada).

Não é preciso gerar os instaladores localmente para lançar; o `npm run dist` serve só para testar no próprio computador. A ferramenta `gh` (GitHub CLI) precisa estar logada (`gh auth login --web --scopes workflow`). No Mac ela fica em `~/.local/bin/gh`.

Para testar o app sem tocar nos logins reais, defina `POKEAFK_DADOS=<pasta temporária>` antes de abrir.

## Atualizar o Mac (gerado e enviado do próprio Mac)
O app do Mac se atualiza sozinho (botão "Atualizar para X") **só quando a versão no GitHub tem o `-mac.zip`**. Depois de cada versão nova (lançada do PC ou do Mac), com o Windows já publicado, o Claude do Mac roda na pasta do código (`~/Documents/app pokeafk`):
1. `git pull`
2. `export PATH="$HOME/.local/node/bin:$PATH"` e `npm install`
3. `npm run publicar-mac`: gera o app do Mac e anexa o `-mac.zip` e o `.dmg` à versão `vX.Y.Z` do `package.json`.
4. No app do Mac, o botão "Atualizar" aparece em até 1 hora (ou em Configurações, "Verificar agora").

Não precisa instalar o `.dmg` à mão; ele fica na versão só para uma instalação do zero.
