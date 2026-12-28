# IDLEhub

Antes se chamava PokeAFK Multi. A pasta de dados (`PokeAFK Multi`), o `appId`, o repositório e, no Mac, o `app.setName` mantêm o nome antigo de propósito: trocar perde logins ou a atualização automática.

App de desktop (Electron) que abre até 4 contas do jogo https://pokeafk.io/ numa única janela, cada uma com sessão isolada (`persist:conta1`..`persist:conta4`). **Um único código para Mac e Windows**: o mesmo visual (vidro, roxo neon `#a03cff` com degradê até o rosa, ícone da pokébola) e as mesmas funções nos dois. O código decide o que muda por sistema com `process.platform` / `window.plataforma`.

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
- `memoria-win.js`: RAM no Windows pelo "conjunto de trabalho privado" (via `koffi`), o mesmo número do Gerenciador de Tarefas. Não voltar a somar o `workingSetSize` do Electron, que conta a memória compartilhada várias vezes.
- `preload.js`: pontes seguras para a página (`creds`, `registro`, `energia`, `memoria`, `sistema`, `plataforma`).
- `index.html`: toda a interface (CSS + JS). Classes `body.mac` / `body.win` para o que muda por sistema.
- `valoridle.js`: barra lateral de jogos e aba do VALOR IDLE (https://valoridle.com.br): 4 contas (`persist:valor1`..`valor4`, limite do jogo por rede), em grade 2×2, como o PokeAFK; o botão de focar, ou o botão da conta na barra lateral, põe uma em tela cheia. Botão direito num jogo da barra lateral liga e desliga todas as contas dele (fecha as páginas). O jogo fora da tela fica escondido e sem desenhar. Os termos do jogo proíbem robôs: o app só faz o login, o "Jogar" da entrada e lê o que está na tela (o código do jogo é fechado numa função, sem estado global em memória; o save, porém, é JSON legível no `localStorage`). Uma conta joga em um lugar por vez: não clicar sozinho em "Jogar aqui". Login por e-mail e senha (o do Google não é suportado pelo login automático).
- O otimizador de time e builds do VALOR IDLE saiu em 2026-12-22, a pedido do usuário (demorava muito e dava resultados duvidosos). A aba do jogo tem só o jogo. O código antigo está no histórico do git, até a tag `v1.13.0`.
- Cores: `--neon` marca o que está selecionado. A situação das contas não segue a cor do app: verde (`--on`) = online, vermelho (`--off`) = desligada ou caída, cinza = carregando. As ferramentas do PokeAFK usam o mesmo roxo, escrito direto em cada HTML. A altura da barra do topo (42) está no `index.html` e em `overlayWindows()` no `main.js`: mude as duas juntas.
- Visual (`index.html`): vidro só no fundo da janela, que é do sistema. **Não usar `backdrop-filter`** nos painéis e botões: com os jogos animando, o desfoque era refeito a cada quadro e dobrava o gasto do processo de vídeo (medido em 2026-12-22). Também evitar animação CSS sem fim. Texto e ícone na cor de destaque usam `--accent-text`, que é legível no tema claro.
- Menus (`<select>`): a lista aberta precisa de `option` com fundo sólido (nunca translúcido), e as telas só escuras levam `<meta name="color-scheme" content="dark">`. Sem isso o Windows desenha a lista branca com texto claro.
- `electronLanguages` no `package.json`: o instalador leva só pt-BR e en-US.
- `escuta.js`, `monitor.js`, `calculos.js`, `monitor.html`, `preload-monitor.js`: janela Monitor. **Só escuta** o que o jogo recebe (a conexão fica num worker); nunca enviar mensagens ao jogo nem usar `Runtime.enable`.
- Meta de nível (seletor no topo do Monitor, `meta` em `monitor.json`, uma só para as 4 contas): `ateMeta` em `calculos.js` calcula o tempo até o Pokémon principal e os do Exp. Share chegarem ao nível, com a curva de XP da espécie e o ritmo de cada um na caçada (só desde que assumiu ou entrou no Exp. Share). Na tela, todo Pokémon que ganha XP tem um quadro do mesmo tamanho (`poke` em `monitor.html`), a pedido do usuário. Aparece também no celular.
- Trocar contas de lugar na grade (`ativarTroca` no `index.html`): arrastar a barra de uma conta sobre outra. Só muda o CSS `order`, guardado em `pokeafk:ordem` / `valoridle:ordem`. Nunca mover a `webview` no documento: ela recarrega e a conta desloga.
- "Liberar RAM" (botão no topo; `mem:limpar` em `main.js`): coleta de lixo e aviso de pouca memória pelo depurador, sem recarregar nem desconectar (sem `Runtime.enable`). Se uma conta seguir acima do limite (o das Configurações ou 1 GB), oferece recarregar só ela, por clique.
- Modo simples (botão no topo): esconde as contas com `visibility: hidden` (mantém o tamanho) e liga o `setBackgroundThrottling` de cada uma, para o jogo parar de desenhar sem parar de rodar. Não fechar as páginas nem usar a caça offline: o jogo tem que continuar conectado.
- `dados-jogo.json`: preços, nomes e curva de XP do jogo; o app atualiza a própria cópia quando o jogo muda (`coletar-dados.js`, que usa `interceptar` e `exportarSaldo` de `hunts-calculo.js`, porque o jogo não exporta a conta do saldo); `npx electron scripts/dados-jogo.js` refaz a que vai junto.
- `hunts.js`, `hunts-calculo.js`, `hunts.html`, `preload-hunts.js`: painel "Melhores hunts" (XP, dinheiro e os dois). Usa o que o Monitor escuta. A estimativa é a do próprio jogo: o código do site roda numa janela escondida **sem login** e as funções são achadas pelo formato (`exportarFuncoes`). Só lê; nunca trocar de caçada pelo usuário. Cada caçada mostra a região, com filtro por região. A conta de "acessível" do jogo não olha Símbolos da Fronteira, ginásios da Outland nem missões: `exportarTravas` acrescenta essa conferência e o corte de XP da Semente de Arceus (10% nas regiões comuns).
- Barra lateral (`index.html`): botões redondos só com ícone, sem número nem texto (escolha do usuário). O maior, de ícone preenchido, mostra as 4 contas juntas; os outros, na ordem da grade, abrem cada conta em tela cheia e, clicados de novo, voltam para as 4. A barra do topo fica só com ferramentas.
- `ferramentas.js`, `ferramentas-pagina.js`, `ferramentas.html`, `preload-ferramentas.js`: Box das contas, calculadora, comparador, Ginásios e Liga e Pokémon meta, no padrão de telas do LightDeck (dados à esquerda, resultado à direita, cartões com sprites e cores por tipo). Usa o que o Monitor escuta e o código do jogo na janela escondida do Hunts (`rodar` em `hunts-calculo.js`); os times dos líderes vêm dos arquivos do site. Nada vai para servidor.
- `ginasio-luta.js`: simulação da luta de ginásio e Liga (função pura, testável no Node; `ferramentas-pagina.js` a injeta na janela do jogo). Segue as regras do guia do jogo: sem troca no meio da luta, o próximo só entra quando o atual desmaia, sem espécie repetida, até o nível do treinador (ou Faixa do Sensei), 3 minutos, desvio dos líderes e shinies deles com ×1,1. `lutar` responde quatro situações: golpes de hoje ou golpes certos, no automático ou no manual. A resposta é a **chance de vencer** em 400 lutas sorteadas golpe a golpe (`simular`): o líder muda a ordem dos dele a cada luta (visto pelo usuário), o golpe desviado se perde com a recarga, e entram erro, crítico, variação do dano e golpes de cura. `organizar` procura o time que melhor aguenta qualquer ordem; `planejar` só dá os times de partida. No automático o Pokémon leva todos os golpes do líder e perde 1,6 s por desvio (`VOLTA`, acertado pelas 10 derrotas do usuário para o Wallace, que a conta antiga dava como vitória). No manual, supõe-se (`MANUAL`: número nosso, o jogo não tem) que o usuário escolhe quem entra e sai de 40% dos golpes que marcam o chão com 0,4 s ou mais de aviso. Os golpes certos são os que ele sabe ou relembra (TM e HM só com os botões), com o mínimo de trocas, porque relembrar gasta Escama Coração. "Passa" pede 80% de chance (`PASSA`); de 50% a 80% é "arriscado". Na escolha dos golpes entram o tempo que cada um ocupa (preparo, investida e a pausa do Hyper Beam), o recuo, o dreno e a queda dos próprios atributos; golpe do lado fraco (físico ou especial) só entra com ganho de 25%, e a estimativa `VOLTA` fica de fora, porque favorecia golpe fraco de perto. A tela mostra o conjunto recomendado inteiro: ★ marca as trocas que já bastam para passar (`ajustarGolpes`), as outras são opcionais, e troca que rende menos de 12% não é pedida. Dela saem a ordem de entrada, o nível que o time precisa e as sugestões de compra (espécies das caçadas e evoluções, IV 15, 80% de chance de vencer), **sempre shiny** (pedido do usuário): um grupo com os 20 primeiros do ranking meta (`meta()` em `ferramentas-pagina.js`: média das notas de farm, ginásios e PvP, todos no mesmo nível, com golpes de uso geral) e outro com os melhores contra aquele líder. O ranking leva uns 10 s, fica em `meta-ranking.json` (pasta de dados) e é refeito quando o jogo publica outra versão (`atualizarMeta` em `ferramentas.js`), guardando as posições anteriores; ao mudar a conta, suba `REGRA_META`. A aba "Pokémon meta" mostra quatro rankings: Versátil (a média), Farm, Ginásios e PvP. Há quatro rankings (`PERMITE` em `ferramentas.js`): só golpes por nível (padrão, usado nas compras de metas), com TM, com HM e com os dois; cada um é calculado na primeira vez em que é pedido. Clicar num Pokémon abre os melhores golpes dele para farm e para batalha. Atacante físico usa golpes físicos e especial, especiais (`ladoForte`, 15% de diferença nos atributos base); golpe do outro lado só entra se melhorar o conjunto em 10% (`GANHO_MISTO`), medido no farm pelo XP/h com o Pokémon no nível da caçada. Todo golpe mostrado leva o ícone de físico ou especial (`cat` em `ferramentas.html`, SVG próprio no estilo dos jogos). No PvP, a nota é a chance de vencer, e não vitória ou derrota. No Farm, cada Pokémon usa golpes de caça próprios (`golpesDeCaca`) e a conta é feita a 55% do nível da caçada (`APERTO`), porque no próprio nível quase todos empatam no limite de nascimento dos selvagens. O jogo dá o mesmo alcance a qualquer área; `cobertura` corrige isso com a função do próprio jogo que diz as casas de cada golpe (`casas`), supondo um bando de 4 em volta do Pokémon. Se `casas` não for achada numa versão nova, volta ao valor fixo do jogo. `rendimento` aplica essa correção também aos conjuntos mistos. Clicar num Pokémon da Box abre os status, os golpes de hoje e os ideais no nível dele para farm e ginásio (`golpesDe`), com o Pokémon real (IVs, natureza, Boost, estrelas e forma) e botões de TM e HM. Conta o que ele sabe, o que o jogo deixa relembrar (golpes por nível, inclusive das pré-evoluções, e os de `tmMoves`, TM/HM que já soube) e, com os botões, TM e HM novos. Ordem das regiões: a do MAPA (Kanto, Johto, Hoenn, Batalha da Fronteira, Outland, Sinnoh, que no código do jogo é `boreal`). Os times da Outland e da Fronteira vêm das listas exportadas pelo jogo; os de Sinnoh não são exportados e saem por `exportarTimes` (`hunts-calculo.js`). Se faltar o time de alguma região, a tela avisa. Os atributos contam o Boost do Laboratório (`labLevel`), o Star Sign e a forma (`form`); o desvio de Sinnoh sai do texto do guia do jogo (`desvioSinnoh`).
- `conforto.js`: atalhos (Ctrl/Cmd + 1 a 4, G, R, M). A bandeja (segundo plano) saiu em 2026-12-21, a pedido do usuário: só escondia a janela, sem reduzir o consumo; para economizar, use o Modo simples. As lives continuam abrindo no navegador do computador; **não há janela de lives nem coleta de baú ou resgate da Twitch** (decisão do usuário).
- `celular.js`, `celular.html`: controle pelo celular (Configurações → Controle pelo celular; vem desligado). Servidor na porta 4780, só para a rede de casa ou Tailscale, com aparelho pareado por código. Mostra o que o Monitor escuta e aceita só `desligar` (fecha a página da conta) e `religar` (abre de novo, e o login automático entra), por conta ou nas 4. **Nunca aceitar por ali comandos que ajam dentro do jogo.** Testes: `POKEAFK_CELULAR_IP=127.0.0.1` e `POKEAFK_CELULAR_PORTA`.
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

O código fica no repositório **público** https://github.com/albertojr1995/pokeafk-multi (não há senhas nem dados pessoais nele; os logins ficam só em cada computador). Os apps instalados conferem a cada hora (e 30 s depois de abrir) a versão mais nova publicada ali (pela página pública de versões, com a API do GitHub de reserva, porque a API limita a 60 consultas por hora por internet; o nome do instalador no `package.json` e em `versaoPelaPagina` precisa ser o mesmo) e mostram no topo o botão **"Atualizar para X"**; nas Configurações há "Verificar agora". Mac: baixa o `.zip`, troca o app em Aplicativos e reabre. Windows: baixa o `Setup.exe` e instala em modo silencioso, reabrindo o app.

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
