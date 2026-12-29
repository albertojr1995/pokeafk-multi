// Lateral do PokeAFK: Monitor, Hunts, Mercado e Captura viram abas. O que for fixado fica sempre à mostra, um embaixo do
// outro, e a lateral inteira rola; os demais continuam como abas.
(() => {
  const lateral = document.getElementById('lateral'), abas = document.getElementById('lateralAbas'), ajustes = document.getElementById('lateralAjustes');
  const PAINEIS = [['monitorPainel', 'Monitor', 'monitorBtn'], ['huntsPainel', 'Hunts', 'huntsBtn'], ['mercadoPainel', 'Mercado', 'mercadoBtn'], ['capturaPainel', 'Captura', 'capturaBtn']]
    .map(([id, nome, botao]) => ({ id, nome, botao, el: document.getElementById(id) }));
  const salvo = store.get(key('lateral'), {}) || {};
  const cfg = { aba: salvo.aba || 'monitorPainel', fixos: Array.isArray(salvo.fixos) ? salvo.fixos : [] };
  const gravar = () => store.set(key('lateral'), cfg);
  const ALFINETE = '<svg class="i" viewBox="0 0 24 24"><path d="M12 17v5"/><path d="M9 3h6l-1 7 4 4v2H6v-2l4-4z"/></svg>';
  const fixo = (p) => cfg.fixos.includes(p.id);
  const visivel = (p) => !p.el.hidden && !p.el.classList.contains('fora');

  function desenhar() {
    const abertos = PAINEIS.filter(p => !p.el.hidden), soltos = abertos.filter(p => !fixo(p));
    // Sem nada fixado, sempre há uma aba aberta; com fixados, a aba pode ficar recolhida (cfg.aba vazia).
    const ativa = soltos.find(p => p.id === cfg.aba) || (soltos.length === abertos.length ? soltos[0] : null);
    const mostra = abertos.filter(p => fixo(p) || p === ativa);
    PAINEIS.forEach(p => p.el.classList.toggle('fora', !mostra.includes(p)));
    lateral.classList.toggle('pilha', mostra.length > 1);
    abas.querySelector('div').innerHTML = abertos.map(p => `<button type="button" role="tab" data-aba="${p.id}" aria-selected="${mostra.includes(p)}" class="${fixo(p) ? 'fixo' : p === ativa ? 'on' : ''}" title="${fixo(p) ? 'Fixado: clique para ir até ele' : p.nome}">${fixo(p) ? ALFINETE : ''}${p.nome}</button>`).join('');
    ajustes.querySelectorAll('input').forEach(i => { i.checked = cfg.fixos.includes(i.value); });
  }

  abas.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.id === 'lateralAjustar') { ajustes.hidden = !ajustes.hidden; b.classList.toggle('on', !ajustes.hidden); return; }
    const p = PAINEIS.find(x => x.id === b.dataset.aba);
    if (!fixo(p)) {
      cfg.aba = cfg.aba === p.id && lateral.classList.contains('pilha') ? '' : p.id;   // clicar de novo recolhe
      gravar(); desenhar();
    }
    if (visivel(p)) p.el.scrollIntoView({ block: 'nearest' });
  });
  ajustes.addEventListener('change', (e) => {
    const id = e.target.value;
    cfg.fixos = e.target.checked ? [...cfg.fixos, id] : cfg.fixos.filter(x => x !== id);
    if (!e.target.checked) cfg.aba = id;   // o que deixou de ser fixo vira a aba aberta, em vez de sumir
    gravar(); desenhar();
  });

  // Botão do Menu: se o painel está aberto noutra aba, traz para a frente em vez de fechar.
  document.addEventListener('click', (e) => {
    const p = PAINEIS.find(x => e.target.closest?.('#' + x.botao));
    if (!p) return;
    const atras = !p.el.hidden && !visivel(p) && !document.body.classList.contains('simples');
    if (p.el.hidden || atras) { cfg.aba = p.id; gravar(); }
    if (atras) { e.stopImmediatePropagation(); e.preventDefault(); desenhar(); }
  }, true);

  // Um painel aberto por outro caminho ("Prender na lateral") também vem para a frente; na abertura do app, vale a aba salva.
  new MutationObserver((l) => {
    const novo = l.find(m => m.oldValue !== null && !m.target.hidden && PAINEIS.some(p => p.el === m.target));
    if (novo && performance.now() > 8000) { cfg.aba = novo.target.id; gravar(); }
    desenhar();
  }).observe(lateral, { subtree: true, attributes: true, attributeFilter: ['hidden'], attributeOldValue: true });

  // Altura do conteúdo de cada painel, usada quando há mais de um à mostra.
  window.addEventListener('message', (e) => {
    const p = e.data?.fazer === 'altura' && PAINEIS.find(x => x.el.querySelector('iframe').contentWindow === e.source);
    if (p && e.data.valor > 40) p.el.style.setProperty('--altura', Math.ceil(e.data.valor) + 2 + 'px');
  });
  desenhar();
})();
