// Posição no modo rolagem: qual trecho está no alto da tela e como levar um trecho até lá.

export function cfiNoTopo(rend) {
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
  } catch (e) { /* sem posição */ }
  return null;
}

// Rola o contêiner para que o trecho fique no alto. Devolve false se o capítulo ainda não está carregado.
export function alinhar(rend, cfi, suave, folga, limiar) {
  try {
    const c = rend.manager.container;
    const cr = c.getBoundingClientRect();
    const views = rend.manager.views.all();
    for (let i = 0; i < views.length; i++) {
      const v = views[i];
      if (!v.contents) continue;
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
