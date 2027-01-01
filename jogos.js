// Jogos além do PokeAFK: VALOR IDLE (valoridle.com.br) e PokeIdle (pokeidle.io), todos no mesmo molde (`criarJogo`):
// 4 contas em grade 2×2; uma em foco ocupa a tela. Também cuida da barra lateral: trocar de jogo, ligar e desligar,
// minimizar e mudar a ordem. O jogo fora da tela continua aberto e conectado, sem desenhar.
// Nada de automação dentro dos jogos: o app só entra na conta (VALOR IDLE) e depois apenas lê a tela.
// Os dois jogos proíbem robôs e limitam a 4 contas.
(() => {
  const N_CONTAS = 4;
  const palco = document.querySelector('.palco'), resumo = document.getElementById('resumoJogo');
  const MAX_LOGIN = 3, ESPERA_LOGIN = 45000;   // para de tentar após 3 erros (evita bloquear a conta)
  let atual = 'pokeafk';

  // VALOR IDLE. Só leitura: em que tela a conta está e, dentro do jogo, os números que o jogo mostra na própria tela.
  // O código do jogo é fechado numa função, então não dá para ler o estado dele direto.
  const OLHAR_VALOR = `(() => {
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
  const CONTINUAR_VALOR = `(() => {
    const b = [...document.querySelectorAll('[data-ti=play], [data-ti=enter]')].find(e => e.getClientRects().length && !e.disabled);
    b?.click();
    return !!b;
  })()`;

  // Preenche a tela de entrada do jogo e clica em "Jogar".
  const preencherValor = (c) => `(() => {
    const form = [...document.querySelectorAll('form[data-f=login]')].find(f => f.getClientRects().length);
    const email = form?.querySelector('[name=email]'), senha = form?.querySelector('[name=pw]'), botao = form?.querySelector('[type=submit]');
    if (!email || !senha || !botao) return false;
    email.value = ${JSON.stringify(c.email)};
    senha.value = ${JSON.stringify(c.pass)};
    for (const el of [email, senha]) el.dispatchEvent(new Event('input', { bubbles: true }));
    setTimeout(() => botao.click(), 400);
    return true;
  })()`;

  // PokeIdle. Só leitura: se a conta está na tela de entrada ou no jogo.
  const OLHAR_POKEIDLE = `(() => {
    if (!/(^|\\.)pokeidle\\.io$/.test(location.hostname)) return { s: 'out' };   // entrando por Google ou Discord
    if (document.readyState !== 'complete') return { s: 'loading' };
    const visivel = (sel) => { const e = document.querySelector(sel); return !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden'; };
    if (visivel('#sessao-tomada')) return { s: 'outro' };
    if (visivel('#desafio-humano')) return { s: 'humano' };
    if (visivel('#app')) return { s: 'in' };
    if (visivel('#portal')) return { s: 'out' };
    return { s: 'loading' };
  })()`;

  // `preencher` existe só onde o app pode fazer o login. No PokeIdle não: a entrada tem verificação de humano
  // (Cloudflare), que é do usuário. Ele entra uma vez em cada conta e a sessão fica guardada.
  const DEFS = [
    {
      id: 'valoridle', url: 'https://valoridle.com.br/', particao: 'valor', olhar: OLHAR_VALOR, continuar: CONTINUAR_VALOR, preencher: preencherValor,
      numeros: [['Onde está', 'fase'], ['Ouro · diamantes', 'carteira'], ['EXP por minuto', 'expMin'], ['Dano por segundo', 'dps']],
    },
    { id: 'pokeidle', url: 'https://pokeidle.io/app', particao: 'pokeidle', olhar: OLHAR_POKEIDLE, numeros: [] },
  ];

  const ESTADOS = {
    loading: ['carregando…', 'load'],
    limite: ['limite de 4 contas na rede', 'warn'],
    outro: ['aberta em outro lugar', 'warn'],
    humano: ['o jogo pede: confirme que é humano', 'warn'],
    entrar: ['entrando no jogo…', 'load'],
    out: ['entre na conta', 'warn'],
    in: ['online', 'ok'],
  };

  // ======================== Molde de um jogo ========================
  function criarJogo(def) {
    const k = (nome) => `${def.id}:${nome}`;
    const area = document.createElement('main');
    area.id = 'area-' + def.id;
    area.className = 'grid extra';
    palco.insertBefore(area, resumo);
    area.addEventListener('ordem', marcarAtalhos);
    const contas = [];
    let simples = false;
    let foco = null;                // conta em tela cheia (null = grade 2×2)
    const fora = () => atual !== def.id;

    function setSt(p, texto, cls) {
      if (p.lastSt !== texto) {
        p.lastSt = texto;
        window.registro?.add(`${def.id} conta ${p.i + 1}: ${texto}`);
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
      try { if (!wv.isLoading()) r = (await wv.executeJavaScript(def.olhar)) || r; } catch {}
      if (p.wv !== wv) return;
      p.dados = r.d || null;
      if (r.s === 'in') p.fails = 0;
      if (r.s === 'out') await entrar(p, wv);
      else if (r.s === 'entrar') { setSt(p, ...ESTADOS.entrar); try { await wv.executeJavaScript(def.continuar); } catch {} }
      else setSt(p, ...(ESTADOS[r.s] || ESTADOS.loading));
      if (p.wv !== wv) return;
      desenharResumo();
      clearTimeout(p.timer);
      p.timer = setTimeout(() => olhar(p), r.s === 'loading' ? 3000 : 10000);
    }

    async function entrar(p, wv) {
      if (!def.preencher) return setSt(p, ...ESTADOS.out);
      const c = cfg.autoLogin ? await window.creds.get(p.credKey) : null;
      if (p.wv !== wv) return;
      if (!c) return setSt(p, cfg.autoLogin ? 'entre na conta · configure a chave' : 'entre na conta', 'warn');
      if (Date.now() - p.lastTry < ESPERA_LOGIN) return;
      if (p.fails >= MAX_LOGIN) return setSt(p, 'login falhou · confira a chave', 'warn');
      p.lastTry = Date.now();
      p.fails++;
      setSt(p, `entrando… (${p.fails}/${MAX_LOGIN})`, 'load');
      try { await wv.executeJavaScript(def.preencher(c)); } catch {}
    }

    async function marcarChaves() {
      if (!def.preencher) return;
      const salvos = await window.creds.emails(def.id);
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
      if (!simples || fora()) return;
      const cartoes = contas.map(p => {
        const d = p.dados || {};
        const nome = p.el.querySelector('input.name').value;
        return `<div class="cartao${p.online ? ' on' : ''}"><h3>${texto(nome)}</h3><small>${texto(p.lastSt || '')}</small><div class="dados">` +
          def.numeros.map(([rotulo, campo]) => linha(rotulo, d[campo])).join('') + '</div></div>';
      });
      const html = `<div class="cartao total"><div><small>Contas online</small><b class="v">${contas.filter(p => p.online).length}/${N_CONTAS}</b></div></div>` + cartoes.join('');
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
      marcarAtalhos();
    }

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
          ${BOTOES_NAV}
          <div class="zoom">
            <button class="ib" data-a="zoomout" title="Diminuir zoom">${IC.minus}</button>
            <span class="zv"></span>
            <button class="ib" data-a="zoomin" title="Aumentar zoom">${IC.plus}</button>
          </div>
          <div class="tools">
            ${def.preencher ? `<button class="ib" data-a="key" title="Configurar login automático">${IC.key}</button>` : ''}
            <button class="ib" data-a="mute" title="Som"></button>
            <button class="ib" data-a="reload" title="Recarregar">${IC.reload}</button>
            <button class="ib" data-a="solo" title="Focar nesta conta">${IC.max}</button>
            <span class="sep"></span>
            <button class="ib danger" data-a="power" title="Ligar/desligar esta conta">${IC.power}</button>
          </div>
        </div>`;
      const name = el.querySelector('input.name');
      name.value = store.get(k('nome' + i), 'Conta ' + (i + 1));
      name.onchange = () => { store.set(k('nome' + i), name.value); marcarAtalhos(); };
      name.onkeydown = (e) => { if (e.key === 'Enter') name.blur(); };

      const p = {
        i, el, st: el.querySelector('.st'), wv: null, timer: null, pronta: false, online: false,
        zoom: store.get(k('zoom' + i), -1), muted: store.get(k('mute' + i), false),
        dados: null, fails: 0, lastTry: 0,
        gameId: def.id, credKey: `${def.id}:${i}`, rotulo: 'E-mail',
      };
      p.depoisDaChave = () => { p.fails = 0; p.lastTry = 0; marcarChaves(); olhar(p); };
      p.mount = () => {
        const wv = document.createElement('webview');
        wv.setAttribute('partition', `persist:${def.particao}${i + 1}`);       // sessão isolada por conta
        wv.setAttribute('allowpopups', '');
        wv.setAttribute('webpreferences', 'backgroundThrottling=no');
        wv.src = def.url;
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
        ligarNav(p, wv);
        el.appendChild(wv);
        p.wv = wv; p.pronta = false;
        el.classList.remove('off');
      };
      p.unmount = () => {
        clearTimeout(p.timer);
        p.wv?.remove(); p.wv = null; p.pronta = false; p.dados = null;
        marcarNav(p);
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
        if (a === 'voltar' || a === 'avancar') navegar(p, a);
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
      store.get(k('on' + i), true) && !jogoDesligado(def.id) ? p.mount() : p.unmount();
    }

    function ligarConta(p) {
      store.set(k('on' + p.i), true);
      if (jogoDesligado(def.id)) ligarJogo(def.id, true); else p.mount();
    }

    // As contas só são abertas depois que a aba do jogo for usada pela primeira vez.
    function abrirContas() {
      if (contas.length) return;
      store.set(k('usado'), true);
      for (let i = 0; i < N_CONTAS; i++) criar(i);
      ativarTroca(area, () => contas, k('ordem'));
      marcarChaves();
    }

    return {
      id: def.id,
      usado: () => !!store.get(k('usado'), false),
      abrirContas,
      telaCheia: (i) => telaCheia(i === null ? null : contas[i]),
      foco: () => foco,
      emSimples: () => simples,
      alternarSimples() { simples = !simples; this.mostrar(); },
      contas: () => contas,
      // Acerta a tela e a economia quando este jogo entra, sai ou muda de modo.
      mostrar() {
        area.classList.toggle('ativa', !fora());
        if (!fora()) document.body.classList.toggle('jogo-simples', simples);
        contas.forEach(aplicarEnergia);
        desenharResumo();
        if (!fora()) ajustarZoom();
      },
      cabecalho() {
        const n = contas.filter(p => p.online).length;
        document.getElementById('onlineTxt').textContent = `${n}/${N_CONTAS} online`;
        document.getElementById('onlineChip').classList.toggle('live', n > 0);
        const algumSom = contas.some(p => !p.muted);
        muteAllBtn.innerHTML = algumSom ? IC.vol : IC.mute;
        muteAllBtn.title = algumSom ? 'Mutar todas' : 'Ativar som de todas';
        muteAllBtn.classList.toggle('active', !algumSom);
        marcarAtalhos();
      },
      recarregar: () => contas.forEach(p => p.wv?.reload()),
      mutar() {
        const algumSom = contas.some(p => !p.muted);
        contas.forEach(p => { p.muted = algumSom; store.set(k('mute' + p.i), p.muted); p.refreshMute(); });
      },
    };
  }

  // ======================== Barra lateral ========================
  const extras = {};
  const doJogo = (id) => extras[id] || null;
  const botoes = [...barra.querySelectorAll('[data-jogo]')];

  // ---- Ligar, desligar e minimizar um jogo inteiro (botão direito) ----
  // Desligar fecha as páginas das contas (não gasta memória); o liga/desliga de cada conta é guardado à parte.
  // Minimizar desliga e recolhe os 4 botões. Ligar, por qualquer caminho, traz os botões de volta.
  function jogoDesligado(id) { return !!store.get('desligado:' + id, false); }
  const minimizado = (id) => !!store.get('minimizado:' + id, false);
  function marcarJogos() {
    for (const b of botoes) {
      const id = b.dataset.jogo, off = jogoDesligado(id), min = minimizado(id);
      b.classList.toggle('desligado', off);
      b.parentElement.classList.toggle('minimizado', min);
      b.title = `${JOGOS[id].nome}${min ? ' (minimizado): clique para voltar a jogar' : off ? ' (desligado)' : ''}\nBotão direito: opções · Segure e arraste: mudar de lugar`;
    }
  }
  function ligarJogo(id, ligar) {
    store.set('desligado:' + id, !ligar);
    if (ligar) store.set('minimizado:' + id, false);
    for (const p of doJogo(id)?.contas() || (id === 'pokeafk' ? panes : [])) {
      if (!ligar && p.wv) p.unmount();
      if (ligar && !p.wv && store.get(`${id}:on${p.i}`, true)) p.mount();
    }
    if (ligar) doJogo(id)?.abrirContas();
    marcarJogos();
    doJogo(id)?.mostrar();
    refreshHeader();
  }
  function minimizarJogo(id) {
    store.set('minimizado:' + id, true);
    ligarJogo(id, false);
    if (atual !== id) return;
    // O jogo minimizado sai da tela, se houver outro em uso.
    const outro = ordemDosJogos().find(x => !jogoDesligado(x) && (x === 'pokeafk' || doJogo(x).usado()));
    if (outro) setJogo(outro);
  }

  const menu = document.getElementById('menuJogo');
  const fecharMenu = () => { menu.hidden = true; };
  function abrirMenu(b) {
    const id = b.dataset.jogo, nome = JOGOS[id].nome, off = jogoDesligado(id);
    const itens = minimizado(id)
      ? [[IC.max, `Restaurar ${nome} e ligar contas`, () => abrirJogo(id)]]
      : [[IC.power, `${off ? 'Ligar' : 'Desligar'} contas do ${nome}`, () => ligarJogo(id, off)], [IC.min, 'Minimizar jogo', () => minimizarJogo(id)]];
    menu.replaceChildren(...itens.map(([icone, rotulo, fazer]) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.innerHTML = icone + rotulo;
      item.onclick = () => { fecharMenu(); fazer(); };
      return item;
    }));
    menu.hidden = false;
    const r = b.getBoundingClientRect();
    menu.style.left = r.right + 6 + 'px';
    menu.style.top = Math.min(r.top, innerHeight - menu.offsetHeight - 8) + 'px';
  }
  document.addEventListener('pointerdown', e => { if (!menu.contains(e.target)) fecharMenu(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape') fecharMenu(); });
  window.addEventListener('blur', fecharMenu);   // clique dentro de uma conta

  // ---- Ordem dos jogos: segurar o botão do jogo e arrastar. O bloco leva os botões das contas junto. ----
  function ordemDosJogos() {
    const ids = Object.keys(JOGOS), salva = store.get('jogos:ordem', []);
    const valida = (Array.isArray(salva) ? salva : []).filter((id, i, l) => ids.includes(id) && l.indexOf(id) === i);
    return [...valida, ...ids.filter(id => !valida.includes(id))];   // jogo novo entra no fim
  }
  const blocos = () => [...barra.querySelectorAll('.jogo')];
  function aplicarOrdem() { ordemDosJogos().forEach(id => barra.append(barra.querySelector(`[data-bloco="${id}"]`))); }

  barra.addEventListener('pointerdown', e => {
    const botao = e.target.closest('[data-jogo]');
    if (!botao || e.button !== 0) return;
    const bloco = botao.parentElement, y0 = e.clientY, x0 = e.clientX, rolagem0 = barra.scrollTop;
    let ativo = false, antesDe = null;
    const limpar = () => barra.querySelectorAll('.solta-antes, .solta-depois').forEach(b => b.classList.remove('solta-antes', 'solta-depois'));
    const mover = ev => {
      if (ev.pointerId !== e.pointerId) return;
      if (!ativo && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
      if (!ativo) {
        ativo = true;
        barra.setPointerCapture(e.pointerId);   // só ao arrastar: assim o clique simples continua no botão
        document.body.classList.add('arrastando');
        bloco.classList.add('arrastado');
      }
      const caixa = barra.getBoundingClientRect();
      if (ev.clientY < caixa.top + 24) barra.scrollTop -= 12;
      if (ev.clientY > caixa.bottom - 24) barra.scrollTop += 12;
      bloco.style.transform = `translateY(${ev.clientY - y0 + barra.scrollTop - rolagem0}px)`;
      const outros = blocos().filter(b => b !== bloco);
      antesDe = outros.find(b => { const r = b.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; }) || null;
      limpar();
      if (antesDe) antesDe.classList.add('solta-antes'); else outros.at(-1).classList.add('solta-depois');
    };
    const fim = ev => {
      if (ev.pointerId !== e.pointerId) return;
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', fim);
      window.removeEventListener('pointercancel', fim);
      if (!ativo) return;
      document.body.classList.remove('arrastando');
      bloco.classList.remove('arrastado');
      bloco.style.transform = '';
      limpar();
      if (ev.type === 'pointercancel') return;
      barra.insertBefore(bloco, antesDe);
      store.set('jogos:ordem', blocos().map(b => b.dataset.bloco));
    };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', fim);
    window.addEventListener('pointercancel', fim);
  });

  // ---- Trocar de jogo ----
  function setJogo(novo) {
    atual = doJogo(novo) ? novo : 'pokeafk';
    store.set('jogo', atual);
    document.body.classList.toggle('jogo-extra', atual !== 'pokeafk');
    document.body.classList.remove('jogo-simples');
    botoes.forEach(b => b.classList.toggle('on', b.dataset.jogo === atual));
    doJogo(atual)?.abrirContas();
    Object.values(extras).forEach(j => j.mostrar());
    aplicarEnergiaAfk();
    refreshHeader();
    rotuloSimples();
  }
  // O botão do jogo mostra as 4 contas juntas; se estava minimizado, volta e liga as contas.
  function abrirJogo(id) {
    if (minimizado(id)) ligarJogo(id, true);
    setJogo(id);
    if (doJogo(id)) doJogo(id).telaCheia(null);
    else if (layout === 'solo') setLayout(store.get(key('lastLayout'), '2x2'));
  }
  for (const b of botoes) {
    b.onclick = () => abrirJogo(b.dataset.jogo);
    b.addEventListener('contextmenu', e => { e.preventDefault(); abrirMenu(b); });
  }

  for (const def of DEFS) extras[def.id] = criarJogo(def);
  window.hub = {
    id: () => atual,
    atual: () => doJogo(atual),       // null no PokeAFK
    jogo: doJogo,                     // null no PokeAFK
    contas: () => Object.values(extras).flatMap(j => j.contas().map(p => ({ p, jogo: JOGOS[j.id].nome, i: p.i }))),
    ligarJogo,
    setJogo,
  };

  aplicarOrdem();
  Object.values(extras).forEach(j => { if (j.usado()) j.abrirContas(); });
  setJogo(store.get('jogo', 'pokeafk'));
  marcarJogos();
})();
