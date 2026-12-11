import { LETRAS_NOTA } from './comum.js';
// Marcações com aparência de livro físico: marca-texto irregular, sublinhado e círculo à mão,
// anotações em caneta na margem e post-its. Desenhadas dentro do documento do capítulo.

export const CORES = {
  // marca-texto (claro) e tinta de caneta (escuro) para cada cor
  amarelo: { marca: '#f6d84a', tinta: '#9a6b00', tintaEscura: '#f2cf5b' },
  verde: { marca: '#9be08f', tinta: '#2e7d4f', tintaEscura: '#8fd8a0' },
  azul: { marca: '#93c9f2', tinta: '#1f4e9c', tintaEscura: '#9cc4f5' },
  rosa: { marca: '#f6a6c6', tinta: '#b0245e', tintaEscura: '#f4a3c4' }
};
export const POSTIT = { amarelo: '#fde68a', verde: '#c9f2c1', azul: '#cfe6fb', rosa: '#fbd3e3' };

// Números pseudoaleatórios estáveis por destaque (o traço não muda a cada redesenho).
export function sorteador(semente) {
  let h = 2166136261;
  for (let i = 0; i < semente.length; i++) { h ^= semente.charCodeAt(i); h = Math.imul(h, 16777619); }
  return () => {
    h += 0x6D2B79F5;
    let t = h;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Junta os retângulos de uma seleção em linhas.
function linhas(rects) {
  const out = [];
  Array.prototype.forEach.call(rects, r => {
    if (r.width < 1 || r.height < 1) return;
    const l = out.find(o => Math.abs(o.top - r.top) < r.height * 0.5 && r.left <= o.right + 6 && r.right >= o.left - 6);
    if (l) { l.left = Math.min(l.left, r.left); l.right = Math.max(l.right, r.right); l.bottom = Math.max(l.bottom, r.bottom); }
    else out.push({ left: r.left, right: r.right, top: r.top, bottom: r.bottom });
  });
  return out.map(l => ({ x: l.left, y: l.top, w: l.right - l.left, h: l.bottom - l.top }));
}

const n = v => Math.round(v * 10) / 10;

export function caminhoMarca(l, rnd) {
  // faixa de marca-texto com bordas tortinhas e pontas inclinadas
  const x0 = l.x - 2 - rnd() * 3, x1 = l.x + l.w + 1 + rnd() * 4;
  const topo = l.y + l.h * (0.14 + rnd() * 0.06), base = l.y + l.h * (0.9 + rnd() * 0.06);
  const inc = (rnd() - 0.5) * l.h * 0.12; // leve inclinação do traço inteiro
  const pts = 5;
  let d = 'M' + n(x0 + l.h * 0.12) + ' ' + n(topo + inc * 0.5);
  for (let i = 1; i <= pts; i++) {
    const x = x0 + (x1 - x0) * i / pts;
    d += ' L' + n(x) + ' ' + n(topo - inc * (i / pts - 0.5) + (rnd() - 0.5) * l.h * 0.08);
  }
  d += ' L' + n(x1 - l.h * 0.05) + ' ' + n(base - inc * 0.5 + (rnd() - 0.5) * 2);
  for (let i = pts - 1; i >= 0; i--) {
    const x = x0 + (x1 - x0) * i / pts;
    d += ' L' + n(x) + ' ' + n(base - inc * (i / pts - 0.5) + (rnd() - 0.5) * l.h * 0.08);
  }
  return d + ' Z';
}

export function caminhoSublinhado(l, rnd, esp) {
  const y = l.y + l.h * 0.96 + esp;
  const x0 = l.x - rnd() * 2, x1 = l.x + l.w + rnd() * 3;
  const seg = Math.max(2, Math.round(l.w / 60));
  let d = 'M' + n(x0) + ' ' + n(y + (rnd() - 0.5) * 1.5);
  for (let i = 1; i <= seg; i++) {
    const x = x0 + (x1 - x0) * i / seg;
    const cx = x - (x1 - x0) / seg / 2;
    d += ' Q' + n(cx) + ' ' + n(y + (rnd() - 0.5) * 3) + ' ' + n(x) + ' ' + n(y + (rnd() - 0.5) * 2 + (i / seg) * (rnd() - 0.3) * 2);
  }
  return d;
}

// Contorno feito à mão que segue exatamente o trecho marcado.
export function caminhoCirculo(ls, rnd) {
  const ord = ls.slice().sort((p, q) => p.y - q.y);
  if (ord.length === 1) {
    // uma linha: laço justo em volta das palavras
    const l = ord[0];
    // o centro visual das letras fica um pouco abaixo do meio da caixa da linha
    const cx = l.x + l.w / 2, cy = l.y + l.h * 0.55;
    const rx = l.w / 2 + Math.max(5, l.h * 0.22) + rnd() * 2, ry = l.h * 0.58 + rnd() * 2;
    const inicio = Math.PI * (0.85 + rnd() * 0.3), voltas = 1.08 + rnd() * 0.08, passos = 36;
    let d = '';
    for (let i = 0; i <= passos; i++) {
      const t = inicio + (i / passos) * voltas * Math.PI * 2;
      const k = 1 + (i / passos) * 0.05 + (rnd() - 0.5) * 0.02;
      // forma de "pílula" (mais reta nas laterais longas), como quem circula uma palavra
      const c = Math.cos(t), s = Math.sin(t);
      const x = cx + Math.sign(c) * Math.pow(Math.abs(c), 0.55) * rx * k;
      const y = cy + Math.sign(s) * Math.pow(Math.abs(s), 0.7) * ry * k;
      d += (i ? ' L' : 'M') + n(x) + ' ' + n(y);
    }
    return d;
  }
  // várias linhas: contorno do trecho (começa onde o trecho começa e termina onde ele termina)
  const p = 6;
  const pv = Math.round(ord[0].h * 0.14); // folga vertical acima da primeira e abaixo da última linha
  const pts = [];
  const pri = ord[0], ult = ord[ord.length - 1];
  // as linhas se dividem pelo meio do espaço entre elas
  const corte = i => (ord[i].y + ord[i].h + ord[i + 1].y) / 2 + ord[i].h * 0.06;
  pts.push([pri.x - p, pri.y - pv]);
  ord.forEach((l, i) => {
    pts.push([l.x + l.w + p, i === 0 ? l.y - pv : corte(i - 1)]);
    pts.push([l.x + l.w + p, i < ord.length - 1 ? corte(i) : l.y + l.h + pv]);
  });
  for (let i = ord.length - 1; i >= 0; i--) {
    const l = ord[i];
    pts.push([l.x - p, i === ord.length - 1 ? l.y + l.h + pv : corte(i)]);
    pts.push([l.x - p, i > 0 ? corte(i - 1) : l.y - pv]);
  }
  // tremidinha de mão e cantos arredondados (curvas pelos pontos médios), fechando com sobra
  const j = pts.map(q => [q[0] + (rnd() - 0.5) * 2.5, q[1] + (rnd() - 0.5) * 2.5]);
  const meio = (u, v) => [(u[0] + v[0]) / 2, (u[1] + v[1]) / 2];
  let m0 = meio(j[j.length - 1], j[0]);
  let d = 'M' + n(m0[0]) + ' ' + n(m0[1]);
  for (let i = 0; i < j.length; i++) {
    const c = j[i], m = meio(c, j[(i + 1) % j.length]);
    d += ' Q' + n(c[0]) + ' ' + n(c[1]) + ' ' + n(m[0]) + ' ' + n(m[1]);
  }
  const m1 = meio(j[0], j[1]);
  d += ' Q' + n(j[0][0] + 2) + ' ' + n(j[0][1] - 1) + ' ' + n(m1[0] + 6) + ' ' + n(m1[1] - 2);
  return d;
}

/**
 * Desenha as marcações num capítulo.
 * contents: Contents do epub.js; destaques: lista; op: { tema, fonteBase (px), margens(y, x) -> {esq:[a,b], dir:[c,d]} | null, celular }
 * Devolve as áreas de cada destaque (para saber em qual a pessoa tocou).
 */
export function desenharMarcas(contents, destaques, op) {
  const doc = contents.document;
  if (!doc || !doc.documentElement) return [];
  const antigo = doc.getElementById('marcas-leitor');
  if (antigo) antigo.remove();
  const escuro = op.tema === 'grafite';
  const raiz = doc.createElement('div');
  raiz.id = 'marcas-leitor';
  // position:fixed não aumenta a área rolável do capítulo (o epub.js conta páginas por ela)
  raiz.setAttribute('style', 'position:fixed;left:0;top:0;width:0;height:0;overflow:visible;pointer-events:none;z-index:-1');
  const NS = 'http://www.w3.org/2000/svg';
  const svg = doc.createElementNS(NS, 'svg');
  svg.setAttribute('style', 'position:absolute;left:0;top:0;width:1px;height:1px;max-width:none !important;overflow:visible;mix-blend-mode:' + (escuro ? 'screen' : 'multiply'));
  svg.setAttribute('width', '1'); svg.setAttribute('height', '1');
  raiz.appendChild(svg);
  doc.documentElement.appendChild(raiz);
  const notas = [];
  const areas = [];
  destaques.forEach(d => {
    let range = null;
    try { range = contents.range(d.cfi); } catch (e) { range = null; }
    if (!range) return;
    const ls = linhas(range.getClientRects());
    if (!ls.length) return;
    const rnd = sorteador(String(d.id || d.cfi));
    const cor = CORES[d.cor] || CORES.amarelo;
    const tinta = escuro ? cor.tintaEscura : cor.tinta;
    const estilo = d.estilo || 'marca';
    const g = doc.createElementNS(NS, 'g');
    if (estilo === 'marca') {
      ls.forEach(l => {
        const p = doc.createElementNS(NS, 'path');
        p.setAttribute('d', caminhoMarca(l, rnd));
        p.setAttribute('fill', cor.marca);
        p.setAttribute('fill-opacity', escuro ? '0.32' : '0.55');
        g.appendChild(p);
      });
    } else if (estilo === 'sublinhado') {
      ls.forEach(l => {
        const p = doc.createElementNS(NS, 'path');
        p.setAttribute('d', caminhoSublinhado(l, rnd, 1));
        p.setAttribute('fill', 'none'); p.setAttribute('stroke', tinta);
        p.setAttribute('stroke-width', String(Math.max(1.6, op.fonteBase * 0.065)));
        p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-opacity', '0.9');
        g.appendChild(p);
      });
    } else {
      const p = doc.createElementNS(NS, 'path');
      p.setAttribute('d', caminhoCirculo(ls, rnd));
      p.setAttribute('fill', 'none'); p.setAttribute('stroke', tinta);
      p.setAttribute('stroke-width', String(Math.max(1.6, op.fonteBase * 0.06)));
      p.setAttribute('stroke-linecap', 'round'); p.setAttribute('stroke-linejoin', 'round'); p.setAttribute('stroke-opacity', '0.9');
      g.appendChild(p);
    }
    svg.appendChild(g);
    areas.push({ id: d.id, linhas: ls });
    if (d.nota) notas.push({ d, l: ls[0], rnd, tinta });
  });

  // Anotações na margem (caneta ou post-it), sem sobrepor umas às outras.
  const ocupado = [];
  notas.forEach(({ d, l, rnd, tinta }) => {
    const postit = d.nota_estilo === 'postit';
    if (op.celular) {
      // no celular não há margem: um post-it pequeno na borda indica a anotação
      const m = doc.createElement('div');
      m.textContent = '✎';
      m.setAttribute('style', 'position:absolute;left:' + n(doc.documentElement.clientWidth - 26) + 'px;top:' + n(l.y) + 'px;width:20px;height:20px;line-height:20px;text-align:center;font-size:13px;border-radius:3px;' +
        'background:' + (POSTIT[d.cor] || POSTIT.amarelo) + ';color:#5a4a2a !important;font-family:sans-serif !important;box-shadow:0 1px 2px rgba(0,0,0,.25);transform:rotate(' + n((rnd() - 0.5) * 8) + 'deg)');
      raiz.appendChild(m);
      return;
    }
    const mg = op.margens ? op.margens(l.y, l.x) : null;
    if (!mg) return;
    // usa a margem mais larga (normalmente a direita)
    const lado = (mg.dir[1] - mg.dir[0]) >= (mg.esq[1] - mg.esq[0]) ? mg.dir : mg.esq;
    const largura = lado[1] - lado[0] - 24;
    if (largura < 60) return;
    let topo = l.y - op.fonteBase * 0.15;
    ocupado.forEach(o => { if (o.lado === lado[0] && topo < o.fim + 8 && topo > o.inicio - 40) topo = o.fim + 10; });
    const nota = doc.createElement('div');
    const letra = LETRAS_NOTA[op.letra] || LETRAS_NOTA.caveat;
    const tam = Math.max(14, Math.round(op.fonteBase * letra.fator * (postit ? 0.87 : 1)));
    nota.textContent = d.nota;
    const giro = (rnd() - 0.5) * (postit ? 5 : 3);
    nota.setAttribute('style', 'position:absolute;box-sizing:border-box;left:' + n(lado[0] + 14) + 'px;top:' + n(topo) + 'px;width:' + n(Math.min(largura - 8, op.fonteBase * (postit ? 8 : 11))) + 'px;' +
      'font-family:' + letra.familia + ' !important;font-size:' + tam + 'px !important;line-height:' + letra.entrelinha + ' !important;white-space:pre-wrap;overflow-wrap:anywhere;text-align:left !important;' +
      'transform:rotate(' + n(giro) + 'deg);transform-origin:left top;' +
      (postit
        ? 'background:' + (POSTIT[d.cor] || POSTIT.amarelo) + ';color:#3d3320 !important;padding:' + n(tam * 0.5) + 'px ' + n(tam * 0.55) + 'px;box-shadow:0 2px 6px rgba(0,0,0,.22),0 0 0 1px rgba(0,0,0,.03);border-radius:2px;'
        : 'color:' + tinta + ' !important;'));
    raiz.appendChild(nota);
    const h = nota.getBoundingClientRect().height || tam * 2;
    ocupado.push({ lado: lado[0], inicio: topo, fim: topo + h });
    if (!postit) {
      // traço de caneta ligando o trecho à anotação
      const p = doc.createElementNS(NS, 'path');
      const xa = lado[0] > l.x ? l.x + l.w + 4 : l.x - 4;
      const xb = lado[0] > l.x ? lado[0] + 8 : lado[1] - 8;
      const ya = l.y + l.h * 0.5, yb = topo + tam * 0.6;
      p.setAttribute('d', 'M' + n(xa) + ' ' + n(ya) + ' Q' + n((xa + xb) / 2) + ' ' + n(ya + (rnd() - 0.5) * 10) + ' ' + n(xb) + ' ' + n(yb));
      p.setAttribute('fill', 'none'); p.setAttribute('stroke', tinta); p.setAttribute('stroke-width', '1.4');
      p.setAttribute('stroke-opacity', '0.55'); p.setAttribute('stroke-linecap', 'round');
      svg.appendChild(p);
    }
  });
  return areas;
}

export function destaqueEm(areas, x, y) {
  for (let i = areas.length - 1; i >= 0; i--) {
    if (areas[i].linhas.some(l => x >= l.x - 4 && x <= l.x + l.w + 4 && y >= l.y - 4 && y <= l.y + l.h + 4)) return areas[i].id;
  }
  return null;
}
