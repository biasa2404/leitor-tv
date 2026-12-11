// Mostra no celular o mesmo trecho da TV, rolando junto, para destacar e anotar.
import ePub from 'epubjs';
import { cssConteudo } from './leitor.js';
import { TEMAS } from './comum.js';
import { desenharMarcas, destaqueEm } from './marcas.js';
import { cfiNoTopo, alinhar } from './posicao.js';

export function criarTrecho(alvo) {
  let livro = null, rend = null, livroId = null, prefs = null;
  let destaques = [];
  let ultimo = null;          // trecho mais recente da TV
  let selecao = null, pausado = false;
  let tocouEm = 0;            // última vez que a pessoa rolou ou tocou no texto do celular
  let programado = 0;         // rolagem feita pelo próprio app (não é a pessoa)
  const areas = new WeakMap();
  const ouvintes = {};
  const emitir = (nome, d) => (ouvintes[nome] || []).forEach(f => { try { f(d); } catch (e) { console.error(e); } });

  function css() {
    return cssConteudo(Object.assign({}, prefs, { tamanho: 18, entrelinha: 1.6, alinhamento: 'esquerda' }), 1) +
      'body{padding:6px 36px 6px 16px !important;margin:0 !important;box-sizing:border-box !important}';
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

  function emRolagemDaPessoa() { return Date.now() - tocouEm < 1500; }

  async function irAte(cfi, suave) {
    if (!rend || !cfi) return;
    programado = Date.now();
    if (!alinhar(rend, cfi, suave, 4)) {
      try { await rend.display(cfi); } catch (e) { return; }
      await new Promise(r => setTimeout(r, 120));
      programado = Date.now();
      alinhar(rend, cfi, false, 4);
    }
  }

  let rolT = null;
  function aoRolar() {
    if (Date.now() - programado < 700) return; // foi o app que rolou
    tocouEm = Date.now();
    if (pausado || selecao) return;
    clearTimeout(rolT);
    rolT = setTimeout(() => {
      const t = cfiNoTopo(rend);
      if (t) emitir('rolou', t.cfi);
    }, 120);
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
        contents.document.addEventListener('click', e => {
          const id = destaqueEm(areas.get(contents.document) || [], e.clientX, e.clientY);
          if (id) emitir('toque', { id });
        });
        contents.document.addEventListener('touchstart', () => { tocouEm = Date.now(); }, { passive: true });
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
      rend.manager.container.addEventListener('touchstart', () => { tocouEm = Date.now(); }, { passive: true });
      rend.manager.container.addEventListener('wheel', () => { tocouEm = Date.now(); }, { passive: true });
      if (ultimo) irAte(ultimo.inicio, false);
    },

    // A TV mudou de trecho: acompanha, a menos que a pessoa esteja rolando ou selecionando no celular.
    seguir(inicio, fim) {
      if (!inicio) return;
      ultimo = { inicio, fim };
      if (pausado || selecao || emRolagemDaPessoa()) return;
      irAte(inicio, true);
    },

    pausar(v) { pausado = !!v; if (!pausado && ultimo) irAte(ultimo.inicio, false); },
    pausado: () => pausado,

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
    irPara(cfi) { return irAte(cfi, false); },

    fechar() {
      if (rend) { try { rend.destroy(); } catch (e) { /* ignora */ } }
      if (livro) { try { livro.destroy(); } catch (e) { /* ignora */ } }
      rend = null; livro = null; livroId = null; selecao = null;
      alvo.innerHTML = '';
    }
  };
}
