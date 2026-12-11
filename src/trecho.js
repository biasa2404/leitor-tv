// Mostra no celular o mesmo trecho que está na TV, para destacar e anotar.
import ePub from 'epubjs';
import { cssConteudo, CORES_DESTAQUE } from './leitor.js';

export function criarTrecho(alvo) {
  let livro = null, rend = null, livroId = null, prefs = null;
  let destaques = [], aplicados = [], marcaTv = null;
  let ultimo = null; // { inicio, fim } mais recente da TV
  let selecao = null, pausado = false;
  const ouvintes = {};
  const emitir = (n, d) => (ouvintes[n] || []).forEach(f => { try { f(d); } catch (e) { console.error(e); } });

  function css() {
    return cssConteudo(Object.assign({}, prefs, { tamanho: 18, entrelinha: 1.55, alinhamento: 'esquerda' }), 1) +
      'body{padding:4px 14px 40vh !important;margin:0 !important}';
  }

  function aplicarDestaques() {
    if (!rend) return;
    aplicados.forEach(c => { try { rend.annotations.remove(c, 'highlight'); } catch (e) { /* ignora */ } });
    aplicados = [];
    destaques.forEach(d => {
      try {
        rend.annotations.highlight(d.cfi, { id: d.id }, () => emitir('toque', d), 'destaque',
          { fill: CORES_DESTAQUE[d.cor] || CORES_DESTAQUE.amarelo, 'fill-opacity': '0.5', 'mix-blend-mode': prefs.tema === 'grafite' ? 'normal' : 'multiply' });
        aplicados.push(d.cfi);
      } catch (e) { /* ignora */ }
    });
  }

  // Marca de leve o trecho que está na tela da TV.
  function marcarTv() {
    if (!rend || !ultimo) return;
    if (marcaTv) { try { rend.annotations.remove(marcaTv, 'highlight'); } catch (e) { /* ignora */ } marcaTv = null; }
    try {
      const c = rend.getContents()[0];
      if (!c) return;
      const r1 = c.range(ultimo.inicio);
      if (!r1) return;
      let r2 = null;
      try { r2 = ultimo.fim ? c.range(ultimo.fim) : null; } catch (e) { r2 = null; }
      const r = c.document.createRange();
      r.setStart(r1.startContainer, r1.startOffset);
      if (r2) r.setEnd(r2.endContainer, r2.endOffset);
      else r.setEndAfter(c.document.body.lastChild);
      marcaTv = c.cfiFromRange(r);
      rend.annotations.highlight(marcaTv, {}, null, 'na-tv', { fill: '#8a5a2b', 'fill-opacity': '0.07' });
    } catch (e) { marcaTv = null; }
  }

  async function irAteTv() {
    if (!rend || !ultimo) return;
    try { await rend.display(ultimo.inicio); } catch (e) { return; }
    marcarTv();
    // deixa o início do trecho da TV exatamente no alto
    try {
      const c = rend.manager.container, v = rend.manager.views.all()[0];
      const r = v.contents.range(ultimo.inicio);
      if (r) {
        const rr = r.getClientRects()[0] || r.getBoundingClientRect();
        const delta = Math.round(v.iframe.getBoundingClientRect().top + rr.top - c.getBoundingClientRect().top) - 6;
        if (Math.abs(delta) > 2) c.scrollTop += delta;
      }
    } catch (e) { /* mantém */ }
  }

  return {
    on(n, f) { (ouvintes[n] = ouvintes[n] || []).push(f); },
    livroAtual: () => livroId,

    async abrir(id, buffer, p) {
      this.fechar();
      livroId = id; prefs = p;
      livro = ePub(buffer);
      await livro.ready;
      rend = livro.renderTo(alvo, { width: '100%', height: '100%', flow: 'scrolled-doc', allowScriptedContent: false });
      rend.hooks.content.register(contents => {
        contents.addStylesheetCss(css(), 'leitor-cel');
        Array.prototype.forEach.call(contents.document.querySelectorAll('script'), s => s.remove());
      });
      rend.on('selected', (cfiRange, contents) => {
        const texto = contents.window.getSelection().toString().trim();
        if (!texto) return;
        selecao = { cfi: cfiRange, texto, contents };
        emitir('selecao', { cfi: cfiRange, texto });
      });
      rend.on('rendered', () => { aplicarDestaques(); marcarTv(); });
      aplicarDestaques();
    },

    // A TV mudou de trecho.
    async seguir(inicio, fim) {
      if (!inicio) return;
      ultimo = { inicio, fim };
      if (pausado || selecao) return;
      await irAteTv();
    },

    pausar(v) { pausado = !!v; if (!pausado) irAteTv(); },
    pausado: () => pausado,

    limparSelecao() {
      if (selecao && selecao.contents) { try { selecao.contents.window.getSelection().removeAllRanges(); } catch (e) { /* ignora */ } }
      selecao = null;
    },

    definirDestaques(lista) { destaques = lista || []; aplicarDestaques(); },
    definirPrefs(p) {
      prefs = p;
      if (rend) rend.getContents().forEach(c => c.addStylesheetCss(css(), 'leitor-cel'));
    },
    irPara(cfi) { if (rend) return rend.display(cfi); },

    fechar() {
      if (rend) { try { rend.destroy(); } catch (e) { /* ignora */ } }
      if (livro) { try { livro.destroy(); } catch (e) { /* ignora */ } }
      rend = null; livro = null; livroId = null; aplicados = []; marcaTv = null; selecao = null;
      alvo.innerHTML = '';
    }
  };
}
