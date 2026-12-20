// Otimizador do VALOR IDLE, etapa 1: entende o save de uma conta (só leitura, sem Electron).
// O save é o JSON que o próprio jogo grava no localStorage da conta. Nada aqui calcula regra do jogo:
// nomes, atributos e batalhas vêm do motor do jogo (etapas seguintes).

const CHAVE_SAVE = /^valor-idle-save-v1(:[^:]+)?$/;   // a do login leva um sufixo; ":sg" e outras ficam de fora

// Campos que o otimizador usa. A lista não é fechada: o que faltar vira aviso, não erro.
const CAMPOS_USADOS = ['heroes', 'items', 'party', 'prog', 'stats', 'gold', 'chests', 'cd', 'play', 'dung', 'vipEnd', 'bst', 'pets'];

// Roda dentro da página da conta: só lê o localStorage e devolve o maior save encontrado.
// Não chama nada do jogo e não grava nada.
const LER_NA_PAGINA = `(() => {
  if (location.hostname !== 'valoridle.com.br') return { erro: 'a página da conta não está no jogo' };
  const re = ${CHAVE_SAVE};
  const achadas = [];
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (re.test(k)) achadas.push({ k, n: (localStorage.getItem(k) || '').length });
  }
  achadas.sort((a, b) => b.n - a.n);
  return { chaves: achadas, texto: achadas.length ? localStorage.getItem(achadas[0].k) : null };
})()`;

// O sufixo da chave identifica o login: não aparece na tela nem no registro.
const mascarar = (k) => String(k).replace(/:.+$/, ':…');

function interpretar(lido) {
  if (!lido || lido.erro) throw new Error(lido?.erro || 'a conta não respondeu');
  if (!lido.texto) throw new Error('nenhum save nesta conta (entre no jogo pelo menos uma vez)');
  let save;
  try { save = JSON.parse(lido.texto); } catch { throw new Error('o save não é um JSON válido'); }
  if (!save || typeof save !== 'object' || !Array.isArray(save.heroes)) throw new Error('o save não tem a lista de heróis');
  return save;
}

function resumir(save, lido) {
  const herois = save.heroes.filter(Boolean);
  const porId = new Map(herois.map(h => [h.id, h]));
  const itens = Array.isArray(save.items) ? save.items.filter(Boolean) : [];
  const time = (Array.isArray(save.party) ? save.party : []).map(id => {
    const h = id == null ? null : porId.get(id);
    return h ? { id: h.id, personagem: h.a, raridade: h.r, nivel: h.lv } : null;
  });
  const avisos = [];
  const faltam = CAMPOS_USADOS.filter(c => !(c in save));
  if (faltam.length) avisos.push('campos que não vieram no save: ' + faltam.join(', '));
  if ((lido.chaves || []).length > 1) avisos.push(`${lido.chaves.length} saves nesta conta; usei o maior`);
  if (save.party && time.some((h, i) => !h && save.party[i] != null)) avisos.push('há herói no time que não está na lista de heróis');
  return {
    chave: mascarar(lido.chaves[0].k),
    tamanho: lido.chaves[0].n,
    versaoSave: save.ep ?? null,
    salvoEm: Number(save.savedAt) || null,
    herois: herois.length,
    itens: itens.length,
    itensEquipados: itens.filter(it => it.eq).length,
    time,
    faseMax: save.prog?.max ?? null,
    faseAtual: save.prog?.cur ?? null,
    ouro: save.gold ?? null,
    pets: Array.isArray(save.pets) ? save.pets.length : save.pets && typeof save.pets === 'object' ? Object.keys(save.pets).length : 0,
    campos: Object.keys(save).sort(),
    avisos,
  };
}

module.exports = { LER_NA_PAGINA, CHAVE_SAVE, CAMPOS_USADOS, interpretar, resumir, mascarar };
