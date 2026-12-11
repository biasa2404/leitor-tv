// Mostra no celular o mesmo trecho da TV, rolando junto, para destacar e anotar.
import ePub from 'epubjs';
import { cssConteudo } from './leitor.js';
import { TEMAS } from './comum.js';
import { desenharMarcas, destaqueEm } from './marcas.js';
import { cfiNoTopo, alinhar, deltaPara, criarAnimador } from './posicao.js';

export function criarTrecho(alvo) {
  let livro = null, rend = null, livroId = null, prefs = null;
  let destaques = [];
  let ultimo = null;          // trecho mais recente da TV
  let selecao = null, pausado = false;
  let liderAte = 0;           // enquanto a pessoa mexe no celular, ele conduz e ignora a posição da TV
  let programado = 0;         // momento da última rolagem feita pelo próprio app
  const areas = new WeakMap();
  const animador = criarAnimador(() => rend && rend.manager && rend.manager.container);
  let modoMarcar = false, inicioMarcar = null; // marcar tocando na primeira e na última palavra
  const ouvintes = {};
  const emitir = (nome, d) => (ouvintes[nome] || []).forEach(f => { try { f(d); } catch (e) { console.error(e); } });

  function css() {
    return cssConteudo(Object.assign({}, prefs, { tamanho: 18, entrelinha: 1.6, alinhamento: 'esquerda' }), 1) +
      'body{padding:6px 36px 6px 16px !important;margin:0 !important;box-sizing:border-box !important}' +
      // no celular a seleção precisa aparecer bem (é com ela que se marca o texto)
      '*{-webkit-user-select:text !important;user-select:text !important;-webkit-touch-callout:default}' +
      '::selection{background:rgba(64,128,220,.35) !important;color:inherit}';
  }

  function aplicarFundo() {
    const t = TEMAS[prefs.tema] || TEMAS.creme;
    alvo.style.background = t.fundo;
    alvo.style.color = t.texto;
  }

  function redesenhar() {
    if (!rend) return;
    rend.getContents().forEach(c => {
      try { areas.set(c.document, desenharMarcas(c, destaques, { tema: prefs.tema, fonteBase: 18, celular: true })); } catch (e) { console.error(e); }
    });
  }

  function pessoaMexendo() { liderAte = Date.now() + 2500; animador.parar(); }

  // Seleção nativa: confere a seleção de cada capítulo (no iPhone o aviso do epub.js nem sempre chega).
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

  // Palavra inteira sob o dedo.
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

  function tocarParaMarcar(contents, e) {
    const doc = contents.document;
    const p = palavraEm(doc, e.clientX, e.clientY);
    if (!p) return;
    e.preventDefault();
    if (!inicioMarcar || inicioMarcar.doc !== doc) {
      inicioMarcar = { doc, p };
      const r = doc.createRange(); r.setStart(p.no, p.a); r.setEnd(p.no, p.b);
      const s = contents.window.getSelection(); s.removeAllRanges(); s.addRange(r);
      emitir('marcarPasso', 2);
      return;
    }
    const i = inicioMarcar.p;
    const r = doc.createRange();
    const ordem = i.no.compareDocumentPosition(p.no);
    const iPrimeiro = i.no === p.no ? i.a <= p.a : !(ordem & Node.DOCUMENT_POSITION_PRECEDING);
    if (iPrimeiro) { r.setStart(i.no, i.a); r.setEnd(p.no, p.b); } else { r.setStart(p.no, p.a); r.setEnd(i.no, i.b); }
    const s = contents.window.getSelection(); s.removeAllRanges(); s.addRange(r);
    inicioMarcar = null;
    modoMarcar = false;
    const texto = r.toString().trim();
    selecao = { cfi: contents.cfiFromRange(r), texto, contents };
    emitir('marcarPasso', 0);
    emitir('selecao', { cfi: selecao.cfi, texto });
  }
  function conduzindo() { return Date.now() < liderAte; }

  // Segue a TV sem animação; ignora diferenças pequenas (as telas quebram as linhas em lugares diferentes).
  async function irAte(cfi, forcar) {
    if (!rend || !cfi) return;
    if (!forcar && conduzindo()) return;
    programado = Date.now();
    if (!forcar) {
      const d = deltaPara(rend, cfi, 4);
      if (d != null) { if (Math.abs(d) > 30) animador.rolarPor(d); return; }
    }
    if (!alinhar(rend, cfi, false, 4, forcar ? 2 : 60)) {
      try { await rend.display(cfi); } catch (e) { return; }
      await new Promise(r => setTimeout(r, 120));
      if (!forcar && conduzindo()) return;
      programado = Date.now();
      alinhar(rend, cfi, false, 4, 2);
    }
  }

  let rolT = null;
  function aoRolar() {
    if (animador.animando() || Date.now() - programado < 160) { programado = animador.animando() ? Date.now() : programado; return; } // foi o app que rolou
    pessoaMexendo();
    if (pausado || selecao) return;
    if (rolT) return;
    rolT = setTimeout(() => {
      rolT = null;
      const t = cfiNoTopo(rend);
      if (t) emitir('rolou', t.cfi);
    }, 150);
  }

  return {
    on(nome, f) { (ouvintes[nome] = ouvintes[nome] || []).push(f); },
    livroAtual: () => livroId,

    async abrir(id, buffer, p) {
      this.fechar();
      livroId = id; prefs = p;
      aplicarFundo();
      livro = ePub(buffer);
      await livro.ready;
      rend = livro.renderTo(alvo, { width: '100%', height: '100%', flow: 'scrolled', manager: 'continuous', allowScriptedContent: false });
      rend.hooks.content.register(contents => {
        contents.addStylesheetCss(css(), 'leitor-cel');
        Array.prototype.forEach.call(contents.document.querySelectorAll('script'), s => s.remove());
        // No iPhone, tocar num texto comum não gera "click"; por isso usa o fim do toque.
        let ini = null, ultimoToque = 0;
        const tocar = (x, y, e) => {
          if (Date.now() - ultimoToque < 400) return;
          ultimoToque = Date.now();
          const ev = { clientX: x, clientY: y, preventDefault: () => { if (e && e.cancelable) e.preventDefault(); } };
          if (modoMarcar) { tocarParaMarcar(contents, ev); return; }
          const id = destaqueEm(areas.get(contents.document) || [], x, y);
          if (id) emitir('toque', { id });
        };
        contents.document.addEventListener('touchstart', e => { const t = e.touches[0]; ini = { x: t.clientX, y: t.clientY, t: Date.now() }; }, { passive: true });
        contents.document.addEventListener('touchend', e => {
          const t = e.changedTouches[0];
          if (!ini || !t) return;
          const parado = Math.abs(t.clientX - ini.x) < 10 && Math.abs(t.clientY - ini.y) < 10 && Date.now() - ini.t < 600;
          ini = null;
          if (parado) tocar(t.clientX, t.clientY, e);
        }, { passive: false });
        contents.document.addEventListener('click', e => tocar(e.clientX, e.clientY, e));
        if (contents.document.body) contents.document.body.style.cursor = 'pointer';
        contents.document.addEventListener('selectionchange', () => setTimeout(verificarSelecao, 300));
        contents.document.addEventListener('touchend', () => setTimeout(verificarSelecao, 400), { passive: true });
        contents.document.addEventListener('mouseup', () => setTimeout(verificarSelecao, 100));
        contents.document.addEventListener('touchstart', pessoaMexendo, { passive: true });
        contents.document.addEventListener('touchmove', pessoaMexendo, { passive: true });
        contents.document.addEventListener('wheel', pessoaMexendo, { passive: true });
        setTimeout(redesenhar, 60);
        if (contents.document.fonts && contents.document.fonts.ready) contents.document.fonts.ready.then(() => setTimeout(redesenhar, 60));
      });
      rend.on('selected', (cfiRange, contents) => {
        const texto = contents.window.getSelection().toString().trim();
        if (!texto) return;
        selecao = { cfi: cfiRange, texto, contents };
        emitir('selecao', { cfi: cfiRange, texto });
      });
      rend.on('rendered', () => setTimeout(redesenhar, 60));
      await rend.display(ultimo && ultimo.inicio ? ultimo.inicio : undefined);
      rend.manager.container.addEventListener('scroll', aoRolar, { passive: true });
      ['touchstart', 'touchmove', 'wheel'].forEach(ev => rend.manager.container.addEventListener(ev, pessoaMexendo, { passive: true }));
      if (ultimo) irAte(ultimo.inicio, true);
    },

    // A TV mudou de trecho: acompanha, a menos que a pessoa esteja rolando ou selecionando no celular.
    seguir(inicio, fim) {
      if (!inicio) return;
      ultimo = { inicio, fim };
      if (pausado || selecao || conduzindo()) return;
      irAte(inicio, false);
    },

    pausar(v) { pausado = !!v; if (!pausado && ultimo) { liderAte = 0; irAte(ultimo.inicio, true); } },
    pausado: () => pausado,

    marcar(ligar) {
      modoMarcar = !!ligar; inicioMarcar = null;
      emitir('marcarPasso', modoMarcar ? 1 : 0);
    },
    limparSelecao() {
      if (selecao && selecao.contents) { try { selecao.contents.window.getSelection().removeAllRanges(); } catch (e) { /* ignora */ } }
      selecao = null;
    },

    definirDestaques(lista) { destaques = lista || []; redesenhar(); },
    definirPrefs(p) {
      prefs = p;
      aplicarFundo();
      if (rend) { rend.getContents().forEach(c => c.addStylesheetCss(css(), 'leitor-cel')); setTimeout(redesenhar, 80); }
    },
    irPara(cfi) { return irAte(cfi, true); },
    conduzindo,

    fechar() {
      if (rend) { try { rend.destroy(); } catch (e) { /* ignora */ } }
      if (livro) { try { livro.destroy(); } catch (e) { /* ignora */ } }
      animador.parar();
      rend = null; livro = null; livroId = null; selecao = null;
      alvo.innerHTML = '';
    }
  };
}
