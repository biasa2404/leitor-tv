// Motor de leitura: envolve o epub.js com as preferências do leitor.
import ePub from 'epubjs';
import { TEMAS, FONTES } from './comum.js';

function urlFonte(nome) {
  return new URL('fontes/' + nome, document.baseURI).href;
}

export const CORES_DESTAQUE = { amarelo: '#f2cf5b', verde: '#8fcf8a', azul: '#8dbde6', rosa: '#ee9fbd' };

export function cssFontes() {
  const f = (familia, arq, peso, estilo) =>
    "@font-face{font-family:'" + familia + "';src:url('" + urlFonte(arq) + "') format('woff2');font-weight:" + peso + ';font-style:' + estilo + ';font-display:swap}';
  return [
    f('Literata', 'literata-latin-400-normal.woff2', 400, 'normal'),
    f('Literata', 'literata-latin-400-italic.woff2', 400, 'italic'),
    f('Literata', 'literata-latin-700-normal.woff2', 700, 'normal'),
    f('Literata', 'literata-latin-700-italic.woff2', 700, 'italic'),
    f('Atkinson Hyperlegible', 'atkinson-hyperlegible-latin-400-normal.woff2', 400, 'normal'),
    f('Atkinson Hyperlegible', 'atkinson-hyperlegible-latin-400-italic.woff2', 400, 'italic'),
    f('Atkinson Hyperlegible', 'atkinson-hyperlegible-latin-700-normal.woff2', 700, 'normal'),
    f('Atkinson Hyperlegible', 'atkinson-hyperlegible-latin-700-italic.woff2', 700, 'italic')
  ].join('\n');
}

// CSS aplicado dentro de cada capítulo. Mantém negrito, itálico e imagens do livro.
export function cssConteudo(p, escala) {
  const t = TEMAS[p.tema] || TEMAS.creme;
  const tam = Math.round(p.tamanho * (escala || 1));
  const alin = p.alinhamento === 'justificado' ? 'justify' : 'left';
  return cssFontes() + '\n' +
    'html{font-size:' + tam + 'px !important;background:transparent !important;}' +
    'body{font-family:' + FONTES[p.fonte] + ' !important;font-size:' + tam + 'px !important;line-height:' + p.entrelinha + ' !important;' +
    'color:' + t.texto + ' !important;background:transparent !important;text-align:' + alin + ' !important;' +
    '-webkit-hyphens:' + (alin === 'justify' ? 'auto' : 'manual') + ';hyphens:' + (alin === 'justify' ? 'auto' : 'manual') + ';' +
    'overflow-wrap:break-word;-webkit-font-smoothing:antialiased;}' +
    'p,li,blockquote,dd,dt,div,section,article,td,th,span,em,i,strong,b,cite,small,sup,sub,h1,h2,h3,h4,h5,h6,a{font-family:inherit !important;color:inherit !important;}' +
    'p,li,blockquote,dd,dt,td,th{font-size:1em !important;line-height:' + p.entrelinha + ' !important;}' +
    'p,li,blockquote,dd,dt{text-align:' + alin + ' !important;}' +
    'h1,h2,h3,h4,h5,h6{line-height:1.25 !important;text-align:left !important;}' +
    'a{color:' + t.link + ' !important;}' +
    'pre,code,kbd,samp,tt{font-family:Menlo,Consolas,monospace !important;}' +
    'img,svg,video{max-width:100% !important;}' +
    '::selection{background:transparent;}';
}

export function criarLeitor(alvo) {
  let livro = null, rend = null, prefs = null, dims = null, escala = 1;
  let localAtual = null, mapaCapitulos = {}, indice = [];
  let ancora = null, ajustando = false, modo = 'rolagem';
  let destaques = [], aplicados = []; // trecho a manter na tela enquanto a aparência muda
  const ouvintes = {};
  let ocupado = Promise.resolve();

  function emitir(nome, dado) { (ouvintes[nome] || []).forEach(f => { try { f(dado); } catch (e) { console.error(e); } }); }

  function capituloDe(indiceSecao) {
    for (let i = indiceSecao; i >= 0; i--) if (mapaCapitulos[i]) return mapaCapitulos[i];
    return '';
  }

  function percentual(cfi) {
    if (livro && livro.locations && livro.locations.length && livro.locations.length()) {
      const v = livro.locations.percentageFromCfi(cfi);
      if (isFinite(v)) return v;
    }
    return null;
  }

  function aplicarCss() {
    const css = cssConteudo(prefs, escala);
    rend.getContents().forEach(c => c.addStylesheetCss(css, 'leitor-tv'));
  }

  // Cria a renderização conforme o modo: páginas ou rolagem contínua.
  function criarRendicao() {
    if (rend) { try { rend.destroy(); } catch (e) { /* ignora */ } alvo.innerHTML = ''; }
    modo = prefs.modo === 'paginas' ? 'paginas' : 'rolagem';
    const opcoes = modo === 'paginas'
      ? { flow: 'paginated', manager: 'default' }
      : { flow: 'scrolled', manager: 'continuous' };
    rend = livro.renderTo(alvo, Object.assign({
      width: dims.largura, height: dims.altura, spread: 'none', allowScriptedContent: false, minSpreadWidth: 99999
    }, opcoes));
    rend.hooks.content.register(contents => {
      contents.addStylesheetCss(cssConteudo(prefs, escala), 'leitor-tv');
      // remove scripts que vieram no livro (não seriam executados, mas não precisam ficar)
      Array.prototype.forEach.call(contents.document.querySelectorAll('script'), s => s.remove());
      contents.document.addEventListener('mousemove', () => emitir('ponteiro'));
      contents.document.addEventListener('wheel', e => emitir('roda', e), { passive: true });
    });
    rend.on('relocated', loc => {
      if (ajustando) return; // posições intermediárias durante a mudança de fonte não contam
      if (modo === 'rolagem') {
        // na rolagem contínua o epub.js às vezes aponta para o capítulo seguinte; usa o texto do topo da tela
        const topo = cfiNoTopo();
        if (topo) loc = Object.assign({}, loc, { start: Object.assign({}, loc.start, { cfi: topo.cfi, index: topo.indice }) });
      }
      localAtual = loc;
      const cfi = loc.start.cfi;
      emitir('local', {
        cfi,
        cfiFim: loc.end ? loc.end.cfi : null,
        percentual: percentual(cfi),
        capitulo: capituloDe(loc.start.index),
        inicio: !!loc.atStart, fim: !!loc.atEnd,
        pagina: loc.start.displayed ? loc.start.displayed.page : null,
        paginas: loc.start.displayed ? loc.start.displayed.total : null
      });
    });
    rend.on('keydown', e => emitir('tecla', e));
    rend.on('keyup', e => emitir('teclaSolta', e));
    aplicados = [];
    aplicarDestaques();
  }

  // Destaques feitos no celular, mostrados sobre o texto.
  function aplicarDestaques() {
    if (!rend) return;
    aplicados.forEach(c => { try { rend.annotations.remove(c, 'highlight'); } catch (e) { /* ignora */ } });
    aplicados = [];
    destaques.forEach(d => {
      try {
        rend.annotations.highlight(d.cfi, { id: d.id }, null, d.nota ? 'destaque-nota' : 'destaque',
          { fill: CORES_DESTAQUE[d.cor] || CORES_DESTAQUE.amarelo, 'fill-opacity': '0.45', 'mix-blend-mode': prefs && prefs.tema === 'grafite' ? 'normal' : 'multiply' });
        aplicados.push(d.cfi);
      } catch (e) { /* trecho inválido para este livro */ }
    });
  }

  // Posição do primeiro texto visível no alto da área de leitura (modo rolagem).
  function cfiNoTopo() {
    try {
      const c = rend.manager.container;
      const cr = c.getBoundingClientRect();
      const views = rend.manager.views.all();
      for (let i = 0; i < views.length; i++) {
        const v = views[i];
        if (!v.iframe || !v.contents) continue;
        const ir = v.iframe.getBoundingClientRect();
        if (ir.bottom <= cr.top + 2 || ir.top >= cr.bottom) continue;
        const doc = v.contents.document;
        const y0 = Math.max(cr.top, ir.top) - ir.top;
        for (let dy = 4; dy < Math.min(cr.height, ir.bottom - cr.top); dy += 12) {
          for (let x = 8; x < ir.width; x += Math.max(20, Math.round(ir.width / 6))) {
            let r = null;
            if (doc.caretRangeFromPoint) r = doc.caretRangeFromPoint(x, y0 + dy);
            else if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(x, y0 + dy); if (p) { r = doc.createRange(); r.setStart(p.offsetNode, p.offset); } }
            if (r && r.startContainer && r.startContainer.nodeType === 3 && r.startContainer.textContent.trim()) {
              r.collapse(true);
              return { cfi: v.contents.cfiFromRange(r), indice: v.section.index };
            }
          }
        }
      }
    } catch (e) { /* usa a posição do epub.js */ }
    return null;
  }

  // Na rolagem, avança ou volta cerca de 80% da altura, deixando as últimas linhas à vista.
  function rolar(direcao) {
    const c = rend && rend.manager && rend.manager.container;
    if (!c) return;
    const suave = !(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    const passo = Math.round(c.clientHeight * 0.8) * direcao;
    if (c.scrollBy) c.scrollBy({ top: passo, behavior: suave ? 'smooth' : 'auto' });
    else c.scrollTop += passo;
  }

  async function fontesProntas() {
    await Promise.all(rend.getContents().map(c => {
      const f = c.document && c.document.fonts;
      return f && f.ready ? Promise.race([f.ready, new Promise(r => setTimeout(r, 2000))]) : null;
    }));
  }

  // Exibe um trecho e repete depois que as fontes carregam (o texto pode mudar de página).
  async function exibirEstavel(alvoCfi) {
    await rend.display(alvoCfi);
    if (!alvoCfi) return;
    ajustando = true;
    try { await fontesProntas(); await new Promise(r => setTimeout(r, 80)); } finally { ajustando = false; }
    await rend.display(alvoCfi);
    if (modo === 'rolagem') { await new Promise(r => setTimeout(r, 150)); alinharNoTopo(alvoCfi); }
  }

  // Na rolagem contínua, garante que o trecho pedido fique exatamente no alto da tela.
  function alinharNoTopo(alvoCfi) {
    try {
      const c = rend.manager.container;
      const cr = c.getBoundingClientRect();
      const views = rend.manager.views.all();
      for (let i = 0; i < views.length; i++) {
        const v = views[i];
        if (!v.contents) continue;
        let r = null;
        try { r = v.contents.range(alvoCfi); } catch (e) { r = null; }
        if (!r) continue;
        const rects = r.getClientRects();
        const rr = rects.length ? rects[0] : r.getBoundingClientRect();
        const ir = v.iframe.getBoundingClientRect();
        const delta = Math.round(ir.top + rr.top - cr.top);
        if (Math.abs(delta) > 2) c.scrollTop += delta;
        return;
      }
    } catch (e) { /* mantém a posição do epub.js */ }
  }

  // Executa operações de navegação uma de cada vez.
  function emFila(fn) {
    ocupado = ocupado.then(fn, fn).catch(e => console.error(e));
    return ocupado;
  }

  const api = {
    on(nome, fn) { (ouvintes[nome] = ouvintes[nome] || []).push(fn); },

    async abrir(buffer, op) {
      api.fechar();
      ancora = null;
      destaques = op.destaques || [];
      prefs = op.prefs; dims = op.dims; escala = op.escala || 1;
      livro = ePub(buffer);
      await livro.ready;
      const nav = await livro.loaded.navigation;
      indice = nav.toc || [];
      mapaCapitulos = {};
      const percorrer = (itens) => itens.forEach(it => {
        const s = livro.spine.get(it.href);
        if (s && mapaCapitulos[s.index] == null) mapaCapitulos[s.index] = (it.label || '').trim();
        if (it.subitems) percorrer(it.subitems);
      });
      percorrer(indice);

      criarRendicao();

      let carregouLocais = false;
      if (op.locais) {
        try { livro.locations.load(op.locais); carregouLocais = livro.locations.length() > 0; } catch (e) { carregouLocais = false; }
      }
      try {
        await exibirEstavel(op.cfi || undefined);
      } catch (e) {
        await rend.display();
      }
      if (!carregouLocais) {
        // calcula posições para o progresso real, sem travar a leitura
        setTimeout(() => {
          if (!livro) return;
          const l = livro;
          l.locations.generate(1024).then(() => {
            if (l !== livro) return;
            emitir('locais', l.locations.save());
            if (localAtual) emitir('local', {
              cfi: localAtual.start.cfi, percentual: percentual(localAtual.start.cfi),
              capitulo: capituloDe(localAtual.start.index), inicio: !!localAtual.atStart, fim: !!localAtual.atEnd
            });
          }).catch(e => console.error(e));
        }, 800);
      }
      return { metadados: livro.packaging.metadata, indice };
    },

    proxima() { ancora = null; if (modo === 'rolagem') { rolar(1); return Promise.resolve(); } return emFila(() => rend && rend.next()); },
    anterior() { ancora = null; if (modo === 'rolagem') { rolar(-1); return Promise.resolve(); } return emFila(() => rend && rend.prev()); },
    modo() { return modo; },
    definirDestaques(lista) { destaques = lista || []; aplicarDestaques(); },
    irPara(alvoHref) { ancora = null; return emFila(() => rend && exibirEstavel(alvoHref)); },

    // Aplica novas preferências mantendo o trecho atual na tela.
    ajustar(novasPrefs, novasDims, novaEscala) {
      return emFila(async () => {
        if (!rend) return;
        if (!ancora && localAtual) ancora = localAtual.start.cfi;
        const cfi = ancora;
        prefs = novasPrefs; escala = novaEscala || escala;
        const mudouDims = !dims || novasDims.largura !== dims.largura || novasDims.altura !== dims.altura;
        dims = novasDims;
        const novoModo = prefs.modo === 'paginas' ? 'paginas' : 'rolagem';
        if (novoModo !== modo) {
          criarRendicao();
          await exibirEstavel(cfi || undefined);
          return;
        }
        ajustando = true;
        try {
          aplicarCss();
          if (mudouDims) rend.resize(dims.largura, dims.altura);
          // espera as fontes carregarem e o texto se reorganizar antes de voltar ao trecho
          await fontesProntas();
          await new Promise(r => setTimeout(r, 120));
        } finally {
          ajustando = false;
        }
        if (cfi) await rend.display(cfi);
      });
    },

    _interno() { return { rend, livro }; },
    indice() { return indice; },
    local() { return localAtual ? localAtual.start.cfi : null; },
    aberto() { return !!rend; },

    fechar() {
      if (rend) { try { rend.destroy(); } catch (e) { /* ignora */ } }
      if (livro) { try { livro.destroy(); } catch (e) { /* ignora */ } }
      rend = null; livro = null; localAtual = null;
      alvo.innerHTML = '';
    }
  };
  return api;
}

// Lê capa, título, autor, índice e posições de um EPUB (usado no celular ao importar).
export async function extrairDados(buffer) {
  const livro = ePub(buffer);
  await livro.ready;
  const md = livro.packaging.metadata || {};
  const nav = await livro.loaded.navigation;
  let capa = null;
  try {
    const url = await livro.coverUrl();
    if (url) capa = await (await fetch(url)).blob();
  } catch (e) { capa = null; }
  let locais = null;
  try { await livro.locations.generate(1024); locais = livro.locations.save(); } catch (e) { locais = null; }
  const dados = { titulo: (md.title || '').trim(), autor: (md.creator || '').trim(), idioma: md.language || '', toc: nav.toc || [], capa, locais };
  livro.destroy();
  return dados;
}
