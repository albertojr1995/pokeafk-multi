// Estimativa das caçadas usando a conta do próprio jogo (a mesma de Mecânicas > Caçadas).
// Roda o código do site numa janela escondida, sem login: nada é enviado ao jogo nem tocado nas contas.
const { BrowserWindow } = require('electron');
const { simularCacada } = require('./hunts-luta');

// Os nomes internos mudam a cada versão do jogo, então as funções são achadas pelo formato.
function exportarFuncoes(fonte) {
  const funcaoAntesDe = (trecho) => {
    const fim = fonte.indexOf(trecho);
    if (fim < 0) return null;
    return [...fonte.slice(Math.max(0, fim - 6000), fim).matchAll(/function ([\w$]+)\(/g)].pop()?.[1] || null;
  };
  const retorno = /return\{kind:([\w$]+)\[0\],kinds:\1,/.exec(fonte)?.[0];
  const sugerir = retorno && funcaoAntesDe(retorno);       // escolhe as caçadas indicadas
  const montar = funcaoAntesDe(',byId:new Map(');         // monta o mapa de caçadas e regiões
  if (!sugerir || !montar) return null;
  // Dentro dela estão os nomes das três contas que usamos: quem pode ir, o bônus da conta e a estimativa.
  const corpo = fonte.slice(fonte.lastIndexOf(`function ${sugerir}(`, fonte.indexOf(retorno)), fonte.indexOf(retorno));
  const acessivel = /\.hunts\.filter\(([\w$]+)=>([\w$]+)\(\1,/.exec(corpo)?.[2];
  const [, calcular, varBonus] = /\.\.\.([\w$]+)\([\w$]+,[\w$]+,[\w$]+\.trainer\.lv,([\w$]+)\)/.exec(corpo) || [];
  const escapar = (n) => n.replace(/\$/g, '\\$');
  const bonus = varBonus && new RegExp(`(?<![\\w$])${escapar(varBonus)}=([\\w$]+)\\(`).exec(corpo)?.[1];
  const carregar = new RegExp(`function ([\\w$]+)\\([\\w$]+\\)\\{return [^{}]{0,250}?(?<![\\w$])${escapar(montar)}\\(`).exec(fonte)?.[1];
  if (!(acessivel && calcular && bonus && carregar)) return null;
  return `\n;globalThis.__pk={acessivel:${acessivel},bonus:${bonus},calcular:${calcular},mapa:${carregar}${exportarTravas(fonte, acessivel)}${exportarFuria(fonte)}};` + exportarLuta(fonte, calcular) + exportarCaptura(fonte);
}

// O que a conta de "acessível" do jogo deixa de fora, mas o mapa dele confere:
// - trava: Símbolos e inscrição da Fronteira, ginásios da Outland e missões (devolve o que falta, ou nada);
// - passe: o que falta para a região ou a insígnia, em texto;
// - semente: Pokémon com a Semente de Arceus ganha só 10% do XP nas regiões comuns.
// Cada uma é opcional: se o formato mudar, o painel continua e avisa que não conferiu as travas.
function exportarTravas(fonte, acessivel) {
  const trava = /function ([\w$]+)\(([\w$]+),([\w$]+)\)\{var [\w$,]+;const ([\w$]+)=[\w$]+\(\2,\3\);if\(\4\)return \4;const ([\w$]+)=[\w$]+\[\3\];if\([^{}]{0,200}\.flag\)[^{}]{0,120}return \5\.needs\}/.exec(fonte)?.[1];
  const inicio = fonte.indexOf(`function ${acessivel}(`);
  const [, passe, insignia] = /\|\|([\w$]+)\([\w$]+,[\w$]+\.region,([\w$]+)\(/.exec(inicio < 0 ? '' : fonte.slice(inicio, inicio + 600)) || [];
  const [, corte, tocado] = /([\w$]+)\(Math\.round\([^{}]{0,60}\),([\w$]+)\(\{arceusSeed:/.exec(fonte) || [];
  return (trava ? `,trava:${trava}` : '') + (passe ? `,passe:(e,h)=>${passe}(e,h.region,${insignia}(h))` : '')
    + (corte ? `,semente:(p,r)=>${tocado}(p,r)?${corte}(1e6,!0)/1e6:1` : '');
}

// A configuração da Outland. A estimativa do site só usa parte dela: a força dos golpes selvagens fica no servidor.
function exportarFuria(fonte) {
  const cfg = /(?<![\w$.])([\w$]+)\.outland\.tune\[/.exec(fonte)?.[1];
  return cfg ? `,outland:()=>${cfg}.outland` : '';
}

// Para a Box, o comparador e os ginásios: as contas de atributos e de dano que o cálculo das caçadas usa.
// Se o formato mudar, só essas telas ficam sem dados; o Hunts continua.
function exportarLuta(fonte, calcular) {
  const inicio = fonte.indexOf(`function ${calcular}(`);
  if (inicio < 0) return '';
  const corpo = fonte.slice(inicio, inicio + 1500);
  const atributos = /stats:([\w$]+)\([\w$]+,[\w$]+\.lv,[\w$]+\.ivs,/.exec(corpo)?.[1];
  const especie = /const ([\w$]+)=([\w$]+)\([\w$]+\.dex\);if\(!\1\)continue/.exec(corpo)?.[2];
  const dano = /=([\w$]+)\([\w$]+,[\w$]+,[\w$]+\.moves,\{blows:!0\}\)/.exec(corpo)?.[1];
  const comForma = /\{const [\w$]+=([\w$]+)\([\w$]+\),[\w$]+=\{lv:/.exec(corpo)?.[1];   // a espécie já na forma dele (Mega etc.)
  // Intervalo entre golpes e recarga de cada um, usados dentro da conta de dano: servem para simular a luta golpe a golpe.
  const conta = dano ? fonte.slice(fonte.indexOf(`function ${dano}(`)).slice(0, 900) : '';
  const intervalo = /=([\w$]+)\([\w$]+\.stats\.spe,[\w$]+\.lv\)/.exec(conta)?.[1], recarga = /,cd:([\w$]+)\([\w$]+\.id,/.exec(conta)?.[1];
  return atributos && especie && dano ? `\n;globalThis.__pkx={atributos:${atributos},especie:${especie},dano:${dano}${intervalo && recarga ? `,intervalo:${intervalo},recarga:${recarga}` : ''}${comForma ? `,comForma:${comForma}` : ''}${exportarSelvagem(corpo, conta, fonte)}};` : '';
}

// Para simular a caçada golpe a golpe: como o site monta cada selvagem, os golpes dele e a forma de cada golpe.
// Se o formato mudar, as Hunts voltam para a estimativa simples do site.
function exportarSelvagem(corpo, conta, fonte) {
  const nivel = /=([\w$]+)\([\w$]+\.region,Math\.round\(/.exec(corpo)?.[1], estrela = /,0,!1,([\w$]+)\([\w$]+\.region\)\)/.exec(corpo)?.[1];
  const vida = /=([\w$]+)\([\w$]+\.id\);if\([\w$]+!==1\)for/.exec(corpo)?.[1], faixa = /,[\w$]+=([\w$]+)\([\w$]+\.recLv\)/.exec(corpo)?.[1];
  const tatica = /\*[\w$]+\([\w$]+,([\w$]+)\([\w$]+\.id\)\)/.exec(conta)?.[1], cerco = /(?<![\w$])([\w$]+)=\{setupS:/.exec(fonte)?.[1];
  const golpes = /,([\w$]+)\([\w$]+\.id,[\w$]+,[\w$]+\),\{pack:/.exec(corpo)?.[1];
  return nivel && estrela && vida && faixa && tatica && cerco && golpes ? `,selvagem:{nivel:${nivel},estrela:${estrela},vida:${vida},faixa:${faixa},tatica:${tatica},golpes:${golpes},cerco:()=>${cerco}.mob}` : '';
}

// Para o painel Captura: a conta da calculadora do jogo (Gerenciar captura), com a sorte e os bônus.
// Se o formato mudar, só esse painel fica sem as chances.
function exportarCaptura(fonte) {
  const [, bolas, estimar] = /=([\w$]+)\.map\([\w$]+=>\(\{ball:[\w$]+,estimate:([\w$]+)\(\{dex:/.exec(fonte) || [];
  const [, gasto, chave] = /\{spent:[\w$]+,rule:[\w$]+\}=([\w$]+)\([\w$]+,([\w$]+)\([\w$]+\.dex,[\w$]+\)\)/.exec(fonte) || [];
  const [, tag, bonus] = /=([\w$]+)\(([\w$]+)\([\w$]+\.vipUntil,[\w$]+\.boosts,[\w$]+,void 0,void 0,void 0,[\w$]+\)\.capture,[\w$]+\.discordTag\)/.exec(fonte) || [];
  const sorteVale = /=([\w$]+)\([\w$]+\.vipUntil,[\w$]+\),[\w$]+=[\w$]+\.map\([\w$]+=>\(\{ball:[\w$]+,estimate:/.exec(fonte)?.[1];
  const [, calculadora, especie] = /const [\w$]+=([\w$]+)\([\w$]+\),[\w$]+=([\w$]+)\([\w$]+\.dex\);if\(![\w$]+\)return"";if\(![\w$]+\)return`<section class="cmg-calc-panel/.exec(fonte) || [];
  const mundo = /function [\w$]+\(([\w$]+)\)\{([\w$]+)\(\1\?\?\[\]\),[\w$]+\(\)\}/.exec(fonte)?.[2];   // bônus mundiais; opcional
  // Chance de um selvagem ser shiny (a base do jogo e o que o Discord soma), para o tempo estimado; opcionais.
  const turbo = /=([\w$]+)\([\w$]+\([\w$]+==null\?void 0:[\w$]+\.vipUntil,[\w$]+==null\?void 0:[\w$]+\.boosts,[\w$]+\)\.shiny,/.exec(fonte)?.[1];
  const regras = /\.shinyOdds\)\?\?([\w$]+)\.shinyOdds/.exec(fonte)?.[1];
  return bolas && estimar && gasto && bonus && sorteVale && calculadora
    ? `\n;globalThis.__pkc={bolas:${bolas},estimar:${estimar},gasto:${gasto},chave:${chave},tag:${tag},bonus:${bonus},sorteVale:${sorteVale},calculadora:${calculadora},especie:${especie}${mundo ? `,mundo:${mundo}` : ''}${turbo ? `,turbo:${turbo}` : ''}${regras ? `,chanceShiny:()=>${regras}.shinyOdds` : ''}};` : '';
}

// Os times dos ginásios e da Liga de Sinnoh ficam guardados dentro de um arquivo do jogo, sem serem exportados.
function exportarTimes(fonte) {
  const times = /\([\w$]+=([\w$]+)\[[\w$]+\.key\]\)==null\?void 0:[\w$]+\.at\(-1\)/.exec(fonte)?.[1];
  const id = /\{trainer:([\w$]+)\([\w$]+\.key\),name:/.exec(fonte)?.[1];
  const liga = /league:([\w$]+)\.map\([\w$]+=>\(\{trainer:[\w$]+\.trainer,name:[\w$]+\.name\.toUpperCase\(\)/.exec(fonte)?.[1];
  return times && id && liga ? `\n;globalThis.__timesSinnoh=()=>({...Object.fromEntries(Object.entries(${times}).map(([k,t])=>[${id}(k),t])),...Object.fromEntries(${liga}.map(l=>[l.trainer,l.team]))});` : '';
}

// A conta do saldo do Analisador, usada por coletar-dados.js para tirar os preços.
function exportarSaldo(fonte) {
  const fim = fonte.search(/capValue:[\w$]+,ballValue:/);
  const nome = fim > 0 && [...fonte.slice(Math.max(0, fim - 3000), fim).matchAll(/function ([\w$]+)\(/g)].pop()?.[1];
  return nome ? `\n;globalThis.__saldo=${nome};` : '';
}

// Acrescenta código aos arquivos do jogo quando eles são baixados: `acrescentar(fonte, caminho)` devolve o trecho, ou nada.
async function interceptar(win, acrescentar) {
  const dbg = win.webContents.debugger;
  dbg.attach('1.3');
  dbg.on('message', async (_e, metodo, p) => {
    if (metodo !== 'Fetch.requestPaused') return;
    try {
      const r = await dbg.sendCommand('Fetch.getResponseBody', { requestId: p.requestId });
      const fonte = Buffer.from(r.body, r.base64Encoded ? 'base64' : 'utf8').toString('utf8');
      const extra = acrescentar(fonte, new URL(p.request.url).pathname);
      if (!extra) return await dbg.sendCommand('Fetch.continueRequest', { requestId: p.requestId });
      await dbg.sendCommand('Fetch.fulfillRequest', {
        requestId: p.requestId, responseCode: 200,
        responseHeaders: [{ name: 'content-type', value: 'application/javascript; charset=utf-8' }, { name: 'cache-control', value: 'no-store' }],
        body: Buffer.from(fonte + extra).toString('base64'),
      });
    } catch {
      dbg.sendCommand('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {});
    }
  });
  await dbg.sendCommand('Network.enable');
  await dbg.sendCommand('Network.setCacheDisabled', { cacheDisabled: true });
  await dbg.sendCommand('Fetch.enable', { patterns: [{ urlPattern: 'https://pokeafk.io/assets/*.js', requestStage: 'Response' }] });
}

// Roda na página: calcula cada caçada liberada para o Pokémon, uma por vez.
const PAGINA = `
  const simularCacada = ${simularCacada};
  // Quanto os selvagens batem a mais do que a estimativa do site diz. Só a Outland tem isto (conferido em 2026-12-29):
  // - fury: todo golpe selvagem vale 4x; tune.dmg: acerto de cada caçada (0,2 a 2,7);
  // - levelGap: Pokémon mais de 10 níveis abaixo do selvagem apanha 4% a mais por nível, até 1,85x. Nas gravações
  //   de 2026-12-31, com 39 a 62 níveis de diferença, o aumento foi de 1,67x a 1,73x: existe, e a conta fica um pouco cautelosa;
  // - Calmaria da Fenda ativa: 0,4x.
  // Vida, Star Sign e níveis dos selvagens, em todas as regiões, já estão na conta do site.
  window.__abaixo = (h, lv) => {
    const g = h.region === 'outland' && window.__pk.outland?.()?.levelGap;
    if (!g) return 1;
    const slots = h.slots.filter(s => s.on === h.table), peso = slots.reduce((a, s) => a + s.w, 0) || 1;
    const nivel = slots.length ? slots.reduce((a, s) => a + s.w * (s.lv[0] + s.lv[1]) / 2, 0) / peso : h.recLv;
    return Math.min(g.max, 1 + g.perLevel * Math.max(0, nivel - lv - g.grace));
  };
  window.__furia = (h, lv, calmaria) => {
    if (h.region !== 'outland') return 1;
    const o = window.__pk.outland?.();
    if (!(o?.fury > 0)) return null;
    return o.fury * (o.tune?.[h.id]?.dmg ?? 1) * window.__abaixo(h, lv) * (calmaria ? o.blessing?.dmg ?? 1 : 1);
  };
  // Na Outland, parte dos selvagens usa golpes que respondem ao tipo do Pokémon, e o site sorteia isso a cada conta
  // (a mesma caçada mudava de nota sozinha). Aqui vale a média dos dois casos.
  window.__calcularMedio = (poke, h, lv, extra) => {
    const { calcular, outland } = window.__pk, chance = h.region === 'outland' ? outland?.()?.counterMoves?.chance ?? 0 : 0;
    if (!(chance > 0)) return calcular(poke, h, lv, extra);
    const sorteio = Math.random;
    try {
      Math.random = () => 0; const com = calcular(poke, h, lv, extra);
      Math.random = () => 0.999999; const sem = calcular(poke, h, lv, extra);
      return Object.fromEntries(Object.keys(sem).map(k => [k, com[k] === sem[k] ? sem[k] : com[k] * chance + sem[k] * (1 - chance)]));
    } finally { Math.random = sorteio; }
  };
  // Itens que valem nas caçadas da Outland. O preço é por hora, porque os dois duram 1 hora.
  // X Total: +10% em ataque, defesa, ataque e defesa especiais e velocidade (não na vida).
  window.__itensOutland = (o) => ({ calmaria: o.blessing?.price ?? 100000, xtotal: 120000 });
  // Boost do Laboratório (+1 IV por etapa até a 10, meio da 11 à 20): a conta do site também o ignora.
  const boostLab = (p) => { const n = p.labLevel > 0 && p.labLevel <= 20 ? p.labLevel : 0; return Math.min(n, 10) + Math.max(0, n - 10) / 2; };
  const comBonus = (poke, xtotal, fazer) => {
    const lab = boostLab(poke);
    if (!xtotal && !lab) return fazer();
    // A conta do site não aceita atributos prontos: os atributos base sobem, só durante a conta, o tanto que dá o mesmo resultado.
    const esp = (poke.form && window.__pkx?.comForma?.(poke)) || window.__pkx?.especie(poke.dex);
    if (!esp) return null;
    const antes = esp.base, iv = poke.ivs || [], novo = { ...antes, hp: antes.hp + lab / 2 };
    ['atk', 'def', 'spa', 'spd', 'spe'].forEach((k, i) => { const b = antes[k] + lab / 2; novo[k] = xtotal ? b * 1.1 + (iv[i + 1] || 0) * 0.05 + 25 / poke.lv : b; });
    try { esp.base = novo; if (esp.base !== novo) return null; return fazer(); } catch { return null; } finally { try { esp.base = antes; } catch {} }
  };
  // Uma caçada com ou sem itens, já com a força extra da Outland. Devolve null se não der para ler os números dela.
  window.__cacada = (poke, h, lv, extra, itens = []) => {
    const furia = window.__furia(h, poke.lv, itens.includes('calmaria'));
    if (furia === null) return null;
    const conta = comBonus(poke, itens.includes('xtotal'), () => window.__calcularMedio(poke, h, lv, extra));
    if (!conta) return null;
    const r = { ...conta };
    const precos = itens.length ? window.__itensOutland(window.__pk.outland()) : {};
    r.custoItens = itens.reduce((a, i) => a + precos[i], 0);
    r.hurt *= furia;
    r.lootHour -= r.healHour * (furia - 1) + r.custoItens;   // apanhando mais, gasta mais poção
    r.healHour *= furia;
    return r;
  };
  // Troca o ritmo e o dano da estimativa do site pelos da caçada simulada golpe a golpe (hunts-luta.js).
  // "r" já vem com a força da Outland e os itens. Devolve false se o formato do jogo mudou: fica a estimativa do site.
  // Um selvagem leva 0,25 s para reagir e 0,133 s por casa corrida (regras do jogo): só escapa do golpe que demora mais que
  // isso para cair. Dos círculos em volta do Pokémon quase nunca dá tempo; de Future Sight, sim.
  const CASAS = { circle: 3, area: 2 };
  const daParaEsquivar = (t) => !!t.dodge && (t.cast || 0) + (t.impactDelayMs || 0) / 1000 >= 0.25 + 0.133 * (CASAS[t.shape] || 1);
  // Os golpes do selvagem; na Outland, parte deles vem com outro conjunto (counterMoves). Devolve [[peso, golpes]].
  const golpesDoSelvagem = (h, e, lv) => {
    const S = window.__pkx.selvagem, chance = h.region === 'outland' ? window.__pk.outland?.()?.counterMoves?.chance ?? 0 : 0;
    const comuns = [1 - chance, S.golpes(h.id, e, lv, () => 0.999999)];
    return chance > 0 ? [comuns, [chance, S.golpes(h.id, e, lv, () => 0)]] : [comuns];
  };
  // Selvagem que usa golpe que baixa a própria defesa (Close Combat) luta quase o tempo todo com ela baixa.
  // Medido no Brave Hitmonchan: 1,45x a mais de dano nele.
  const enfraquecido = (stats, dele) => {
    const novo = { ...stats };
    for (const k of ['def', 'spd']) {
      const n = (dele || []).reduce((a, m) => a + (window.__pkx.selvagem.tatica(m)?.effect || []).reduce((b, f) => b + (f.kind === 'stage' && f.on === 'self' && f.chance >= 100 ? Math.min(0, f.stages?.[k] || 0) : 0), 0), 0);
      if (n < 0) novo[k] = Math.max(1, Math.round(stats[k] * 2 / (2 - Math.max(-6, n))));
    }
    return novo;
  };
  // A tabela de golpes e a função das casas de cada formato, reconhecidas pelo formato. São a fonte da Poképédia.
  window.__tabelas = async () => {
    const fila = [new URL(document.querySelector('script[type=module]').src).pathname], vistos = new Set();
    let golpes = null;
    while (fila.length && vistos.size < 80 && !golpes) {
      const a = fila.shift();
      if (vistos.has(a)) continue;
      vistos.add(a);
      const fonte = await (await fetch(a)).text();
      for (const m of fonte.matchAll(/(?:from|import\\()\\s*"\\.\\/([^"]+\\.js)"/g)) if (!/^(de|en|es|fr|it|zh-CN)-/.test(m[1])) fila.push('/assets/' + m[1]);
      if (!/EARTHQUAKE/.test(fonte) || /\\/(de|en|es|fr|it|zh-CN)-/.test(a)) continue;
      let mod; try { mod = await import(a); } catch { continue; }
      for (const v of Object.values(mod)) if (v && typeof v === 'object' && v[89]?.key === 'EARTHQUAKE' && v[89].category) golpes ??= v;
    }
    window.__golpes = golpes;
  };
  // Quanto de quem está perto cada formato pega, medido nas 13 gravações de combate de 2026-12-31 (alvos por uso: círculo
  // de 3 passos 2,5; cone 2,0; área pequena 1,7; feixe 1,3; funil e investida 1,15), em relação ao 0,9 do círculo.
  // Feixe largo, área grande e salto não foram medidos: supostos entre a área pequena e o cone. Só a escolha dos golpes usa
  // isto: nas Hunts, o 0,9 para todos erra menos o ritmo real (6% em média nas gravações, contra 7%, e 25% contra 40% no pior).
  // Fúria (Outrage, Thrash, Petal Dance) acerta os 8 espaços em volta (diagrama da Poképédia); a parte que pega não foi
  // medida e fica suposta igual à do cone.
  window.__cobre = (t) => (t.shape === 'circle' ? 0.9 : t.shape === 'rampage' ? 0.65 : t.shape === 'cone' ? (t.pattern === 'funnel' ? 0.1 : 0.65)
    : t.shape === 'area' ? ((t.radius || 1) > 1 ? 0.65 : 0.45) : t.shape === 'beam' ? ((t.width || 1) > 1 ? 0.45 : 0.2) : 0.45);
  // Fontes das regras (Poképédia, guia Combate e golpes e a página de cada golpe): dreno de metade do dano (3/4 no
  // Draining Kiss), recuo, mudança de atributo por 10 s e golpes de cura.
  window.__efeito = (m) => {
    const g = window.__golpes?.[m], t = window.__pkx?.selvagem?.tatica(m) || window.__taticas?.[m];
    const e = [t?.effect || []].flat().find(e => e.kind === 'stage' && e.on === 'self' && e.chance === 100);
    const muda = e ? Object.fromEntries(Object.entries(e.stages || {}).filter(([k]) => ['atk', 'def', 'spa', 'spd', 'spe'].includes(k))) : null;
    const dreno = g?.key === 'DRAINING_KISS' ? 0.75 : g?.effect === 'EFFECT_ABSORB' ? 0.5 : g?.effect === 'EFFECT_RECOIL' ? -1 / 4 : g?.effect === 'EFFECT_DOUBLE_EDGE' ? -1 / 3 : 0;
    const cura = g?.effect === 'EFFECT_RESTORE_HP' || ['SOFT_BOILED', 'MILK_DRINK', 'SLACK_OFF', 'MOONLIGHT', 'MORNING_SUN', 'SYNTHESIS'].includes(g?.key) ? 0.5 : g?.key === 'LIFE_DEW' ? 0.5 : 0;
    return { dreno, cura, muda: muda && Object.keys(muda).length ? muda : null, dura: (e?.ms || 10000) / 1000, fisico: g?.category === 'physical' };
  };
  // Buff: golpe sem dano que sobe um atributo que a caçada usa (desvio e precisão ficam de fora).
  window.__buff = (m) => { const e = window.__efeito(m); return !(window.__golpes?.[m]?.power > 0) && !!e.muda && Object.values(e.muda).some(n => n > 0); };
  // Monta a caçada para simular o Pokémon com estes golpes (todos os candidatos de uma vez; o conjunto se escolhe depois).
  window.__campo = (p, h, r, itens = []) => {
    const X = window.__pkx, S = X?.selvagem;
    if (!S || !(r.killsHour > 0)) return null;
    const montar = () => {
      const esp = (p.form && X.comForma?.(p)) || X.especie(p.dex), eu = { lv: p.lv, types: esp.types, stats: X.atributos(esp, p.lv, p.ivs.map(v => v + boostLab(p)), p.nature, p.shiny, p.starSign, false, p.ivs) };
      if (itens.includes('xtotal')) for (const k of ['atk', 'def', 'spa', 'spd', 'spe']) eu.stats[k] = Math.floor(eu.stats[k] * 1.1);
      const gcd = X.intervalo(eu.stats.spe, p.lv), faixa = S.faixa(h.recLv), hp = eu.stats.hp;
      const veloz = [0, 1, 2].map(n => X.intervalo(eu.stats.spe * (2 + n) / 2, p.lv) / gcd);
      const golpes = p.moves.map(m => {
        const t = S.tatica(m) || {}, area = ['cone', 'circle', 'area', 'beam', 'leap', 'rampage'].includes(t.shape);
        const e = window.__efeito(m);
        return { m, cd: X.recarga(m, gcd) / 1000 || t.cd || 1, cast: t.cast || 0, area, formato: window.__cobre(t), esquiva: daParaEsquivar(t), ...e, ataca: (window.__golpes?.[m]?.power ?? t.power) > 0, para: window.__golpes?.[m]?.effect === 'EFFECT_RECHARGE' ? 1.5 : 0, ...(e.muda?.spe ? { veloz } : {}) };
      });
      const bate = r.hurt / S.cerco()[Math.min(faixa, 6)] / r.ttk, vida = S.vida(h.id);
      const selvagens = h.slots.filter(s => s.on === h.table).map(s => {
        const e = X.especie(s.dex), lv = S.nivel(h.region, Math.round((s.lv[0] + s.lv[1]) / 2)), stats = X.atributos(e, lv, [15, 15, 15, 15, 15, 15], 0, false, S.estrela(h.region));
        if (vida !== 1) for (const k of ['hp', 'def', 'spd']) stats[k] = Math.max(1, Math.round(stats[k] * vida));
        const alvos = golpesDoSelvagem(h, e, lv).map(([peso, dele]) => [peso, { lv, types: e.types, stats: enfraquecido(stats, dele) }]);
        const tira = (g, area) => alvos.reduce((a, [peso, alvo]) => a + peso * X.dano(eu, alvo, [g.m], { blows: true, ...(area ? { area: true } : {}) }), 0) * g.cd / stats.hp;
        // Parte especial do que ele usa, para os buffs de defesa.
        const dele = golpesDoSelvagem(h, e, lv).flatMap(([peso, lista]) => lista.map(m => [peso * (window.__golpes?.[m]?.power || 0), window.__golpes?.[m]?.category === 'special']));
        const total = dele.reduce((a, [v]) => a + v, 0);
        return { w: s.w, bate, um: golpes.map(g => tira(g, false)), area: golpes.map(g => (g.area ? tira(g, true) : 0)), vida: stats.hp / hp, especial: total ? dele.reduce((a, [v, esp]) => a + (esp ? v : 0), 0) / total : 0.5 };
      });
      // Na Outland, o Reviver Sagrado levanta na hora com meia vida: nas gravações, 2,2 s até o próximo golpe.
      // Poção Sagrada (600 HP ou 30%) na Outland, Fronteira e Sinnoh; nas outras, Hiperpoção (200 HP).
      const sagrada = ['outland', 'frontier', 'boreal'].includes(h.region) && p.lv >= 200;
      return { faixa, gcd: gcd / 1000, golpes, selvagens, cura: Math.min(1, (sagrada ? Math.max(600, 0.3 * hp) : 200) / hp), ...(h.region === 'outland' ? { queda: 2.5, volta: 0.5 } : { queda: 20 }) };
    };
    const c = montar();
    return c && c.selvagens.length ? c : null;
  };
  window.__simularCacada = simularCacada;
  window.__simular = (p, h, r, itens = []) => {
    const c = window.__campo(p, h, r, itens);
    if (!c) return false;
    const s = simularCacada(c), site = r.killsHour, porAbate = (r.lootHour + r.healHour + (r.custoItens || 0)) / site;
    const custoVida = r.hurt > 0 ? r.healHour / (site * r.hurt) : 0;   // quanto custa curar uma vida inteira
    if (!(s.abatesHora > 0)) { r.ttk = Infinity; return true; }
    r.ttk = s.ttk; r.killsHour = s.abatesHora; r.xpHour *= s.abatesHora / site; r.hurt = s.dano; r.quedas = s.quedasHora;
    // Na Outland só valem as Poções Sagradas: o gasto é o que a simulação usou.
    r.healHour = h.region === 'outland' ? s.curasHora * (window.__pk.outland().sacred?.potion?.price || 720) : s.perdidaHora * custoVida;
    r.lootHour = porAbate * s.abatesHora - r.healHour - (r.custoItens || 0) - s.quedasHora * (h.region === 'outland' ? 7500 : 2000);
    return true;
  };
  window.__estimar = (me, uid, agora) => {
    const todos = [...(me.party || []), ...(me.box || [])];
    const original = todos.find(p => p.uid === uid) || me.party?.[0];
    if (!original) return [];
    // Sincronia de Nível (Faixa do Sensei): acima do nível do treinador, luta no nível do treinador e sem Star Sign.
    // Medido no Charizard 228 com treinador 183: dano 0,62x do que o nível 228 daria.
    const poke = original.lv > me.trainer.lv ? { ...original, lv: me.trainer.lv, starSign: 0 } : original;
    const { acessivel, bonus, trava, passe, semente } = window.__pk;
    const extra = bonus(original, me, agora);
    const lista = [], regioes = new Map(), semItens = [], comItens = ['calmaria', 'xtotal'];
    let semFuria = false, semLuta = false;
    const o = window.__pk.outland?.(), nivelItens = o?.sacred ? { treinador: o.sacred.shopLv, pokemon: o.sacred.monLv } : { treinador: 240, pokemon: 200 };
    const podeItens = me.trainer.lv >= nivelItens.treinador && original.lv >= nivelItens.pokemon;
    // O que falta para uma caçada trancada, para a tela explicar.
    const falta = (h, reg) => (reg.portao?.level > me.trainer.lv && reg.portao.by === 'trainer' ? 'Precisa de treinador Nv. ' + reg.portao.level + '.' : passe?.(me, h) || trava?.(me, h.id) || 'Precisa da roupa de Mergulhador (Mergulhadora de Cerulean).');
    for (const h of window.__mapa.hunts) {
      if (h.fish) continue;
      try {
        if (!regioes.has(h.region)) regioes.set(h.region, { id: h.region, total: 0, abertas: 0, falta: null, faltaLv: Infinity, portao: window.__mapa.regions.find(r => r.id === h.region)?.gate });
        const reg = regioes.get(h.region);
        reg.total++;
        if (!acessivel(h, me, window.__mapa) || trava?.(me, h.id)) {
          if (h.recLv < reg.faltaLv) { reg.faltaLv = h.recLv; reg.falta = falta(h, reg); }
          continue;
        }
        reg.abertas++;
        // Na Outland, a conta supõe sempre a Calmaria e o X Total ligados (pedido do usuário), se o nível deixar usar.
        const outland = h.region === 'outland', itens = outland && podeItens ? comItens : semItens;
        const r = window.__cacada(poke, h, me.trainer.lv, extra, itens);
        // Sem os números da Outland, não indicar nada de lá é melhor do que indicar caçada que mata o Pokémon.
        if (!r) { semFuria = true; continue; }
        if (!window.__simular(poke, h, r, itens)) semLuta = true;
        r.xpHour *= semente?.(original, h.region) ?? 1;
        // A conta do jogo trata as Megas de Orre como a forma comum: a estimativa sai otimista.
        lista.push({ itens, custoItens: r.custoItens, pocoes: outland && podeItens ? r.healHour / (o.sacred?.potion?.price || 720) : null, id: h.id, regiao: h.region, otimista: !!h.form, nome: h.name, dex: h.main, niveis: h.levels, recLv: h.recLv, ttk: r.ttk, dano: r.hurt, quedas: r.quedas || 0, abatesHora: r.killsHour, xpHora: r.xpHour, lootHora: r.lootHour });
      } catch (e) { window.__erro = String(e.stack || e); }
    }
    return { lista, bonusXp: extra?.xp, semTravas: !trava, semFuria, semLuta, regioes: [...regioes.values()].map(({ id, total, abertas, falta }) => ({ id, total, abertas, falta })) };
  };
`;

let janela = null;
let pronta = null;

// Pasta dos sprites do próprio jogo. O número da versão muda; ao abrir o cálculo, vale o do código atual.
let arte = 'https://pokeafk.io/v/f7294f173c/assets/mon/front/';

async function abrir() {
  const win = new BrowserWindow({ show: false, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, partition: 'calculo-de-cacadas' } });
  janela = win;
  win.webContents.setAudioMuted(true);
  win.on('closed', () => { if (janela === win) { janela = null; pronta = null; } });
  await win.loadURL('about:blank');
  let modulo = null;
  await interceptar(win, (fonte, caminho) => {
    const extra = exportarFuncoes(fonte);
    if (extra) modulo = caminho;
    return (extra || '') + exportarTimes(fonte);
  });
  await win.loadURL('https://pokeafk.io/');

  // O arquivo do jogo só é baixado depois do login; aqui ele é importado direto, para ter as funções.
  const achou = await win.webContents.executeJavaScript(`(async () => {
    const texto = async u => (await fetch(u)).text();
    const vistos = new Set(), fila = [new URL(document.querySelector('script[type=module]').src).pathname];
    while (fila.length && vistos.size < 60 && !globalThis.__pk) {
      const a = fila.shift();
      if (vistos.has(a)) continue;
      vistos.add(a);
      const fonte = await texto(a);
      const pasta = /\\/v\\/[0-9a-f]+\\/assets\\/mon\\/front\\//.exec(fonte);
      if (pasta) window.__arte = pasta[0];
      if (fonte.includes('return{ttk:')) { try { await import(a); } catch {} }
      for (const m of fonte.matchAll(/(?:from|import\\()"\\.\\/([^"]+\\.js)"/g)) if (!/^(de|en|es|fr|it|zh-CN)-/.test(m[1])) fila.push('/assets/' + m[1]);
    }
    if (!globalThis.__pk) return false;
    window.__mapa = await globalThis.__pk.mapa({ maps: {} });
    return window.__mapa.hunts.length > 0;
  })()`);
  if (!achou) throw new Error(modulo ? 'o mapa de caçadas não carregou' : 'o cálculo do jogo mudou de formato');
  await win.webContents.executeJavaScript(PAGINA + '; true');
  await win.webContents.executeJavaScript('window.__tabelas().then(() => true, () => false)');
  const pasta = await win.webContents.executeJavaScript('window.__arte || null');
  if (pasta) arte = 'https://pokeafk.io' + pasta;
}

// Devolve a estimativa de cada caçada liberada para o Pokémon `uid` da conta `me` e o bônus de XP dele.
async function estimar(me, uid) {
  if (!pronta) pronta = abrir().catch((e) => { fechar(); throw e; });
  await pronta;
  return janela.webContents.executeJavaScript(`window.__estimar(${JSON.stringify(me)}, ${JSON.stringify(uid)}, ${Date.now()})`);
}

// Roda um trecho na janela do jogo (abre se preciso). Fecha sozinha depois de um tempo sem uso.
let ociosa = null;
async function rodar(codigo) {
  clearTimeout(ociosa);
  if (!pronta) pronta = abrir().catch((e) => { fechar(); throw e; });
  await pronta;
  try { return await janela.webContents.executeJavaScript(codigo); }
  finally { clearTimeout(ociosa); ociosa = setTimeout(fechar, 2 * 60000); }
}

function fechar() {
  const win = janela;
  janela = null; pronta = null;
  if (win && !win.isDestroyed()) win.destroy();
}

// "Sem demorar muito para matar" e sem arriscar o Pokémon: os mesmos limites que o jogo usa para indicar.
const MAX_SEGUNDOS = 14;
const MAX_DANO = 0.25;   // parte da vida perdida por abate
const MAX_QUEDAS = 2;    // desmaios por hora na simulação
// Na Outland o desmaio custa só 7 s e um Reviver Sagrado, já descontados: a caçada compensa mesmo caindo. O limite separa o que o
// usuário farma bem (Hitmonchan: 16/h na conta, 24/h real) do que não dá (Pupitar: 97/h; Magnemite com o Tyranitar 242: 42/h).
const MAX_QUEDAS_OUTLAND = 25;
// Numa caçada testada, o XP/h real já inclui o tempo perdido com desmaios.
const aguenta = (h) => h.testada || h.dano <= MAX_DANO && !(h.quedas > (h.regiao === 'outland' ? MAX_QUEDAS_OUTLAND : MAX_QUEDAS));

function escolher(lista) {
  const boas = lista.filter(h => h.ttk <= MAX_SEGUNDOS && aguenta(h));
  if (!boas.length) return null;
  const maior = (nota) => boas.reduce((a, b) => (nota(b) > nota(a) ? b : a));
  const xp = maior(h => h.xpHora), dinheiro = maior(h => h.lootHora);
  const parte = (v, max) => (max > 0 ? Math.max(0, v) / max : 0);
  return { xp, dinheiro, ambos: maior(h => parte(h.xpHora, xp.xpHora) + parte(h.lootHora, dinheiro.lootHora)) };
}

// Linhas da tabela completa: as que este Pokémon aguenta, juntando as primeiras de cada ordenação.
const DANO_TABELA = 0.5;
const POR_ORDEM = 15;
const POR_REGIAO = 10;   // o mesmo, em cada região, para o filtro da tela
const NIVEIS_ACIMA = 8;   // o próprio jogo não indica caçada mais que isto acima do Pokémon

function tabela(lista, lv) {
  const boas = lista.filter(h => h.ttk <= MAX_SEGUNDOS && h.dano <= DANO_TABELA);
  const linhas = new Set();
  for (const campo of ['xpHora', 'lootHora', 'abatesHora']) {
    const naRegiao = {};
    [...boas].sort((a, b) => b[campo] - a[campo]).forEach((h, i) => {
      naRegiao[h.regiao] = (naRegiao[h.regiao] || 0) + 1;
      if (i < POR_ORDEM || naRegiao[h.regiao] <= POR_REGIAO) linhas.add(h);
    });
  }
  return [...linhas].map(h => ({ ...h, arriscada: !aguenta(h), acima: h.recLv > lv + NIVEIS_ACIMA }));
}

// Compara o ritmo da caçada atual, segundo o Analisador, com a estimativa sem ajuste.
function comparar(lista, sessao) {
  const h = sessao && lista.find(x => x.id === sessao.where);
  if (!h || !(sessao.ms >= 10 * 60000) || !(sessao.kills >= 50) || !(h.abatesHora > 0)) return null;
  const horas = sessao.ms / 3600000;
  const real = { abatesHora: sessao.kills / horas, xpHora: (sessao.monExp || 0) / horas };
  const erro = (previsto, v) => (v > 0 ? previsto / v - 1 : null);
  return {
    nome: h.nome, minutos: sessao.ms / 60000, real, previsto: { abatesHora: h.abatesHora, xpHora: h.xpHora },
    erroAbates: erro(h.abatesHora, real.abatesHora), erroXp: erro(h.xpHora, real.xpHora),
  };
}

// Quanto a caçada de uma sessão rendeu em relação à estimativa dela: { abates, xp }, ou null sem medida que baste.
// Guardar a razão, e não o XP/h, faz o teste valer depois de subir de nível ou de mudar o bônus de XP.
function medir(lista, sessao) {
  const h = sessao && lista.find(x => x.id === sessao.where);
  if (!h || !(sessao.ms >= 10 * 60000) || !(sessao.kills >= 50) || !(h.abatesHora > 0)) return null;
  const limitar = (v, min, max) => Math.min(max, Math.max(min, v));
  const porAbate = (sessao.monExp || 0) / sessao.kills;   // zero quando o Pokémon está no nível máximo
  return {
    abates: limitar(sessao.kills / (sessao.ms / 3600000) / h.abatesHora, 0.1, 3),
    xp: porAbate > 0 && h.xpHora > 0 ? limitar(porAbate / (h.xpHora / h.abatesHora), 0.5, 2.5) : 1,
  };
}

// Aplica os testes: a caçada testada fica com o ritmo real dela; as outras, com o ajuste médio das testadas.
function aplicar(lista, testes = {}) {
  const feitos = lista.map(h => testes[h.id]).filter(Boolean);
  const media = (k, min, max) => Math.min(max, Math.max(min, Math.exp(feitos.reduce((a, t) => a + Math.log(t[k]), 0) / feitos.length)));
  const geral = feitos.length ? { abates: media('abates', 0.6, 1.2), xp: media('xp', 0.5, 2.5) } : { abates: 1, xp: 1 };
  return { medido: feitos.length > 0, lista: lista.map(h => ({ ...ajustar(h, testes[h.id] || geral), testada: !!testes[h.id] })) };
}

const ajustar = (h, f) => ({ ...h, ttk: h.ttk / f.abates, xpHora: h.xpHora * f.abates * f.xp, lootHora: (h.lootHora + h.custoItens) * f.abates - h.custoItens, pocoes: h.pocoes && h.pocoes * f.abates, abatesHora: h.abatesHora * f.abates });

module.exports = { arte: () => arte, rodar, estimar, medir, aplicar, escolher, tabela, comparar, fechar, exportarFuncoes, exportarSaldo, interceptar };
