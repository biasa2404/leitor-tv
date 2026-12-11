// Posição no modo rolagem: qual trecho está no alto da tela e como levar um trecho até lá.

export function cfiNoTopo(rend, leve) {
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
      const limite = Math.min(leve ? 160 : cr.height, ir.bottom - cr.top);
      const xs = leve ? [24, Math.round(ir.width * 0.35), Math.round(ir.width * 0.6)] : null;
      for (let dy = 4; dy < limite; dy += leve ? 16 : 12) {
        const lista = xs || (() => { const a = []; for (let x = 8; x < ir.width; x += Math.max(20, Math.round(ir.width / 6))) a.push(x); return a; })();
        for (let k = 0; k < lista.length; k++) {
          const x = lista[k];
          let r = null;
          if (doc.caretRangeFromPoint) r = doc.caretRangeFromPoint(x, y0 + dy);
          else if (doc.caretPositionFromPoint) { const p = doc.caretPositionFromPoint(x, y0 + dy); if (p) { r = doc.createRange(); r.setStart(p.offsetNode, p.offset); } }
          if (r && r.startContainer && r.startContainer.nodeType === 3 && r.startContainer.textContent.trim()) {
            r.collapse(true);
            // o navegador "puxa" o ponto para o texto mais próximo; só vale se esse texto está mesmo ali
            const no = r.startContainer, o = Math.min(r.startOffset, Math.max(0, no.length - 1));
            const um = doc.createRange(); um.setStart(no, o); um.setEnd(no, Math.min(no.length, o + 1));
            const rr = um.getClientRects()[0] || um.getBoundingClientRect();
            if (!rr || Math.abs(rr.top - (y0 + dy)) > Math.max(30, rr.height * 1.5)) continue;
            return { cfi: v.contents.cfiFromRange(r), indice: v.section.index };
          }
        }
      }
    }
  } catch (e) { /* sem posição */ }
  return null;
}

// Só o capítulo certo pode resolver um CFI (senão o caminho pode "existir" por acaso em outro capítulo).
function baseDe(cfi) { const m = /^epubcfi\(([^!]*)!/.exec(cfi || ''); return m ? m[1].replace(/\[[^\]]*\]/g, '') : null; }
function doCapitulo(v, cfi) {
  const b = baseDe(cfi);
  if (!b || !v.section || !v.section.cfiBase) return true;
  return v.section.cfiBase.replace(/\[[^\]]*\]/g, '') === b;
}

// Rola o contêiner para que o trecho fique no alto. Devolve false se o capítulo ainda não está carregado.
export function alinhar(rend, cfi, suave, folga, limiar) {
  try {
    const c = rend.manager.container;
    const cr = c.getBoundingClientRect();
    const views = rend.manager.views.all();
    for (let i = 0; i < views.length; i++) {
      const v = views[i];
      if (!v.contents || !doCapitulo(v, cfi)) continue;
      let r = null;
      try { r = v.contents.range(cfi); } catch (e) { r = null; }
      if (!r) continue;
      const rr = r.getClientRects()[0] || r.getBoundingClientRect();
      const delta = Math.round(v.iframe.getBoundingClientRect().top + rr.top - cr.top) - (folga || 0);
      if (Math.abs(delta) > (limiar || 2)) {
        if (suave && c.scrollBy) c.scrollBy({ top: delta, behavior: 'smooth' });
        else c.scrollTop += delta;
      }
      return true;
    }
  } catch (e) { /* ignora */ }
  return false;
}

// Quanto falta rolar para o trecho ficar no alto (null se o capítulo não está carregado).
export function deltaPara(rend, cfi, folga) {
  try {
    const c = rend.manager.container;
    const cr = c.getBoundingClientRect();
    const views = rend.manager.views.all();
    for (let i = 0; i < views.length; i++) {
      const v = views[i];
      if (!v.contents || !doCapitulo(v, cfi)) continue;
      let r = null;
      try { r = v.contents.range(cfi); } catch (e) { r = null; }
      if (!r) continue;
      const rr = r.getClientRects()[0] || r.getBoundingClientRect();
      return Math.round(v.iframe.getBoundingClientRect().top + rr.top - cr.top) - (folga || 0);
    }
  } catch (e) { /* ignora */ }
  return null;
}

// Rolagem animada que pode ser redirecionada no meio (segue o outro aparelho sem trancos).
export function criarAnimador(obterContainer) {
  let alvo = null, raf = null, ultimo = 0;
  let animando = false;
  function passo(t) {
    const c = obterContainer();
    if (!c || alvo == null) { raf = null; animando = false; return; }
    const dt = Math.min(64, t - (ultimo || t)); ultimo = t;
    const falta = alvo - c.scrollTop;
    if (Math.abs(falta) < 1) { c.scrollTop = alvo; alvo = null; raf = null; animando = false; return; }
    // aproxima ~18% por quadro a 60 fps: chega em ~250 ms, sem parada brusca
    const k = 1 - Math.pow(0.82, dt / 16.7);
    c.scrollTop += falta * k;
    raf = requestAnimationFrame(passo);
  }
  return {
    rolarPor(delta) {
      const c = obterContainer(); if (!c) return;
      const base = alvo != null ? alvo : c.scrollTop;
      alvo = Math.max(0, Math.min(c.scrollHeight - c.clientHeight, base + delta));
      animando = true;
      if (!raf) { ultimo = 0; raf = requestAnimationFrame(passo); }
    },
    parar() { alvo = null; animando = false; if (raf) cancelAnimationFrame(raf); raf = null; },
    animando: () => animando
  };
}
