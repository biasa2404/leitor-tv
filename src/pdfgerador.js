// Gera um PDF de verdade (sem a janela de impressão do navegador), com a mesma aparência das
// marcações da TV: marca-texto irregular, sublinhado e círculo à mão, e anotações na margem lateral.
// O conteúdo do livro é lido como texto e imagens; nada do livro é executado.
import { jsPDF } from 'jspdf';
import ePub from 'epubjs';
import { CORES, POSTIT, sorteador, caminhoMarca, caminhoSublinhado, caminhoCirculo } from './marcas.js';

// arquivos .ttf por fonte (normal, itálico, negrito, negrito-itálico)
const TEXTO = {
  serifa: 'literata', source: 'source-serif-4', 'sem-serifa': 'atkinson-hyperlegible', lexend: 'lexend', andika: 'andika'
};
const NOTA = {
  caveat: { arq: 'caveat-latin-400-normal', fator: 1.2 },
  patrick: { arq: 'patrick-hand-latin-400-normal', fator: 1.05 },
  kalam: { arq: 'kalam-latin-400-normal', fator: 0.95 },
  forma: { arq: 'atkinson-hyperlegible-latin-400-normal', fator: 0.88 }
};
const PAPEIS = {
  A5: { w: 419.53, h: 595.28, topo: 52, base: 58, esq: 44, texto: 0.6, nota: 9 },
  A4: { w: 595.28, h: 841.89, topo: 70, base: 76, esq: 62, texto: 0.6, nota: 11 }
};
const INK = '#26221c';

function base64De(buf) {
  const u = new Uint8Array(buf); let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}
async function carregarFonte(doc, arquivo, familia, estilo) {
  const r = await fetch('fontes/ttf/' + arquivo + '.ttf');
  if (!r.ok) throw new Error('Não foi possível carregar a fonte ' + arquivo + '.');
  doc.addFileToVFS(arquivo + '.ttf', base64De(await r.arrayBuffer()));
  doc.addFont(arquivo + '.ttf', familia, estilo);
}
function rgb(hex) { const v = parseInt(hex.slice(1), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }

// Converte um caminho SVG simples (M, L, Q, Z) em comandos do jsPDF, dividindo as coordenadas por k.
function caminhoPdf(d, k) {
  const t = d.match(/[MLQZ]|-?[\d.]+/g) || [];
  const ops = []; let i = 0, cx = 0, cy = 0;
  const num = () => parseFloat(t[i++]) / k;
  while (i < t.length) {
    const c = t[i++];
    if (c === 'M') { cx = num(); cy = num(); ops.push({ op: 'm', c: [cx, cy] }); }
    else if (c === 'L') { cx = num(); cy = num(); ops.push({ op: 'l', c: [cx, cy] }); }
    else if (c === 'Q') {
      const qx = num(), qy = num(), x = num(), y = num();
      ops.push({ op: 'c', c: [cx + 2 / 3 * (qx - cx), cy + 2 / 3 * (qy - cy), x + 2 / 3 * (qx - x), y + 2 / 3 * (qy - y), x, y] });
      cx = x; cy = y;
    } else if (c === 'Z') ops.push({ op: 'h', c: [] });
  }
  return ops;
}

// ---------- leitura do livro em blocos de texto ----------
const BLOCOS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'blockquote', 'dt', 'dd', 'figcaption', 'pre', 'tr', 'section', 'article', 'header', 'footer', 'aside', 'figure', 'ul', 'ol', 'dl', 'table', 'main', 'nav', 'body', 'center', 'address']);
const IGNORAR = new Set(['script', 'style', 'link', 'meta', 'iframe', 'object', 'embed', 'form', 'input', 'button', 'select', 'textarea', 'video', 'audio', 'canvas', 'title', 'head', 'noscript', 'math']);

function textosNoIntervalo(r) {
  const doc = r.startContainer.ownerDocument;
  const raiz = r.commonAncestorContainer.nodeType === 3 ? r.commonAncestorContainer.parentNode : r.commonAncestorContainer;
  const lista = []; const w = doc.createTreeWalker(raiz, 4); let n;
  while ((n = w.nextNode())) if (r.intersectsNode(n)) lista.push(n);
  if (!lista.length && r.startContainer.nodeType === 3) lista.push(r.startContainer);
  return lista;
}
// Envolve o trecho marcado em elementos com o id do destaque (o primeiro leva a anotação).
function envolver(r, d) {
  const doc = r.startContainer.ownerDocument; let primeiro = true;
  textosNoIntervalo(r).forEach(t => {
    const ini = t === r.startContainer ? r.startOffset : 0;
    const fim = t === r.endContainer ? r.endOffset : t.length;
    if (fim <= ini) return;
    let alvo = t;
    if (fim < alvo.length) alvo.splitText(fim);
    if (ini > 0) alvo = alvo.splitText(ini);
    const s = doc.createElementNS('http://www.w3.org/1999/xhtml', 'span');
    s.setAttribute('data-leitor-marca', d.id);
    if (primeiro && d.nota) s.setAttribute('data-leitor-nota', '1');
    primeiro = false;
    alvo.parentNode.insertBefore(s, alvo); s.appendChild(alvo);
  });
}

function extrairBlocos(body, porId, resolverImg) {
  const blocos = []; let atual = null;
  const fechar = () => {
    if (atual) {
      // apara espaços nas pontas
      while (atual.runs.length && !atual.runs[0].t.trim() && !atual.runs[0].br) atual.runs.shift();
      if (atual.runs.length) { atual.runs[0].t = atual.runs[0].t.replace(/^\s+/, ''); const u = atual.runs[atual.runs.length - 1]; u.t = u.t.replace(/\s+$/, ''); }
      if (atual.runs.some(r => r.t.trim())) blocos.push(atual);
    }
    atual = null;
  };
  const abrir = (tipo, ctx) => { fechar(); atual = { tipo, recuo: ctx.recuo, centro: ctx.centro, runs: [] }; };
  const andar = (no, ctx) => {
    no.childNodes.forEach(c => {
      if (c.nodeType === 3) {
        const t = ctx.pre ? c.data : c.data.replace(/\s+/g, ' ');
        if (!t) return;
        if (!atual) abrir('p', ctx);
        atual.runs.push({ t, b: ctx.b, i: ctx.i, m: ctx.m, nota: ctx.nota ? ctx.m : null, sup: ctx.sup });
        ctx.nota = false;
        return;
      }
      if (c.nodeType !== 1) return;
      const tag = (c.localName || '').toLowerCase();
      if (IGNORAR.has(tag)) return;
      if (tag === 'img' || tag === 'image' || tag === 'svg') {
        let src = c.getAttribute('src') || c.getAttribute('xlink:href') || c.getAttribute('href') || (c.getAttributeNS && c.getAttributeNS('http://www.w3.org/1999/xlink', 'href'));
        if (tag === 'svg') { const im = c.querySelector('image'); src = im && (im.getAttribute('xlink:href') || im.getAttribute('href') || im.getAttributeNS('http://www.w3.org/1999/xlink', 'href')); }
        if (src) { fechar(); blocos.push({ tipo: 'img', src: resolverImg(src), alt: c.getAttribute('alt') || '' }); }
        return;
      }
      if (tag === 'br') { if (atual) atual.runs.push({ t: '', br: true }); return; }
      if (tag === 'hr') { fechar(); blocos.push({ tipo: 'hr' }); return; }
      const n = Object.assign({}, ctx);
      if (tag === 'b' || tag === 'strong' || tag === 'th') n.b = true;
      if (tag === 'i' || tag === 'em' || tag === 'cite' || tag === 'var' || tag === 'dfn') n.i = true;
      if (tag === 'sup') n.sup = true;
      if (tag === 'pre') n.pre = true;
      if (tag === 'blockquote' || tag === 'dd') n.recuo = (ctx.recuo || 0) + 1;
      if (tag === 'center') n.centro = true;
      const idm = c.getAttribute && c.getAttribute('data-leitor-marca');
      if (idm && porId[idm]) { n.m = porId[idm]; n.nota = c.getAttribute('data-leitor-nota') === '1'; }
      if (/^h[1-6]$/.test(tag)) { abrir(tag, n); andar(c, Object.assign(n, { b: true })); fechar(); return; }
      if (BLOCOS.has(tag)) {
        fechar();
        if (tag === 'li') { abrir('p', n); atual.runs.push({ t: '• ' }); }
        andar(c, n); fechar(); return;
      }
      andar(c, n);
      if (ctx.nota && !n.nota) ctx.nota = false;
    });
  };
  andar(body, { b: false, i: false, m: null, nota: false, recuo: 0 });
  fechar();
  return blocos;
}

async function dimensoesImagem(url) {
  return new Promise(res => {
    const im = new Image();
    im.onload = () => res({ im, w: im.naturalWidth, h: im.naturalHeight });
    im.onerror = () => res(null);
    im.src = url;
  });
}
// Imagens em JPEG ou PNG vão direto; as outras são convertidas num canvas.
async function prepararImagem(dataUrl) {
  const d = await dimensoesImagem(dataUrl);
  if (!d || !d.w || !d.h) return null;
  let url = dataUrl, formato = /^data:image\/png/.test(dataUrl) ? 'PNG' : /^data:image\/jpe?g/.test(dataUrl) ? 'JPEG' : null;
  // imagens muito grandes são reduzidas (o PDF fica leve e o iPhone não fica sem memória)
  const max = 1600;
  if (!formato || Math.max(d.w, d.h) > max) {
    const k = Math.min(1, max / Math.max(d.w, d.h));
    const c = document.createElement('canvas'); c.width = Math.round(d.w * k); c.height = Math.round(d.h * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(d.im, 0, 0, c.width, c.height);
    url = c.toDataURL('image/jpeg', 0.85); formato = 'JPEG';
  }
  return { url, formato, w: d.w, h: d.h };
}

/**
 * Gera o PDF. op: { papel, tamanho (pt), fonte, letra, entrelinha, alinhamento, marcas, titulo, aoProgresso(f, texto) }
 * Devolve um Blob.
 */
export async function gerarPdf(buffer, destaques, op) {
  const P = PAPEIS[op.papel] || PAPEIS.A5;
  const corpo = Number(op.tamanho) || 11;
  const entre = Math.min(1.65, Math.max(1.3, Number(op.entrelinha) || 1.5));
  const justificar = op.alinhamento === 'justificado';
  const progresso = op.aoProgresso || (() => {});
  const doc = new jsPDF({ unit: 'pt', format: [P.w, P.h], compress: true });

  // fontes
  progresso(0, 'Carregando fontes…');
  const base = TEXTO[op.fonte] || TEXTO.serifa;
  const tem = { normal: base + '-latin-400-normal', italic: base + '-latin-400-italic', bold: base + '-latin-700-normal', bolditalic: base + '-latin-700-italic' };
  const disponiveis = {};
  for (const [estilo, arq] of Object.entries(tem)) {
    try { await carregarFonte(doc, arq, 'Livro', estilo); disponiveis[estilo] = true; } catch (e) { /* sem essa variação */ }
  }
  const fallback = { italic: 'normal', bold: 'normal', bolditalic: disponiveis.bold ? 'bold' : 'normal' };
  const estiloDe = (b, i) => { const e = b && i ? 'bolditalic' : b ? 'bold' : i ? 'italic' : 'normal'; return disponiveis[e] ? e : fallback[e]; };
  const nl = NOTA[op.letra] || NOTA.caveat;
  await carregarFonte(doc, nl.arq, 'Nota', 'normal');

  // livro e marcações
  const livro = ePub(buffer.slice(0));
  await livro.ready;
  const lista = op.marcas ? (destaques || []) : [];
  const porId = {}; lista.forEach(d => { porId[String(d.id)] = d; });
  const imagens = [];
  const resolverDe = href => src => {
    if (/^data:/.test(src)) return src;
    const rel = decodeURIComponent(new URL(src, 'https://livro/' + href.replace(/^\//, '')).pathname).replace(/^\//, '');
    const caminho = livro.resolve(rel); imagens.push(caminho); return caminho;
  };
  const itens = []; livro.spine.each(it => { if (it.linear !== false && it.linear !== 'no') itens.push(it); });
  const secoes = [];
  for (let i = 0; i < itens.length; i++) {
    const it = itens[i];
    progresso(0.05 + 0.35 * i / itens.length, 'Lendo o livro…');
    try {
      await it.load(livro.load.bind(livro));
      const d = it.document;
      lista.filter(x => x.cfi && x.cfi.indexOf(it.cfiBase + '!') !== -1).forEach(x => {
        try { const r = new ePub.CFI(x.cfi).toRange(d); if (r && !r.collapsed) envolver(r, x); } catch (e) { console.warn('marcação não encontrada', x.id); }
      });
      const body = d.body || d.querySelector('body') || d.documentElement;
      secoes.push({ href: it.href, blocos: extrairBlocos(body, porId, resolverDe(it.href)) });
    } catch (e) { console.warn('capítulo ignorado', it.href, e); secoes.push({ href: it.href, blocos: [] }); }
    try { it.unload(); } catch (e) { /* ignora */ }
    await new Promise(r => setTimeout(r, 0));
  }
  // imagens
  const prontas = {};
  const unicas = [...new Set(imagens)];
  for (let i = 0; i < unicas.length; i++) {
    progresso(0.4 + 0.15 * i / Math.max(1, unicas.length), 'Preparando imagens…');
    try { const b64 = await livro.archive.getBase64(unicas[i]); if (b64) prontas[unicas[i]] = await prepararImagem(b64); } catch (e) { /* imagem ilegível */ }
  }
  let capa = null;
  try { const cp = livro.packaging.coverPath ? livro.resolve(livro.packaging.coverPath) : null; if (cp) capa = prontas[cp] || await prepararImagem(await livro.archive.getBase64(cp)); } catch (e) { /* sem capa */ }
  const meta = livro.packaging.metadata || {};
  const toc = (livro.navigation && livro.navigation.toc) || [];

  // ---------- geometria ----------
  const X = P.esq, LARG = Math.round(P.w * P.texto), TOPO = P.topo, FUNDO = P.h - P.base;
  const XN = X + LARG + 16, LN = P.w - XN - 22; // coluna das anotações
  const larguras = new Map();
  const medir = (t, est, tam) => {
    const k = est + '|' + tam + '|' + t;
    let v = larguras.get(k);
    if (v === undefined) { doc.setFont('Livro', est); doc.setFontSize(tam); v = doc.getTextWidth(t); larguras.set(k, v); }
    return v;
  };

  // ---------- páginas ----------
  let pagina = 1, y = TOPO;
  let marcasPagina = []; // para círculos e anotações
  const inicioSecao = {};
  const novaPagina = () => { fecharPagina(); doc.addPage([P.w, P.h]); pagina++; y = TOPO; };
  const gs = new doc.GState({ opacity: 0.55 });
  const gs1 = new doc.GState({ opacity: 1 });
  const K = 2; // os geradores de traço trabalham em "pixels"; 1 pt = 2 unidades

  function fecharPagina() {
    // círculos (um contorno por destaque, com todas as linhas dele nesta página)
    const porMarca = {};
    marcasPagina.forEach(s => { if (s.d.estilo === 'circulo') (porMarca[s.d.id] = porMarca[s.d.id] || []).push(s); });
    Object.values(porMarca).forEach(segs => {
      const d = segs[0].d; const co = CORES[d.cor] || CORES.amarelo;
      // junta segmentos da mesma linha
      const linhas = [];
      segs.forEach(s => { const l = linhas.find(q => Math.abs(q.y - s.y) < 1); if (l) { l.x0 = Math.min(l.x0, s.x0); l.x1 = Math.max(l.x1, s.x1); } else linhas.push({ x0: s.x0, x1: s.x1, y: s.y, h: s.h }); });
      const ls = linhas.map(l => ({ x: l.x0 * K, y: l.y * K, w: (l.x1 - l.x0) * K, h: l.h * K }));
      doc.setDrawColor(...rgb(co.tinta)); doc.setLineWidth(Math.max(0.8, corpo * 0.075)); doc.setLineCap('round'); doc.setLineJoin('round');
      doc.path(caminhoPdf(caminhoCirculo(ls, sorteador(String(d.id) + ':' + pagina)), K)); doc.stroke();
    });
    // anotações na margem
    const ocupado = [];
    const vistas = new Set();
    marcasPagina.filter(s => s.nota && !vistas.has(s.d.id) && vistas.add(s.d.id)).forEach(s => {
      const d = s.d; const co = CORES[d.cor] || CORES.amarelo; const rnd = sorteador(String(d.id) + 'n');
      const postit = d.nota_estilo === 'postit';
      const tam = Math.round(corpo * nl.fator * 0.92 * 10) / 10;
      doc.setFont('Nota', 'normal'); doc.setFontSize(tam);
      const pad = postit ? tam * 0.55 : 0;
      const largura = LN - pad * 2;
      const linhasNota = doc.splitTextToSize(d.nota, largura);
      const lh = tam * (postit ? 1.15 : 1.1);
      const alt = linhasNota.length * lh + pad * 2;
      let topo = s.y - 2;
      ocupado.forEach(o => { if (topo < o.fim + 6) topo = o.fim + 8; });
      if (topo + alt > P.h - 18) topo = Math.max(TOPO - 20, P.h - 18 - alt);
      ocupado.push({ fim: topo + alt });
      const giro = (rnd() - 0.5) * (postit ? 4 : 2.4);
      const rad = -giro * Math.PI / 180, cs = Math.cos(rad), sn = Math.sin(rad);
      const rot = (px, py) => [XN + (px - XN) * cs - (py - topo) * sn, topo + (px - XN) * sn + (py - topo) * cs];
      if (postit) {
        const cantos = [[XN, topo], [XN + LN, topo], [XN + LN, topo + alt], [XN, topo + alt]].map(c => rot(c[0], c[1]));
        doc.setGState(new doc.GState({ opacity: 0.18 })); doc.setFillColor(0, 0, 0);
        doc.path(cantos.map((c, i) => ({ op: i ? 'l' : 'm', c: [c[0] + 1.2, c[1] + 1.8] })).concat([{ op: 'h', c: [] }])); doc.fill();
        doc.setGState(gs1); doc.setFillColor(...rgb(POSTIT[d.cor] || POSTIT.amarelo));
        doc.path(cantos.map((c, i) => ({ op: i ? 'l' : 'm', c })).concat([{ op: 'h', c: [] }])); doc.fill();
        doc.setTextColor(61, 51, 32);
      } else {
        doc.setTextColor(...rgb(co.tinta));
        // traço de caneta ligando o trecho à anotação
        const xa = s.fimLinha + 3, ya = s.y + s.h * 0.5, xb = XN - 3, yb = topo + tam * 0.55;
        doc.setDrawColor(...rgb(co.tinta)); doc.setLineWidth(0.6); doc.setLineCap('round');
        doc.setGState(new doc.GState({ opacity: 0.55 }));
        doc.path(caminhoPdf('M' + xa * K + ' ' + ya * K + ' Q' + ((xa + xb) / 2) * K + ' ' + (ya + (rnd() - 0.5) * 8) * K + ' ' + xb * K + ' ' + yb * K, K)); doc.stroke();
        doc.setGState(gs1);
      }
      doc.setFont('Nota', 'normal'); doc.setFontSize(tam);
      linhasNota.forEach((t, i) => {
        const [tx, ty] = rot(XN + pad, topo + pad + tam * 0.85 + i * lh);
        doc.text(t, tx, ty, giro ? { angle: giro } : undefined);
      });
      doc.setTextColor(...rgb(INK));
    });
    marcasPagina = [];
  }

  // Quebra um bloco em linhas.
  function linhasDoBloco(runs, tam, largura) {
    const pecas = [];
    runs.forEach(r => {
      if (r.br) { pecas.push({ br: true }); return; }
      r.t.split(/( +)/).forEach(t => { if (t) pecas.push({ t: t.trim() ? t : ' ', esp: !t.trim(), r, est: estiloDe(r.b, r.i), tam: r.sup ? tam * 0.7 : tam }); });
    });
    pecas.forEach(p => { if (!p.br) p.w = medir(p.t, p.est, p.tam); });
    const linhas = []; let atual = [], w = 0;
    const empurrar = (ultima) => {
      while (atual.length && atual[atual.length - 1].esp) atual.pop();
      if (atual.length) linhas.push({ pecas: atual, ultima });
      atual = []; w = 0;
    };
    pecas.forEach(p => {
      if (p.br) { empurrar(true); return; }
      if (p.esp && !atual.length) return;
      if (!p.esp && w + p.w > largura && atual.length) empurrar(false);
      // palavra maior que a linha: corta
      if (!p.esp && p.w > largura) {
        let resto = p.t;
        while (resto) {
          let n = resto.length;
          while (n > 1 && medir(resto.slice(0, n), p.est, p.tam) > largura) n--;
          const parte = Object.assign({}, p, { t: resto.slice(0, n), w: medir(resto.slice(0, n), p.est, p.tam) });
          atual.push(parte); w += parte.w; resto = resto.slice(n);
          if (resto) empurrar(false);
        }
        return;
      }
      atual.push(p); w += p.w;
    });
    empurrar(true);
    return linhas;
  }

  function desenharLinha(linha, x0, largura, base, tam, lh, centro) {
    const natural = linha.pecas.reduce((s, p) => s + p.w, 0);
    const espacos = linha.pecas.filter(p => p.esp).length;
    const extra = justificar && !linha.ultima && !centro && espacos ? Math.min((largura - natural) / espacos, tam * 0.6) : 0;
    let x = centro ? x0 + (largura - natural) / 2 : x0;
    linha.pecas.forEach(p => { p.x = x; x += p.w + (p.esp ? extra : 0); });
    const fim = x;
    // segmentos marcados (pedaços contínuos do mesmo destaque)
    const segs = [];
    linha.pecas.forEach((p, i) => {
      const m = p.r && p.r.m; if (!m) return;
      const ant = segs[segs.length - 1];
      const prox = linha.pecas[i + 1];
      if (ant && ant.d === m && ant.ate === i - 1) { ant.x1 = p.x + p.w; ant.ate = i; }
      else if (!p.esp) segs.push({ d: m, x0: p.x, x1: p.x + p.w, ate: i });
      if (p.esp && (!prox || !prox.r || prox.r.m !== m) && ant && ant.d === m) ant.x1 = p.x; // não estende pelo espaço final
    });
    const topoLinha = base - tam * 0.92, altLinha = tam * 1.22;
    segs.forEach(s => { s.y = topoLinha; s.h = altLinha; });
    // marca-texto por baixo do texto
    segs.filter(s => (s.d.estilo || 'marca') === 'marca').forEach(s => {
      const co = CORES[s.d.cor] || CORES.amarelo;
      doc.setGState(gs); doc.setFillColor(...rgb(co.marca));
      doc.path(caminhoPdf(caminhoMarca({ x: s.x0 * K, y: s.y * K, w: (s.x1 - s.x0) * K, h: s.h * K }, sorteador(String(s.d.id) + ':' + pagina + ':' + Math.round(base))), K));
      doc.fill(); doc.setGState(gs1);
    });
    // texto (palavras seguidas com a mesma fonte vão juntas quando não há justificação)
    doc.setTextColor(...rgb(INK));
    let grupo = null;
    const soltar = () => { if (grupo) { doc.setFont('Livro', grupo.est); doc.setFontSize(grupo.tam); doc.text(grupo.t, grupo.x, base - (grupo.tam < tam ? tam * 0.33 : 0)); } grupo = null; };
    linha.pecas.forEach(p => {
      if (!extra && grupo && grupo.est === p.est && grupo.tam === p.tam) { grupo.t += p.t; return; }
      soltar();
      if (p.esp && extra) return;
      grupo = { t: p.t, x: p.x, est: p.est, tam: p.tam };
    });
    soltar();
    // sublinhados por cima
    segs.filter(s => s.d.estilo === 'sublinhado').forEach(s => {
      const co = CORES[s.d.cor] || CORES.amarelo;
      doc.setDrawColor(...rgb(co.tinta)); doc.setLineWidth(Math.max(0.8, tam * 0.075)); doc.setLineCap('round');
      doc.setGState(new doc.GState({ opacity: 0.9 }));
      doc.path(caminhoPdf(caminhoSublinhado({ x: s.x0 * K, y: s.y * K, w: (s.x1 - s.x0) * K, h: s.h * K }, sorteador(String(s.d.id) + ':s' + Math.round(base)), 0), K));
      doc.stroke(); doc.setGState(gs1);
    });
    segs.forEach(s => {
      const primeiraDaNota = !!linha.pecas.slice(0, s.ate + 1).find(p => p.r && p.r.nota === s.d);
      marcasPagina.push({ d: s.d, x0: s.x0, x1: s.x1, y: s.y, h: s.h, nota: primeiraDaNota && !!s.d.nota, fimLinha: Math.min(fim, X + LARG) });
    });
  }

  const ESTILO_BLOCO = {
    h1: { f: 1.7, antes: 1.2, depois: 0.8 }, h2: { f: 1.4, antes: 1.1, depois: 0.6 }, h3: { f: 1.2, antes: 1, depois: 0.5 },
    h4: { f: 1.08, antes: 0.9, depois: 0.4 }, h5: { f: 1, antes: 0.8, depois: 0.3 }, h6: { f: 1, antes: 0.8, depois: 0.3 },
    p: { f: 1, antes: 0, depois: 0.5 }
  };

  function desenharBloco(b, primeiroDaPagina) {
    if (b.tipo === 'hr') {
      if (y + corpo * 2 > FUNDO) { novaPagina(); return; }
      y += corpo; doc.setDrawColor(170, 165, 155); doc.setLineWidth(0.5);
      doc.line(X + LARG * 0.4, y, X + LARG * 0.6, y); y += corpo; return;
    }
    if (b.tipo === 'img') {
      const im = prontas[b.src]; if (!im) return;
      const maxW = LARG, maxH = (FUNDO - TOPO) * 0.92;
      let w = Math.min(maxW, im.w * 0.75), h = w * im.h / im.w;
      if (h > maxH) { h = maxH; w = h * im.w / im.h; }
      if (y + h > FUNDO && y > TOPO + 1) novaPagina();
      try { doc.addImage(im.url, im.formato, X + (LARG - w) / 2, y, w, h, undefined, 'FAST'); } catch (e) { /* imagem com problema */ }
      y += h + corpo * 0.8; return;
    }
    const e = ESTILO_BLOCO[b.tipo] || ESTILO_BLOCO.p;
    const tam = Math.round(corpo * e.f * 10) / 10;
    const lh = b.tipo === 'p' ? tam * entre : tam * 1.25;
    const recuo = (b.recuo || 0) * corpo * 1.6;
    const linhas = linhasDoBloco(b.runs, tam, LARG - recuo);
    if (!primeiroDaPagina) y += e.antes * corpo;
    // títulos não ficam sozinhos no fim da página
    const precisa = b.tipo === 'p' ? lh * Math.min(2, linhas.length) : lh * linhas.length + corpo * entre * 3;
    if (y + precisa > FUNDO && y > TOPO + 1) novaPagina();
    linhas.forEach((l, i) => {
      if (y + lh > FUNDO + lh * 0.25) novaPagina();
      desenharLinha(l, X + recuo, LARG - recuo, y + tam * 0.95, tam, lh, b.centro || (b.tipo !== 'p' && false));
      y += lh;
    });
    y += e.depois * corpo;
  }

  // ---------- folha de rosto ----------
  progresso(0.56, 'Montando as páginas…');
  doc.setTextColor(...rgb(INK));
  let yr = P.h * 0.12;
  if (capa) {
    const maxW = P.w * 0.55, maxH = P.h * 0.5;
    let w = maxW, h = w * capa.h / capa.w; if (h > maxH) { h = maxH; w = h * capa.w / capa.h; }
    try { doc.addImage(capa.url, capa.formato, (P.w - w) / 2, yr, w, h, undefined, 'FAST'); } catch (e) { /* ignora */ }
    yr += h + corpo * 2.5;
  } else yr = P.h * 0.35;
  doc.setFont('Livro', disponiveis.bold ? 'bold' : 'normal'); doc.setFontSize(corpo * 2);
  doc.splitTextToSize(meta.title || op.titulo || 'Sem título', P.w * 0.75).forEach(t => { doc.text(t, P.w / 2, yr, { align: 'center' }); yr += corpo * 2.4; });
  if (meta.creator) { doc.setFont('Livro', 'normal'); doc.setFontSize(corpo * 1.2); doc.setTextColor(95, 90, 82); doc.text(meta.creator, P.w / 2, yr + corpo * 0.4, { align: 'center' }); doc.setTextColor(...rgb(INK)); }
  if (lista.length) { doc.setFont('Nota', 'normal'); doc.setFontSize(P.nota * nl.fator * 1.1); doc.setTextColor(...rgb(CORES.azul.tinta)); doc.text('com as minhas anotações', P.w / 2, P.h - P.base - corpo * 2, { align: 'center' }); doc.setTextColor(...rgb(INK)); }

  // ---------- conteúdo ----------
  const pulaCapa = secoes.length && !secoes[0].blocos.some(b => b.tipo !== 'img') && secoes[0].blocos.length <= 1 && capa;
  let primeira = true;
  secoes.forEach((s, i) => {
    progresso(0.56 + 0.4 * i / secoes.length, 'Montando as páginas…');
    if (!s.blocos.length || (i === 0 && pulaCapa)) return;
    novaPagina();
    inicioSecao[s.href] = pagina; primeira = false;
    let primeiroDaPagina = true;
    s.blocos.forEach(b => { const p0 = pagina; desenharBloco(b, primeiroDaPagina || y <= TOPO + 0.5); primeiroDaPagina = false; if (pagina !== p0) primeiroDaPagina = false; });
  });
  fecharPagina();
  const paginasConteudo = pagina;

  // ---------- sumário (gerado no fim e movido para depois da folha de rosto) ----------
  const entradas = [];
  const juntar = (its, nivel) => its.forEach(it => { entradas.push({ t: (it.label || '').trim(), href: (it.href || '').split('#')[0], nivel }); if (it.subitems) juntar(it.subitems, nivel + 1); });
  juntar(toc, 0);
  const achar = href => { const k = Object.keys(inicioSecao).find(h => h === href || h.endsWith('/' + href) || href.endsWith('/' + h) || href.endsWith(h)); return k ? inicioSecao[k] : null; };
  const comPagina = entradas.filter(e => e.t && achar(e.href));
  let paginasSumario = 0;
  if (comPagina.length) {
    const lh = corpo * 1.5;
    const porPagina = Math.floor((FUNDO - TOPO - corpo * 3) / lh);
    // cada entrada pode ocupar mais de uma linha; o número fica na última
    const larguraNumMax = (() => { doc.setFont('Livro', 'normal'); doc.setFontSize(corpo); return doc.getTextWidth('0000'); })();
    const linhasToc = [];
    comPagina.forEach(e => {
      const rec = e.nivel * corpo * 1.2;
      doc.setFont('Livro', e.nivel ? 'normal' : (disponiveis.bold ? 'bold' : 'normal')); doc.setFontSize(corpo);
      const partes = doc.splitTextToSize(e.t, LARG - rec - larguraNumMax - corpo);
      partes.forEach((t, k) => linhasToc.push({ e, t, rec, ultima: k === partes.length - 1, primeira: k === 0 }));
    });
    paginasSumario = Math.ceil(linhasToc.length / porPagina);
    linhasToc.forEach((l, i) => {
      if (i % porPagina === 0) {
        doc.addPage([P.w, P.h]); y = TOPO;
        if (i === 0) { doc.setFont('Livro', disponiveis.bold ? 'bold' : 'normal'); doc.setFontSize(corpo * 1.5); doc.text('Sumário', X, y + corpo * 1.2); }
        y += corpo * 3;
      }
      const e = l.e;
      if (l.primeira && i % porPagina !== 0 && !e.nivel) y += corpo * 0.35;
      doc.setFont('Livro', e.nivel ? 'normal' : (disponiveis.bold ? 'bold' : 'normal')); doc.setFontSize(corpo);
      doc.setTextColor(...rgb(INK));
      doc.text(l.t, X + l.rec + (l.primeira ? 0 : corpo * 0.6), y);
      if (l.ultima) {
        const num = String(achar(e.href) + paginasSumario);
        const larguraNum = doc.getTextWidth(num);
        const ini = X + l.rec + (l.primeira ? 0 : corpo * 0.6) + doc.getTextWidth(l.t) + 4, fimP = X + LARG - larguraNum - 4;
        doc.setTextColor(170, 164, 154); doc.setFont('Livro', 'normal');
        let pontos = ''; while (doc.getTextWidth(pontos + ' .') < fimP - ini) pontos += ' .';
        if (pontos) doc.text(pontos, fimP, y, { align: 'right' });
        doc.setTextColor(...rgb(INK)); doc.text(num, X + LARG, y, { align: 'right' });
      }
      y += lh;
    });
    for (let k = 0; k < paginasSumario; k++) doc.movePage(paginasConteudo + 1 + k, 2 + k);
  }

  // ---------- números de página ----------
  progresso(0.97, 'Finalizando…');
  const total = doc.getNumberOfPages();
  doc.setFont('Livro', 'normal'); doc.setFontSize(Math.max(7.5, corpo * 0.75)); doc.setTextColor(130, 124, 115);
  for (let p = 2; p <= total; p++) { doc.setPage(p); doc.text(String(p), X + LARG / 2, P.h - P.base / 2, { align: 'center' }); }
  doc.setProperties({ title: (meta.title || op.titulo || 'Livro') + (lista.length ? ' (anotado)' : ''), author: meta.creator || '', creator: 'Leitor na TV' });
  try { livro.destroy(); } catch (e) { /* ignora */ }
  progresso(1, 'Pronto');
  return doc.output('blob');
}
