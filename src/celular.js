// Aplicação do iPhone: conta, livros, controle da TV e aparência.
import {
  AJUSTES, normalizarPrefs, mudarAjuste, valorAjuste, configurado, supa, funcaoPareamento,
  validarEpub, achatarIndice, el, pct, guardarLocal, lerLocal, traduzirErro, lerCache, gravarCache
} from './comum.js';
import { extrairDados, CORES_DESTAQUE } from './leitor.js';
import { criarTrecho } from './trecho.js';

const $ = id => document.getElementById(id);
const MODO_TESTE = /[?&]teste=1/.test(location.search);
const codigoUrl = (location.search.match(/[?&]codigo=(\d{6})/) || [])[1] || null;

const est = { sessao: null, tvs: [], alvo: lerLocal('leitor-alvo'), livros: [], prefs: normalizarPrefs(null), criar: false, ultimoArquivo: null };

function mostrarPagina(id) {
  ['p-carregando', 'p-entrar', 'p-app'].forEach(p => { $(p).hidden = p !== id; });
}
function msg(id, texto, erro) {
  const m = $(id); m.textContent = texto || ''; m.classList.toggle('erro', !!erro);
}

function confirmar(texto, rotuloSim) {
  return new Promise(res => {
    $('cf-texto').textContent = texto;
    $('cf-sim').textContent = rotuloSim || 'Confirmar';
    $('confirmar').hidden = false;
    const fim = v => { $('confirmar').hidden = true; $('cf-sim').onclick = $('cf-nao').onclick = null; res(v); };
    $('cf-sim').onclick = () => fim(true);
    $('cf-nao').onclick = () => fim(false);
  });
}

// ---------------- Abas ----------------
document.querySelector('.abas').addEventListener('click', e => {
  const b = e.target.closest('[data-aba]'); if (!b) return;
  abrirAba(b.getAttribute('data-aba'));
});
function abrirAba(id) {
  document.querySelectorAll('.aba').forEach(a => { a.hidden = a.id !== id; });
  document.querySelectorAll('.abas button').forEach(b => b.classList.toggle('ativa', b.getAttribute('data-aba') === id));
  if (id === 'a-indice') renderIndice();
  window.scrollTo(0, 0);
}
$('tv-pilula').addEventListener('click', () => abrirAba('a-tv'));

// ---------------- Entrar ----------------
$('e-alternar').addEventListener('click', () => {
  est.criar = !est.criar;
  $('e-titulo').textContent = est.criar ? 'Crie sua conta' : 'Entre para controlar a TV';
  $('e-enviar').textContent = est.criar ? 'Criar conta' : 'Entrar';
  $('e-alternar').textContent = est.criar ? 'Já tenho conta — entrar' : 'Ainda não tenho conta — criar agora';
  $('e-senha').autocomplete = est.criar ? 'new-password' : 'current-password';
  msg('e-erro', '');
});
$('f-entrar').addEventListener('submit', async e => {
  e.preventDefault();
  const email = $('e-email').value.trim(), senha = $('e-senha').value;
  if (!/^\S+@\S+\.\S+$/.test(email)) { msg('e-erro', 'Digite um e-mail válido.', true); return; }
  if (senha.length < 6) { msg('e-erro', 'A senha precisa ter pelo menos 6 caracteres.', true); return; }
  $('e-enviar').disabled = true; msg('e-erro', '');
  try {
    const s = supa();
    const r = est.criar ? await s.auth.signUp({ email, password: senha }) : await s.auth.signInWithPassword({ email, password: senha });
    if (r.error) throw r.error;
    if (!r.data.session) { msg('e-erro', 'Conta criada. Abra o link de confirmação enviado ao seu e-mail e depois entre aqui.', false); return; }
    await entrar(r.data.session);
  } catch (err) {
    msg('e-erro', traduzirErro(err), true);
  } finally { $('e-enviar').disabled = false; }
});
$('sair').addEventListener('click', async () => {
  if (!(await confirmar('Sair da conta neste iPhone? Seus livros e a TV continuam conectados.', 'Sair'))) return;
  await supa().auth.signOut({ scope: 'local' });
  location.href = location.pathname;
});

// ---------------- Dados ----------------
const uid = () => est.sessao.user.id;

async function carregarTvs() {
  const r = await supa().from('dispositivos').select('id,nome,visto_em,estado,criado_em').is('revogado_em', null).order('criado_em', { ascending: false });
  if (r.error) throw r.error;
  est.tvs = r.data;
  if (!est.tvs.find(t => t.id === est.alvo)) {
    const recente = est.tvs.slice().sort((a, b) => Date.parse(b.visto_em || 0) - Date.parse(a.visto_em || 0))[0];
    est.alvo = recente ? recente.id : null;
    guardarLocal('leitor-alvo', est.alvo);
  }
  renderTvs();
}

async function carregarLivros() {
  const r = await supa().from('livros').select('id,titulo,autor,capa_path,arquivo_path,tamanho,criado_em,toc,estado_leitura(percentual,capitulo,atualizado_em)').order('criado_em', { ascending: false });
  if (r.error) throw r.error;
  const capas = r.data.filter(l => l.capa_path).map(l => l.capa_path);
  const urls = {};
  if (capas.length) {
    const u = await supa().storage.from('livros').createSignedUrls(capas, 3600 * 6);
    if (!u.error) u.data.forEach(x => { if (x.signedUrl) urls[x.path] = x.signedUrl; });
  }
  est.livros = r.data.map(l => Object.assign({}, l, {
    capaUrl: urls[l.capa_path] || null,
    estado: (Array.isArray(l.estado_leitura) ? l.estado_leitura[0] : l.estado_leitura) || null
  }));
  renderLivros();
}

async function carregarPrefs() {
  const r = await supa().from('preferencias').select('dados').eq('user_id', uid()).maybeSingle();
  if (r.error) throw r.error;
  if (r.data) est.prefs = normalizarPrefs(r.data.dados);
  renderAparencia();
}

function tvAlvo() { return est.tvs.find(t => t.id === est.alvo) || null; }
function online(tv) { return tv && tv.visto_em && Date.now() - Date.parse(tv.visto_em) < 150000; }

// ---------------- Comandos para a TV ----------------
async function enviar(tipo, dados, msgId) {
  const tv = tvAlvo();
  if (!tv) { msg(msgId || 'c-msg', 'Conecte uma TV primeiro (aba TV).', true); return false; }
  try {
    const r = await supa().from('comandos').insert({ user_id: uid(), dispositivo_id: tv.id, tipo, dados: dados || {} });
    if (r.error) throw r.error;
    msg(msgId || 'c-msg', online(tv) ? '' : 'Comando enviado, mas a TV parece desligada ou sem internet.', !online(tv));
    return true;
  } catch (e) {
    msg(msgId || 'c-msg', 'Não foi possível enviar o comando. ' + traduzirErro(e) + ' Toque de novo para tentar.', true);
    return false;
  }
}
$('c-prox').addEventListener('click', () => enviar('proxima'));
$('c-ant').addEventListener('click', () => enviar('anterior'));
$('c-bib').addEventListener('click', () => enviar('biblioteca'));

// ---------------- Render: TV ----------------
function renderTvs() {
  const tv = tvAlvo();
  $('tv-ponto').classList.toggle('on', !!online(tv));
  $('tv-nome').textContent = tv ? (tv.nome || 'TV') + (online(tv) ? ' · conectada' : ' · sem sinal') : 'Nenhuma TV conectada';
  const s = (tv && tv.estado) || {};
  $('st-rotulo').textContent = tv ? (online(tv) ? 'Na TV agora' : 'Última vez na TV') : 'Nenhuma TV conectada';
  $('st-titulo').textContent = tv ? (s.titulo || (s.tela === 'biblioteca' ? 'Biblioteca' : '—')) : 'Conecte uma TV na aba TV';
  $('st-detalhe').textContent = [s.capitulo, s.percentual != null ? pct(s.percentual) : ''].filter(Boolean).join(' · ');
  sincronizarTrecho(tv && online(tv) ? s : (tv ? s : {}));
  const lista = $('tv-lista'); lista.innerHTML = '';
  $('tv-vazia').hidden = est.tvs.length > 0;
  est.tvs.forEach(t => {
    const ponto = el('span', { classe: 'ponto' + (online(t) ? ' on' : '') });
    const visto = t.visto_em ? new Date(t.visto_em).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : 'nunca';
    const usar = el('button', { classe: 'btn mini', type: 'button', texto: t.id === est.alvo ? 'Em uso' : 'Usar', disabled: t.id === est.alvo });
    usar.addEventListener('click', () => { est.alvo = t.id; guardarLocal('leitor-alvo', t.id); renderTvs(); });
    const sair = el('button', { classe: 'btn mini', type: 'button', texto: 'Desconectar' });
    sair.addEventListener('click', () => desconectarTv(t));
    lista.appendChild(el('li', null, [
      el('div', { classe: 'nome' }, [ponto, el('span', null, [t.nome || 'TV', el('span', { classe: 'det', texto: online(t) ? 'Conectada agora' : 'Visto por último: ' + visto })])]),
      el('div', { classe: 'acoes' }, est.tvs.length > 1 ? [usar, sair] : [sair])
    ]));
  });
}

async function desconectarTv(t) {
  if (!(await confirmar('Desconectar “' + (t.nome || 'TV') + '”? A TV volta para a tela de código e precisará ser conectada de novo.', 'Desconectar'))) return;
  msg('tv-msg', 'Desconectando…');
  try {
    await funcaoPareamento('desconectar', { dispositivo_id: t.id }, est.sessao.access_token);
    msg('tv-msg', 'TV desconectada.');
    await carregarTvs();
  } catch (e) { msg('tv-msg', traduzirErro(e) + ' Tente novamente.', true); }
}

$('f-codigo').addEventListener('submit', e => { e.preventDefault(); conectarTv($('tv-codigo').value.trim()); });
async function conectarTv(codigo) {
  if (!/^\d{6}$/.test(codigo)) { msg('tv-msg', 'O código tem 6 números, como aparece na TV.', true); return; }
  $('tv-conectar').disabled = true;
  msg('tv-msg', 'Conectando…');
  try {
    const r = await funcaoPareamento('confirmar', { codigo }, est.sessao.access_token);
    est.alvo = r.dispositivo_id; guardarLocal('leitor-alvo', est.alvo);
    $('tv-codigo').value = '';
    msg('tv-msg', 'Pronto! A TV está entrando na sua conta.');
    await carregarTvs();
    abrirAba('a-controle');
    msg('c-msg', 'TV conectada.');
  } catch (e) {
    msg('tv-msg', traduzirErro(e), true);
  } finally { $('tv-conectar').disabled = false; }
}

// ---------------- Render: livros ----------------
function renderLivros() {
  const lista = $('l-lista'); lista.innerHTML = '';
  $('l-vazia').hidden = est.livros.length > 0;
  est.livros.forEach(l => {
    const mini = el('div', { classe: 'miniatura' });
    if (l.capaUrl) mini.appendChild(el('img', { src: l.capaUrl, alt: '' }));
    else mini.appendChild(el('span', { texto: l.titulo }));
    const abrir = el('button', { classe: 'btn mini primario', type: 'button', texto: 'Abrir na TV' });
    abrir.addEventListener('click', async () => { if (await enviar('abrir', { livro_id: l.id }, 'l-msg')) { abrirAba('a-controle'); } });
    const remover = el('button', { classe: 'btn mini', type: 'button', texto: 'Remover' });
    remover.addEventListener('click', () => removerLivro(l));
    const progresso = l.estado && l.estado.percentual != null ? ' · ' + pct(l.estado.percentual) + ' lido' : '';
    lista.appendChild(el('li', null, [mini, el('div', null, [
      el('p', { classe: 't', texto: l.titulo || 'Sem título' }),
      el('p', { classe: 'a', texto: (l.autor || 'Autor desconhecido') + progresso }),
      el('div', { classe: 'acoes' }, [abrir, remover])
    ])]));
  });
}

async function removerLivro(l) {
  if (!(await confirmar('Remover “' + l.titulo + '” da biblioteca? O arquivo e a posição de leitura serão apagados.', 'Remover'))) return;
  try {
    const s = supa();
    const lst = await s.storage.from('livros').list(uid() + '/' + l.id);
    if (!lst.error && lst.data.length) {
      const rm = await s.storage.from('livros').remove(lst.data.map(f => uid() + '/' + l.id + '/' + f.name));
      if (rm.error) throw rm.error;
    }
    const r = await s.from('livros').delete().eq('id', l.id);
    if (r.error) throw r.error;
    msg('l-msg', 'Livro removido.');
    await carregarLivros();
  } catch (e) { msg('l-msg', 'Não foi possível remover. ' + traduzirErro(e), true); }
}

// ---------------- Importação ----------------
$('l-arquivo').addEventListener('change', e => {
  const fs = Array.prototype.slice.call(e.target.files || []);
  e.target.value = '';
  importarVarios(fs);
});

// Vários arquivos, um de cada vez (no notebook dá para escolher ou arrastar vários).
let importando = false;
async function importarVarios(arquivos) {
  if (!arquivos.length) return;
  if (importando) { msg('l-msg', 'Aguarde terminar a importação em andamento.', true); return; }
  importando = true;
  const falhas = [];
  try {
    for (let i = 0; i < arquivos.length; i++) {
      const ok = await importar(arquivos[i], arquivos.length > 1 ? '(' + (i + 1) + ' de ' + arquivos.length + ') ' : '');
      if (!ok) falhas.push(arquivos[i].name + ': ' + $('l-msg').textContent);
    }
  } finally { importando = false; }
  if (arquivos.length > 1) {
    const certos = arquivos.length - falhas.length;
    msg('l-msg', certos + ' de ' + arquivos.length + ' livros importados.' + (falhas.length ? ' Não importados — ' + falhas.join(' · ') : ''), falhas.length > 0);
  }
}

// Arrastar e soltar arquivos na página (notebook).
let arrastoT = null;
document.addEventListener('dragover', e => {
  if ($('p-app').hidden) return;
  e.preventDefault();
  document.body.classList.add('arrastando');
  clearTimeout(arrastoT); arrastoT = setTimeout(() => document.body.classList.remove('arrastando'), 300);
});
document.addEventListener('drop', e => {
  if ($('p-app').hidden) return;
  e.preventDefault();
  document.body.classList.remove('arrastando');
  const fs = Array.prototype.slice.call((e.dataTransfer && e.dataTransfer.files) || []);
  if (fs.length) { abrirAba('a-livros'); importarVarios(fs); }
});
$('l-tentar').addEventListener('click', () => { if (est.ultimoArquivo) importarVarios([est.ultimoArquivo]); });

function uuid() {
  if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
  const h = Array.prototype.map.call(b, x => (x + 256).toString(16).slice(1)).join('');
  return h.slice(0, 8) + '-' + h.slice(8, 12) + '-' + h.slice(12, 16) + '-' + h.slice(16, 20) + '-' + h.slice(20);
}

async function importar(arquivo, prefixo) {
  prefixo = prefixo || '';
  est.ultimoArquivo = arquivo;
  $('l-tentar').hidden = true;
  if (arquivo.size > 50 * 1024 * 1024) { msg('l-msg', 'O arquivo é grande demais (limite de 50 MB).', true); return false; }
  msg('l-msg', prefixo + 'Verificando “' + arquivo.name + '”…');
  let buffer;
  try { buffer = await arquivo.arrayBuffer(); } catch (e) { msg('l-msg', 'Não foi possível ler o arquivo.', true); return false; }
  const v = await validarEpub(buffer, arquivo.name);
  if (!v.ok) { msg('l-msg', v.erro, true); est.ultimoArquivo = null; return false; }
  msg('l-msg', prefixo + 'Lendo título, capa e capítulos…');
  let d;
  try { d = await extrairDados(buffer.slice(0)); } catch (e) {
    msg('l-msg', 'O EPUB tem um problema interno e não pôde ser lido.', true); est.ultimoArquivo = null; return false;
  }
  const titulo = d.titulo || arquivo.name.replace(/\.epub$/i, '');
  const dup = est.livros.find(l => l.titulo === titulo && l.tamanho === arquivo.size);
  if (dup) { msg('l-msg', '“' + titulo + '” já está na sua biblioteca.', true); return false; }
  if (MODO_TESTE) { window.__importado = (window.__importado || []).concat([{ titulo, autor: d.autor, capa: !!d.capa, capitulos: achatarIndice(d.toc).length, locais: !!d.locais }]); msg('l-msg', 'Modo de teste: “' + titulo + '” lido com sucesso (não enviado).'); return true; }
  const id = uuid();
  const s = supa();
  const pasta = uid() + '/' + id + '/';
  try {
    msg('l-msg', prefixo + 'Enviando “' + titulo + '”…');
    const up = await s.storage.from('livros').upload(pasta + 'livro.epub', new Blob([buffer], { type: 'application/epub+zip' }), { contentType: 'application/epub+zip', upsert: true });
    if (up.error) throw up.error;
    let capaPath = null;
    if (d.capa) {
      const ext = /png/.test(d.capa.type) ? 'png' : /webp/.test(d.capa.type) ? 'webp' : 'jpg';
      const c = await s.storage.from('livros').upload(pasta + 'capa.' + ext, d.capa, { contentType: d.capa.type || 'image/jpeg', upsert: true });
      if (!c.error) capaPath = pasta + 'capa.' + ext;
    }
    const ins = await s.from('livros').insert({
      id, user_id: uid(), titulo, autor: d.autor || null, arquivo_path: pasta + 'livro.epub', capa_path: capaPath,
      tamanho: arquivo.size, toc: achatarIndice(d.toc), locais: d.locais
    });
    if (ins.error) throw ins.error;
    msg('l-msg', '“' + titulo + '” importado. Toque em “Abrir na TV”.');
    est.ultimoArquivo = null;
    await carregarLivros().catch(() => {});
    return true;
  } catch (e) {
    msg('l-msg', 'Falha ao enviar: ' + traduzirErro(e), true);
    $('l-tentar').hidden = false;
    return false;
  }
}

// ---------------- Índice ----------------
function renderIndice() {
  const tv = tvAlvo();
  const s = (tv && tv.estado) || {};
  const lista = $('i-lista'); lista.innerHTML = '';
  const livro = est.livros.find(l => l.id === s.livro_id);
  if (!tv) { $('i-titulo').textContent = 'Índice'; $('i-msg').textContent = 'Conecte uma TV para usar o índice.'; return; }
  if (!livro || s.tela !== 'leitura') { $('i-titulo').textContent = 'Índice'; $('i-msg').textContent = 'Abra um livro na TV para ver o índice aqui.'; $('d-titulo').hidden = true; $('d-lista').innerHTML = ''; return; }
  $('i-titulo').textContent = livro.titulo;
  const toc = livro.toc || [];
  $('i-msg').textContent = toc.length ? '' : 'Este livro não tem índice.';
  renderDestaques();
  toc.forEach(it => {
    const b = el('button', { type: 'button', classe: it.rotulo === s.capitulo ? 'atual' : '', texto: it.rotulo });
    b.style.paddingLeft = (4 + it.nivel * 20) + 'px';
    b.addEventListener('click', async () => { if (await enviar('ir', { href: it.href }, 'i-msg')) { abrirAba('a-controle'); } });
    lista.appendChild(el('li', null, [b]));
  });
}

// ---------------- Trecho da TV, destaques e anotações ----------------
const trecho = criarTrecho($('trecho'));
let trechoCfi = null, abrindoTrecho = null;
est.destaques = [];

async function arquivoDoLivro(l) {
  const c = await lerCache(l.id, l.tamanho);
  if (c) return c;
  const r = await supa().storage.from('livros').download(l.arquivo_path);
  if (r.error) throw r.error;
  const buf = await r.data.arrayBuffer();
  gravarCache(l.id, l.tamanho, buf);
  return buf;
}

async function sincronizarTrecho(s) {
  const lendo = s && s.tela === 'leitura' && s.livro_id;
  $('trecho-vazio').hidden = !!lendo;
  if (!lendo) { if (trecho.livroAtual()) { trecho.fechar(); trechoCfi = null; } return; }
  if (trecho.livroAtual() !== s.livro_id) {
    if (abrindoTrecho === s.livro_id) return;
    const l = est.livros.find(x => x.id === s.livro_id);
    if (!l) return;
    abrindoTrecho = s.livro_id;
    $('trecho-vazio').hidden = false;
    $('trecho-vazio').textContent = 'Carregando o trecho…';
    try {
      const buf = MODO_TESTE ? window.__teste.buffers[l.id] : await arquivoDoLivro(l);
      await trecho.abrir(l.id, buf.slice(0), est.prefs);
      await carregarDestaques(l.id);
      $('trecho-vazio').hidden = true;
      trechoCfi = null;
    } catch (e) {
      $('trecho-vazio').textContent = 'Não foi possível carregar o trecho. ' + traduzirErro(e);
      abrindoTrecho = null;
      return;
    }
    abrindoTrecho = null;
  }
  if (s.cfi && s.cfi !== trechoCfi) { trechoCfi = s.cfi; trecho.seguir(s.cfi, s.cfi_fim); }
}

$('trecho-seguir').addEventListener('click', () => {
  const pausar = !trecho.pausado();
  trecho.pausar(pausar);
  $('trecho-seguir').setAttribute('aria-pressed', String(!pausar));
  $('trecho-seguir').textContent = pausar ? 'Voltar ao trecho da TV' : 'Seguindo a TV';
});

const dadosDestaques = {
  async listar(livroId) {
    if (MODO_TESTE) return (window.__teste.destaques || []).filter(d => d.livro_id === livroId);
    const r = await supa().from('destaques').select('id,livro_id,cfi,texto,nota,cor,criado_em').eq('livro_id', livroId).order('criado_em');
    if (r.error) throw r.error;
    return r.data;
  },
  async criar(d) {
    if (MODO_TESTE) { const n = Object.assign({ id: 't' + Date.now() }, d); window.__teste.destaques.push(n); return n; }
    const r = await supa().from('destaques').insert(Object.assign({ user_id: uid() }, d)).select('id,livro_id,cfi,texto,nota,cor,criado_em').single();
    if (r.error) throw r.error;
    return r.data;
  },
  async atualizar(id, campos) {
    if (MODO_TESTE) { Object.assign(window.__teste.destaques.find(d => d.id === id), campos); return; }
    const r = await supa().from('destaques').update(Object.assign({ atualizado_em: new Date().toISOString() }, campos)).eq('id', id);
    if (r.error) throw r.error;
  },
  async remover(id) {
    if (MODO_TESTE) { window.__teste.destaques = window.__teste.destaques.filter(d => d.id !== id); return; }
    const r = await supa().from('destaques').delete().eq('id', id);
    if (r.error) throw r.error;
  }
};

async function carregarDestaques(livroId) {
  try {
    est.destaques = await dadosDestaques.listar(livroId);
    trecho.definirDestaques(est.destaques);
    if (!$('a-indice').hidden) renderDestaques();
  } catch (e) { msg('c-msg', 'Não foi possível carregar os destaques. ' + traduzirErro(e), true); }
}

let selecaoAtual = null;
trecho.on('selecao', sel => {
  selecaoAtual = sel;
  $('sel-texto').textContent = '“' + sel.texto + '”';
  $('barra-selecao').hidden = false;
});
function fecharSelecao() { $('barra-selecao').hidden = true; selecaoAtual = null; trecho.limparSelecao(); }
$('sel-cancelar').addEventListener('click', fecharSelecao);
document.querySelectorAll('#barra-selecao .cor').forEach(b => b.addEventListener('click', () => {
  if (selecaoAtual) salvarNovo(b.getAttribute('data-cor'), null);
}));
$('sel-nota').addEventListener('click', () => {
  if (!selecaoAtual) return;
  abrirNota({ cfi: selecaoAtual.cfi, texto: selecaoAtual.texto, cor: 'amarelo', nota: '' }, true);
});

async function salvarNovo(cor, nota) {
  const livroId = trecho.livroAtual();
  if (!selecaoAtual || !livroId) return false;
  const d = { livro_id: livroId, cfi: selecaoAtual.cfi, texto: selecaoAtual.texto.slice(0, 2000), cor, nota: nota || null };
  try {
    const n = await dadosDestaques.criar(d);
    est.destaques.push(n);
    trecho.definirDestaques(est.destaques);
    fecharSelecao();
    msg('c-msg', nota ? 'Anotação salva. O destaque aparece na TV.' : 'Destaque salvo. Ele aparece na TV.');
    return true;
  } catch (e) {
    msg('c-msg', 'Não foi possível salvar o destaque. ' + traduzirErro(e) + ' Tente de novo.', true);
    return false;
  }
}

let notaAtual = null;
function abrirNota(d, novo) {
  notaAtual = Object.assign({ novo: !!novo }, d);
  $('nota-titulo').textContent = '“' + (d.texto || '') + '”';
  $('nota-texto').value = d.nota || '';
  $('nota-remover').hidden = !!novo;
  msg('nota-erro', '');
  marcarCor(d.cor || 'amarelo');
  $('nota').hidden = false;
  setTimeout(() => $('nota-texto').focus(), 50);
}
function marcarCor(cor) {
  notaAtual.cor = cor;
  document.querySelectorAll('#nota-cores .cor').forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute('data-cor') === cor)));
}
document.querySelectorAll('#nota-cores .cor').forEach(b => b.addEventListener('click', () => marcarCor(b.getAttribute('data-cor'))));
$('nota-cancelar').addEventListener('click', () => { $('nota').hidden = true; notaAtual = null; });
$('nota-salvar').addEventListener('click', async () => {
  if (!notaAtual) return;
  const nota = $('nota-texto').value.trim();
  if (notaAtual.novo) {
    if (await salvarNovo(notaAtual.cor, nota)) { $('nota').hidden = true; notaAtual = null; }
    else msg('nota-erro', 'Não foi possível salvar. Tente de novo.', true);
    return;
  }
  try {
    await dadosDestaques.atualizar(notaAtual.id, { nota: nota || null, cor: notaAtual.cor });
    const d = est.destaques.find(x => x.id === notaAtual.id);
    if (d) { d.nota = nota || null; d.cor = notaAtual.cor; }
    trecho.definirDestaques(est.destaques);
    renderDestaques();
    $('nota').hidden = true; notaAtual = null;
  } catch (e) { msg('nota-erro', 'Não foi possível salvar. ' + traduzirErro(e), true); }
});
$('nota-remover').addEventListener('click', async () => {
  if (!notaAtual) return;
  try {
    await dadosDestaques.remover(notaAtual.id);
    est.destaques = est.destaques.filter(x => x.id !== notaAtual.id);
    trecho.definirDestaques(est.destaques);
    renderDestaques();
    $('nota').hidden = true; notaAtual = null;
  } catch (e) { msg('nota-erro', 'Não foi possível remover. ' + traduzirErro(e), true); }
});
trecho.on('toque', d => abrirNota(est.destaques.find(x => x.id === d.id) || d, false));

function renderDestaques() {
  const lista = $('d-lista'); lista.innerHTML = '';
  const livroId = trecho.livroAtual();
  const itens = livroId ? est.destaques.filter(d => d.livro_id === livroId) : [];
  $('d-titulo').hidden = !itens.length;
  itens.forEach(d => {
    const q = el('blockquote', { texto: d.texto || '' });
    q.style.setProperty('--c', CORES_DESTAQUE[d.cor] || CORES_DESTAQUE.amarelo);
    const ver = el('button', { classe: 'btn mini', type: 'button', texto: 'Ver na TV' });
    ver.addEventListener('click', () => enviar('ir', { href: d.cfi }, 'i-msg'));
    const editar = el('button', { classe: 'btn mini', type: 'button', texto: d.nota ? 'Editar nota' : 'Anotar' });
    editar.addEventListener('click', () => abrirNota(d, false));
    lista.appendChild(el('li', null, [q, d.nota ? el('p', { classe: 'n', texto: d.nota }) : null, el('div', { classe: 'acoes' }, [ver, editar])]));
  });
}

// ---------------- Aparência ----------------
let prefsT = null, mudancaLocal = 0;
function definirPrefs(p) {
  mudancaLocal = Date.now();
  est.prefs = normalizarPrefs(p);
  trecho.definirPrefs(est.prefs);
  renderAparencia();
  clearTimeout(prefsT);
  prefsT = setTimeout(salvarPrefs, 350);
}
async function salvarPrefs() {
  prefsT = null;
  try {
    const r = await supa().from('preferencias').upsert({ user_id: uid(), dados: est.prefs, atualizado_em: new Date().toISOString() });
    if (r.error) throw r.error;
    msg('ap-msg', '');
  } catch (e) { msg('ap-msg', 'Não foi possível salvar. ' + traduzirErro(e) + ' Toque em qualquer ajuste para tentar de novo.', true); }
}
function renderAparencia() {
  const c = $('ap-linhas'); c.innerHTML = '';
  AJUSTES.forEach(def => {
    const menos = el('button', { classe: 'btn', type: 'button', 'aria-label': 'Diminuir ' + def.rotulo, texto: '−' });
    const mais = el('button', { classe: 'btn', type: 'button', 'aria-label': 'Aumentar ' + def.rotulo, texto: '+' });
    menos.addEventListener('click', () => definirPrefs(mudarAjuste(est.prefs, def, -1)));
    mais.addEventListener('click', () => definirPrefs(mudarAjuste(est.prefs, def, 1)));
    c.appendChild(el('div', { classe: 'ap-linha' }, [
      el('span', { texto: def.rotulo }),
      el('div', { classe: 'passos' }, [menos, el('span', { classe: 'val', texto: valorAjuste(est.prefs, def) }), mais])
    ]));
  });
  const rolagem = est.prefs.modo !== 'paginas';
  $('c-ant').innerHTML = rolagem ? '<span aria-hidden="true">▲</span> Subir' : '<span aria-hidden="true">‹</span> Anterior';
  $('c-prox').innerHTML = rolagem ? 'Descer <span aria-hidden="true">▼</span>' : 'Próxima <span aria-hidden="true">›</span>';
  $('ap-progresso').textContent = est.prefs.progresso ? 'Visível' : 'Oculto';
  $('ap-pausa').textContent = est.prefs.pausa ? 'A cada ' + est.prefs.pausa + ' min' : 'Desligado';
}
$('ap-progresso').addEventListener('click', () => definirPrefs(Object.assign({}, est.prefs, { progresso: !est.prefs.progresso })));
$('ap-pausa').addEventListener('click', () => {
  const op = [0, 20, 30, 45, 60];
  definirPrefs(Object.assign({}, est.prefs, { pausa: op[(op.indexOf(est.prefs.pausa) + 1) % op.length] }));
});

// ---------------- Tempo real ----------------
function ouvir() {
  supa().channel('cel-' + uid())
    .on('postgres_changes', { event: '*', schema: 'public', table: 'dispositivos', filter: 'user_id=eq.' + uid() }, m => {
      const n = m.new;
      if (!n || !n.id) { carregarTvs().catch(() => {}); return; }
      if (n.revogado_em) { carregarTvs().catch(() => {}); return; }
      const i = est.tvs.findIndex(t => t.id === n.id);
      if (i >= 0) est.tvs[i] = Object.assign({}, est.tvs[i], n); else est.tvs.unshift(n);
      renderTvs();
      if (!$('a-indice').hidden) renderIndice();
    })
    .on('postgres_changes', { event: '*', schema: 'public', table: 'preferencias', filter: 'user_id=eq.' + uid() }, m => {
      if (m.new && m.new.dados && !prefsT && Date.now() - mudancaLocal > 3000) { est.prefs = normalizarPrefs(m.new.dados); renderAparencia(); trecho.definirPrefs(est.prefs); }
    })
    .subscribe(st => {
      if (st === 'CHANNEL_ERROR' || st === 'TIMED_OUT') msg('c-msg', 'Conexão em tempo real instável; os comandos continuam funcionando.', true);
    });
  setInterval(renderTvs, 30000); // atualiza o indicador “conectada”
}

// ---------------- Início ----------------
async function entrar(sessao) {
  est.sessao = sessao;
  $('conta-email').textContent = 'Conectada como ' + (sessao.user.email || '');
  mostrarPagina('p-app');
  try {
    await Promise.all([carregarTvs(), carregarLivros(), carregarPrefs()]);
  } catch (e) {
    msg('c-msg', 'Não foi possível carregar seus dados. ' + traduzirErro(e), true);
  }
  ouvir();
  if (codigoUrl) {
    history.replaceState(null, '', location.pathname);
    abrirAba('a-tv');
    $('tv-codigo').value = codigoUrl;
    conectarTv(codigoUrl);
  } else if (location.hash === '#livros') abrirAba('a-livros');
  else if (!est.tvs.length) abrirAba('a-tv');
}

async function iniciar() {
  renderAparencia();
  if (MODO_TESTE) {
    est.sessao = { user: { id: 'teste', email: 'teste@exemplo.com' } };
    mostrarPagina('p-app');
    $('conta-email').textContent = 'Modo de teste (sem servidor)';
    est.livros = []; renderLivros();
    window.__teste = {
      buffers: {}, destaques: [], est, trecho,
      async livro(b64, id) {
        const bin = atob(b64); const u = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
        this.buffers[id] = u.buffer;
        est.livros.push({ id, titulo: 'Livro de teste', toc: [], tamanho: u.length });
        renderLivros();
      },
      tv(estado) { est.tvs = [{ id: 'tv', nome: 'TV LG', visto_em: new Date().toISOString(), estado }]; est.alvo = 'tv'; renderTvs(); }
    };
    renderTvs();
    return;
  }
  if (!configurado()) {
    mostrarPagina('p-entrar');
    msg('e-erro', 'Este site ainda não foi configurado (config.js sem endereço do Supabase).', true);
    $('f-entrar').querySelectorAll('input,button').forEach(b => { b.disabled = true; });
    return;
  }
  const s = supa();
  s.auth.onAuthStateChange((ev, sessao) => { if (sessao) est.sessao = sessao; });
  const { data } = await s.auth.getSession();
  if (data.session) { await entrar(data.session); return; }
  if (codigoUrl) {
    $('e-codigo-aviso').hidden = false;
    $('e-codigo-aviso').textContent = 'Entre na sua conta para conectar a TV com o código ' + codigoUrl + '.';
  }
  mostrarPagina('p-entrar');
}
iniciar().catch(e => { mostrarPagina('p-entrar'); msg('e-erro', traduzirErro(e), true); });
