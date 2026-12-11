// O texto no celular é o principal: a TV espelha o que está aqui. O celular nunca se ajusta sozinho.
// Toques são capturados por uma camada por cima do texto, porque o Safari do iPhone não entrega
// toques feitos dentro do capítulo (que fica numa área protegida, sem scripts).
import ePub from 'epubjs';
import { cssConteudo } from './leitor.js';
import { TEMAS, guardarLocal, lerLocal } from './comum.js';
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
      try { areas.set(c.document, desenharMarcas(c, destaques, { tema: prefs.tema, letra: prefs.letra, fonteBase: 18, celular: true })); } catch (e) { console.error(e); }
    });
    atualizarAlvos();
  }

  // Áreas tocáveis sobre cada marcação. Ficam DENTRO da área que rola (rolam junto com o texto, sem
  // recalcular a cada movimento) e recebem o toque, que dentro do capítulo não chega no iPhone.
  let alvosT = null, camadaAlvos = null;
  function atualizarAlvos() {
    clearTimeout(alvosT);
    alvosT = setTimeout(() => {
      const c = container();
      if (!c) return;
      if (!camadaAlvos || camadaAlvos.parentNode !== c) {
        camadaAlvos = document.createElement('div');
        camadaAlvos.style.cssText = 'position:absolute;left:0;top:0;width:0;height:0;z-index:3';
        c.style.position = c.style.position || 'relative';
        c.appendChild(camadaAlvos);
      }
      camadaAlvos.innerHTML = '';
      const cr = c.getBoundingClientRect();
      rend.manager.views.all().forEach(v => {
        if (!v.iframe || !v.contents) return;
        const ir = v.iframe.getBoundingClientRect();
        const baseY = ir.top - cr.top + c.scrollTop, baseX = ir.left - cr.left;
        (areas.get(v.contents.document) || []).forEach(a => a.linhas.forEach(l => {
          const d = document.createElement('div');
          d.className = 'alvo-marca';
          d.setAttribute('data-id', a.id);
          d.style.cssText = 'position:absolute;left:' + Math.round(baseX + l.x - 2) + 'px;top:' + Math.round(baseY + l.y - 2) + 'px;width:' + Math.round(l.w + 4) + 'px;height:' + Math.round(l.h + 4) + 'px';
          camadaAlvos.appendChild(d);
        }));
      });
    }, 150);
  }
  // toque curto numa marcação abre a edição; arrastar sobre ela rola normalmente
  function ligarAlvos(c) {
    let t0 = null;
    c.addEventListener('touchstart', e => { const a = e.target.closest && e.target.closest('.alvo-marca'); if (!a) return; const t = e.touches[0]; t0 = { a, x: t.clientX, y: t.clientY, tempo: Date.now() }; }, { passive: true });
    c.addEventListener('touchend', e => {
      if (!t0) return; const t = e.changedTouches[0];
      if (t && Math.abs(t.clientX - t0.x) < 10 && Math.abs(t.clientY - t0.y) < 10 && Date.now() - t0.tempo < 600 && !modoMarcar) {
        if (e.cancelable) e.preventDefault();
        emitir('toque', { id: t0.a.getAttribute('data-id') });
      }
      t0 = null;
    }, { passive: false });
    c.addEventListener('click', e => { const a = e.target.closest && e.target.closest('.alvo-marca'); if (a && !modoMarcar) emitir('toque', { id: a.getAttribute('data-id') }); });
  }

  // Avisa a TV sobre o trecho no alto (no máximo ~7 vezes por segundo).
  let avisoT = null, avisoUlt = 0, ultimoAviso = null;
  let posicao = null;        // trecho que está no alto da tela do celular (a posição real de leitura)
  let restaurando = false;   // enquanto o leitor se redesenha, as posições intermediárias não valem
  function avisarPosicao() {
    if (!rend) return;
    const mandar = () => {
      avisoT = null; avisoUlt = Date.now();
      if (restaurando) return;
      const t = cfiNoTopo(rend, true);
      if (t && t.cfi !== ultimoAviso) {
        ultimoAviso = t.cfi; posicao = t.cfi;
        guardarLocal('leitor-cel-pos-' + livroId, { cfi: t.cfi, em: Date.now() });
        emitir('rolou', t.cfi);
      }
    };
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
  function tocouAlvo() { return false; }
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

  // No iPhone, mexer na posição da rolagem enquanto o texto ainda desliza no embalo do dedo
  // interrompe o movimento (a sensação de "travar"). O leitor carrega capítulos vizinhos e remove os
  // distantes ajustando essa posição; aqui isso só acontece quando a rolagem para.
  function adiarCarregamentoDuranteRolagem() {
    const m = rend && rend.manager, c = container();
    if (!m || !c || m.__adiado) return;
    m.__adiado = true;
    m.settings.offset = Math.max(1200, Math.round(c.clientHeight * 2)); // carrega com folga, antes de chegar na borda
    const checar = m.check.bind(m), aparar = m.trim.bind(m);
    let ocioso = true, t = null;
    c.addEventListener('scroll', () => {
      ocioso = false;
      clearTimeout(t);
      t = setTimeout(() => { ocioso = true; m.q.enqueue(() => checar()).then(() => avisarPosicao()); }, 260);
    }, { passive: true });
    c.addEventListener('touchstart', () => { ocioso = false; clearTimeout(t); }, { passive: true });
    c.addEventListener('touchend', () => { clearTimeout(t); t = setTimeout(() => { ocioso = true; m.q.enqueue(() => checar()); }, 400); }, { passive: true });
    m.check = function (a, b) { return ocioso ? checar(a, b) : Promise.resolve(); };
    // Descartar capítulos distantes usava uma informação antiga de "o que está visível" e às vezes
    // apagava o capítulo que estava na tela (o texto pulava sozinho). Agora só descarta com a rolagem
    // parada, depois de conferir de novo o que está visível, e só quando há muitos capítulos carregados.
    let aparando = false;
    m.trim = function () {
      if (!ocioso || aparando || m.views.length < 8) return Promise.resolve();
      aparando = true;
      try { m.update(); return aparar(); } finally { aparando = false; }
    };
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
      posicao = cfiInicial || null;
      await rend.display(cfiInicial || undefined);
      if (cfiInicial) { await new Promise(r => setTimeout(r, 150)); alinhar(rend, cfiInicial, false, 4); }
      container().addEventListener('scroll', avisarPosicao, { passive: true });
      ligarAlvos(container());
      adiarCarregamentoDuranteRolagem();
      // capítulos entram e saem conforme se rola: reposiciona as áreas de toque só nessas horas
      rend.on('rendered', atualizarAlvos);
      // um capítulo apareceu na tela sem a pessoa rolar: a posição de leitura também mudou
      rend.on('rendered', () => setTimeout(() => { ultimoAviso = null; avisarPosicao(); }, 250));
      // trocar de aba/aplicativo muda o tamanho da tela no iPhone e o leitor se redesenha:
      // depois disso, volta exatamente ao trecho em que a pessoa estava
      rend.on('resized', () => {
        if (!posicao) return;
        const alvoCfi = posicao;
        restaurando = true;
        const fim = setTimeout(() => { restaurando = false; ultimoAviso = null; avisarPosicao(); }, 2500); // nunca fica preso
        setTimeout(async () => {
          try { await Promise.race([api.irPara(alvoCfi, true), new Promise(r => setTimeout(r, 1800))]); }
          finally { setTimeout(() => { clearTimeout(fim); restaurando = false; ultimoAviso = null; avisarPosicao(); }, 400); }
        }, 450);
      });
      rend.on('removed', atualizarAlvos);
    },

    // Leva o celular até um trecho (só quando a pessoa pede).
    async irPara(cfi, semAviso) {
      if (!rend || !cfi) return;
      posicao = cfi;
      if (!alinhar(rend, cfi, false, 4)) {
        try { await rend.display(cfi); } catch (e) { return; }
        await new Promise(r => setTimeout(r, 150));
        alinhar(rend, cfi, false, 4);
      }
      if (!semAviso) avisarPosicao();
    },
    posicaoSalva(id) { return lerLocal('leitor-cel-pos-' + id); },
    _estado() { return { restaurando, avisoT: !!avisoT, ultimoAviso, posicao }; },
    _topo(leve) { return rend ? cfiNoTopo(rend, !!leve) : null; },
    _views() { const c = container(); const cr = c.getBoundingClientRect(); return rend.manager.views.all().map(v => { if (!v.iframe) return v.section.href + ' (sem iframe)'; const r = v.iframe.getBoundingClientRect(); return v.section.href + ' top=' + Math.round(r.top - cr.top) + ' bottom=' + Math.round(r.bottom - cr.top) + ' doc=' + v.contents.document.documentElement.scrollHeight; }); },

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
