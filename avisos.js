// Notificações na janela principal: aviso grande de shiny, cartão do Fragmento de Chave, banners no canto e a aba das Configurações.
(() => {
  const api = window.alertasApp;
  if (!api) return;
  const el = (id) => document.getElementById(id);
  const limpo = (t) => String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const BOLA = 'https://pokeafk.io/assets/items/afk-ball.png';
  const ICONES = {
    queda: '<path d="M12 9v4"/><path d="M12 17h.01"/><path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/>',
    casal: '<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21.2l8.8-8.8a5.5 5.5 0 0 0 0-7.8z"/>',
    voto: '<path d="m9 12 2 2 4-4"/><path d="M5 7a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v12H5z"/><path d="M22 19H2"/>',
    ovo: '<path d="M12 22c4.2 0 7-2.9 7-7.5C19 9 15.5 2 12 2S5 9 5 14.5C5 19.1 7.8 22 12 22z"/>',
    casa: '<path d="M3 11 12 3l9 8"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
    meta: '<path d="M4 22V4a1 1 0 0 1 1-1h14l-3 5 3 5H4"/>',
  };
  const svg = (d) => `<svg class="i" viewBox="0 0 24 24">${d}</svg>`;
  const hora = (em) => { const d = new Date(em), h = d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }); return d.toDateString() === new Date().toDateString() ? h : `${d.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${h}`; };
  const conta = (a) => a.exemplo ? 'Exemplo' : `C${a.conta + 1} · ${a.nome}`;

  // ---- Na tela ----
  const ATR = ['HP', 'Ataque', 'Defesa', 'At. Esp.', 'Def. Esp.', 'Velocidade'];
  function desenhar({ avisos, canto, arte, naturezas }) {
    const shinies = avisos.filter(a => a.tipo === 'shiny'), chaves = avisos.filter(a => a.tipo === 'chave'), pequenos = avisos.filter(a => a.tipo !== 'shiny' && a.tipo !== 'chave');
    // Fragmento de Chave: sempre no canto superior direito, sem cobrir o jogo, até fechar.
    const caixa = el('avisoChave');
    caixa.hidden = !chaves.length;
    caixa.innerHTML = chaves.map(a => `<div class="cartaoChave" role="status">
      <h2>🗝️ Fragmento de Chave!</h2>
      <b class="qtd">+${Number(a.n)}</b>
      <p><b>${limpo(conta(a))}</b></p>
      <p>${limpo(a.onde)}</p>
      <p>${hora(a.em)}</p>
      <button class="btn primary" data-fechar="${limpo(a.id)}">Fechar</button></div>`).join('');
    if (canto[0] === 'i') pequenos.reverse();   // em cima, a pilha desce; embaixo, ela sobe
    const s = shinies[0], grande = el('avisoShiny');
    grande.hidden = !s;
    if (s) {
      const ivs = s.ivs || [], soma = ivs.reduce((x, y) => x + y, 0);
      grande.innerHTML = `<div class="cartaoShiny" role="alertdialog" aria-label="Shiny capturado">
        <h2>✨ Shiny capturado!</h2>
        <img src="${limpo(arte)}${Number(s.dex)}s.png" alt="">
        <h3>${limpo(s.pokemon)}${s.sexo === 'm' ? ' ♂' : s.sexo === 'f' ? ' ♀' : ''}</h3>
        <p>Nv. ${Number(s.lv)} · ${limpo(naturezas[s.nature] || '')} · IV ${soma}/186</p>
        <p class="onde"><b>${limpo(conta(s))}</b> · ${hora(s.em)}</p>
        <table><thead><tr><th></th>${ATR.map(t => `<th>${t}</th>`).join('')}</tr></thead><tbody>
          <tr><th>IV</th>${ATR.map((_, i) => `<td class="${ivs[i] === 31 ? 'max' : ''}">${ivs[i] ?? '—'}</td>`).join('')}</tr>
          <tr><th>Status</th>${ATR.map((_, i) => `<td>${s.stats === null ? '…' : s.stats[i] ?? '—'}</td>`).join('')}</tr></tbody></table>
        <button class="btn primary" data-fechar="${limpo(s.id)}">Fechar${shinies.length > 1 ? ` (mais ${shinies.length - 1})` : ''}</button></div>`;
    }
    const pilha = el('banners');
    pilha.className = canto;
    pilha.style.right = canto === 'sd' && chaves.length ? '314px' : '';   // ao lado dos cartões, sem ficar por cima
    pilha.hidden = !pequenos.length;
    pilha.innerHTML = (pequenos.length > 1 ? '<button class="btn todos" data-fechar="banners">Fechar todos</button>' : '') + pequenos.map(a => {
      const fig = a.tipo === 'afkball' ? `<img src="${BOLA}" alt="">` : a.dex ? `<img src="${limpo(arte)}${Number(a.dex)}${a.shiny ? 's' : ''}.png" alt="">` : svg(ICONES[a.tipo] || ICONES.meta);
      return `<div class="banner ${limpo(a.tipo)}" role="status">${fig}<div><b>${limpo(a.titulo)}</b><span>${limpo(a.texto)}</span><small>${limpo(conta(a))} · ${hora(a.em)}</small></div><button data-fechar="${limpo(a.id)}" title="Fechar" aria-label="Fechar">×</button></div>`;
    }).join('');
  }
  api.aoMudar(desenhar);
  document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-fechar]'); if (b) api.fechar(b.dataset.fechar); });

  // ---- Configurações ----
  const TIPOS = [
    ['shiny', 'Shiny capturado', 'Grande, no centro da tela, até você fechar'],
    ['chave', 'Fragmento de Chave no loot', 'No canto superior direito, até você fechar'],
    ['afkball', 'AFK Ball acabando', ''],
    ['queda', 'A conta caiu', 'Perdeu a conexão com o jogo'],
    ['meta', 'Meta de nível', 'A meta geral do Monitor e as metas por Pokémon, abaixo'],
    ['ovo', 'Ovo pronto', 'Terminou de chocar na incubadora'],
    ['casal', 'Casal disponível', 'O Criador terminou e já dá para cruzar de novo'],
    ['voto', 'Voto liberado', 'Já dá para votar no TopIdle'],
    ['casa', 'Semana da casa', 'Um dia antes de vencer e quando vencer'],
  ];
  const TEMPOS = [[1, '1 minuto'], [5, '5 minutos'], [10, '10 minutos'], [0, 'Até eu fechar']];
  let c = null, pokes = [], pedido = 0;
  el('nTipos').innerHTML = TIPOS.map(([t, nome, texto]) => `<div class="row"><span class="tl"><b>${nome}</b><span>${t === 'afkball' ? 'Quando restarem <input type="number" id="nAfk" min="1" max="9999"> ou menos, e quando acabar' : texto}</span></span>
    ${t === 'shiny' || t === 'chave' ? '' : `<select data-tempo="${t}" aria-label="Tempo na tela: ${nome}">${TEMPOS.map(([v, r]) => `<option value="${v}">${r}</option>`).join('')}</select>`}
    <label class="toggle"><input type="checkbox" data-tipo="${t}" aria-label="${nome}"></label></div>`).join('');

  function aba(qual) {
    for (const b of document.querySelectorAll('#setAbas button')) b.classList.toggle('on', b.dataset.aba === qual);
    el('abaGeral').hidden = qual !== 'geral'; el('abaNotif').hidden = qual !== 'notif';
  }
  el('setAbas').addEventListener('click', (e) => { if (e.target.dataset.aba) aba(e.target.dataset.aba); });

  function desenharMetas() {
    el('nMetas').innerHTML = c.metas.map((m, i) => `<div class="row"><img src="${limpo(c.arte)}${Number(m.dex)}${m.shiny ? 's' : ''}.png" alt=""><span class="tl"><b>${limpo(m.nome)}</b><span>Conta ${m.conta + 1} · ${m.feita ? `chegou ao nível ${m.nivel} ✓` : `avisar no nível ${m.nivel}`}</span></span><button type="button" class="btn" data-tirar="${i}">Remover</button></div>`).join('');
  }
  el('nMetas').addEventListener('click', (e) => { const i = e.target.dataset.tirar; if (i !== undefined) { c.metas.splice(Number(i), 1); desenharMetas(); } });

  function filtrar() {
    const q = el('nBusca').value.trim().toLowerCase();
    const l = pokes.filter(p => !q || p.nome.toLowerCase().includes(q) || p.especie.toLowerCase().includes(q)).slice(0, 200);
    el('nPoke').innerHTML = l.map(p => `<option value="${limpo(p.uid)}">${p.shiny ? '★ ' : ''}${limpo(p.nome)} · Nv. ${p.lv}${p.equipe ? ' · equipe' : ''}</option>`).join('') || '<option value="">Nenhum Pokémon</option>';
  }
  async function carregarPokes() {
    const este = ++pedido;
    const l = await api.pokes(Number(el('nConta').value));
    if (este !== pedido) return;   // trocou de conta antes de a resposta chegar
    pokes = l || [];
    filtrar();
    el('nErro').textContent = l ? '' : 'Esta conta ainda não entrou no jogo.';
  }
  el('nConta').onchange = carregarPokes;
  el('nBusca').oninput = filtrar;
  el('nAdd').onclick = () => {
    const p = pokes.find(x => x.uid === el('nPoke').value), nivel = Math.round(Number(el('nNivel').value));
    const erro = !p ? 'Escolha um Pokémon.' : !(nivel >= 2 && nivel <= 1000) ? 'Digite um nível de 2 a 1000.' : nivel <= p.lv ? `${p.nome} já está no nível ${p.lv}.` : '';
    el('nErro').textContent = erro;
    if (erro) return;
    c.metas = c.metas.filter(m => m.uid !== p.uid);   // uma meta por Pokémon
    c.metas.push({ uid: p.uid, conta: Number(el('nConta').value), dex: p.dex, nome: p.nome, shiny: p.shiny, nivel });
    el('nNivel').value = '';
    desenharMetas();
  };
  // Enter num campo desta aba não pode salvar e fechar as Configurações.
  el('abaNotif').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); if (e.target.id === 'nNivel') el('nAdd').click(); } });
  document.querySelectorAll('[data-exemplo]').forEach(b => { b.onclick = () => { el('setDlg').close(); api.exemplo(b.dataset.exemplo); }; });
  el('nLigar').onclick = () => { api.ligar(); el('nDesligado').hidden = true; };

  window.abrirNotificacoes = async () => {
    aba('geral');
    c = await api.config();
    for (const [t] of TIPOS) {
      document.querySelector(`[data-tipo="${t}"]`).checked = c.tipos[t].on;
      const s = document.querySelector(`[data-tempo="${t}"]`);
      if (s) s.value = String(c.tipos[t].min);
    }
    el('nAfk').value = c.limiteAfk; el('nCanto').value = c.canto;
    el('nDesligado').hidden = c.ligado;
    el('nBusca').value = ''; el('nNivel').value = '';
    desenharMetas();
    carregarPokes();
  };
  window.salvarNotificacoes = () => c && api.salvar({
    canto: el('nCanto').value, limiteAfk: Number(el('nAfk').value) || c.limiteAfk, metas: c.metas,
    tipos: Object.fromEntries(TIPOS.map(([t]) => [t, { on: document.querySelector(`[data-tipo="${t}"]`).checked, min: Number(document.querySelector(`[data-tempo="${t}"]`)?.value || 0) }])),
  });
})();

// ---- Filtros do Mercado, na lateral ----
(() => {
  const api = window.mercadoApp;
  if (!api) return;
  const painel = document.getElementById('mercadoPainel'), quadro = painel.querySelector('iframe'), botao = document.getElementById('mercadoBtn');
  let estado = null, especies = null;
  const passar = () => { if (estado && !painel.hidden) quadro.contentWindow.postMessage({ ...estado, especies }, '*'); };
  api.aoMudar(async (e) => {
    estado = e;
    painel.hidden = !e.aberto;
    const n = e.filtros.filter(f => f.achados.length).length;
    botao.classList.toggle('active', e.aberto);
    botao.querySelector('i').textContent = n || '';
    document.querySelector('#menuBtn i').textContent = n || '';
    if (e.aberto && !especies) especies = await api.especies();
    passar();
  });
  quadro.addEventListener('load', passar);
  botao.onclick = () => api.abrir();
  window.addEventListener('message', async (e) => {
    if (e.source !== quadro.contentWindow) return;
    const { fazer, filtro, id, dex, alvo } = e.data || {};
    if (fazer === 'recomendar') quadro.contentWindow.postMessage({ recomendado: await api.recomendar(dex, alvo), dex }, '*');
    if (fazer === 'pronto') passar();
    if (fazer === 'salvar') api.salvar(filtro);
    if (fazer === 'remover') api.remover(id);
    if (fazer === 'fechar') api.abrir();
  });
})();

// ---- Captura de shiny, na lateral ----
(() => {
  const api = window.capturaApp;
  if (!api) return;
  const painel = document.getElementById('capturaPainel'), quadro = painel.querySelector('iframe'), botao = document.getElementById('capturaBtn');
  let estado = null;
  const passar = () => { if (estado && !painel.hidden) quadro.contentWindow.postMessage(estado, '*'); };
  api.aoMudar((e) => {
    estado = e;
    painel.hidden = !e.cfg.aberto;
    botao.classList.toggle('active', e.cfg.aberto);
    passar();
  });
  quadro.addEventListener('load', passar);
  botao.onclick = () => api.abrir();
  window.addEventListener('message', (e) => {
    if (e.source !== quadro.contentWindow) return;
    const { fazer, nome, valor } = e.data || {};
    if (fazer === 'pronto') passar();
    if (fazer === 'opcao') api.opcao(nome, valor);
    if (fazer === 'fechar') api.abrir();
  });
})();
