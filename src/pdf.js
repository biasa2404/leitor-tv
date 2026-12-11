// Monta o livro inteiro, já formatado e com as marcações, para imprimir ou salvar em PDF.
// O conteúdo do livro é limpo antes de entrar na página: scripts, formulários e eventos são removidos.
import ePub from 'epubjs';
import { FONTES, LETRAS_NOTA } from './comum.js';
import { CORES, POSTIT } from './marcas.js';

const PERMITIDOS = new Set(['p', 'div', 'span', 'section', 'article', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'em', 'i', 'strong', 'b', 'u', 's',
  'small', 'sub', 'sup', 'br', 'hr', 'blockquote', 'cite', 'q', 'abbr', 'ul', 'ol', 'li', 'dl', 'dt', 'dd', 'table', 'thead', 'tbody', 'tfoot',
  'tr', 'td', 'th', 'caption', 'figure', 'figcaption', 'img', 'a', 'pre', 'code', 'aside', 'header', 'footer', 'main', 'nav', 'mark']);

function textosNoIntervalo(r) {
  const doc = r.startContainer.ownerDocument;
  const raiz = r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer;
  const lista = [];
  const w = doc.createTreeWalker(raiz, 4);
  let n;
  while ((n = w.nextNode())) {
    if (!n.data.trim() && n !== r.startContainer) continue;
    if (r.intersectsNode(n)) lista.push(n);
  }
  if (!lista.length && r.startContainer.nodeType === 3) lista.push(r.startContainer);
  return lista;
}

// Envolve o trecho do destaque em spans marcados; devolve o primeiro (para prender a anotação).
function envolver(r, d) {
  const doc = r.startContainer.ownerDocument;
  let primeiro = null;
  textosNoIntervalo(r).forEach(t => {
    let ini = t === r.startContainer ? r.startOffset : 0;
    let fim = t === r.endContainer ? r.endOffset : t.length;
    if (fim <= ini) return;
    let alvo = t;
    if (fim < alvo.length) alvo.splitText(fim);
    if (ini > 0) alvo = alvo.splitText(ini);
    const s = doc.createElement('span');
    s.setAttribute('class', 'm-' + (d.estilo || 'marca') + ' c-' + (CORES[d.cor] ? d.cor : 'amarelo'));
    alvo.parentNode.insertBefore(s, alvo);
    s.appendChild(alvo);
    if (!primeiro) primeiro = s;
  });
  if (primeiro && d.nota) {
    const a = doc.createElement('span');
    a.setAttribute('class', 'nota-pdf ' + (d.nota_estilo === 'postit' ? 'postit' : 'caneta') + ' c-' + (CORES[d.cor] ? d.cor : 'amarelo'));
    a.textContent = d.nota;
    primeiro.parentNode.insertBefore(a, primeiro);
  }
}

function limpar(no, destino, resolverImg) {
  const doc = destino.ownerDocument;
  no.childNodes.forEach(c => {
    if (c.nodeType === 3) { destino.appendChild(doc.createTextNode(c.data)); return; }
    if (c.nodeType !== 1) return;
    const tag = c.localName.toLowerCase();
    if (tag === 'svg') {
      // capas em SVG costumam ser só uma imagem
      const im = c.querySelector('image');
      const href = im && (im.getAttribute('xlink:href') || im.getAttribute('href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href'));
      if (href) { const img = doc.createElement('img'); img.alt = ''; resolverImg(href, img); destino.appendChild(img); }
      return;
    }
    if (!PERMITIDOS.has(tag)) {
      if (['script', 'style', 'link', 'meta', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'video', 'audio', 'canvas', 'title', 'head'].includes(tag)) return;
      limpar(c, destino, resolverImg); return;
    }
    const e = doc.createElement(tag === 'a' ? 'span' : tag);
    const cls = c.getAttribute('class') || '';
    if (/^(m-|nota-pdf)/.test(cls)) e.setAttribute('class', cls);
    if (tag === 'img') {
      const src = c.getAttribute('src');
      if (!src) return;
      e.alt = c.getAttribute('alt') || ''; resolverImg(src, e);
    }
    if ((tag === 'td' || tag === 'th') && c.getAttribute('colspan')) e.setAttribute('colspan', c.getAttribute('colspan'));
    destino.appendChild(e);
    limpar(c, e, resolverImg);
  });
}

function css(op) {
  const letra = LETRAS_NOTA[op.letra] || LETRAS_NOTA.caveat;
  const papel = op.papel === 'A4' ? 'A4' : 'A5';
  const corpo = Number(op.tamanho) || 11;
  const comNotas = op.marcas && op.temNotas;
  let c = '@page{size:' + papel + ';margin:' + (papel === 'A4' ? '20mm 18mm 22mm 18mm' : '15mm 12mm 17mm 13mm') + '}' +
    '#impressao{font-family:' + FONTES[op.fonte] + ';font-size:' + corpo + 'pt;line-height:' + Math.min(1.6, Math.max(1.35, op.entrelinha)) + ';color:#1d1b18;background:#fff;' +
    '-webkit-print-color-adjust:exact;print-color-adjust:exact;text-align:' + (op.alinhamento === 'justificado' ? 'justify;hyphens:auto' : 'left') + '}' +
    '#impressao .pdf-livro{' + (comNotas ? 'margin-right:30%;' : '') + '}' +
    '#impressao .capitulo{break-before:page;page-break-before:always}' +
    '#impressao .rosto{text-align:center;padding-top:18%;break-after:page;page-break-after:always}' +
    '#impressao .rosto img{max-height:55vh;max-width:70%;margin:0 auto 1.5em;display:block;box-shadow:0 1px 4px rgba(0,0,0,.25)}' +
    '#impressao .rosto h1{font-size:2em;margin:.2em 0;line-height:1.15}#impressao .rosto p{font-size:1.15em;color:#555}' +
    '#impressao .sumario{break-after:page;page-break-after:always}#impressao .sumario li{margin:.25em 0}#impressao .sumario ol{list-style:none;padding-left:1.2em}' +
    '#impressao h1,#impressao h2,#impressao h3,#impressao h4{line-height:1.25;text-align:left;break-after:avoid;page-break-after:avoid}' +
    '#impressao p{margin:0 0 .55em;orphans:2;widows:2}' +
    '#impressao img{max-width:100%;height:auto;break-inside:avoid;page-break-inside:avoid}' +
    '#impressao figure{margin:1em 0}#impressao table{border-collapse:collapse;max-width:100%}#impressao td,#impressao th{border:1px solid #ccc;padding:.2em .4em}' +
    '#impressao blockquote{margin:.6em 1.2em}#impressao pre{white-space:pre-wrap;font-size:.9em}' +
    '#impressao [class^="m-"]{-webkit-box-decoration-break:clone;box-decoration-break:clone}' +
    '#impressao .nota-pdf{float:right;clear:right;width:27%;margin-right:-31%;margin-top:.1em;margin-bottom:.4em;text-align:left;text-indent:0;' +
    'font-family:' + letra.familia + ';font-size:' + (corpo * letra.fator * 1.2).toFixed(1) + 'pt;line-height:' + letra.entrelinha + ';white-space:pre-wrap;overflow-wrap:anywhere;break-inside:avoid;font-style:normal;font-weight:400}' +
    '#impressao .nota-pdf.postit{padding:.45em .55em;box-shadow:0 1px 3px rgba(0,0,0,.3);color:#4a3f2a;transform:rotate(-1.5deg)}';
  Object.keys(CORES).forEach(k => {
    const co = CORES[k];
    c += '#impressao .m-marca.c-' + k + '{background:linear-gradient(176deg,transparent 14%,' + co.marca + 'cc 16%,' + co.marca + 'bb 84%,transparent 88%);padding:0 .08em;margin:0 -.04em}' +
      '#impressao .m-sublinhado.c-' + k + '{text-decoration:underline;text-decoration-color:' + co.tinta + ';text-decoration-thickness:.09em;text-underline-offset:.18em;text-decoration-skip-ink:none}' +
      '#impressao .m-circulo.c-' + k + '{border:1.3px solid ' + co.tinta + ';border-radius:1em/0.8em;padding:0 .14em;margin:0 .02em}' +
      '#impressao .nota-pdf.caneta.c-' + k + '{color:' + co.tinta + '}' +
      '#impressao .nota-pdf.postit.c-' + k + '{background:' + POSTIT[k] + '}';
  });
  return c;
}

/**
 * Preenche `destino` com o livro formatado. op: { papel, fonte, letra, entrelinha, alinhamento, marcas, aoProgresso(p) }
 * Devolve uma função para liberar a memória das imagens.
 */
export async function montarImpressao(destino, buffer, destaques, op) {
  const livro = ePub(buffer.slice(0));
  await livro.ready;
  const urls = [];
  const pendentes = [];
  const resolverDe = href => (src, img) => {
    if (/^data:/.test(src)) { img.src = src; return; }
    // caminho relativo ao pacote (.opf), depois resolvido para o caminho dentro do arquivo
    const relativo = decodeURIComponent(new URL(src, 'https://livro/' + href.replace(/^\//, '')).pathname).replace(/^\//, '');
    const caminho = livro.resolve(relativo);
    pendentes.push(Promise.resolve(livro.archive.createUrl(caminho, { base64: false }))
      .then(u => { urls.push(u); img.src = u; })
      .catch(() => { img.remove(); }));
  };
  const lista = op.marcas ? (destaques || []) : [];
  destino.innerHTML = '';
  const estilo = document.createElement('style');
  estilo.textContent = css(Object.assign({}, op, { temNotas: lista.some(d => d.nota) }));
  destino.appendChild(estilo);
  const raiz = document.createElement('div'); raiz.className = 'pdf-livro'; destino.appendChild(raiz);

  // folha de rosto e sumário
  const meta = livro.packaging.metadata || {};
  const rosto = document.createElement('section'); rosto.className = 'rosto';
  try {
    const capa = await livro.coverUrl();
    if (capa) { const i = document.createElement('img'); i.src = await capa; i.alt = ''; rosto.appendChild(i); urls.push(i.src); }
  } catch (e) { /* sem capa */ }
  const h = document.createElement('h1'); h.textContent = meta.title || 'Sem título'; rosto.appendChild(h);
  if (meta.creator) { const a = document.createElement('p'); a.textContent = meta.creator; rosto.appendChild(a); }
  destino.insertBefore(rosto, raiz);
  const toc = (livro.navigation && livro.navigation.toc) || [];
  if (toc.length) {
    const s = document.createElement('section'); s.className = 'sumario';
    const t = document.createElement('h2'); t.textContent = 'Sumário'; s.appendChild(t);
    const montar = itens => { const ol = document.createElement('ol'); itens.forEach(it => { const li = document.createElement('li'); li.textContent = (it.label || '').trim(); if (it.subitems && it.subitems.length) li.appendChild(montar(it.subitems)); ol.appendChild(li); }); return ol; };
    s.appendChild(montar(toc)); destino.insertBefore(s, raiz);
  }

  const itens = [];
  livro.spine.each(it => { if (it.linear !== false && it.linear !== 'no') itens.push(it); });
  let pulouCapa = false;
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i];
    if (op.aoProgresso) op.aoProgresso(i / itens.length);
    await it.load(livro.load.bind(livro));
    const doc = it.document;
    // a primeira página costuma repetir a capa, que já está na folha de rosto
    if (!pulouCapa && i === 0 && doc.body && !doc.body.textContent.trim() && doc.body.querySelector('img,svg')) { pulouCapa = true; it.unload(); continue; }
    lista.filter(d => d.cfi && d.cfi.indexOf(it.cfiBase + '!') !== -1).forEach(d => {
      try { const r = new ePub.CFI(d.cfi).toRange(doc); if (r && !r.collapsed) envolver(r, d); } catch (e) { console.warn('marcação não encontrada', d.id, e); }
    });
    const sec = document.createElement('section'); sec.className = 'capitulo';
    if (doc.body) limpar(doc.body, sec, resolverDe(it.href));
    raiz.appendChild(sec);
    it.unload();
    await new Promise(r => setTimeout(r, 0));
  }
  if (op.aoProgresso) op.aoProgresso(1);
  await Promise.all(pendentes);
  // espera fontes e imagens antes de abrir a impressão
  await Promise.all([...destino.querySelectorAll('img')].map(im => im.complete ? 0 : new Promise(r => { im.onload = im.onerror = r; })));
  if (document.fonts && document.fonts.ready) await document.fonts.ready;
  return () => { try { livro.destroy(); } catch (e) { /* ignora */ } urls.forEach(u => { try { URL.revokeObjectURL(u); } catch (e) { /* ignora */ } }); };
}
