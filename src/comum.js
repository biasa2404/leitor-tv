// Código compartilhado entre TV e celular.
import { createClient } from '@supabase/supabase-js';
import JSZip from 'jszip';

export const CONFIG = window.LEITOR_CONFIG || {};

export const PREF_PADRAO = {
  modo: 'rolagem',        // rolagem | paginas
  tema: 'creme',          // claro | creme | grafite
  fonte: 'serifa',        // serifa | sem-serifa
  tamanho: 36,            // px na TV (base 1920x1080)
  largura: 70,            // % da área útil
  posicao: 'centro',      // esquerda | centro | direita (coluna em relação à tela)
  entrelinha: 1.6,
  margem: 6,              // % vertical (acima e abaixo do texto)
  alinhamento: 'esquerda',// esquerda | justificado
  borda: 5,               // margem de segurança da TV, %
  progresso: true,
  pausa: 0,               // minutos; 0 = desligado
  letra: 'caveat',        // letra das anotações
  velocidade: 10,         // rolagem automática, linhas por minuto
  ajustado: false         // ajuste inicial já feito
};

// Definição dos controles de aparência (usada na TV e no celular).
export const AJUSTES = [
  { chave: 'modo', rotulo: 'Leitura', opcoes: [['rolagem', 'Rolagem'], ['paginas', 'Páginas']] },
  { chave: 'tema', rotulo: 'Tema', opcoes: [['claro', 'Claro'], ['creme', 'Creme'], ['grafite', 'Grafite']] },
  { chave: 'fonte', rotulo: 'Fonte', opcoes: [['serifa', 'Literata'], ['source', 'Source Serif'], ['sem-serifa', 'Atkinson Hyperlegible'], ['lexend', 'Lexend'], ['andika', 'Andika']] },
  { chave: 'letra', rotulo: 'Letra das anotações', opcoes: [['caveat', 'Caneta rápida'], ['patrick', 'Manuscrita legível'], ['kalam', 'Caneta firme'], ['forma', 'Letra de forma']] },
  { chave: 'tamanho', rotulo: 'Tamanho', min: 20, max: 96, passo: 2, fmt: v => v + ' px' },
  { chave: 'largura', rotulo: 'Largura', min: 35, max: 100, passo: 5, fmt: v => v + '%' },
  { chave: 'posicao', rotulo: 'Posição na tela', opcoes: [['esquerda', 'À esquerda'], ['centro', 'No centro'], ['direita', 'À direita']] },
  { chave: 'entrelinha', rotulo: 'Entrelinhas', min: 1.2, max: 2.4, passo: 0.1, fmt: v => v.toFixed(1).replace('.', ',') },
  { chave: 'margem', rotulo: 'Margens', min: 0, max: 15, passo: 1, fmt: v => v + '%' },
  { chave: 'alinhamento', rotulo: 'Alinhamento do texto', opcoes: [['esquerda', 'À esquerda'], ['justificado', 'Justificado']] },
  { chave: 'borda', rotulo: 'Borda da TV', min: 0, max: 10, passo: 1, fmt: v => v + '%' }
];

export const TEMAS = {
  claro: { fundo: '#f8f7f3', texto: '#1f1e1b', suave: '#6b675f', link: '#2f5d7c' },
  creme: { fundo: '#f1e8d6', texto: '#2a251e', suave: '#6e6555', link: '#5a4a2a' },
  grafite: { fundo: '#26272a', texto: '#e3e0d8', suave: '#9d998f', link: '#b9c7d4' }
};

export const FONTES = {
  'serifa': "'Literata', Georgia, 'Times New Roman', serif",
  'source': "'Source Serif 4', Georgia, serif",
  'sem-serifa': "'Atkinson Hyperlegible', 'Helvetica Neue', Arial, sans-serif",
  'lexend': "'Lexend', 'Helvetica Neue', Arial, sans-serif",
  'andika': "'Andika', 'Helvetica Neue', Arial, sans-serif"
};

// Letras das anotações: família, fator de tamanho (relativo à letra do livro) e entrelinha.
export const LETRAS_NOTA = {
  caveat: { familia: "'Caveat','Segoe Print','Bradley Hand',cursive", fator: 0.9, entrelinha: 1.05 },
  patrick: { familia: "'Patrick Hand','Segoe Print','Bradley Hand',cursive", fator: 0.8, entrelinha: 1.2 },
  kalam: { familia: "'Kalam','Segoe Print','Bradley Hand',cursive", fator: 0.72, entrelinha: 1.25 },
  forma: { familia: "'Atkinson Hyperlegible','Helvetica Neue',Arial,sans-serif", fator: 0.68, entrelinha: 1.25 }
};

// Todas as fontes embutidas (arquivo, família, peso, estilo).
export const ARQUIVOS_FONTES = [["Andika", "andika-latin-400-italic.woff2", 400, "italic"], ["Andika", "andika-latin-400-normal.woff2", 400, "normal"], ["Andika", "andika-latin-700-italic.woff2", 700, "italic"], ["Andika", "andika-latin-700-normal.woff2", 700, "normal"], ["Atkinson Hyperlegible", "atkinson-hyperlegible-latin-400-italic.woff2", 400, "italic"], ["Atkinson Hyperlegible", "atkinson-hyperlegible-latin-400-normal.woff2", 400, "normal"], ["Atkinson Hyperlegible", "atkinson-hyperlegible-latin-700-italic.woff2", 700, "italic"], ["Atkinson Hyperlegible", "atkinson-hyperlegible-latin-700-normal.woff2", 700, "normal"], ["Caveat", "caveat-latin-400-normal.woff2", 400, "normal"], ["Caveat", "caveat-latin-600-normal.woff2", 600, "normal"], ["Kalam", "kalam-latin-400-normal.woff2", 400, "normal"], ["Kalam", "kalam-latin-700-normal.woff2", 700, "normal"], ["Lexend", "lexend-latin-400-normal.woff2", 400, "normal"], ["Lexend", "lexend-latin-700-normal.woff2", 700, "normal"], ["Literata", "literata-latin-400-italic.woff2", 400, "italic"], ["Literata", "literata-latin-400-normal.woff2", 400, "normal"], ["Literata", "literata-latin-700-italic.woff2", 700, "italic"], ["Literata", "literata-latin-700-normal.woff2", 700, "normal"], ["Patrick Hand", "patrick-hand-latin-400-normal.woff2", 400, "normal"], ["Source Serif 4", "source-serif-4-latin-400-italic.woff2", 400, "italic"], ["Source Serif 4", "source-serif-4-latin-400-normal.woff2", 400, "normal"], ["Source Serif 4", "source-serif-4-latin-700-italic.woff2", 700, "italic"], ["Source Serif 4", "source-serif-4-latin-700-normal.woff2", 700, "normal"]];

export function mudarAjuste(prefs, def, direcao) {
  const p = Object.assign({}, prefs);
  if (def.opcoes) {
    const i = def.opcoes.findIndex(o => o[0] === p[def.chave]);
    const n = def.opcoes.length;
    p[def.chave] = def.opcoes[((i < 0 ? 0 : i) + direcao + n) % n][0];
  } else {
    let v = Number(p[def.chave]) + direcao * def.passo;
    v = Math.min(def.max, Math.max(def.min, v));
    p[def.chave] = Math.round(v * 10) / 10;
  }
  return p;
}

export function valorAjuste(prefs, def) {
  if (def.opcoes) {
    const o = def.opcoes.find(x => x[0] === prefs[def.chave]);
    return o ? o[1] : '';
  }
  return def.fmt(Number(prefs[def.chave]));
}

export function normalizarPrefs(p) {
  const r = Object.assign({}, PREF_PADRAO, p || {});
  AJUSTES.forEach(d => {
    if (d.opcoes) {
      if (!d.opcoes.some(o => o[0] === r[d.chave])) r[d.chave] = PREF_PADRAO[d.chave];
    } else {
      const v = Number(r[d.chave]);
      r[d.chave] = isFinite(v) ? Math.min(d.max, Math.max(d.min, v)) : PREF_PADRAO[d.chave];
    }
  });
  const v = Number(r.velocidade);
  r.velocidade = isFinite(v) ? Math.min(300, Math.max(2, Math.round(v))) : PREF_PADRAO.velocidade;
  return r;
}

let cliente = null;
export function configurado() {
  return !!(CONFIG.supabaseUrl && CONFIG.supabaseKey);
}
export function supa() {
  if (!cliente) {
    cliente = createClient(CONFIG.supabaseUrl, CONFIG.supabaseKey, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'leitor-tv-sessao', detectSessionInUrl: false }
    });
  }
  return cliente;
}

// Chama a função de pareamento no servidor.
export async function funcaoPareamento(acao, dados, token) {
  const headers = { 'Content-Type': 'application/json', apikey: CONFIG.supabaseKey };
  headers.Authorization = 'Bearer ' + (token || CONFIG.supabaseKey);
  let r;
  try {
    r = await fetch(CONFIG.supabaseUrl + '/functions/v1/pareamento', {
      method: 'POST', headers, body: JSON.stringify(Object.assign({ acao }, dados || {}))
    });
  } catch (e) {
    throw new Error('Sem conexão com o servidor. Verifique a internet.');
  }
  let corpo = {};
  try { corpo = await r.json(); } catch (e) { /* resposta sem JSON */ }
  if (!r.ok) throw new Error(corpo.erro || 'O servidor não respondeu como esperado (' + r.status + ').');
  return corpo;
}

// ---------- Validação de EPUB ----------
// Devolve { ok: true } ou { ok: false, erro: 'mensagem' }.
export async function validarEpub(buffer, nomeArquivo) {
  const nome = (nomeArquivo || '').toLowerCase();
  const bytes = new Uint8Array(buffer.slice(0, 4));
  const ehZip = bytes[0] === 0x50 && bytes[1] === 0x4b;
  if (!ehZip) {
    if (nome.endsWith('.pdf') || (bytes[0] === 0x25 && bytes[1] === 0x50)) return { ok: false, erro: 'Este arquivo é um PDF. O leitor aceita apenas EPUB.' };
    if (/\.(mobi|azw3?|kfx)$/.test(nome)) return { ok: false, erro: 'Formato Kindle (MOBI/AZW) não é suportado. Use um arquivo EPUB.' };
    return { ok: false, erro: 'Este arquivo não é um EPUB válido.' };
  }
  let zip;
  try { zip = await JSZip.loadAsync(buffer); } catch (e) {
    return { ok: false, erro: 'O arquivo está corrompido ou incompleto e não pôde ser aberto.' };
  }
  const container = zip.file('META-INF/container.xml');
  if (!container) return { ok: false, erro: 'Este arquivo não é um EPUB válido (falta o arquivo de estrutura do livro).' };
  const enc = zip.file('META-INF/encryption.xml');
  if (enc) {
    const xml = await enc.async('string');
    // Ofuscação de fontes (IDPF/Adobe) é permitida; qualquer outra criptografia indica DRM.
    const algoritmos = (xml.match(/Algorithm="([^"]+)"/g) || []).map(a => a.slice(11, -1));
    const soFontes = algoritmos.every(a => /obfuscation|font/i.test(a) || a === 'http://www.idpf.org/2008/embedding' || a === 'http://ns.adobe.com/pdf/enc#RC');
    if (algoritmos.length && !soFontes) return { ok: false, erro: 'Este livro tem proteção (DRM) e não pode ser aberto. Use um EPUB sem proteção.' };
  }
  if (zip.file('META-INF/rights.xml')) return { ok: false, erro: 'Este livro tem proteção (DRM) e não pode ser aberto. Use um EPUB sem proteção.' };
  const cxml = await container.async('string');
  const m = cxml.match(/full-path="([^"]+)"/);
  const opf = m && zip.file(decodeURIComponent(m[1]));
  if (!opf) return { ok: false, erro: 'Este arquivo não é um EPUB válido (descrição do livro ausente).' };
  const oxml = await opf.async('string');
  if (/rendition:layout"?\s*>\s*pre-paginated|property="rendition:layout">pre-paginated/.test(oxml) || /<meta[^>]+name="fixed-layout"[^>]+content="true"/.test(oxml)) {
    return { ok: false, erro: 'Este EPUB tem layout fixo (como revistas e livros ilustrados) e não permite ajustar o texto. Use um EPUB de texto ajustável.' };
  }
  if (!/<spine[\s>]/.test(oxml)) return { ok: false, erro: 'Este arquivo não é um EPUB válido (sem lista de capítulos).' };
  return { ok: true };
}

// Achata o índice do epub.js em uma lista simples.
export function achatarIndice(toc, nivel, saida) {
  saida = saida || [];
  (toc || []).forEach(item => {
    saida.push({ rotulo: (item.label || '').trim() || 'Sem título', href: item.href, nivel: nivel || 0 });
    if (item.subitems && item.subitems.length) achatarIndice(item.subitems, (nivel || 0) + 1, saida);
  });
  return saida;
}

export function el(tag, attrs, filhos) {
  const e = document.createElement(tag);
  if (attrs) Object.keys(attrs).forEach(k => {
    if (k === 'texto') e.textContent = attrs[k];
    else if (k === 'classe') e.className = attrs[k];
    else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), attrs[k]);
    else if (attrs[k] !== false && attrs[k] != null) e.setAttribute(k, attrs[k] === true ? '' : attrs[k]);
  });
  (filhos || []).forEach(f => { if (f) e.appendChild(typeof f === 'string' ? document.createTextNode(f) : f); });
  return e;
}

export function pct(v) {
  if (v == null || !isFinite(v)) return '';
  return Math.round(v * 100) + '%';
}

export function guardarLocal(chave, valor) {
  try { localStorage.setItem(chave, JSON.stringify(valor)); } catch (e) { /* sem armazenamento */ }
}
export function lerLocal(chave) {
  try { const v = localStorage.getItem(chave); return v ? JSON.parse(v) : null; } catch (e) { return null; }
}

export function traduzirErro(e) {
  const m = (e && (e.message || e.error_description || e.msg)) || String(e || '');
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
  if (/Email not confirmed/i.test(m)) return 'Confirme seu e-mail pelo link enviado antes de entrar.';
  if (/User already registered/i.test(m)) return 'Já existe uma conta com este e-mail. Use “Entrar”.';
  if (/Password should be/i.test(m)) return 'A senha precisa ter pelo menos 6 caracteres.';
  if (/rate limit/i.test(m)) return 'Muitas tentativas seguidas. Aguarde um pouco e tente de novo.';
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Sem conexão com o servidor. Verifique a internet.';
  if (/Payload too large|exceeded the maximum/i.test(m)) return 'O arquivo é grande demais para enviar (limite de 50 MB).';
  return m || 'Algo deu errado.';
}

// Cópia local do arquivo só para abrir mais rápido; a fonte de verdade é o servidor.
function abrirIdb() {
  return new Promise(res => {
    try {
      const r = indexedDB.open('leitor-tv-cache', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('arquivos');
      r.onsuccess = () => res(r.result);
      r.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}
export async function lerCache(id, tamanho) {
  const db = await abrirIdb(); if (!db) return null;
  return new Promise(res => {
    try {
      const q = db.transaction('arquivos').objectStore('arquivos').get(id);
      q.onsuccess = () => { const v = q.result; res(v && v.tamanho === tamanho ? v.buf : null); };
      q.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}
export async function gravarCache(id, tamanho, buf) {
  const db = await abrirIdb(); if (!db) return;
  try { db.transaction('arquivos', 'readwrite').objectStore('arquivos').put({ tamanho, buf }, id); } catch (e) { /* cache é opcional */ }
}


// Passo de velocidade: fino no começo, maior em velocidades altas (até 300 linhas/min).
export function passoVelocidade(v, dir) {
  const passo = v < 20 || (dir < 0 && v <= 20) ? 1 : (v < 60 || (dir < 0 && v <= 60) ? 5 : 10);
  return Math.min(300, Math.max(2, v + dir * passo));
}

// Mantém a tela ligada: pede ao navegador (Wake Lock) e, como reforço, toca um vídeo mínimo em loop,
// porque TVs e celulares não entram em proteção de tela enquanto há vídeo tocando.
export function criarAcordado(telaCheia) {
  let lock = null, video = null, ativo = false;
  function criarVideo() {
    if (video) return video;
    video = document.createElement('video');
    video.setAttribute('playsinline', ''); video.setAttribute('webkit-playsinline', '');
    video.muted = true; video.loop = true;
    video.setAttribute('aria-hidden', 'true');
    // na TV, o vídeo ocupa a tela inteira (por trás do texto, quase invisível): o webOS só
    // suspende a proteção de tela quando há vídeo em tela cheia
    video.style.cssText = telaCheia
      ? 'position:fixed;left:0;top:0;width:100vw;height:100vh;object-fit:fill;opacity:0.01;pointer-events:none;z-index:-1'
      : 'position:fixed;width:2px;height:2px;opacity:0.01;left:0;bottom:0;pointer-events:none;z-index:-1';
    const w = document.createElement('source'); w.src = 'acordado.webm'; w.type = 'video/webm';
    const m = document.createElement('source'); m.src = 'acordado.mp4'; m.type = 'video/mp4';
    video.appendChild(w); video.appendChild(m);
    document.body.appendChild(video);
    return video;
  }
  async function pedirLock() {
    try {
      if (navigator.wakeLock && navigator.wakeLock.request && !lock) {
        lock = await navigator.wakeLock.request('screen');
        lock.addEventListener('release', () => { lock = null; });
      }
    } catch (e) { lock = null; }
  }
  document.addEventListener('visibilitychange', () => { if (ativo && document.visibilityState === 'visible') { pedirLock(); if (video) video.play().catch(() => {}); } });
  return {
    // chame a partir de um toque/tecla (navegadores só deixam tocar vídeo depois de uma ação da pessoa)
    ligar() {
      ativo = true;
      pedirLock();
      const v = criarVideo();
      const p = v.play(); if (p && p.catch) p.catch(() => {});
    },
    desligar() {
      ativo = false;
      if (lock) { try { lock.release(); } catch (e) { /* ignora */ } lock = null; }
      if (video) video.pause();
    },
    ativo: () => ativo
  };
}
