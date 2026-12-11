// Motor de leitura: envolve o epub.js com as preferências do leitor.
import ePub from 'epubjs';
import { TEMAS, FONTES } from './comum.js';
import { desenharMarcas } from './marcas.js';
import { cfiNoTopo as topoDe, alinhar, deltaPara, criarAnimador } from './posicao.js';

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
    f('Atkinson Hyperlegible', 'atkinson-hyperlegible-latin-700-italic.woff2', 700, 'italic'),
    f('Caveat', 'caveat-latin-400-normal.woff2', 400, 'normal'),
    f('Caveat', 'caveat-latin-600-normal.woff2', 600, 'normal')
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
  let destaques = [], assinatura = '', gapAtual = 0;
  const animador = criarAnimador(() => rend && rend.manager && rend.manager.container);
  // Rolagem automática: roda na própria TV, sem depender da internet.
  // Move em frações de pixel (transform) para ficar contínua mesmo bem devagar.
  const auto = { ativo: false, lpm: 10, raf: null, ultimo: 0, pos: 0, ajuste: 0 };
  function alturaLinha() { return prefs.tamanho * escala * prefs.entrelinha; }
  function deslocar(frac) {
    const c = rend && rend.manager && rend.manager.container;
    if (!c) return;
    const v = frac ? 'translate3d(0,' + (-frac).toFixed(2) + 'px,0)' : '';
    Array.prototype.forEach.call(c.children, el => { if (el.style.transform !== v) { el.style.transform = v; el.style.willChange = frac ? 'transform' : ''; } });
  }
  // Espelho do celular: persegue a posição do celular com movimento contínuo.
  const espelho = { alvo: null, pos: 0, raf: null, ultimo: 0 };
  function passoEspelho(t) {
    const c = rend && rend.manager && rend.manager.container;
    if (!c || espelho.alvo == null || auto.ativo) { espelho.raf = null; espelho.alvo = null; return; }
    if (!espelho.ultimo) espelho.ultimo = t;
    const dt = Math.min(100, t - espelho.ultimo); espelho.ultimo = t;
    if (Math.abs(c.scrollTop - Math.floor(espelho.pos)) > 2) espelho.pos = c.scrollTop;
    const falta = espelho.alvo - espelho.pos;
    espelho.pos += falta * (1 - Math.exp(-dt / 220)); // constante de tempo ~0,2 s
    const base = Math.floor(espelho.pos);
    if (c.scrollTop !== base) c.scrollTop = base;
    deslocar(espelho.pos - base);
    if (Math.abs(falta) < 0.3) { deslocar(0); espelho.raf = null; espelho.alvo = null; return; }
    espelho.raf = requestAnimationFrame(passoEspelho);
  }
  function espelhar(delta) {
    animador.parar();
    const c = rend.manager.container;
    const atual = espelho.raf ? espelho.pos : c.scrollTop;
    // pulos grandes (outro capítulo, rolagem muito rápida) vão direto
    if (Math.abs(delta) > c.clientHeight * 2) { c.scrollTop = Math.round(atual + delta); espelho.pos = c.scrollTop; espelho.alvo = espelho.pos; return; }
    espelho.pos = atual;
    espelho.alvo = atual + delta;
    if (!espelho.raf) { espelho.ultimo = 0; espelho.raf = requestAnimationFrame(passoEspelho); }
  }

  function passoAuto(t) {
    if (!auto.ativo || !rend || modo !== 'rolagem') { auto.raf = null; deslocar(0); return; }
    const c = rend.manager.container;
    if (!auto.ultimo) { auto.ultimo = t; auto.pos = c.scrollTop; }
    const dt = Math.min(100, t - auto.ultimo); auto.ultimo = t;
    // se alguém rolou (setas, celular), continua a partir dali
    if (Math.abs(c.scrollTop - Math.floor(auto.pos)) > 2) auto.pos = c.scrollTop;
    // ajuste fino para não se afastar do celular (corrige aos poucos, sem pulos)
    auto.ajuste *= Math.exp(-dt / 1500);
    auto.pos += (alturaLinha() * auto.lpm / 60000 + auto.ajuste / 1000) * dt;
    const base = Math.floor(auto.pos);
    if (c.scrollTop !== base) {
      c.scrollTop = base;
      if (c.scrollTop < base - 1) { api.auto(false); deslocar(0); emitir('auto', { ativo: false, lpm: auto.lpm, fim: true }); return; }
    }
    deslocar(auto.pos - base);
    auto.raf = requestAnimationFrame(passoAuto);
  } // trecho a manter na tela enquanto a aparência muda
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
    const css = cssLeitor();
    rend.getContents().forEach(c => c.addStylesheetCss(css, 'leitor-tv'));
  }

  // Cria a renderização conforme o modo: páginas ou rolagem contínua.
  function criarRendicao() {
    if (rend) { try { rend.destroy(); } catch (e) { /* ignora */ } alvo.innerHTML = ''; }
    modo = prefs.modo === 'paginas' ? 'paginas' : 'rolagem';
    const opcoes = modo === 'paginas'
      ? { flow: 'paginated', manager: 'default' }
      : { flow: 'scrolled', manager: 'continuous' };
    gapAtual = margemPaginas();
    if (modo === 'paginas') opcoes.gap = gapAtual;
    rend = livro.renderTo(alvo, Object.assign({
      width: dims.largura, height: dims.altura, spread: 'none', allowScriptedContent: false, minSpreadWidth: 99999
    }, opcoes));
    rend.hooks.content.register(contents => {
      contents.addStylesheetCss(cssLeitor(), 'leitor-tv');
      // redesenha as marcações quando as fontes terminam de carregar
      const f = contents.document.fonts;
      setTimeout(redesenhar, 60);
      if (f && f.ready) f.ready.then(() => setTimeout(redesenhar, 60));
      // remove scripts que vieram no livro (não seriam executados, mas não precisam ficar)
      Array.prototype.forEach.call(contents.document.querySelectorAll('script'), s => s.remove());
      contents.document.addEventListener('mousemove', () => emitir('ponteiro'));
      contents.document.addEventListener('wheel', e => emitir('roda', e), { passive: true });
    });
    rend.on('relocated', loc => {
      verificarLayout();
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
  }

  // Margem lateral (em px) que sobra para anotações em cada lado do texto.
  function margemLateral() { return Math.max(24, Math.round((dims.largura - dims.texto) / 2)); }
  function margemPaginas() { return margemLateral() * 2; }
  // Na rolagem, a sobra de largura vai toda para um lado quando o texto fica à esquerda ou à direita.
  function margensRolagem() {
    const sobra = Math.max(48, dims.largura - dims.texto);
    if (prefs.posicao === 'esquerda') return [24, sobra - 24];
    if (prefs.posicao === 'direita') return [sobra - 24, 24];
    const m = margemLateral(); return [m, m];
  }

  function cssLeitor() {
    let c = cssConteudo(prefs, escala);
    if (modo === 'rolagem') { const [e, d] = margensRolagem(); c += 'body{padding-left:' + e + 'px !important;padding-right:' + d + 'px !important;box-sizing:border-box !important;}'; }
    return c;
  }

  // Onde ficam as margens livres na altura de uma linha (coordenadas do capítulo).
  function margens(y, x) {
    if (modo === 'rolagem') {
      const w = dims.largura;
      const [e, d] = margensRolagem();
      return { esq: [0, e], dir: [w - d, w] };
    }
    const lay = rend.manager.layout;
    const pw = lay.pageWidth || (lay.columnWidth + lay.gap);
    const k = Math.floor(x / pw);
    const ini = k * pw;
    return { esq: [ini, ini + lay.gap / 2], dir: [ini + lay.gap / 2 + lay.columnWidth, ini + pw] };
  }

  // Desenha marca-texto, sublinhados, círculos e anotações em cada capítulo visível.
  function redesenhar() {
    if (!rend) return;
    rend.getContents().forEach(c => {
      try {
        desenharMarcas(c, destaques, { tema: prefs.tema, fonteBase: Math.round(prefs.tamanho * escala), margens });
      } catch (e) { console.error(e); }
    });
    assinatura = assinaturaLayout();
  }
  function assinaturaLayout() {
    return rend ? rend.getContents().map(c => c.document && c.document.documentElement ? c.document.documentElement.scrollWidth + 'x' + c.document.documentElement.scrollHeight : '').join('|') : '';
  }
  function verificarLayout() { if (assinaturaLayout() !== assinatura) redesenhar(); }

  function cfiNoTopo() { return topoDe(rend); }

  // Na rolagem, avança ou volta cerca de 80% da altura, deixando as últimas linhas à vista.
  function rolar(direcao) {
    const c = rend && rend.manager && rend.manager.container;
    if (!c) return;
    // com a rolagem automática ligada, as setas só adiantam/atrasam o texto (sem disputar com ela)
    if (auto.ativo) { auto.pos = Math.max(0, auto.pos + Math.round(c.clientHeight * 0.4) * direcao); return; }
    animador.rolarPor(Math.round(c.clientHeight * 0.8) * direcao);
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

  function alinharNoTopo(alvoCfi) { alinhar(rend, alvoCfi, false); }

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
    auto(ativo, lpm) {
      if (lpm) auto.lpm = Math.max(2, Math.min(300, lpm));
      if (ativo != null) auto.ativo = !!ativo && modo === 'rolagem';
      if (!auto.ativo) deslocar(0);
      if (auto.ativo) { animador.parar(); espelho.alvo = null; if (espelho.raf) { cancelAnimationFrame(espelho.raf); espelho.raf = null; } }
      if (auto.ativo && !auto.raf) { auto.ultimo = 0; auto.raf = requestAnimationFrame(passoAuto); }
      return { ativo: auto.ativo, lpm: auto.lpm };
    },
    autoEstado() { return { ativo: auto.ativo, lpm: auto.lpm }; },
    caracteresPorLinha() { return Math.max(20, dims.texto / (prefs.tamanho * escala * 0.48)); },
    // O celular rolou: leva o mesmo trecho para o alto da TV.
    acompanhar(cfi) {
      if (!rend || !cfi) return;
      ancora = null;
      if (modo === 'rolagem') {
        const d = deltaPara(rend, cfi, 0);
        if (d == null) emFila(() => exibirEstavel(cfi));
        else if (auto.ativo) {
          // rolagem automática espelhada: a TV rola sozinha na mesma velocidade e só corrige a diferença
          if (Math.abs(d) > rend.manager.container.clientHeight) { rend.manager.container.scrollTop += Math.round(d); auto.pos = rend.manager.container.scrollTop; }
          else auto.ajuste = Math.max(-80, Math.min(80, d * 0.6));
        }
        else if (Math.abs(d) > 1) espelhar(d);
      } else {
        emFila(() => rend.display(cfi));
      }
    },
    definirDestaques(lista) { destaques = lista || []; redesenhar(); },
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
        if (novoModo !== modo || (modo === 'paginas' && margemPaginas() !== gapAtual)) {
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
        if (modo === 'rolagem' && cfi) alinharNoTopo(cfi);
        redesenhar();
      });
    },

    _interno() { return { rend, livro }; },
    indice() { return indice; },
    local() { return localAtual ? localAtual.start.cfi : null; },
    aberto() { return !!rend; },

    fechar() {
      auto.ativo = false; animador.parar();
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
