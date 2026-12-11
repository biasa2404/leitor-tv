// Aplicação da TV.
import qrcode from 'qrcode-generator';
import {
  CONFIG, AJUSTES, PREF_PADRAO, TEMAS, FONTES, normalizarPrefs, mudarAjuste, valorAjuste,
  configurado, supa, funcaoPareamento, el, pct, guardarLocal, lerLocal, traduzirErro, lerCache, gravarCache, passoVelocidade, criarAcordado
} from './comum.js';
import { criarLeitor, extrairDados } from './leitor.js';

const $ = id => document.getElementById(id);
const MODO_TESTE = /[?&]teste=1/.test(location.search);
const BASE_W = 1920;

const est = {
  tela: 't-inicio', prefs: normalizarPrefs(lerLocal('leitor-prefs')), livros: [], livro: null,
  local: null, menu: false, ajuste: false, ajusteInicial: false, dados: null, pausaDesde: 0
};
const leitor = criarLeitor($('livro'));
// TV acordada enquanto um livro está aberto (a proteção de tela entra quando ninguém mexe no controle).
const acordado = criarAcordado(true);
function manterAcordada() { if (est.tela === 't-leitura') acordado.ligar(); }
document.addEventListener('keydown', manterAcordada, true);
document.addEventListener('click', manterAcordada, true);

// ---------------- Telas ----------------
function mostrarTela(id) {
  ['t-inicio', 't-conectar', 't-biblioteca', 't-leitura', 't-ajuste'].forEach(t => { $(t).hidden = t !== id; });
  est.tela = id;
  document.body.classList.remove('ponteiro');
  if (id === 't-leitura') est.pausaDesde = Date.now();
  sincronizarHistorico();
  setTimeout(focarPrimeiro, 0);
}

function aviso(texto, botao, acao, erro) {
  $('aviso-texto').textContent = texto;
  $('aviso').classList.toggle('erro', !!erro);
  const b = $('aviso-botao');
  b.hidden = !botao;
  if (botao) {
    b.textContent = botao;
    b.onclick = () => { fecharAviso(); acao(); };
  }
  $('aviso').hidden = false;
  clearTimeout(aviso.t);
  if (!botao) aviso.t = setTimeout(fecharAviso, 3500);
}
function fecharAviso() { $('aviso').hidden = true; }

// ---------------- Aparência ----------------
function escala() { return window.innerWidth / BASE_W; }

function dimensoes() {
  const p = est.prefs;
  const seg = $('seguro');
  const w = seg.clientWidth - parseFloat(getComputedStyle(seg).paddingLeft) * 2;
  const h = seg.clientHeight - parseFloat(getComputedStyle(seg).paddingTop) * 2;
  const rodape = p.progresso ? Math.round(window.innerHeight * 0.05) : 0;
  const mv = Math.round(window.innerHeight * p.margem / 100);
  return { largura: Math.round(w), texto: Math.round(w * p.largura / 100), altura: Math.max(200, h - rodape - mv * 2), topo: mv };
}

function aplicarAparencia() {
  const p = est.prefs;
  document.documentElement.setAttribute('data-tema', p.tema);
  document.documentElement.style.setProperty('--borda', p.borda + 'vh');
  document.documentElement.style.setProperty('--borda-h', p.borda + 'vw');
  $('rodape').hidden = !p.progresso;
  const d = dimensoes();
  $('livro').style.width = d.largura + 'px';
  $('livro').style.height = d.altura + 'px';
  $('livro').style.marginTop = d.topo + 'px';
  // No modo páginas a coluna é centralizada pelo leitor; desloca o quadro inteiro para o lado escolhido.
  const sobraPag = Math.max(0, Math.round((d.largura - d.texto) / 2) - 24);
  const desl = p.modo === 'paginas' ? (p.posicao === 'esquerda' ? -sobraPag : p.posicao === 'direita' ? sobraPag : 0) : 0;
  $('livro').style.transform = desl ? 'translateX(' + desl + 'px)' : '';
  // amostra do ajuste inicial
  const a = $('amostra');
  const t = TEMAS[p.tema];
  a.style.width = d.texto + 'px';
  a.style.fontFamily = FONTES[p.fonte];
  a.style.fontSize = Math.round(p.tamanho * escala()) + 'px';
  a.style.lineHeight = p.entrelinha;
  a.style.textAlign = p.alinhamento === 'justificado' ? 'justify' : 'left';
  a.style.color = t.texto;
  a.style.marginTop = d.topo + 'px';
  a.style.marginLeft = p.posicao === 'esquerda' ? '24px' : 'auto';
  a.style.marginRight = p.posicao === 'direita' ? '24px' : 'auto';
  if (leitor.aberto()) leitor.ajustar(p, d, escala());
  atualizarMenu();
}

let salvarPrefsT = null, mudancaLocal = 0;
function definirPrefs(novas, salvar) {
  if (salvar) mudancaLocal = Date.now();
  est.prefs = normalizarPrefs(novas);
  guardarLocal('leitor-prefs', est.prefs);
  aplicarAparencia();
  renderAjuste();
  if (salvar && est.dados) {
    clearTimeout(salvarPrefsT);
    salvarPrefsT = setTimeout(() => {
      est.dados.salvarPreferencias(est.prefs).catch(e =>
        aviso('Não foi possível salvar as preferências.', 'Tentar novamente', () => definirPrefs(est.prefs, true), true));
    }, 700);
  }
}

function renderAjuste() {
  const c = $('ajuste-linhas');
  const focado = document.activeElement && document.activeElement.getAttribute('data-chave');
  c.innerHTML = '';
  AJUSTES.forEach(def => {
    const b = el('button', { classe: 'ajuste-linha', 'data-foco': true, 'data-chave': def.chave, 'data-ajuste': true }, [
      el('span', { classe: 'n', texto: def.rotulo }), el('span', { classe: 'v', texto: valorAjuste(est.prefs, def) })
    ]);
    b.addEventListener('click', () => definirPrefs(mudarAjuste(est.prefs, def, 1), true));
    c.appendChild(b);
  });
  if (focado && !$('painel-ajuste').hidden) {
    const f = c.querySelector('[data-chave="' + focado + '"]');
    if (f) f.focus();
  }
}

function abrirAjuste(inicial) {
  est.ajuste = true;
  est.ajusteInicial = !!inicial;
  if (inicial) mostrarTela('t-ajuste');
  fecharMenu(true);
  renderAjuste();
  $('painel-ajuste').hidden = false;
  sincronizarHistorico();
  setTimeout(() => { const f = $('ajuste-linhas').querySelector('[data-foco]'); if (f) f.focus(); }, 0);
}

function fecharAjuste() {
  $('painel-ajuste').hidden = true;
  est.ajuste = false;
  if (est.ajusteInicial || est.tela === 't-ajuste') {
    est.ajusteInicial = false;
    if (!est.prefs.ajustado) definirPrefs(Object.assign({}, est.prefs, { ajustado: true }), true);
    irBiblioteca();
  } else {
    sincronizarHistorico();
    focarPrimeiro();
    if (est.tela === 't-leitura' && !est.menu) suspenderAuto(false);
  }
}
$('ajuste-pronto').addEventListener('click', fecharAjuste);

// ---------------- Menu ----------------
function atualizarMenu() {
  $('m-auto').textContent = est.prefs.velocidade + ' linhas/min';
  $('m-progresso').textContent = est.prefs.progresso ? 'visível' : 'oculto';
  $('m-pausa').textContent = est.prefs.pausa ? 'a cada ' + est.prefs.pausa + ' min' : 'desligado';
}

function abrirMenu() {
  if (est.tela !== 't-leitura') return;
  est.menu = true;
  suspenderAuto(true);
  $('menu-livro').textContent = est.livro ? est.livro.titulo : '';
  $('menu-principal').hidden = false;
  $('menu-indice').hidden = true;
  atualizarMenu();
  $('menu').hidden = false;
  sincronizarHistorico();
  setTimeout(focarPrimeiro, 0);
}

function fecharMenu(semFoco) {
  $('menu').hidden = true;
  est.menu = false;
  if (!est.ajuste && est.tela === 't-leitura') suspenderAuto(false);
  sincronizarHistorico();
  if (!semFoco) focarPrimeiro();
}

function abrirIndice() {
  const lista = $('indice-lista');
  lista.innerHTML = '';
  const itens = [];
  const atual = $('r-cap').textContent;
  const add = (toc, nivel) => toc.forEach(it => {
    const rot = (it.label || '').trim() || 'Sem título';
    const b = el('button', { classe: 'item' + (rot === atual ? ' atual' : ''), 'data-foco': true, texto: rot });
    b.style.paddingLeft = (1.1 + nivel * 1.4) + 'rem';
    b.addEventListener('click', () => { fecharMenu(); leitor.irPara(it.href); });
    lista.appendChild(b); itens.push(b);
    if (it.subitems && it.subitems.length) add(it.subitems, nivel + 1);
  });
  add(leitor.indice(), 0);
  if (!itens.length) lista.appendChild(el('p', { texto: 'Este livro não tem índice.' }));
  $('menu-principal').hidden = true;
  $('menu-indice').hidden = false;
  setTimeout(() => { const a = lista.querySelector('.atual') || itens[0]; if (a) { a.focus(); a.scrollIntoView({ block: 'center' }); } }, 0);
}

$('menu').addEventListener('click', e => {
  if (e.target === $('menu')) { fecharMenu(); return; }
  const b = e.target.closest('[data-acao]');
  if (!b) return;
  const a = b.getAttribute('data-acao');
  if (a === 'fechar') fecharMenu();
  else if (a === 'indice') abrirIndice();
  else if (a === 'aparencia') abrirAjuste(false);
  else if (a === 'progresso') definirPrefs(Object.assign({}, est.prefs, { progresso: !est.prefs.progresso }), true);
  else if (a === 'pausa') {
    const op = [0, 20, 30, 45, 60];
    definirPrefs(Object.assign({}, est.prefs, { pausa: op[(op.indexOf(est.prefs.pausa) + 1) % op.length] }), true);
  } else if (a === 'biblioteca') { fecharMenu(true); irBiblioteca(); }
});

// ---------------- Navegação por controle remoto ----------------
function camadaAtiva() {
  if (!$('aviso').hidden && !$('aviso-botao').hidden) return $('aviso');
  if (!$('menu').hidden) return $('menu');
  if (!$('painel-ajuste').hidden) return $('painel-ajuste');
  return $(est.tela);
}

function visivel(e) {
  if (e.disabled || e.hidden) return false;
  const r = e.getBoundingClientRect();
  return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
}

function focaveis() {
  return Array.prototype.filter.call(camadaAtiva().querySelectorAll('[data-foco]'), visivel);
}

function focarPrimeiro() {
  if (est.tela === 't-leitura' && !est.menu && !est.ajuste) {
    // durante a leitura o foco fica na página, para as setas virarem páginas
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    return;
  }
  const lista = focaveis();
  if (lista.length && lista.indexOf(document.activeElement) < 0) {
    const pref = lista.filter(e => e.classList.contains('continuar') || e.classList.contains('principal'))[0];
    (pref || lista[0]).focus();
  }
}

function moverFoco(dir) {
  const lista = focaveis();
  if (!lista.length) return;
  const atual = document.activeElement;
  if (lista.indexOf(atual) < 0) { lista[0].focus(); return; }
  const a = atual.getBoundingClientRect();
  const ac = { x: a.left + a.width / 2, y: a.top + a.height / 2 };
  let melhor = null, nota = Infinity;
  lista.forEach(e => {
    if (e === atual) return;
    const r = e.getBoundingClientRect();
    const c = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    const dx = c.x - ac.x, dy = c.y - ac.y;
    let prim, sec;
    if (dir === 'esq') { prim = -dx; sec = Math.abs(dy); }
    else if (dir === 'dir') { prim = dx; sec = Math.abs(dy); }
    else if (dir === 'cima') { prim = -dy; sec = Math.abs(dx); }
    else { prim = dy; sec = Math.abs(dx); }
    if (prim <= 2) return;
    const n = prim + sec * 2.5;
    if (n < nota) { nota = n; melhor = e; }
  });
  if (melhor) { melhor.focus(); if (melhor.scrollIntoView) melhor.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
}

const TECLAS = {
  37: 'esq', 39: 'dir', 38: 'cima', 40: 'baixo', 13: 'ok',
  461: 'voltar', 27: 'voltar', 8: 'voltar', 10009: 'voltar',
  33: 'anterior', 34: 'proxima', 412: 'anterior', 417: 'proxima', 427: 'proxima', 428: 'anterior',
  415: 'play', 19: 'play', 10252: 'play', 179: 'play', 413: 'parar'
};
let ultimoVoltar = 0;

function emCampoDeTexto() {
  const a = document.activeElement;
  return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
}

function voltar() {
  ultimoVoltar = Date.now();
  if (!$('aviso').hidden && !$('aviso-botao').hidden) { fecharAviso(); return true; }
  if (est.menu) {
    if ($('menu-indice').hidden) fecharMenu(); else { $('menu-indice').hidden = true; $('menu-principal').hidden = false; focarPrimeiro(); }
    return true;
  }
  if (est.ajuste) { fecharAjuste(); return true; }
  if (est.tela === 't-leitura') { irBiblioteca(); return true; }
  return false;
}

function tratarTecla(e) {
  const acao = TECLAS[e.keyCode];
  if (!acao) return;
  if (emCampoDeTexto() && acao !== 'voltar') return;
  if (acao === 'voltar') {
    if (emCampoDeTexto() && e.keyCode === 8) return;
    if (voltar()) e.preventDefault();
    return;
  }
  const lendo = est.tela === 't-leitura' && !est.menu && !est.ajuste && $('abrindo').hidden;
  const avisoComBotao = !$('aviso').hidden && !$('aviso-botao').hidden;
  if (acao === 'play' || acao === 'parar') {
    if (est.tela === 't-leitura') { e.preventDefault(); alternarAuto(acao === 'parar' ? false : null); }
    return;
  }
  if (lendo && !avisoComBotao) {
    e.preventDefault();
    if (leitor.autoEstado().ativo && (acao === 'dir' || acao === 'esq')) { mudarVelocidade(acao === 'dir' ? 1 : -1); return; }
    if (acao === 'dir' || acao === 'proxima' || acao === 'baixo') paginar(1);
    else if (acao === 'esq' || acao === 'anterior' || acao === 'cima') paginar(-1);
    else if (acao === 'ok') { if (leitor.autoEstado().ativo) alternarAuto(false); else abrirMenu(); }
    return;
  }
  // controles de ajuste: ← → mudam o valor
  const a = document.activeElement;
  if (a && a.hasAttribute && a.hasAttribute('data-ajuste') && (acao === 'esq' || acao === 'dir')) {
    e.preventDefault();
    const def = AJUSTES.find(d => d.chave === a.getAttribute('data-chave'));
    definirPrefs(mudarAjuste(est.prefs, def, acao === 'dir' ? 1 : -1), true);
    return;
  }
  if (acao === 'ok') return; // o botão focado recebe o clique nativo
  if (acao === 'proxima' || acao === 'anterior') return;
  e.preventDefault();
  moverFoco(acao);
}
document.addEventListener('keydown', tratarTecla);
leitor.on('tecla', tratarTecla);

// Botão Voltar do navegador da TV: mantém uma entrada no histórico enquanto há algo a fechar.
let guardaAtiva = false;
function precisaGuarda() { return est.menu || est.ajuste || est.tela === 't-leitura'; }
function sincronizarHistorico() {
  if (precisaGuarda() && !guardaAtiva) {
    try { history.pushState({ leitor: 1 }, ''); guardaAtiva = true; } catch (e) { /* ignora */ }
  }
}
window.addEventListener('popstate', () => {
  guardaAtiva = false;
  if (Date.now() - ultimoVoltar > 500) voltar();
  sincronizarHistorico();
});

// Magic Remote / mouse: mostra botões grandes ao mover o ponteiro
let ponteiroT = null;
function mostrarPonteiro() {
  if (est.tela !== 't-leitura') return;
  document.body.classList.add('ponteiro');
  clearTimeout(ponteiroT);
  ponteiroT = setTimeout(() => document.body.classList.remove('ponteiro'), 3500);
}
document.addEventListener('mousemove', mostrarPonteiro);
leitor.on('ponteiro', mostrarPonteiro);
let rodaT = 0;
function tratarRoda(e) {
  if (est.tela !== 't-leitura' || est.menu || est.ajuste) return;
  if (leitor.modo() === 'rolagem') { est.seguindoCelularAte = 0; verificarPausa(); return; } // a rolagem nativa cuida disso
  if (Date.now() - rodaT < 350) return;
  rodaT = Date.now();
  paginar(e.deltaY > 0 ? 1 : -1);
}
document.addEventListener('wheel', tratarRoda, { passive: true });
leitor.on('roda', tratarRoda);
$('b-ant').addEventListener('click', () => paginar(-1));
$('b-prox').addEventListener('click', () => paginar(1));
$('b-menu').addEventListener('click', abrirMenu);

// ---------------- Rolagem automática ----------------
let autoSuspensa = false;
function alternarAuto(ligar) {
  if (!leitor.aberto()) return;
  if (leitor.modo() !== 'rolagem') { aviso('A rolagem automática funciona no modo Rolagem (Aparência → Leitura).', null, null, true); return; }
  const ativo = ligar == null ? !leitor.autoEstado().ativo : ligar;
  leitor.auto(ativo, est.prefs.velocidade);
  autoSuspensa = false;
  mostrarAuto();
  if (ativo) aviso('Rolagem automática: ' + est.prefs.velocidade + ' linhas por minuto. ← → ajustam a velocidade; ▶❚❚ ou OK pausam.');
  else aviso('Rolagem automática pausada.');
  enviarPosicaoAoVivo(true);
}
function mudarVelocidade(d) {
  definirPrefs(Object.assign({}, est.prefs, { velocidade: passoVelocidade(est.prefs.velocidade, d) }), true);
  leitor.auto(null, est.prefs.velocidade);
  mostrarAuto();
  aviso('Velocidade: ' + est.prefs.velocidade + ' linhas por minuto');
  enviarPosicaoAoVivo(true);
}
function mostrarAuto() {
  const a = leitor.autoEstado();
  $('r-auto').hidden = !a.ativo;
  $('r-auto').textContent = '▶ automática · ' + a.lpm + ' linhas/min';
}
// menus e ajustes suspendem a rolagem; ao fechar, ela continua
function suspenderAuto(sim) {
  if (sim && leitor.autoEstado().ativo) { leitor.auto(false); autoSuspensa = true; }
  else if (!sim && autoSuspensa) { autoSuspensa = false; leitor.auto(true, est.prefs.velocidade); }
  mostrarAuto();
}
leitor.on('auto', a => { mostrarAuto(); if (a.fim) aviso('Fim do livro.'); enviarPosicaoAoVivo(true); });

function paginar(d) {
  if (!leitor.aberto()) return;
  est.seguindoCelularAte = 0;
  if (d > 0) leitor.proxima(); else leitor.anterior();
  verificarPausa();
}

// Lembrete opcional de pausa
function verificarPausa() {
  const m = est.prefs.pausa;
  if (!m || !est.pausaDesde) return;
  if (Date.now() - est.pausaDesde >= m * 60000) {
    est.pausaDesde = Date.now();
    aviso('Você está lendo há ' + m + ' minutos. Que tal uma pausa?', 'Continuar lendo', () => { est.pausaDesde = Date.now(); });
  }
}

// ---------------- Biblioteca ----------------
function capaEl(livro, classe) {
  const c = el('div', { classe: 'capa ' + (classe || '') });
  if (livro.capaUrl) {
    const img = el('img', { alt: '', src: livro.capaUrl });
    img.onerror = () => { img.remove(); c.appendChild(el('span', { classe: 'sem', texto: livro.titulo })); };
    c.appendChild(img);
  } else c.appendChild(el('span', { classe: 'sem', texto: livro.titulo }));
  return c;
}

function renderBiblioteca() {
  const livros = est.livros.slice().sort((a, b) => {
    const ta = a.estado ? Date.parse(a.estado.atualizado_em) : 0, tb = b.estado ? Date.parse(b.estado.atualizado_em) : 0;
    return tb - ta || Date.parse(b.criado_em || 0) - Date.parse(a.criado_em || 0);
  });
  const cont = $('bib-continuar'); cont.innerHTML = '';
  const lista = $('bib-lista'); lista.innerHTML = '';
  $('bib-vazia').hidden = livros.length > 0;
  $('bib-outros-titulo').hidden = livros.length < 2;
  if (!livros.length) return;
  const prim = livros[0];
  const p = prim.estado && prim.estado.percentual;
  const card = el('button', { classe: 'continuar', 'data-foco': true }, [
    capaEl(prim),
    el('div', null, [
      el('p', { classe: 'rotulo', texto: prim.estado ? 'Continuar leitura' : 'Começar a ler' }),
      el('h1', { texto: prim.titulo }),
      prim.autor ? el('p', { classe: 'autor', texto: prim.autor }) : null,
      prim.estado ? el('p', { classe: 'onde', texto: [prim.estado.capitulo, pct(p) ? pct(p) + ' lido' : ''].filter(Boolean).join(' · ') }) : null,
      p != null ? (() => { const b = el('div', { classe: 'barra' }, [el('i')]); b.firstChild.style.width = Math.round(p * 100) + '%'; return b; })() : null
    ])
  ]);
  card.addEventListener('click', () => abrirLivro(prim.id));
  cont.appendChild(card);
  const a = document.activeElement;
  const camadaAberta = !$('painel-ajuste').hidden || !$('menu').hidden || (!$('aviso').hidden && !$('aviso-botao').hidden);
  if (est.tela === 't-biblioteca' && !camadaAberta && (!a || a === document.body || !document.body.contains(a) || $('bib-topo-acoes').contains(a))) {
    setTimeout(() => card.focus(), 0);
  }
  livros.slice(1).forEach(l => {
    const b = el('button', { classe: 'livro-item', 'data-foco': true }, [
      capaEl(l), el('span', { classe: 't', texto: l.titulo }),
      el('span', { classe: 'p', texto: l.estado && l.estado.percentual != null ? pct(l.estado.percentual) + ' lido' : (l.autor || '') })
    ]);
    b.addEventListener('click', () => abrirLivro(l.id));
    lista.appendChild(b);
  });
}

async function carregarBiblioteca(silencioso) {
  try {
    est.livros = await est.dados.livros();
    renderBiblioteca();
    return true;
  } catch (e) {
    if (!silencioso) aviso('Não foi possível carregar a biblioteca. ' + traduzirErro(e), 'Tentar novamente', () => carregarBiblioteca(), true);
    return false;
  }
}

function irBiblioteca() {
  acordado.desligar();
  if (leitor.aberto()) { salvarPosicaoAgora(); leitor.fechar(); }
  est.livro = null;
  fecharMenu(true);
  $('painel-ajuste').hidden = true; est.ajuste = false;
  mostrarTela('t-biblioteca');
  enviarStatus();
  carregarBiblioteca(true);
}

$('b-ajuste').addEventListener('click', () => abrirAjuste(true));
$('b-atualizar').addEventListener('click', () => carregarBiblioteca());
$('b-desconectar').addEventListener('click', () => {
  aviso('Desconectar esta TV da sua conta?', 'Desconectar', async () => {
    try { await est.dados.desconectar(); } catch (e) { aviso(traduzirErro(e), null, null, true); return; }
    location.reload();
  });
});

// ---------------- Leitura ----------------
async function abrirLivro(id, cfiDestino) {
  const livro = est.livros.find(l => l.id === id);
  if (!livro) { aviso('Este livro não está mais na biblioteca.', null, null, true); return; }
  if (est.livro && est.livro.id === id && leitor.aberto()) { if (cfiDestino) leitor.irPara(cfiDestino); return; }
  if (leitor.aberto()) { salvarPosicaoAgora(); leitor.fechar(); }
  est.livro = livro;
  fecharMenu(true);
  mostrarTela('t-leitura');
  $('abrindo').hidden = false;
  $('abrindo-texto').textContent = 'Abrindo “' + livro.titulo + '”…';
  aplicarAparencia();
  try {
    const [buffer, locais, estadoServidor, destaques] = await Promise.all([
      est.dados.arquivo(livro), est.dados.locais(id).catch(() => null), est.dados.estado(id).catch(() => null),
      est.dados.destaques(id).catch(() => [])
    ]);
    const local = lerLocal('leitor-pos-' + id);
    let estado = estadoServidor;
    if (local && (!estado || Date.parse(local.atualizado_em) > Date.parse(estado.atualizado_em))) estado = local;
    if (est.livro !== livro) return;
    await leitor.abrir(buffer, {
      cfi: cfiDestino || (estado && estado.cfi), locais, destaques, prefs: est.prefs, dims: dimensoes(), escala: escala()
    });
    $('abrindo').hidden = true;
    acordado.ligar();
    focarPrimeiro();
  } catch (e) {
    console.error(e);
    $('abrindo-texto').textContent = 'Não foi possível abrir este livro. ' + traduzirErro(e);
    aviso('Não foi possível abrir o livro.', 'Tentar novamente', () => { est.livro = null; abrirLivro(id, cfiDestino); }, true);
  }
}

let posPendente = null, posT = null;
leitor.on('local', l => {
  est.local = l;
  est.movidoEm = new Date().toISOString();
  $('r-cap').textContent = l.capitulo || '';
  $('r-pct').textContent = l.percentual != null ? pct(l.percentual) : '';
  $('r-barra').style.width = l.percentual != null ? (l.percentual * 100).toFixed(1) + '%' : '0';
  if (!est.livro) return;
  const registro = { cfi: l.cfi, percentual: l.percentual, capitulo: l.capitulo, atualizado_em: new Date().toISOString() };
  guardarLocal('leitor-pos-' + est.livro.id, registro);
  est.livro.estado = registro;
  posPendente = { id: est.livro.id, registro };
  clearTimeout(posT);
  posT = setTimeout(salvarPosicaoAgora, 1500);
  agendarStatus();
  enviarPosicaoAoVivo();
});

// Posição ao vivo para o celular acompanhar a rolagem (rápido, sem esperar o banco).
let enviarAoVivo = null, aoVivoT = null, aoVivoUlt = 0;
function enviarPosicaoAoVivo(forcar) {
  if (!enviarAoVivo || !est.livro || !est.local) return;
  if (!forcar && Date.now() < (est.seguindoCelularAte || 0)) return; // quem conduz agora é o celular: não devolve a posição
  const mandar = () => {
    aoVivoUlt = Date.now();
    enviarAoVivo({ livro_id: est.livro.id, cfi: est.local.cfi, cfi_fim: est.local.cfiFim, capitulo: est.local.capitulo, percentual: est.local.percentual, auto: leitor.autoEstado(), cpl: Math.round(leitor.caracteresPorLinha()) });
  };
  clearTimeout(aoVivoT);
  const intervalo = leitor.autoEstado().ativo ? 120 : 250;
  if (Date.now() - aoVivoUlt > intervalo) mandar(); else aoVivoT = setTimeout(mandar, intervalo);
}
leitor.on('locais', json => {
  if (est.livro) est.dados.salvarLocais(est.livro.id, json).catch(() => { /* só melhora o progresso; tenta outra vez na próxima abertura */ });
});

function salvarPosicaoAgora() {
  clearTimeout(posT);
  if (!posPendente || !est.dados) return;
  const p = posPendente; posPendente = null;
  est.dados.salvarEstado(p.id, p.registro).catch(() => {
    if (!posPendente) posPendente = p;
    aviso('Não foi possível salvar a posição de leitura.', 'Tentar novamente', salvarPosicaoAgora, true);
  });
}

// ---------------- Status para o celular e comandos ----------------
let statusT = null;
function agendarStatus() { clearTimeout(statusT); statusT = setTimeout(enviarStatus, 800); }

async function recarregarDestaques() {
  if (!est.livro || !leitor.aberto()) return;
  const id = est.livro.id;
  try { const l = await est.dados.destaques(id); if (est.livro && est.livro.id === id) leitor.definirDestaques(l); } catch (e) { /* tenta na próxima mudança */ }
}
function enviarStatus() {
  if (!est.dados) return;
  const s = { tela: est.tela === 't-leitura' ? 'leitura' : 'biblioteca' };
  if (est.livro) {
    s.livro_id = est.livro.id; s.titulo = est.livro.titulo;
    if (est.local) {
      s.capitulo = est.local.capitulo; s.percentual = est.local.percentual; s.inicio = est.local.inicio; s.fim = est.local.fim;
      s.cfi = est.local.cfi; s.cfi_fim = est.local.cfiFim; s.movido_em = est.movidoEm;
    }
  }
  est.dados.status(s).catch(() => { /* tentará de novo no próximo envio */ });
}
setInterval(() => { if (est.dados) enviarStatus(); }, 60000);

function executarComando(c) {
  const p = c.dados || {};
  if (c.tipo === 'proxima') { if (est.tela === 't-leitura') paginar(1); }
  else if (c.tipo === 'anterior') { if (est.tela === 't-leitura') paginar(-1); }
  else if (c.tipo === 'abrir') abrirLivroAtualizando(p.livro_id);
  else if (c.tipo === 'ir' && p.href) { if (est.tela === 't-leitura') { fecharMenu(); leitor.irPara(p.href); } }
  else if (c.tipo === 'biblioteca') irBiblioteca();
}

async function abrirLivroAtualizando(id) {
  if (!est.livros.find(l => l.id === id)) await carregarBiblioteca(true);
  abrirLivro(id);
}

// ---------------- Dados: Supabase ----------------
function dadosSupabase(sessao, dispositivoId) {
  const s = supa();
  const uid = sessao.user.id;
  const ouvintes = {};
  return {
    conta: () => sessao.user.email || '',
    async preferencias() {
      const r = await s.from('preferencias').select('dados').eq('user_id', uid).maybeSingle();
      if (r.error) throw r.error;
      return r.data ? r.data.dados : null;
    },
    async salvarPreferencias(p) {
      const r = await s.from('preferencias').upsert({ user_id: uid, dados: p, atualizado_em: new Date().toISOString() });
      if (r.error) throw r.error;
    },
    async livros() {
      const r = await s.from('livros').select('id,titulo,autor,capa_path,arquivo_path,tamanho,criado_em,estado_leitura(cfi,percentual,capitulo,atualizado_em)').order('criado_em', { ascending: false });
      if (r.error) throw r.error;
      const capas = r.data.filter(l => l.capa_path).map(l => l.capa_path);
      let urls = {};
      if (capas.length) {
        const u = await s.storage.from('livros').createSignedUrls(capas, 3600 * 6);
        if (!u.error) u.data.forEach(x => { if (x.signedUrl) urls[x.path] = x.signedUrl; });
      }
      return r.data.map(l => ({
        id: l.id, titulo: l.titulo || 'Sem título', autor: l.autor || '', arquivo_path: l.arquivo_path, tamanho: l.tamanho,
        criado_em: l.criado_em, capaUrl: urls[l.capa_path] || null,
        estado: (Array.isArray(l.estado_leitura) ? l.estado_leitura[0] : l.estado_leitura) || null
      }));
    },
    async arquivo(livro) {
      const cache = await lerCache(livro.id, livro.tamanho);
      if (cache) return cache;
      const r = await s.storage.from('livros').download(livro.arquivo_path);
      if (r.error) throw r.error;
      const buf = await r.data.arrayBuffer();
      gravarCache(livro.id, livro.tamanho, buf);
      return buf;
    },
    async locais(id) {
      const r = await s.from('livros').select('locais').eq('id', id).maybeSingle();
      if (r.error) throw r.error;
      return r.data ? r.data.locais : null;
    },
    async salvarLocais(id, json) {
      const r = await s.from('livros').update({ locais: json }).eq('id', id);
      if (r.error) throw r.error;
    },
    async estado(id) {
      const r = await s.from('estado_leitura').select('cfi,percentual,capitulo,atualizado_em').eq('livro_id', id).maybeSingle();
      if (r.error) throw r.error;
      return r.data;
    },
    async salvarEstado(id, e) {
      const r = await s.from('estado_leitura').upsert(Object.assign({ user_id: uid, livro_id: id }, e));
      if (r.error) throw r.error;
    },
    async destaques(id) {
      const r = await s.from('destaques').select('id,cfi,cor,nota,estilo,nota_estilo').eq('livro_id', id);
      if (r.error) throw r.error;
      return r.data;
    },
    async status(st) {
      const r = await s.from('dispositivos').update({ estado: st, visto_em: new Date().toISOString() }).eq('id', dispositivoId);
      if (r.error) throw r.error;
    },
    ouvir(fns) {
      Object.assign(ouvintes, fns);
      const canal = s.channel('tv-' + dispositivoId)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'preferencias', filter: 'user_id=eq.' + uid }, m => {
          if (m.new && m.new.dados && ouvintes.prefs) ouvintes.prefs(m.new.dados);
        })
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'comandos', filter: 'dispositivo_id=eq.' + dispositivoId }, m => {
          const c = m.new;
          if (!c || Date.now() - Date.parse(c.criado_em) > 60000) return;
          ouvintes.comando && ouvintes.comando(c);
          s.from('comandos').delete().eq('id', c.id).then(() => {});
        })
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'dispositivos', filter: 'id=eq.' + dispositivoId }, m => {
          if (m.new && m.new.revogado_em && ouvintes.revogado) ouvintes.revogado();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'destaques' }, () => {
          ouvintes.destaques && ouvintes.destaques();
        })
        .on('postgres_changes', { event: '*', schema: 'public', table: 'livros', filter: 'user_id=eq.' + uid }, () => {
          ouvintes.livros && ouvintes.livros();
        })
        .subscribe(st => { ouvintes.conexao && ouvintes.conexao(st); });
      return canal;
    },
    // Canal ao vivo (sem banco) para rolar TV e celular juntos.
    aoVivo(aoRolar) {
      const canal = s.channel('leitor-' + dispositivoId, { config: { broadcast: { self: false } } });
      canal.on('broadcast', { event: 'rolar' }, m => aoRolar(m.payload || {})).subscribe();
      return p => canal.send({ type: 'broadcast', event: 'posicao', payload: p });
    },
    async desconectar() {
      const tk = (await s.auth.getSession()).data.session;
      await funcaoPareamento('desconectar', { dispositivo_id: dispositivoId }, tk && tk.access_token);
      await s.auth.signOut({ scope: 'local' });
      try { localStorage.removeItem('leitor-tv-dispositivo'); } catch (e) { /* ignora */ }
    }
  };
}

// ---------------- Dados: modo de teste (só no computador, com ?teste=1) ----------------
function dadosTeste() {
  const livros = [];
  const arquivos = {};
  return {
    conta: () => 'modo de teste',
    async preferencias() { return lerLocal('teste-prefs'); },
    async salvarPreferencias(p) { guardarLocal('teste-prefs', p); },
    async livros() {
      return livros.map(l => Object.assign({}, l, { estado: lerLocal('teste-estado-' + l.id) }));
    },
    async arquivo(l) { return arquivos[l.id].slice(0); },
    async locais(id) { return lerLocal('teste-locais-' + id); },
    async salvarLocais(id, j) { guardarLocal('teste-locais-' + id, j); },
    async estado(id) { return lerLocal('teste-estado-' + id); },
    async salvarEstado(id, e) { if (window.__falharSalvar) throw new Error('falha simulada'); guardarLocal('teste-estado-' + id, e); },
    async destaques(id) { return lerLocal('teste-destaques-' + id) || []; },
    aoVivo(aoRolar) {
      const bc = new BroadcastChannel('leitor-teste');
      bc.onmessage = m => { if (m.data && m.data.evento === 'rolar') aoRolar(m.data.payload); };
      window.__teste.bc = bc;
      return p => bc.postMessage({ evento: 'posicao', payload: p });
    },
    async status() {},
    ouvir() {},
    async desconectar() {},
    async adicionar(buf, id) {
      const d = await extrairDados(buf.slice(0));
      arquivos[id] = buf;
      livros.push({ id, titulo: d.titulo || 'Sem título', autor: d.autor, tamanho: buf.byteLength, criado_em: new Date().toISOString(),
        capaUrl: d.capa ? URL.createObjectURL(d.capa) : null });
    }
  };
}

// ---------------- Pareamento ----------------
let pollT = null, contagemT = null;
async function iniciarPareamento() {
  mostrarTela('t-conectar');
  const endereco = new URL('celular.html', location.href);
  $('c-endereco').textContent = endereco.host + endereco.pathname;
  $('c-tentar').hidden = true;
  const estado = $('c-estado');
  estado.classList.remove('erro');
  estado.textContent = 'Gerando código…';
  clearTimeout(pollT); clearInterval(contagemT);
  let p;
  try {
    p = await funcaoPareamento('iniciar', { nome: 'TV LG' });
  } catch (e) {
    estado.classList.add('erro');
    estado.textContent = traduzirErro(e);
    $('c-codigo').textContent = '––––––';
    $('c-qr').innerHTML = '';
    $('c-tentar').hidden = false;
    focarPrimeiro();
    return;
  }
  $('c-codigo').textContent = p.codigo;
  const url = endereco.href + '?codigo=' + p.codigo;
  const qr = qrcode(0, 'M'); qr.addData(url); qr.make();
  $('c-qr').innerHTML = qr.createSvgTag({ cellSize: 6, margin: 0, scalable: true });
  estado.textContent = 'Aguardando o iPhone…';
  const expira = Date.parse(p.expira_em);
  const contar = () => {
    const s = Math.max(0, Math.round((expira - Date.now()) / 1000));
    $('c-validade').textContent = 'Código válido por ' + Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');
    if (s <= 0) { clearInterval(contagemT); iniciarPareamento(); }
  };
  contar(); contagemT = setInterval(contar, 1000);
  let falhas = 0;
  const verificar = async () => {
    try {
      const r = await funcaoPareamento('verificar', { segredo: p.segredo });
      falhas = 0;
      estado.classList.remove('erro');
      if (r.status === 'pronto') {
        clearInterval(contagemT);
        estado.textContent = 'iPhone conectado. Entrando…';
        await concluirPareamento(r);
        return;
      }
      if (r.status === 'expirado') { clearInterval(contagemT); iniciarPareamento(); return; }
      estado.textContent = 'Aguardando o iPhone…';
    } catch (e) {
      falhas++;
      estado.classList.add('erro');
      estado.textContent = traduzirErro(e) + ' Tentando de novo…';
    }
    pollT = setTimeout(verificar, falhas ? Math.min(15000, 2500 * (falhas + 1)) : 2500);
  };
  pollT = setTimeout(verificar, 2500);
}
$('c-tentar').addEventListener('click', iniciarPareamento);

async function concluirPareamento(r) {
  const s = supa();
  let v = await s.auth.verifyOtp({ token_hash: r.token_hash, type: 'magiclink' });
  if (v.error) v = await s.auth.verifyOtp({ token_hash: r.token_hash, type: 'email' });
  if (v.error) {
    $('c-estado').classList.add('erro');
    $('c-estado').textContent = 'Não foi possível concluir a conexão. ' + traduzirErro(v.error);
    $('c-tentar').hidden = false;
    focarPrimeiro();
    return;
  }
  const reg = await s.rpc('registrar_sessao_tv', { p_dispositivo: r.dispositivo_id });
  if (reg.error) console.error(reg.error);
  guardarLocal('leitor-tv-dispositivo', r.dispositivo_id);
  await iniciarSessao(v.data.session, r.dispositivo_id);
}

// ---------------- Início ----------------
async function iniciarSessao(sessao, dispositivoId) {
  est.dados = dadosSupabase(sessao, dispositivoId);
  $('bib-conta').textContent = 'Conectada à conta ' + est.dados.conta() + ' · versão ' + __VERSAO__;
  await comecar();
  ligarAoVivo();
  est.dados.ouvir({
    prefs: p => {
      // ignora o eco das próprias mudanças enquanto a pessoa ainda está ajustando na TV
      if (Date.now() - mudancaLocal < 3000) return;
      const n = normalizarPrefs(p);
      if (JSON.stringify(n) === JSON.stringify(est.prefs)) return;
      est.prefs = n; guardarLocal('leitor-prefs', est.prefs); aplicarAparencia(); renderAjuste();
    },
    comando: executarComando,
    destaques: recarregarDestaques,
    revogado: async () => { await supa().auth.signOut({ scope: 'local' }); try { localStorage.removeItem('leitor-tv-dispositivo'); } catch (e) { /* ignora */ } location.reload(); },
    livros: () => { if (est.tela === 't-biblioteca') carregarBiblioteca(true); },
    conexaoAoVivo: null,
    conexao: st => {
      if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') aviso('Conexão com o celular instável. Tentando reconectar…', null, null, true);
    }
  });
}

function ligarAoVivo() {
  if (!est.dados.aoVivo) return;
  enviarAoVivo = est.dados.aoVivo(p => {
    if (!est.livro || p.livro_id !== est.livro.id || est.tela !== 't-leitura' || est.menu || est.ajuste) return;
    if (p.auto) {
      // o celular ligou/pausou a rolagem automática: a TV rola junto, na mesma velocidade
      if (p.auto.lpm) est.prefs = Object.assign({}, est.prefs, { velocidade: p.auto.lpm });
      if (leitor.modo() === 'rolagem') { leitor.auto(p.auto.ativo != null ? p.auto.ativo : null, est.prefs.velocidade); mostrarAuto(); }
      if (p.cfi) leitor.acompanhar(p.cfi);
      return;
    }
    est.seguindoCelularAte = Date.now() + 2500;
    leitor.acompanhar(p.cfi);
  });
}

async function comecar() {
  try {
    const p = await est.dados.preferencias();
    if (p) est.prefs = normalizarPrefs(p);
    else await est.dados.salvarPreferencias(est.prefs).catch(() => {});
  } catch (e) {
    aviso('Usando as preferências guardadas nesta TV; não foi possível buscar as da conta.', null, null, true);
  }
  aplicarAparencia();
  await carregarBiblioteca();
  if (!est.prefs.ajustado) abrirAjuste(true);
  else mostrarTela('t-biblioteca');
  enviarStatus();
}

async function iniciar() {
  aplicarAparencia();
  $('c-versao').textContent = 'Versão ' + __VERSAO__;
  window.addEventListener('resize', () => aplicarAparencia());
  if (MODO_TESTE) {
    $('banner-teste').hidden = false;
    est.dados = dadosTeste();
    window.__teste = {
      adicionar: async (b64, id) => {
        const bin = atob(b64); const u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        await est.dados.adicionar(u.buffer, id); await carregarBiblioteca();
      },
      est, leitor, abrirLivro, irBiblioteca, recarregarDestaques
    };
    await comecar();
    ligarAoVivo();
    return;
  }
  if (!configurado()) {
    mostrarTela('t-conectar');
    $('c-estado').textContent = 'Este site ainda não foi configurado: preencha o arquivo config.js com o endereço e a chave do Supabase.';
    $('c-estado').classList.add('erro');
    return;
  }
  const s = supa();
  const { data } = await s.auth.getSession();
  const dispositivoId = lerLocal('leitor-tv-dispositivo');
  if (data.session && dispositivoId) {
    const r = await s.from('dispositivos').select('id,revogado_em').eq('id', dispositivoId).maybeSingle();
    if (r.error) {
      mostrarTela('t-inicio');
      $('t-inicio').querySelector('p').textContent = 'Sem conexão com o servidor.';
      aviso(traduzirErro(r.error), 'Tentar novamente', () => location.reload(), true);
      return;
    }
    if (r.data && !r.data.revogado_em) { await iniciarSessao(data.session, dispositivoId); return; }
    await s.auth.signOut({ scope: 'local' });
  }
  iniciarPareamento();
}

iniciar().catch(e => {
  console.error(e);
  aviso('Erro ao iniciar: ' + traduzirErro(e), 'Recarregar', () => location.reload(), true);
});
