// Aba do VALOR IDLE (valoridle.com.br): 4 contas, em grade 2×2; uma em foco ocupa a tela, com abas no topo.
// Também cuida da barra lateral que troca de jogo. O jogo fora da tela continua aberto e conectado, sem desenhar.
// Nada de automação dentro do jogo: o app só faz o login e o "Jogar" da entrada e depois apenas lê os números.
// Os termos proíbem robôs e limitam a 4 contas por rede.
(() => {
  const URL_VALOR = 'https://valoridle.com.br/';
  const ID_VALOR = 'valoridle';  // prefixo das configurações
  const N_VALOR = 4;             // limite do jogo: 4 contas por rede
  const k = (nome) => `${ID_VALOR}:${nome}`;
  const area = document.getElementById('valor');
  const contas = [];
  let jogo = 'pokeafk';
  let simples = false;
  let foco = null;                // conta em tela cheia (null = grade 2×2)
  const abas = document.getElementById('tabsValor');
  const resumo = document.getElementById('resumoValor');
  const MAX_LOGIN = 3, ESPERA_LOGIN = 45000;   // para de tentar após 3 erros (evita bloquear a conta)

  // Só leitura: em que tela a conta está e, dentro do jogo, os números que o jogo mostra na própria tela.
  // O código do jogo é fechado numa função, então não dá para ler o estado dele direto.
  const OLHAR = `(() => {
    if (document.readyState !== 'complete') return { s: 'loading' };
    const visivel = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const um = (sel) => [...document.querySelectorAll(sel)].find(visivel);
    if (um('#sessOut')) return { s: 'outro' };
    if (um('#ipBlock')) return { s: 'limite' };
    if (um('form[data-f=login]')) return { s: 'out' };
    if (um('[data-ti=play], [data-ti=enter]')) return { s: 'entrar' };
    if (!um('#app')) return { s: 'loading' };
    const t = (sel) => (document.querySelector(sel)?.textContent || '').replace(/\\s+/g, ' ').trim();
    const moedas = [...(document.getElementById('wallet')?.children || [])].map(e => e.textContent.trim()).filter(Boolean);
    return { s: 'in', d: {
      fase: t('#stageInfo'), carteira: moedas.join(' · '),
      expMin: t('#hudLive .xpm b'),
      dps: t('#hudLive span:not(.xpm) b'),
    } };
  })()`;

  // Na tela de entrada, clica em "Jogar" / "Entrar" (a conta já está salva no navegador dela).
  const CONTINUAR = `(() => {
    const b = [...document.querySelectorAll('[data-ti=play], [data-ti=enter]')].find(e => e.getClientRects().length && !e.disabled);
    b?.click();
    return !!b;
  })()`;

  // Preenche a tela de entrada do jogo e clica em "Jogar".
  const preencher = (c) => `(() => {
    const form = [...document.querySelectorAll('form[data-f=login]')].find(f => f.getClientRects().length);
    const email = form?.querySelector('[name=email]'), senha = form?.querySelector('[name=pw]'), botao = form?.querySelector('[type=submit]');
    if (!email || !senha || !botao) return false;
    email.value = ${JSON.stringify(c.email)};
    senha.value = ${JSON.stringify(c.pass)};
    for (const el of [email, senha]) el.dispatchEvent(new Event('input', { bubbles: true }));
    setTimeout(() => botao.click(), 400);
    return true;
  })()`;
  const ESTADOS = {
    loading: ['carregando…', 'load'],
    limite: ['limite de 4 contas na rede', 'warn'],
    outro: ['aberta em outro lugar', 'warn'],
    entrar: ['entrando no jogo…', 'load'],
    out: ['entre na conta', 'warn'],
    in: ['online', 'ok'],
  };

  const fora = () => jogo !== ID_VALOR;

  function setSt(p, texto, cls) {
    if (p.lastSt !== texto) {
      p.lastSt = texto;
      window.registro?.add(`valoridle conta ${p.i + 1}: ${texto}`);
    }
    p.st.className = 'chip st ' + cls;
    p.st.querySelector('.txt').textContent = texto;
    p.st.title = texto;
    p.online = cls === 'ok';
    p.el.classList.toggle('online', p.online);
    p.el.classList.toggle('warn', cls === 'warn');
    refreshHeader();
  }

  async function olhar(p) {
    const wv = p.wv;
    clearTimeout(p.timer);
    if (!wv) return;
    let r = { s: 'loading' };
    try { if (!wv.isLoading()) r = (await wv.executeJavaScript(OLHAR)) || r; } catch {}
    if (p.wv !== wv) return;
    p.dados = r.d || null;
    if (r.s === 'in') p.fails = 0;
    if (r.s === 'out') await entrar(p, wv);
    else if (r.s === 'entrar') { setSt(p, ...ESTADOS.entrar); try { await wv.executeJavaScript(CONTINUAR); } catch {} }
    else setSt(p, ...(ESTADOS[r.s] || ESTADOS.loading));
    if (p.wv !== wv) return;
    desenharResumo();
    clearTimeout(p.timer);
    p.timer = setTimeout(() => olhar(p), r.s === 'loading' ? 3000 : 10000);
  }

  async function entrar(p, wv) {
    const c = cfg.autoLogin ? await window.creds.get(p.credKey) : null;
    if (p.wv !== wv) return;
    if (!c) return setSt(p, cfg.autoLogin ? 'entre na conta · configure a chave' : 'entre na conta', 'warn');
    if (Date.now() - p.lastTry < ESPERA_LOGIN) return;
    if (p.fails >= MAX_LOGIN) return setSt(p, 'login falhou · confira a chave', 'warn');
    p.lastTry = Date.now();
    p.fails++;
    setSt(p, `entrando… (${p.fails}/${MAX_LOGIN})`, 'load');
    try { await wv.executeJavaScript(preencher(c)); } catch {}
  }

  async function marcarChaves() {
    const salvos = await window.creds.emails(ID_VALOR);
    contas.forEach(p => {
      const b = p.el.querySelector('[data-a=key]');
      b.classList.toggle('has', !!salvos[p.i]);
      b.title = salvos[p.i] ? 'Login automático: ' + salvos[p.i] : 'Configurar login automático';
    });
  }

  // ---- Modo simples: um cartão por conta, com o que o jogo já mostra ----
  const texto = (v) => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const linha = (rotulo, v) => `<div class="linha"><span>${rotulo}</span><b>${texto(v || '—')}</b></div>`;
  function desenharResumo() {
    if (!simples) return;
    const cartoes = contas.map(p => {
      const d = p.dados || {};
      const nome = p.el.querySelector('input.name').value;
      return `<div class="cartao"><h3>${texto(nome)}</h3><small>${texto(p.lastSt || '')}</small>` +
        linha('Onde está', d.fase) + linha('Ouro · diamantes', d.carteira) + linha('EXP por minuto', d.expMin) + linha('Dano por segundo', d.dps) + '</div>';
    });
    const html = `<div class="cartao total"><div><small>Contas online</small><b class="v">${contas.filter(p => p.online).length}/${N_VALOR}</b></div></div>` + cartoes.join('');
    if (resumo.innerHTML !== html) resumo.innerHTML = html;
  }

  function ajustarZoom() {
    for (const p of contas) {
      if (!p.wv || !p.pronta) continue;
      try { p.wv.setZoomLevel(p.zoom); } catch {}
    }
  }

  // Tela cheia de uma conta; com null, volta para a grade.
  function telaCheia(p) {
    foco = p;
    area.classList.toggle('solo', !!p);
    contas.forEach(q => {
      q.el.classList.toggle('foco', q === p);
      const b = q.el.querySelector('[data-a=solo]');
      b.innerHTML = q === p ? IC.min : IC.max;
      b.title = q === p ? 'Voltar para a grade' : 'Focar nesta conta';
      aplicarEnergia(q);
    });
    desenharAbas();
  }

  // Abas no topo para trocar de conta sem sair da tela cheia.
  function desenharAbas() {
    abas.style.display = foco ? '' : 'none';
    if (!foco) return;
    const html = naOrdem(contas).map(p => {
      const nome = p.el.querySelector('input.name').value || 'Conta ' + (p.i + 1);
      const cor = p.online ? 'ok' : p.el.classList.contains('warn') ? 'warn' : '';
      return `<button data-conta="${p.i}" class="${p === foco ? 'on' : ''}"><span class="dot ${cor}"></span><span class="tn">${texto(nome)}</span></button>`;
    }).join('') + `<button data-grade title="Voltar para a grade 2×2">${IC.min}Grade 2×2</button>`;
    if (abas.innerHTML !== html) abas.innerHTML = html;
  }
  abas.addEventListener('click', e => {
    if (e.target.closest('[data-grade]')) return telaCheia(null);
    const b = e.target.closest('[data-conta]');
    if (b) telaCheia(contas[Number(b.dataset.conta)]);
  });

  function aplicarEnergia(p) {
    if (!p.wv || !p.pronta) return;
    try {
      window.simples.conta(p.wv.getWebContentsId(), fora() || simples || (!!foco && foco !== p));
      p.wv.setAudioMuted(p.muted || fora());
    } catch {}
  }

  function criar(i) {
    const el = document.createElement('section');
    el.className = 'pane';
    el.innerHTML = `
      <div class="bar">
        <span class="num">${i + 1}</span>
        <input class="name" spellcheck="false" title="Clique para renomear">
        <span class="chip st load"><span class="dot"></span><span class="txt">carregando…</span></span>
        <span class="chip ram" title="Memória usada por esta conta">—</span>
        <span class="spacer"></span>
        <div class="zoom">
          <button class="ib" data-a="zoomout" title="Diminuir zoom">${IC.minus}</button>
          <span class="zv"></span>
          <button class="ib" data-a="zoomin" title="Aumentar zoom">${IC.plus}</button>
        </div>
        <div class="tools">
          <button class="ib" data-a="key" title="Configurar login automático">${IC.key}</button>
          <button class="ib" data-a="mute" title="Som"></button>
          <button class="ib" data-a="reload" title="Recarregar">${IC.reload}</button>
          <button class="ib" data-a="solo" title="Focar nesta conta">${IC.max}</button>
          <span class="sep"></span>
          <button class="ib danger" data-a="power" title="Ligar/desligar esta conta">${IC.power}</button>
        </div>
      </div>`;
    const name = el.querySelector('input.name');
    name.value = store.get(k('nome' + i), 'Conta ' + (i + 1));
    name.onchange = () => { store.set(k('nome' + i), name.value); desenharAbas(); };
    name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); };

    const p = {
      i, el, st: el.querySelector('.st'), wv: null, timer: null, pronta: false, online: false,
      zoom: store.get(k('zoom' + i), -1), muted: store.get(k('mute' + i), false),
      dados: null, fails: 0, lastTry: 0,
      gameId: ID_VALOR, credKey: `${ID_VALOR}:${i}`, rotulo: 'E-mail',
    };
    p.depoisDaChave = () => { p.fails = 0; p.lastTry = 0; marcarChaves(); olhar(p); };
    p.mount = () => {
      const wv = document.createElement('webview');
      wv.setAttribute('partition', `persist:valor${i + 1}`);       // sessão isolada por conta
      wv.setAttribute('allowpopups', '');
      wv.setAttribute('webpreferences', 'backgroundThrottling=no');
      wv.src = URL_VALOR;
      wv.addEventListener('dom-ready', () => { p.pronta = true; aplicarEnergia(p); ajustarZoom(); olhar(p); });
      // Só a página em si: os quadros de dentro (verificação do Google) também "carregam".
      wv.addEventListener('did-start-navigation', e => { if (e.isMainFrame && !e.isInPlace) setSt(p, ...ESTADOS.loading); });
      wv.addEventListener('did-fail-load', e => {
        if (e.errorCode === -3 || !e.isMainFrame) return;
        setSt(p, 'falhou, tentando de novo em 15s', 'warn');
        setTimeout(() => p.wv === wv && wv.reload(), 15000);
      });
      wv.addEventListener('render-process-gone', () => {
        setSt(p, 'travou, recarregando…', 'warn');
        setTimeout(() => p.wv === wv && wv.reload(), 3000);
      });
      el.querySelector('.offmsg')?.remove();
      el.appendChild(wv);
      p.wv = wv; p.pronta = false;
      el.classList.remove('off');
    };
    p.unmount = () => {
      clearTimeout(p.timer);
      p.wv?.remove(); p.wv = null; p.pronta = false; p.dados = null;
      el.classList.add('off');
      const m = document.createElement('div'); m.className = 'offmsg';
      m.innerHTML = `<div class="big">${IC.power}</div><div>Esta conta está desligada</div><button class="btn primary">${IC.power}Ligar conta</button>`;
      m.querySelector('button').onclick = () => ligarConta(p);
      el.appendChild(m);
      setSt(p, 'desligada', '');
    };
    p.refreshMute = () => {
      const b = el.querySelector('[data-a=mute]');
      b.innerHTML = p.muted ? IC.mute : IC.vol;
      b.title = p.muted ? 'Ativar som' : 'Silenciar';
      aplicarEnergia(p);
      refreshHeader();
    };
    p.refreshZoom = () => { el.querySelector('.zv').textContent = Math.round(Math.pow(1.2, p.zoom) * 100) + '%'; };

    el.querySelector('.bar').addEventListener('click', e => {
      const a = e.target.closest('[data-a]')?.dataset.a; if (!a) return;
      if (a === 'key') openCred(p);
      if (a === 'reload') p.wv?.reload();
      if (a === 'mute') { p.muted = !p.muted; store.set(k('mute' + i), p.muted); p.refreshMute(); }
      if (a === 'solo') telaCheia(foco === p ? null : p);
      if (a === 'zoomin' || a === 'zoomout') {
        p.zoom = Math.max(-4, Math.min(3, p.zoom + (a === 'zoomin' ? 0.5 : -0.5)));
        store.set(k('zoom' + i), p.zoom); p.refreshZoom(); ajustarZoom();
      }
      if (a === 'power') {
        if (!p.wv) ligarConta(p);
        else { store.set(k('on' + i), false); p.unmount(); }
      }
    });

    area.appendChild(el);
    contas.push(p);
    p.refreshZoom();
    p.refreshMute();
    store.get(k('on' + i), true) && !jogoDesligado(ID_VALOR) ? p.mount() : p.unmount();
  }

  // ---- Ligar e desligar um jogo inteiro (botão direito na barra lateral) ----
  // Desligar fecha as páginas das contas; o liga/desliga de cada conta é guardado à parte.
  function jogoDesligado(j) { return !!store.get('desligado:' + j, false); }
  function ligarConta(p) {
    store.set(k('on' + p.i), true);
    if (jogoDesligado(ID_VALOR)) ligarJogo(ID_VALOR, true); else p.mount();
  }
  function marcarJogos() {
    document.querySelectorAll('[data-jogo]').forEach(b => {
      const off = jogoDesligado(b.dataset.jogo);
      b.classList.toggle('desligado', off);
      b.title = `${b.dataset.jogo === ID_VALOR ? 'VALOR IDLE' : 'PokeAFK'}${off ? ' (desligado)' : ''}: botão direito para ${off ? 'ligar' : 'desligar'}`;
    });
  }
  function ligarJogo(j, ligar) {
    store.set('desligado:' + j, !ligar);
    const lista = j === ID_VALOR ? contas : panes;
    const chave = (p) => j === ID_VALOR ? k('on' + p.i) : key('on' + p.i);
    for (const p of lista) {
      if (!ligar && p.wv) p.unmount();
      if (ligar && !p.wv && store.get(chave(p), true)) p.mount();
    }
    if (ligar && j === ID_VALOR) abrirContas();
    marcarJogos();
    desenharResumo();
    refreshHeader();
  }

  const menu = document.getElementById('menuJogo');
  const item = menu.querySelector('button');
  const fecharMenu = () => { menu.hidden = true; };
  document.querySelectorAll('[data-jogo]').forEach(b => b.addEventListener('contextmenu', e => {
    e.preventDefault();
    const j = b.dataset.jogo, off = jogoDesligado(j);
    item.innerHTML = IC.power + `${off ? 'Ligar' : 'Desligar'} contas do ${j === ID_VALOR ? 'VALOR IDLE' : 'PokeAFK'}`;
    item.onclick = () => { fecharMenu(); ligarJogo(j, off); };
    const r = b.getBoundingClientRect();
    menu.style.left = r.right + 6 + 'px';
    menu.style.top = r.top + 8 + 'px';
    menu.hidden = false;
  }));
  document.addEventListener('pointerdown', e => { if (!menu.contains(e.target)) fecharMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharMenu(); });
  window.addEventListener('blur', fecharMenu);   // clique dentro de uma conta

  // As contas só são abertas depois que a aba do VALOR IDLE for usada pela primeira vez.
  function abrirContas() {
    if (contas.length) return;
    store.set(k('usado'), true);
    for (let i = 0; i < N_VALOR; i++) criar(i);
    ativarTroca(area, () => contas, k('ordem'));
    marcarChaves();
  }

  function setJogo(novo) {
    jogo = novo === ID_VALOR ? ID_VALOR : 'pokeafk';
    store.set('jogo', jogo);
    document.body.classList.toggle('jogo-valor', jogo === ID_VALOR);
    document.querySelectorAll('[data-jogo]').forEach(b => b.classList.toggle('on', b.dataset.jogo === jogo));
    if (jogo === ID_VALOR) abrirContas();
    contas.forEach(aplicarEnergia);
    aplicarEnergiaAfk();
    refreshHeader();
    rotuloSimples();
    desenharResumo();
    ajustarZoom();
  }

  document.querySelectorAll('[data-jogo]').forEach(b => b.onclick = () => setJogo(b.dataset.jogo));
  
  window.valorIdle = {
    ativo: () => jogo === ID_VALOR,
    ligarJogo,
    emSimples: () => simples,
    alternarSimples() {
      simples = !simples;
      document.body.classList.toggle('valor-simples', simples);
      contas.forEach(aplicarEnergia);
      desenharResumo();
      
    },
    contas: () => contas,
    cabecalho() {
      const n = contas.filter(p => p.online).length;
      document.getElementById('onlineTxt').textContent = `${n}/${N_VALOR} online`;
      document.getElementById('onlineChip').classList.toggle('live', n > 0);
      const algumSom = contas.some(p => !p.muted);
      muteAllBtn.innerHTML = algumSom ? IC.vol : IC.mute;
      muteAllBtn.title = algumSom ? 'Mutar todas' : 'Ativar som de todas';
      muteAllBtn.classList.toggle('active', !algumSom);
      desenharAbas();
    },
    recarregar: () => contas.forEach(p => p.wv?.reload()),
    mutar() {
      const algumSom = contas.some(p => !p.muted);
      contas.forEach(p => { p.muted = algumSom; store.set(k('mute' + p.i), p.muted); p.refreshMute(); });
    },
  };

  // ---- Otimizador (painel à esquerda; as 4 contas ficam à direita) ----
  // Só lê o save de cada conta, pelo processo principal, que confere a sessão de cada uma.
  const otimPainel = document.getElementById('otimPainel');
  const otimQuadro = otimPainel.querySelector('iframe');
  const otimBtn = document.getElementById('otimBtn');
  const nomesContas = () => [0, 1, 2, 3].map(i => contas[i]?.el.querySelector('input.name').value || 'Conta ' + (i + 1));
  const idsContas = () => [0, 1, 2, 3].map(i => {
    const p = contas[i];
    try { return p?.wv && p.pronta ? p.wv.getWebContentsId() : null; } catch { return null; }
  });
  const ordemContas = () => contas.length ? naOrdem(contas).map(p => p.i) : [0, 1, 2, 3];
  const mandarOtim = (dados) => otimQuadro.contentWindow?.postMessage(dados, '*');
  async function lerSaves() {
    if (!window.valorOtim) return;
    const telas = [0, 1, 2, 3].map(i => contas[i]?.dados || null);
    mandarOtim({ contas: await window.valorOtim.lerSaves(idsContas(), telas), nomes: nomesContas(), ordem: ordemContas() });
  }
  function mostrarOtim(abrir) {
    otimPainel.hidden = !abrir;
    otimBtn.classList.toggle('active', abrir);
    store.set(k('otimizador'), abrir);
    if (abrir) lerSaves();
  }
  otimBtn.onclick = () => mostrarOtim(otimPainel.hidden);
  window.addEventListener('message', e => {
    if (e.source !== otimQuadro.contentWindow) return;
    const { fazer } = e.data || {};
    if (fazer === 'fechar') mostrarOtim(false);
    if (fazer === 'lerSaves' || (fazer === 'pronto' && !otimPainel.hidden)) lerSaves();
    const conta = e.data?.conta;
    if (!window.valorOtim || !Number.isInteger(conta)) return;
    if (fazer === 'otimizar') window.valorOtim.otimizar(conta, e.data.opc).then(r => { if (!r.ok) mandarOtim({ otim: { conta, o: { rodando: false, erro: r.erro } } }); });
    if (fazer === 'cancelar') window.valorOtim.cancelar(conta);
    if (fazer === 'analisar') window.valorOtim.analisar(conta, e.data.modo).then(r => mandarOtim({ analise: { conta, r } }));
  });
  window.valorOtim?.aoOtim((conta, o) => mandarOtim({ otim: { conta, o } }));
  // Com o painel aberto, relê a cada minuto (o jogo grava o save sozinho de tempos em tempos).
  setInterval(() => { if (!otimPainel.hidden) lerSaves(); }, 60000);
  if (store.get(k('usado'), false)) abrirContas();
  // Trocou contas de lugar na grade: o painel segue a mesma ordem (de cima para baixo).
  area.addEventListener('ordem', () => mandarOtim({ ordem: ordemContas() }));
  if (store.get(k('otimizador'), false)) mostrarOtim(true);
  setJogo(store.get('jogo', 'pokeafk'));
  marcarJogos();
})();
