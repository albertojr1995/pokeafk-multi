// Aba do Pokémoon Idle (idlepokemoon.com.br): 3 contas, uma grande à esquerda e duas miniaturas à direita.
// Também cuida da barra lateral que troca de jogo. O jogo fora da tela continua aberto e conectado, sem desenhar.
// Nada de automação dentro do jogo: o app só preenche o login antes de entrar e depois apenas lê os números.
(() => {
  const URL_LUA = 'https://idlepokemoon.com.br/play';
  const ID_LUA = 'pokemoon';      // prefixo das configurações
  const N_LUA = 3;                // limite do jogo: 3 contas ao mesmo tempo
  const k = (nome) => `${ID_LUA}:${nome}`;
  const area = document.getElementById('moon');
  const luas = [];
  let grande = Math.min(N_LUA - 1, Math.max(0, Number(store.get(k('grande'), 0)) || 0));
  let jogo = 'pokeafk';
  let simples = false;
  let foco = null;                // conta em tela cheia (null = uma grande e duas miniaturas)
  const abas = document.getElementById('tabsLua');
  const resumo = document.getElementById('resumoLua');
  const MAX_LOGIN = 3, ESPERA_LOGIN = 45000;   // para de tentar após 3 erros (evita bloquear a conta)

  // Só leitura: em que tela a conta está e, dentro do jogo, os números que o próprio jogo já tem.
  const OLHAR = `(() => {
    if (document.readyState !== 'complete') return { s: 'loading' };
    const aparece = (id) => { const e = document.getElementById(id); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    if (aparece('dev-limit')) return { s: 'limite' };
    if (aparece('mfa-overlay')) return { s: 'codigo' };
    if (aparece('lq-pos')) return { s: 'fila' };
    if (aparece('login')) return { s: 'out' };
    const e = window.IPM_ESTADO && window.IPM_ESTADO();
    if (!e || !e.player) return { s: 'loading' };
    if (typeof gameState !== 'undefined' && gameState.wsOK === false) return { s: 'recon' };
    const n = (v) => Number.isFinite(Number(v)) && v !== null && v !== '' ? Number(v) : null;
    const d = { nome: String(e.player.name || ''), nivel: n(e.player.level), dinheiro: n(e.player.gold), capturas: n(e.player.catches) };
    try {
      if (e.hunt && window.HuntAnalise) {
        const c = window.HuntAnalise.contas(e.hunt);
        d.tempo = n(c.secs); d.abates = n(e.hunt.kills); d.xpH = n(c.porH(Number(e.hunt.xp) || 0)); d.saldoH = n(c.porH(c.saldo));
      }
    } catch {}
    return { s: 'in', d };
  })()`;

  // Preenche a tela de entrada do jogo e clica em "Entrar". A verificação anti-robô é do usuário.
  const preencher = (c) => `(() => {
    const nome = document.getElementById('li-name'), senha = document.getElementById('li-pass'), botao = document.getElementById('btn-login');
    if (!nome || !senha || !botao) return false;
    document.getElementById('li-tab-login')?.click();
    nome.value = ${JSON.stringify(c.email)};
    senha.value = ${JSON.stringify(c.pass)};
    for (const el of [nome, senha]) el.dispatchEvent(new Event('input', { bubbles: true }));
    setTimeout(() => botao.click(), 400);
    return true;
  })()`;
  const ESTADOS = {
    loading: ['carregando…', 'load'],
    limite: ['limite de 3 contas', 'warn'],
    codigo: ['digite o código de verificação', 'warn'],
    fila: ['na fila do servidor', 'load'],
    out: ['entre na conta', 'warn'],
    recon: ['reconectando…', 'warn'],
    in: ['online', 'ok'],
  };

  const fora = () => jogo !== ID_LUA;

  function setSt(p, texto, cls) {
    if (p.lastSt !== texto) {
      p.lastSt = texto;
      window.registro?.add(`pokemoon conta ${p.i + 1}: ${texto}`);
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
    const salvos = await window.creds.emails(ID_LUA);
    luas.forEach(p => {
      const b = p.el.querySelector('[data-a=key]');
      b.classList.toggle('has', !!salvos[p.i]);
      b.title = salvos[p.i] ? 'Login automático: ' + salvos[p.i] : 'Configurar login automático';
    });
  }

  // ---- Modo simples: um cartão por conta, com o que o jogo já mostra ----
  const texto = (v) => String(v).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
  const num = (v) => v == null ? '—' : Math.round(v).toLocaleString('pt-BR');
  const tempo = (s) => s == null ? '—' : `${Math.floor(s / 3600)}h${String(Math.floor(s % 3600 / 60)).padStart(2, '0')}`;
  const linha = (rotulo, v) => `<div class="linha"><span>${rotulo}</span><b>${v}</b></div>`;
  const soma = (campo) => {
    const v = luas.map(p => p.dados?.[campo]).filter(x => x != null);
    return v.length ? v.reduce((a, b) => a + b, 0) : null;
  };
  function desenharResumo() {
    if (!simples) return;
    const total = [['Contas online', `${luas.filter(p => p.online).length}/${N_LUA}`], ['Dinheiro', num(soma('dinheiro'))], ['XP por hora', num(soma('xpH'))],
      ['Saldo por hora', num(soma('saldoH'))], ['Abates na sessão', num(soma('abates'))]];
    const cartoes = luas.map(p => {
      const d = p.dados || {};
      const nome = p.el.querySelector('input.name').value;
      return `<div class="cartao"><h3>${texto(nome)}</h3><small>${texto(p.lastSt || '')}${d.nome ? ' · ' + texto(d.nome) : ''}</small>` +
        linha('Nível do treinador', num(d.nivel)) + linha('Dinheiro', num(d.dinheiro)) + linha('Capturas', num(d.capturas)) +
        linha('Tempo de caça', tempo(d.tempo)) + linha('Abates', num(d.abates)) + linha('XP por hora', num(d.xpH)) + linha('Saldo por hora', num(d.saldoH)) + '</div>';
    });
    const html = `<div class="cartao total">${total.map(([r, v]) => `<div><small>${r}</small><b class="v">${v}</b></div>`).join('')}</div>` + cartoes.join('');
    if (resumo.innerHTML !== html) resumo.innerHTML = html;
  }

  // A grande (ou a em tela cheia) usa o zoom escolhido; as miniaturas encolhem na proporção, para mostrar a mesma tela.
  function ajustarZoom() {
    const g = luas[grande];
    if (!g) return;
    const base = Math.pow(1.2, g.zoom);
    for (const p of luas) {
      if (!p.wv || !p.pronta) continue;
      let f = Math.pow(1.2, p.zoom);
      if (p !== g && !foco) {
        const razao = g.wv && g.wv.clientWidth ? Math.min(p.wv.clientWidth / g.wv.clientWidth, p.wv.clientHeight / g.wv.clientHeight) : 0.45;
        f = base * razao;
      }
      try { p.wv.setZoomFactor(Math.max(0.25, Math.min(3, f))); } catch {}
    }
  }

  function aumentar(i) {
    grande = i; store.set(k('grande'), i);
    luas.forEach(p => p.el.classList.toggle('grande', p.i === i));
    setTimeout(ajustarZoom, 60);
  }

  // Tela cheia de uma conta; com null, volta para a grande e as duas miniaturas.
  function telaCheia(p) {
    foco = p;
    if (p) aumentar(p.i);
    area.classList.toggle('solo', !!p);
    luas.forEach(q => {
      q.el.classList.toggle('foco', q === p);
      const b = q.el.querySelector('[data-a=solo]');
      b.innerHTML = q === p ? IC.min : IC.max;
      b.title = q === p ? 'Voltar para todas' : 'Focar nesta conta';
      aplicarEnergia(q);
    });
    desenharAbas();
    setTimeout(ajustarZoom, 60);
  }

  // Abas no topo para trocar de conta sem sair da tela cheia.
  function desenharAbas() {
    abas.style.display = foco ? '' : 'none';
    if (!foco) return;
    const html = luas.map(p => {
      const nome = p.el.querySelector('input.name').value || 'Conta ' + (p.i + 1);
      const cor = p.online ? 'ok' : p.el.classList.contains('warn') ? 'warn' : '';
      return `<button data-lua="${p.i}" class="${p === foco ? 'on' : ''}"><span class="dot ${cor}"></span><span class="tn">${texto(nome)}</span></button>`;
    }).join('');
    if (abas.innerHTML !== html) abas.innerHTML = html;
  }
  abas.addEventListener('click', e => {
    const b = e.target.closest('[data-lua]');
    if (b) telaCheia(luas[Number(b.dataset.lua)]);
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
    el.className = 'pane' + (i === grande ? ' grande' : '');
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
      </div>
      <button class="capa" title="Clique para deixar esta conta grande"></button>`;
    const name = el.querySelector('input.name');
    name.value = store.get(k('nome' + i), 'Conta ' + (i + 1));
    name.onchange = () => { store.set(k('nome' + i), name.value); desenharAbas(); };
    name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); };
    el.querySelector('.capa').onclick = () => aumentar(i);

    const p = {
      i, el, st: el.querySelector('.st'), wv: null, timer: null, pronta: false, online: false,
      zoom: store.get(k('zoom' + i), -1), muted: store.get(k('mute' + i), false),
      dados: null, fails: 0, lastTry: 0,
      gameId: ID_LUA, credKey: `${ID_LUA}:${i}`, rotulo: 'Nome do treinador',
    };
    p.depoisDaChave = () => { p.fails = 0; p.lastTry = 0; marcarChaves(); olhar(p); };
    p.mount = () => {
      const wv = document.createElement('webview');
      wv.setAttribute('partition', `persist:lua${i + 1}`);       // sessão isolada por conta
      wv.setAttribute('allowpopups', '');
      wv.setAttribute('webpreferences', 'backgroundThrottling=no');
      wv.src = URL_LUA;
      wv.addEventListener('dom-ready', () => { p.pronta = true; aplicarEnergia(p); ajustarZoom(); olhar(p); });
      // Só a página em si: os quadros de dentro (verificação anti-robô) também "carregam".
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
    luas.push(p);
    p.refreshZoom();
    p.refreshMute();
    store.get(k('on' + i), true) && !jogoDesligado(ID_LUA) ? p.mount() : p.unmount();
  }

  // ---- Ligar e desligar um jogo inteiro (botão direito na barra lateral) ----
  // Desligar fecha as páginas das contas; o liga/desliga de cada conta é guardado à parte.
  function jogoDesligado(j) { return !!store.get('desligado:' + j, false); }
  function ligarConta(p) {
    store.set(k('on' + p.i), true);
    if (jogoDesligado(ID_LUA)) ligarJogo(ID_LUA, true); else p.mount();
  }
  function marcarJogos() {
    document.querySelectorAll('[data-jogo]').forEach(b => {
      const off = jogoDesligado(b.dataset.jogo);
      b.classList.toggle('desligado', off);
      b.title = `${b.dataset.jogo === ID_LUA ? 'Pokémoon Idle' : 'PokeAFK'}${off ? ' (desligado)' : ''}: botão direito para ${off ? 'ligar' : 'desligar'}`;
    });
  }
  function ligarJogo(j, ligar) {
    store.set('desligado:' + j, !ligar);
    const lista = j === ID_LUA ? luas : panes;
    const chave = (p) => j === ID_LUA ? k('on' + p.i) : key('on' + p.i);
    for (const p of lista) {
      if (!ligar && p.wv) p.unmount();
      if (ligar && !p.wv && store.get(chave(p), true)) p.mount();
    }
    if (ligar && j === ID_LUA) abrirContas();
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
    item.innerHTML = IC.power + `${off ? 'Ligar' : 'Desligar'} contas do ${j === ID_LUA ? 'Pokémoon' : 'PokeAFK'}`;
    item.onclick = () => { fecharMenu(); ligarJogo(j, off); };
    const r = b.getBoundingClientRect();
    menu.style.left = r.right + 6 + 'px';
    menu.style.top = r.top + 8 + 'px';
    menu.hidden = false;
  }));
  document.addEventListener('pointerdown', e => { if (!menu.contains(e.target)) fecharMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharMenu(); });
  window.addEventListener('blur', fecharMenu);   // clique dentro de uma conta

  // As contas só são abertas depois que a aba do Pokémoon for usada pela primeira vez.
  function abrirContas() {
    if (luas.length) return;
    store.set(k('usado'), true);
    for (let i = 0; i < N_LUA; i++) criar(i);
    marcarChaves();
  }

  function setJogo(novo) {
    jogo = novo === ID_LUA ? ID_LUA : 'pokeafk';
    store.set('jogo', jogo);
    document.body.classList.toggle('jogo-lua', jogo === ID_LUA);
    document.querySelectorAll('[data-jogo]').forEach(b => b.classList.toggle('on', b.dataset.jogo === jogo));
    if (jogo === ID_LUA) abrirContas();
    luas.forEach(aplicarEnergia);
    aplicarEnergiaAfk();
    refreshHeader();
    rotuloSimples();
    desenharResumo();
    setTimeout(ajustarZoom, 60);
  }

  document.querySelectorAll('[data-jogo]').forEach(b => b.onclick = () => setJogo(b.dataset.jogo));
  new ResizeObserver(() => { clearTimeout(area.t); area.t = setTimeout(ajustarZoom, 150); }).observe(area);

  window.lua = {
    ativo: () => jogo === ID_LUA,
    ligarJogo,
    emSimples: () => simples,
    alternarSimples() {
      simples = !simples;
      document.body.classList.toggle('lua-simples', simples);
      luas.forEach(aplicarEnergia);
      desenharResumo();
      if (!simples) setTimeout(ajustarZoom, 60);
    },
    contas: () => luas,
    cabecalho() {
      const n = luas.filter(p => p.online).length;
      document.getElementById('onlineTxt').textContent = `${n}/${N_LUA} online`;
      document.getElementById('onlineChip').classList.toggle('live', n > 0);
      const algumSom = luas.some(p => !p.muted);
      muteAllBtn.innerHTML = algumSom ? IC.vol : IC.mute;
      muteAllBtn.title = algumSom ? 'Mutar todas' : 'Ativar som de todas';
      muteAllBtn.classList.toggle('active', !algumSom);
      desenharAbas();
    },
    recarregar: () => luas.forEach(p => p.wv?.reload()),
    mutar() {
      const algumSom = luas.some(p => !p.muted);
      luas.forEach(p => { p.muted = algumSom; store.set(k('mute' + p.i), p.muted); p.refreshMute(); });
    },
  };

  if (store.get(k('usado'), false)) abrirContas();
  setJogo(store.get('jogo', 'pokeafk'));
  marcarJogos();
})();
