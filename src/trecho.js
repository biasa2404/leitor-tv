// O texto no celular é o principal: a TV espelha o que está aqui. O celular nunca se ajusta sozinho.
// Toques são capturados por uma camada por cima do texto, porque o Safari do iPhone não entrega
// toques feitos dentro do capítulo (que fica numa área protegida, sem scripts).
import ePub from 'epubjs';
import { cssConteudo } from './leitor.js';
import { TEMAS } from './comum.js';
import { desenharMarcas, destaqueEm } from './marcas.js';
import { cfiNoTopo, alinhar } from './posicao.js';

export function criarTrecho(alvo, camada) {
  let livro = null, rend = null, livroId = null, prefs = null;
  let destaques = [];
  let selecao = null;
  let modoMarcar = false, inicioMarcar = null;
  const areas = new WeakMap();
  const ouvintes = {};
  const emitir = (nome, d) => (ouvintes[nome] || []).forEach(f => { try { f(d); } catch (e) { console.error(e); } });
  // rolagem automática local (contínua, em frações de pixel)
  const auto = { ativo: false, pxs: 0, raf: null, ultimo: 0, pos: 0 };

  function css() {
    return cssConteudo(Object.assign({}, prefs, { tamanho: 18, entrelinha: 1.6, alinhamento: 'esquerda' }), 1) +
      'body{padding:6px 36px 6px 16px !important;margin:0 !important;box-sizing:border-box !important}' +
      '*{-webkit-user-select:text !important;user-select:text !important}' +
      '::selection{background:rgba(64,128,220,.35) !important}';
  }

  function aplicarFundo() {
    const t = TEMAS[prefs.tema] || TEMAS.creme;
    alvo.style.background = t.fundo;
    alvo.style.color = t.texto;
  }

  function container() { return rend && rend.manager && rend.manager.container; }

  function redesenhar() {
    if (!rend) return;
    rend.getContents().forEach(c => {
      try { areas.set(c.document, desenharMarcas(c, destaques, { tema: prefs.tema, fonteBase: 18, celular: true })); } catch (e) { console.error(e); }
    });
    atualizarAlvos();
  }

  // Áreas tocáveis por cima de cada marcação: tocar nela abre a edição (o toque dentro do texto não chega no iPhone).
  let alvosRaf = null;
  function atualizarAlvos() {
    if (alvosRaf) return;
    alvosRaf = requestAnimationFrame(() => {
      alvosRaf = null;
      Array.prototype.slice.call(camada.querySelectorAll('.alvo-marca')).forEach(e => e.remove());
      if (!rend) return;
      const base = camada.getBoundingClientRect();
      rend.manager.views.all().forEach(v => {
        if (!v.iframe || !v.contents) return;
        const ir = v.iframe.getBoundingClientRect();
        (areas.get(v.contents.document) || []).forEach(a => a.linhas.forEach(l => {
          const top = ir.top + l.y - base.top, left = ir.left + l.x - base.left;
          if (top + l.h < 0 || top > base.height) return;
          const d = document.createElement('div');
          d.className = 'alvo-marca';
          d.setAttribute('data-id', a.id);
          d.style.cssText = 'position:absolute;pointer-events:auto;left:' + Math.round(left - 2) + 'px;top:' + Math.round(top - 2) + 'px;width:' + Math.round(l.w + 4) + 'px;height:' + Math.round(l.h + 4) + 'px';
          camada.appendChild(d);
        }));
      });
    });
  }

  // Avisa a TV sobre o trecho no alto (no máximo ~7 vezes por segundo).
  let avisoT = null, avisoUlt = 0;
  function avisarPosicao() {
    if (!rend) return;
    const mandar = () => { avisoT = null; avisoUlt = Date.now(); const t = cfiNoTopo(rend); if (t) emitir('rolou', t.cfi); };
    if (avisoT) return;
    const espera = Math.max(0, 140 - (Date.now() - avisoUlt));
    avisoT = setTimeout(mandar, espera);
  }

  // ---- Toques por cima do texto ----
  function pontoNoCapitulo(x, y) {
    const views = rend ? rend.manager.views.all() : [];
    for (let i = 0; i < views.length; i++) {
      const v = views[i];
      if (!v.iframe || !v.contents) continue;
      const r = v.iframe.getBoundingClientRect();
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return { contents: v.contents, x: x - r.left, y: y - r.top };
    }
    return null;
  }

  function palavraEm(doc, x, y) {
    let r = null;
    if (doc.caretRangeFromPoint) r = doc.caretRangeFromPoint(x, y);
    else if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(x, y); if (p) { r = doc.createRange(); r.setStart(p.offsetNode, p.offset); } }
    if (!r || r.startContainer.nodeType !== 3) return null;
    const no = r.startContainer, t = no.textContent;
    let a = r.startOffset, b = r.startOffset;
    while (a > 0 && /[\wÀ-ÿ’'-]/.test(t[a - 1])) a--;
    while (b < t.length && /[\wÀ-ÿ’'-]/.test(t[b])) b++;
    if (a === b) return null;
    return { no, a, b };
  }

  function mostrarSelecao(contents, range) {
    try { const s = contents.window.getSelection(); s.removeAllRanges(); s.addRange(range); } catch (e) { /* ignora */ }
  }

  function tocou(x, y) {
    const p = pontoNoCapitulo(x, y);
    if (!p) return;
    if (!modoMarcar) {
      const id = destaqueEm(areas.get(p.contents.document) || [], p.x, p.y);
      if (id) emitir('toque', { id });
      return;
    }
    if (!inicioMarcar) {
      const id = destaqueEm(areas.get(p.contents.document) || [], p.x, p.y);
      if (id) { definirModoMarcar(false); emitir('toque', { id }); return; }
    }
    const w = palavraEm(p.contents.document, p.x, p.y);
    if (!w) return;
    if (!inicioMarcar || inicioMarcar.contents !== p.contents) {
      inicioMarcar = { contents: p.contents, w };
      const r = p.contents.document.createRange(); r.setStart(w.no, w.a); r.setEnd(w.no, w.b);
      mostrarSelecao(p.contents, r);
      emitir('marcarPasso', 2);
      return;
    }
    const i = inicioMarcar.w;
    const r = p.contents.document.createRange();
    const iPrimeiro = i.no === w.no ? i.a <= w.a : !(i.no.compareDocumentPosition(w.no) & 2);
    if (iPrimeiro) { r.setStart(i.no, i.a); r.setEnd(w.no, w.b); } else { r.setStart(w.no, w.a); r.setEnd(i.no, i.b); }
    mostrarSelecao(p.contents, r);
    inicioMarcar = null;
    definirModoMarcar(false, true);
    selecao = { cfi: p.contents.cfiFromRange(r), texto: r.toString().trim(), contents: p.contents };
    emitir('selecao', { cfi: selecao.cfi, texto: selecao.texto });
  }

  function definirModoMarcar(ligar, semAviso) {
    modoMarcar = !!ligar; inicioMarcar = null;
    // a camada só intercepta toques no modo de marcar; fora dele, o texto rola normalmente
    camada.style.pointerEvents = modoMarcar ? 'auto' : 'none';
    if (modoMarcar) api.auto(false);
    emitir('marcarPasso', modoMarcar && !semAviso ? 1 : 0);
  }

  // Na camada: toque curto = escolher palavra; arrastar = rolar o texto.
  let ini = null;
  camada.addEventListener('touchstart', e => { const t = e.touches[0]; ini = { x: t.clientX, y: t.clientY, y0: t.clientY, tempo: Date.now(), moveu: false }; }, { passive: true });
  camada.addEventListener('touchmove', e => {
    if (!ini) return;
    const t = e.touches[0], c = container();
    if (Math.abs(t.clientY - ini.y0) > 8 || Math.abs(t.clientX - ini.x) > 8) ini.moveu = true;
    if (ini.moveu && c) { c.scrollTop += (ini.y - t.clientY); ini.y = t.clientY; }
    if (e.cancelable) e.preventDefault();
  }, { passive: false });
  function tocouAlvo(el) {
    const a = el && el.closest && el.closest('.alvo-marca');
    if (a && !modoMarcar) { emitir('toque', { id: a.getAttribute('data-id') }); return true; }
    return false;
  }
  let ultimoToque = 0;
  camada.addEventListener('touchend', e => {
    const t = e.changedTouches[0];
    if (ini && t && !ini.moveu && Date.now() - ini.tempo < 700) {
      if (e.cancelable) e.preventDefault();
      ultimoToque = Date.now();
      if (!tocouAlvo(e.target)) tocou(t.clientX, t.clientY);
    }
    ini = null;
  }, { passive: false });
  camada.addEventListener('click', e => { if (Date.now() - ultimoToque < 600) return; if (!tocouAlvo(e.target)) tocou(e.clientX, e.clientY); }); // computador (mouse)

  // Seleção nativa (tocar e segurar), conferida de fora do capítulo.
  function verificarSelecao() {
    if (!rend || modoMarcar) return;
    rend.getContents().forEach(c => {
      try {
        const sel = c.window.getSelection();
        if (!sel || sel.isCollapsed || !sel.rangeCount) return;
        const texto = sel.toString().trim();
        if (!texto) return;
        const cfi = c.cfiFromRange(sel.getRangeAt(0));
        if (selecao && selecao.cfi === cfi) return;
        selecao = { cfi, texto, contents: c };
        emitir('selecao', { cfi, texto });
      } catch (e) { /* ignora */ }
    });
  }
  setInterval(verificarSelecao, 500);

  // ---- Rolagem automática no celular (a TV espelha) ----
  function deslocar(frac) {
    const c = container(); if (!c) return;
    const v = frac ? 'translate3d(0,' + (-frac).toFixed(2) + 'px,0)' : '';
    Array.prototype.forEach.call(c.children, el => { if (el.style.transform !== v) el.style.transform = v; });
  }
  function passoAuto(t) {
    const c = container();
    if (!auto.ativo || !c) { auto.raf = null; deslocar(0); return; }
    if (!auto.ultimo) { auto.ultimo = t; auto.pos = c.scrollTop; }
    const dt = Math.min(100, t - auto.ultimo); auto.ultimo = t;
    if (Math.abs(c.scrollTop - Math.floor(auto.pos)) > 2) auto.pos = c.scrollTop; // a pessoa rolou: continua dali
    auto.pos += auto.pxs * dt / 1000;
    const base = Math.floor(auto.pos);
    if (c.scrollTop !== base) {
      c.scrollTop = base;
      if (c.scrollTop < base - 1) { api.auto(false); emitir('autoFim'); return; }
    }
    deslocar(auto.pos - base);
    auto.raf = requestAnimationFrame(passoAuto);
  }

  const api = {
    on(nome, f) { (ouvintes[nome] = ouvintes[nome] || []).push(f); },
    livroAtual: () => livroId,

    async abrir(id, buffer, p, cfiInicial) {
      this.fechar();
      livroId = id; prefs = p;
      aplicarFundo();
      livro = ePub(buffer);
      await livro.ready;
      rend = livro.renderTo(alvo, { width: '100%', height: '100%', flow: 'scrolled', manager: 'continuous', allowScriptedContent: false });
      rend.hooks.content.register(contents => {
        contents.addStylesheetCss(css(), 'leitor-cel');
        Array.prototype.forEach.call(contents.document.querySelectorAll('script'), s => s.remove());
        setTimeout(redesenhar, 60);
        if (contents.document.fonts && contents.document.fonts.ready) contents.document.fonts.ready.then(() => setTimeout(redesenhar, 60));
      });
      rend.on('rendered', () => setTimeout(redesenhar, 60));
      await rend.display(cfiInicial || undefined);
      if (cfiInicial) { await new Promise(r => setTimeout(r, 150)); alinhar(rend, cfiInicial, false, 4); }
      container().addEventListener('scroll', avisarPosicao, { passive: true });
      container().addEventListener('scroll', atualizarAlvos, { passive: true });
    },

    // Leva o celular até um trecho (só quando a pessoa pede).
    async irPara(cfi) {
      if (!rend || !cfi) return;
      if (!alinhar(rend, cfi, false, 4)) {
        try { await rend.display(cfi); } catch (e) { return; }
        await new Promise(r => setTimeout(r, 150));
        alinhar(rend, cfi, false, 4);
      }
      avisarPosicao();
    },

    marcar(ligar) { definirModoMarcar(ligar); },
    rolarTela(dir) {
      const c = container(); if (!c) return false;
      c.scrollBy({ top: Math.round(c.clientHeight * 0.8) * dir, behavior: 'smooth' });
      return true;
    },
    limparSelecao() {
      if (selecao && selecao.contents) { try { selecao.contents.window.getSelection().removeAllRanges(); } catch (e) { /* ignora */ } }
      selecao = null;
    },

    // pxs: pixels por segundo nesta tela
    auto(ativo, pxs) {
      if (pxs) auto.pxs = pxs;
      if (ativo != null) auto.ativo = !!ativo && !!rend;
      if (!auto.ativo) deslocar(0);
      if (auto.ativo && !auto.raf) { auto.ultimo = 0; auto.raf = requestAnimationFrame(passoAuto); }
      return auto.ativo;
    },
    autoAtivo: () => auto.ativo,
    // estimativa de caracteres por linha (para converter a velocidade da TV para esta tela)
    caracteresPorLinha() {
      const c = container(); const w = c ? c.clientWidth - 52 : 330;
      return Math.max(20, w / (18 * 0.48));
    },
    alturaLinha: () => 18 * 1.6,

    definirDestaques(lista) { destaques = lista || []; redesenhar(); },
    definirPrefs(p) {
      prefs = p;
      aplicarFundo();
      if (rend) { rend.getContents().forEach(c => c.addStylesheetCss(css(), 'leitor-cel')); setTimeout(redesenhar, 80); }
    },

    fechar() {
      api.auto(false);
      definirModoMarcar(false, true);
      if (rend) { try { rend.destroy(); } catch (e) { /* ignora */ } }
      if (livro) { try { livro.destroy(); } catch (e) { /* ignora */ } }
      rend = null; livro = null; livroId = null; selecao = null;
      alvo.innerHTML = '';
    }
  };
  return api;
}
