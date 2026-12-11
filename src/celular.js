// Aplicação do iPhone: conta, livros, controle da TV e aparência.
import {
  AJUSTES, LETRAS_NOTA, FONTES, normalizarPrefs, mudarAjuste, valorAjuste, configurado, supa, funcaoPareamento,
  validarEpub, achatarIndice, el, pct, guardarLocal, lerLocal, traduzirErro, lerCache, gravarCache, passoVelocidade, criarAcordado
} from './comum.js';
import { extrairDados, CORES_DESTAQUE } from './leitor.js';
import { criarTrecho } from './trecho.js';

const $ = id => document.getElementById(id);
const MODO_TESTE = /[?&]teste=1/.test(location.search);
const codigoUrl = (location.search.match(/[?&]codigo=(\d{6})/) || [])[1] || null;

const est = { sessao: null, tvs: [], alvo: lerLocal('leitor-alvo'), livros: [], prefs: normalizarPrefs(null), criar: false, ultimoArquivo: null };

function mostrarPagina(id) {
  ['p-carregando', 'p-entrar', 'p-app'].forEach(p => { $(p).hidden = p !== id; });
  try { fixarAlturaTrecho(true); } catch (e) { /* ainda iniciando */ }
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
  if (id === 'a-revisar') carregarRevisao();
  window.scrollTo(0, 0);
  try { fixarAlturaTrecho(true); } catch (e) { /* ainda iniciando */ }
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
// Com o livro aberto aqui, os botões rolam o texto do celular (a TV espelha); sem ele, mandam o comando para a TV.
$('c-prox').addEventListener('click', () => { if (!trecho.rolarTela(1)) enviar('proxima'); });
$('c-ant').addEventListener('click', () => { if (!trecho.rolarTela(-1)) enviar('anterior'); });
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
  sincronizarTrecho(tv ? s : {});
  ligarAoVivo();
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
    const pdf = el('button', { classe: 'btn mini', type: 'button', texto: 'PDF' });
    pdf.addEventListener('click', () => abrirPdf(l));
    const progresso = l.estado && l.estado.percentual != null ? ' · ' + pct(l.estado.percentual) + ' lido' : '';
    lista.appendChild(el('li', null, [mini, el('div', null, [
      el('p', { classe: 't', texto: l.titulo || 'Sem título' }),
      el('p', { classe: 'a', texto: (l.autor || 'Autor desconhecido') + progresso }),
      el('div', { classe: 'acoes' }, [abrir, pdf, remover])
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
// Altura da área do livro fixa em pixels; só muda se a largura mudar (girar o celular).
// Assim a barra do Safari aparecendo e sumindo não faz o leitor se redesenhar e perder o lugar.
let larguraFixada = 0;
// Na aba Controle a página fica parada e a seção ocupa exatamente a tela (o texto encolhe ou cresce).
let alturaFixada = 0;
function fixarAlturaTrecho(forcar) {
  const w = window.innerWidth, h = window.innerHeight;
  const controle = !$('a-controle').hidden && !$('p-app').hidden;
  document.documentElement.classList.toggle('fixa', controle);
  if (!controle) return;
  // ignora a barra do Safari e o teclado (mudanças só de altura), exceto quando pedido
  if (!forcar && w === larguraFixada && Math.abs(h - alturaFixada) < 160) return;
  larguraFixada = w; alturaFixada = h;
  const sec = $('a-controle');
  const abas = document.querySelector('.abas');
  const topo = sec.getBoundingClientRect().top;
  const base = abas ? abas.getBoundingClientRect().top : h;
  sec.style.height = Math.max(320, Math.floor(base - topo - 10)) + 'px';
}
fixarAlturaTrecho(true);
window.addEventListener('resize', () => fixarAlturaTrecho(false));
window.addEventListener('orientationchange', () => setTimeout(() => fixarAlturaTrecho(true), 300));
const trecho = criarTrecho($('trecho'), $('trecho-camada'));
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
      // abre na posição mais recente: a deste celular (que conduz) ou a da TV, se a TV andou depois
      const local = trecho.posicaoSalva(l.id);
      const tvEm = s.movido_em ? Date.parse(s.movido_em) : 0; // quando o texto andou na TV pela última vez
      const inicio = local && local.cfi && local.em >= tvEm - 3000 ? local.cfi : (s.cfi || (local && local.cfi) || null);
      await trecho.abrir(l.id, buf.slice(0), est.prefs, inicio);
      if (inicio && inicio !== s.cfi) trecho.irPara(inicio); // a TV volta para onde o celular estava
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
  if (s.cfi) trechoCfi = s.cfi; // só guarda: o celular não se ajusta sozinho
}

// Marcar com dois toques: primeira e última palavra (funciona mesmo quando a seleção do iPhone não aparece).
const DICAS = ['',
  'Toque na primeira palavra do trecho.', 'Agora toque na última palavra.'];
$('marcar').addEventListener('click', () => {
  const ligar = $('marcar').getAttribute('aria-pressed') !== 'true';
  if (ligar) { fecharSelecao(); pararAuto(); }
  trecho.marcar(ligar);
});
trecho.on('marcarPasso', n => {
  $('marcar').setAttribute('aria-pressed', String(n > 0));
  $('marcar').textContent = n > 0 ? 'Cancelar' : '✎ Marcar';
  $('trecho-dica').textContent = DICAS[n];
  $('trecho-dica').hidden = !(n > 0);
});

// Rolagem automática: roda aqui no celular, contínua; a TV espelha.
// A velocidade é em linhas por minuto da TV; convertida para esta tela pela quantidade de letras por linha.
let cplTv = 60;
function pxsCelular() {
  const lpm = est.prefs.velocidade;
  const linhasCel = lpm * cplTv / trecho.caracteresPorLinha();
  return linhasCel * trecho.alturaLinha() / 60;
}
const acordado = criarAcordado();
function mostrarAutoCel() {
  const ativo = trecho.autoAtivo();
  // com a rolagem automática, a tela do iPhone não pode apagar
  if (ativo) acordado.ligar(); else acordado.desligar();
  $('auto').setAttribute('aria-pressed', String(ativo));
  $('auto').textContent = ativo ? '❚❚ Pausar' : '▶ Automática';
  $('auto-vel').textContent = est.prefs.velocidade + ' lin/min';
}
function pararAuto() { if (trecho.autoAtivo()) { trecho.auto(false); mostrarAutoCel(); avisarAutoTv(); } }
function avisarAutoTv() {
  if (aoVivo.canal) aoVivo.canal.send({ type: 'broadcast', event: 'rolar', payload: { livro_id: trecho.livroAtual(), cfi: rolarCfi, auto: { ativo: trecho.autoAtivo(), lpm: est.prefs.velocidade } } });
}
$('auto').addEventListener('click', () => {
  if (!trecho.livroAtual()) { msg('c-msg', 'Abra um livro na TV para usar a rolagem automática.', true); return; }
  trecho.auto(!trecho.autoAtivo(), pxsCelular());
  mostrarAutoCel();
  avisarAutoTv();
});
function mudarVel(dir) {
  definirPrefs(Object.assign({}, est.prefs, { velocidade: passoVelocidade(est.prefs.velocidade, dir) }));
  trecho.auto(null, pxsCelular());
  mostrarAutoCel();
  avisarAutoTv();
}
$('auto-menos').addEventListener('click', () => mudarVel(-1));
$('auto-mais').addEventListener('click', () => mudarVel(1));
trecho.on('autoFim', () => { mostrarAutoCel(); avisarAutoTv(); msg('c-msg', 'Fim do livro.'); });

$('trecho-seguir').addEventListener('click', () => { if (trechoCfi) trecho.irPara(trechoCfi); });

const CAMPOS_DESTAQUE = 'id,livro_id,cfi,texto,nota,cor,estilo,nota_estilo,capitulo,revisar,proxima_revisao,intervalo_dias,revisoes,criado_em';
const dadosDestaques = {
  async pendentes() {
    if (MODO_TESTE) return (window.__teste.destaques || []).filter(d => d.revisar !== false && (!d.proxima_revisao || Date.parse(d.proxima_revisao) <= Date.now()));
    const r = await supa().from('destaques').select(CAMPOS_DESTAQUE).eq('revisar', true).lte('proxima_revisao', new Date().toISOString()).order('proxima_revisao').limit(50);
    if (r.error) throw r.error;
    return r.data;
  },
  async listar(livroId) {
    if (MODO_TESTE) return (window.__teste.destaques || []).filter(d => d.livro_id === livroId);
    const r = await supa().from('destaques').select(CAMPOS_DESTAQUE).eq('livro_id', livroId).order('criado_em');
    if (r.error) throw r.error;
    return r.data;
  },
  async criar(d) {
    if (MODO_TESTE) { const n = Object.assign({ id: 't' + Date.now(), intervalo_dias: 1, revisoes: 0, proxima_revisao: new Date(Date.now() + 86400000).toISOString() }, d); window.__teste.destaques.push(n); return n; }
    const r = await supa().from('destaques').insert(Object.assign({ user_id: uid() }, d)).select(CAMPOS_DESTAQUE).single();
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
let estiloAtual = lerLocal('leitor-estilo') || 'marca';
function marcarBotoes(sel, attr, valor) {
  document.querySelectorAll(sel).forEach(b => b.setAttribute('aria-pressed', String(b.getAttribute(attr) === valor)));
}
marcarBotoes('#barra-selecao .estilo', 'data-estilo', estiloAtual);
document.querySelectorAll('#barra-selecao .estilo').forEach(b => b.addEventListener('click', () => {
  estiloAtual = b.getAttribute('data-estilo'); guardarLocal('leitor-estilo', estiloAtual);
  marcarBotoes('#barra-selecao .estilo', 'data-estilo', estiloAtual);
}));
trecho.on('selecao', sel => {
  selecaoAtual = sel;
  $('sel-texto').textContent = '“' + sel.texto + '”';
  $('barra-selecao').hidden = false;
});
function fecharSelecao() { $('barra-selecao').hidden = true; selecaoAtual = null; trecho.limparSelecao(); }
$('sel-cancelar').addEventListener('click', fecharSelecao);
document.querySelectorAll('#barra-selecao .cor').forEach(b => b.addEventListener('click', () => {
  if (selecaoAtual) salvarNovo({ cor: b.getAttribute('data-cor'), estilo: estiloAtual });
}));
$('sel-nota').addEventListener('click', () => {
  if (!selecaoAtual) return;
  abrirNota({ cfi: selecaoAtual.cfi, texto: selecaoAtual.texto, cor: 'amarelo', estilo: estiloAtual, nota: '', nota_estilo: lerLocal('leitor-formato') || 'caneta', revisar: true }, true);
});

function capituloNaTv() { const tv = tvAlvo(); return tv && tv.estado ? tv.estado.capitulo || null : null; }

async function salvarNovo(campos) {
  const livroId = trecho.livroAtual();
  if (!selecaoAtual || !livroId) return false;
  const d = Object.assign({
    livro_id: livroId, cfi: selecaoAtual.cfi, texto: selecaoAtual.texto.slice(0, 2000), capitulo: capituloNaTv(),
    estilo: 'marca', nota: null, nota_estilo: 'caneta', revisar: true
  }, campos);
  try {
    const n = await dadosDestaques.criar(d);
    est.destaques.push(n);
    trecho.definirDestaques(est.destaques);
    fecharSelecao();
    atualizarSeloRevisao();
    msg('c-msg', d.nota ? 'Anotação salva. Ela aparece na margem do livro na TV.' : 'Marcação salva. Ela aparece na TV.');
    return true;
  } catch (e) {
    msg('c-msg', 'Não foi possível salvar. ' + traduzirErro(e) + ' Tente de novo.', true);
    return false;
  }
}

// ---------------- PDF ----------------
let pdfLivro = null, pdfPapel = lerLocal('leitor-papel') || 'A5', gerandoPdf = false;
let pdfTam = Number(lerLocal('leitor-pdf-tam')) || 11;
function mostrarPdfTam() { $('pdf-tam').textContent = String(pdfTam).replace('.', ',') + ' pt'; }
[['pdf-menos', -0.5], ['pdf-mais', 0.5]].forEach(([id, d]) => $(id).addEventListener('click', () => {
  pdfTam = Math.min(16, Math.max(8, pdfTam + d)); guardarLocal('leitor-pdf-tam', pdfTam); mostrarPdfTam();
}));
function abrirPdf(l) {
  pdfLivro = l;
  $('pdf-livro').textContent = l.titulo || 'Sem título';
  marcarBotoes('#pdf-papel .estilo', 'data-papel', pdfPapel);
  mostrarPdfTam();
  msg('pdf-msg', '');
  limparPdf();
  $('pdf-gerar').disabled = false; $('pdf-gerar').textContent = 'Gerar PDF';
  $('pdf').hidden = false;
}
document.querySelectorAll('#pdf-papel .estilo').forEach(b => b.addEventListener('click', () => {
  pdfPapel = b.getAttribute('data-papel'); guardarLocal('leitor-papel', pdfPapel); marcarBotoes('#pdf-papel .estilo', 'data-papel', pdfPapel);
}));
let pdfPronto = null; // { blob, nome } do PDF já gerado
function limparPdf() { pdfPronto = null; }
let geradorPdf = null;
function carregarGeradorPdf() {
  // o gerador de PDF é grande: só é baixado quando alguém pede um PDF
  if (!geradorPdf) geradorPdf = new Promise((ok, falha) => {
    if (window.LeitorPdf) { ok(window.LeitorPdf); return; }
    const s = document.createElement('script');
    s.src = 'pdfgerador.js?v=' + encodeURIComponent(__VERSAO__);
    s.onload = () => window.LeitorPdf ? ok(window.LeitorPdf) : falha(new Error('O gerador de PDF não carregou.'));
    s.onerror = () => { geradorPdf = null; falha(new Error('Sem conexão para baixar o gerador de PDF.')); };
    document.head.appendChild(s);
  });
  return geradorPdf;
}
async function entregarPdf() {
  const { blob, nome } = pdfPronto;
  const arquivo = new File([blob], nome, { type: 'application/pdf' });
  const movel = /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  if (movel && navigator.canShare && navigator.canShare({ files: [arquivo] })) {
    try { await navigator.share({ files: [arquivo], title: nome }); return; } catch (e) { if (e && e.name === 'AbortError') return; }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = nome; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
$('pdf-cancelar').addEventListener('click', () => { if (gerandoPdf) return; $('pdf').hidden = true; limparPdf(); });
$('pdf-gerar').addEventListener('click', async () => {
  if (gerandoPdf || !pdfLivro) return;
  if (pdfPronto) { try { await entregarPdf(); } catch (e) { msg('pdf-msg', 'Não foi possível salvar. ' + traduzirErro(e), true); } return; }
  gerandoPdf = true; msg('pdf-msg', '');
  const botao = $('pdf-gerar'); botao.disabled = true; botao.textContent = 'Preparando…';
  try {
    const lib = await carregarGeradorPdf();
    const buf = MODO_TESTE ? window.__teste.buffers[pdfLivro.id] : await arquivoDoLivro(pdfLivro);
    const marcas = $('pdf-marcas').checked;
    const destaques = marcas ? await dadosDestaques.listar(pdfLivro.id) : [];
    const p = est.prefs;
    const blob = await lib.gerarPdf(buf, destaques, {
      papel: pdfPapel, tamanho: pdfTam, fonte: p.fonte, letra: p.letra, entrelinha: p.entrelinha, alinhamento: p.alinhamento, marcas,
      titulo: pdfLivro.titulo,
      aoProgresso: (f, texto) => { botao.textContent = Math.round(f * 100) + '%'; if (texto) msg('pdf-msg', texto); }
    });
    const nome = ((pdfLivro.titulo || 'livro').replace(/[\\/:*?"<>|]/g, '').trim() || 'livro') + (marcas && destaques.length ? ' (anotado)' : '') + '.pdf';
    pdfPronto = { blob, nome };
    botao.textContent = 'Baixar PDF';
    msg('pdf-msg', 'Pronto: ' + Math.max(1, Math.round(blob.size / 1024 / 1024 * 10) / 10).toString().replace('.', ',') + ' MB. Toque em “Baixar PDF”.');
  } catch (e) {
    console.error(e);
    limparPdf();
    botao.textContent = 'Gerar PDF';
    msg('pdf-msg', 'Não foi possível gerar o PDF. ' + traduzirErro(e) + ' Tente de novo.', true);
  } finally {
    gerandoPdf = false; botao.disabled = false;
  }
});
// qualquer mudança nas opções exige preparar de novo
['pdf-menos', 'pdf-mais', 'pdf-marcas'].forEach(id => $(id).addEventListener('click', () => { if (pdfPronto) { limparPdf(); $('pdf-gerar').textContent = 'Gerar PDF'; msg('pdf-msg', ''); } }));
document.querySelectorAll('#pdf-papel .estilo').forEach(b => b.addEventListener('click', () => { if (pdfPronto) { limparPdf(); $('pdf-gerar').textContent = 'Gerar PDF'; msg('pdf-msg', ''); } }));

let notaAtual = null;
function abrirNota(d, novo) {
  notaAtual = Object.assign({ novo: !!novo }, d);
  $('nota-titulo').textContent = '“' + (d.texto || '') + '”';
  $('nota-texto').value = d.nota || '';
  const letra = LETRAS_NOTA[est.prefs.letra] || LETRAS_NOTA.caveat;
  $('nota-texto').style.fontFamily = letra.familia;
  $('nota-texto').style.fontSize = Math.max(17, Math.round(24 * letra.fator)) + 'px';
  $('nota-remover').hidden = !!novo;
  $('nota-revisar').checked = d.revisar !== false;
  msg('nota-erro', '');
  marcarCor(d.cor || 'amarelo');
  marcarEstilo(d.estilo || 'marca');
  marcarFormato(d.nota_estilo || 'caneta');
  $('nota').hidden = false;
  setTimeout(() => $('nota-texto').focus(), 50);
}
function marcarCor(cor) { notaAtual.cor = cor; marcarBotoes('#nota-cores .cor', 'data-cor', cor); }
function marcarEstilo(v) { notaAtual.estilo = v; marcarBotoes('#nota-estilos .estilo', 'data-estilo', v); }
function marcarFormato(v) { notaAtual.nota_estilo = v; marcarBotoes('#nota-formatos .estilo', 'data-formato', v); }
document.querySelectorAll('#nota-cores .cor').forEach(b => b.addEventListener('click', () => marcarCor(b.getAttribute('data-cor'))));
document.querySelectorAll('#nota-estilos .estilo').forEach(b => b.addEventListener('click', () => marcarEstilo(b.getAttribute('data-estilo'))));
document.querySelectorAll('#nota-formatos .estilo').forEach(b => b.addEventListener('click', () => { marcarFormato(b.getAttribute('data-formato')); guardarLocal('leitor-formato', notaAtual.nota_estilo); }));
$('nota-cancelar').addEventListener('click', () => { $('nota').hidden = true; notaAtual = null; });
$('nota-salvar').addEventListener('click', async () => {
  if (!notaAtual) return;
  const campos = { nota: $('nota-texto').value.trim() || null, cor: notaAtual.cor, estilo: notaAtual.estilo, nota_estilo: notaAtual.nota_estilo, revisar: $('nota-revisar').checked };
  if (notaAtual.novo) {
    if (await salvarNovo(campos)) { $('nota').hidden = true; notaAtual = null; }
    else msg('nota-erro', 'Não foi possível salvar. Tente de novo.', true);
    return;
  }
  try {
    await dadosDestaques.atualizar(notaAtual.id, campos);
    const d = est.destaques.find(x => x.id === notaAtual.id);
    if (d) Object.assign(d, campos);
    trecho.definirDestaques(est.destaques);
    renderDestaques(); atualizarSeloRevisao();
    $('nota').hidden = true; notaAtual = null;
  } catch (e) { msg('nota-erro', 'Não foi possível salvar. ' + traduzirErro(e), true); }
});
$('nota-remover').addEventListener('click', async () => {
  if (!notaAtual) return;
  try {
    await dadosDestaques.remover(notaAtual.id);
    est.destaques = est.destaques.filter(x => x.id !== notaAtual.id);
    trecho.definirDestaques(est.destaques);
    renderDestaques(); atualizarSeloRevisao();
    $('nota').hidden = true; notaAtual = null;
  } catch (e) { msg('nota-erro', 'Não foi possível remover. ' + traduzirErro(e), true); }
});

// ---------------- Revisão espaçada ----------------
// Intervalos crescentes: errou → amanhã; com esforço → ×1,6; lembrou bem → ×2,5 (mínimo 3 dias).
function proximoIntervalo(d, nivel) {
  const atual = Number(d.intervalo_dias) || 1;
  if (nivel === 0) return 1;
  if (nivel === 1) return Math.max(2, Math.round(atual * 1.6));
  return Math.max(3, Math.round(atual * 2.5));
}
function diasTexto(n) { return n === 1 ? 'amanhã' : 'em ' + n + ' dias'; }

const revisao = { fila: [], atual: null };
async function carregarRevisao() {
  try {
    revisao.fila = await dadosDestaques.pendentes();
    atualizarSeloRevisao(revisao.fila.length);
    proximaRevisao();
  } catch (e) { msg('r-msg', 'Não foi possível carregar a revisão. ' + traduzirErro(e), true); }
}
function atualizarSeloRevisao(n) {
  if (n == null) { dadosDestaques.pendentes().then(l => atualizarSeloRevisao(l.length)).catch(() => {}); return; }
  $('selo-revisar').hidden = !n;
  $('selo-revisar').textContent = n;
}
function proximaRevisao() {
  const d = revisao.atual = revisao.fila.shift() || null;
  $('r-cartao').hidden = !d;
  $('r-verso').hidden = true;
  $('r-mostrar').hidden = false;
  $('r-resposta').value = '';
  if (!d) {
    $('r-resumo').textContent = 'Nada para revisar agora. Os trechos que você marcar voltam aqui em intervalos cada vez maiores: amanhã, depois em alguns dias, depois em semanas.';
    return;
  }
  $('r-resumo').textContent = (revisao.fila.length + 1) + ' para revisar hoje.';
  const livro = est.livros.find(l => l.id === d.livro_id);
  $('r-livro').textContent = [livro ? livro.titulo : '', d.capitulo].filter(Boolean).join(' · ');
  $('r-pergunta').textContent = d.nota
    ? 'Sua anotação foi: “' + d.nota + '”. Que trecho levou você a escrever isso e qual era a ideia?'
    : 'O que dizia o trecho que você marcou aqui? Tente lembrar a ideia principal antes de ver.';
  [0, 1, 2].forEach(k => { $('r-p' + k).textContent = diasTexto(proximoIntervalo(d, k)); });
}
$('r-mostrar').addEventListener('click', () => {
  const d = revisao.atual; if (!d) return;
  $('r-texto').textContent = d.texto || '';
  $('r-texto').style.setProperty('--c', (CORES_DESTAQUE[d.cor] || CORES_DESTAQUE.amarelo));
  $('r-nota').textContent = d.nota || '';
  $('r-verso').hidden = false;
  $('r-mostrar').hidden = true;
});
document.querySelectorAll('.rev-botoes [data-nivel]').forEach(b => b.addEventListener('click', async () => {
  const d = revisao.atual; if (!d) return;
  const nivel = Number(b.getAttribute('data-nivel'));
  const dias = proximoIntervalo(d, nivel);
  const prox = new Date(Date.now() + dias * 86400000).toISOString();
  try {
    await dadosDestaques.atualizar(d.id, { intervalo_dias: dias, proxima_revisao: prox, revisoes: (d.revisoes || 0) + 1 });
    msg('r-msg', 'Próxima revisão deste trecho: ' + diasTexto(dias) + '.');
    atualizarSeloRevisao(revisao.fila.length);
    proximaRevisao();
  } catch (e) { msg('r-msg', 'Não foi possível salvar a revisão. ' + traduzirErro(e) + ' Toque de novo.', true); }
}));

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
    const editar = el('button', { classe: 'btn mini', type: 'button', texto: 'Editar' });
    editar.addEventListener('click', () => abrirNota(d, false));
    const excluir = el('button', { classe: 'btn mini', type: 'button', texto: 'Excluir' });
    excluir.addEventListener('click', async () => {
      if (!(await confirmar('Excluir esta marcação' + (d.nota ? ' e a anotação' : '') + '?', 'Excluir'))) return;
      try {
        await dadosDestaques.remover(d.id);
        est.destaques = est.destaques.filter(x => x.id !== d.id);
        trecho.definirDestaques(est.destaques); renderDestaques(); atualizarSeloRevisao();
      } catch (e) { msg('i-msg', 'Não foi possível excluir. ' + traduzirErro(e), true); }
    });
    const estiloNome = { marca: 'Marca-texto', sublinhado: 'Sublinhado', circulo: 'Círculo' }[d.estilo || 'marca'];
    lista.appendChild(el('li', null, [q, el('p', { classe: 'tipo', texto: estiloNome + (d.nota ? ' · ' + (d.nota_estilo === 'postit' ? 'post-it' : 'caneta') : '') }),
      d.nota ? el('p', { classe: 'n', texto: d.nota }) : null, el('div', { classe: 'acoes' }, [ver, editar, excluir])]));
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
function aplicarTemaPagina() {
  document.documentElement.setAttribute('data-tema', est.prefs.tema);
  const m = document.querySelector('meta[name=theme-color]');
  if (m) m.setAttribute('content', { claro: '#f8f7f3', creme: '#f1e8d6', grafite: '#26272a' }[est.prefs.tema] || '#f1e8d6');
}
function renderAparencia() {
  aplicarTemaPagina();
  const c = $('ap-linhas'); c.innerHTML = '';
  AJUSTES.forEach(def => {
    const menos = el('button', { classe: 'btn', type: 'button', 'aria-label': 'Diminuir ' + def.rotulo, texto: '−' });
    const mais = el('button', { classe: 'btn', type: 'button', 'aria-label': 'Aumentar ' + def.rotulo, texto: '+' });
    menos.addEventListener('click', () => definirPrefs(mudarAjuste(est.prefs, def, -1)));
    mais.addEventListener('click', () => definirPrefs(mudarAjuste(est.prefs, def, 1)));
    const val = el('span', { classe: 'val', texto: valorAjuste(est.prefs, def) });
    // mostra a fonte escolhida na própria fonte
    if (def.chave === 'fonte') val.style.fontFamily = FONTES[est.prefs.fonte];
    if (def.chave === 'letra') { const l = LETRAS_NOTA[est.prefs.letra] || LETRAS_NOTA.caveat; val.style.fontFamily = l.familia; val.style.fontWeight = '400'; val.style.fontSize = Math.round(17 / l.fator * 0.8) + 'px'; }
    c.appendChild(el('div', { classe: 'ap-linha' }, [
      el('span', { classe: 'rot', texto: def.rotulo }),
      el('div', { classe: 'passos' }, [menos, val, mais])
    ]));
  });
  if ($('auto-vel')) $('auto-vel').textContent = est.prefs.velocidade + ' lin/min';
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

// ---------------- Rolagem ao vivo com a TV ----------------
let aoVivo = { tv: null, canal: null };
function ligarAoVivo() {
  const tv = tvAlvo();
  if (!tv || aoVivo.tv === tv.id) return;
  if (MODO_TESTE) {
    aoVivo.tv = tv.id;
    const bc = new BroadcastChannel('leitor-teste');
    bc.onmessage = m => { if (m.data && m.data.evento === 'posicao') receberPosicao(m.data.payload); };
    aoVivo.canal = { send: x => bc.postMessage({ evento: 'rolar', payload: x.payload }) };
    return;
  }
  if (aoVivo.canal) { try { supa().removeChannel(aoVivo.canal); } catch (e) { /* ignora */ } }
  aoVivo.tv = tv.id;
  aoVivo.canal = supa().channel('leitor-' + tv.id, { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'posicao' }, m => receberPosicao(m.payload || {}))
    .subscribe();
}
function receberPosicao(p) {
  if (p.cpl) cplTv = p.cpl;
  if (p.livro_id && p.livro_id === trecho.livroAtual() && p.cfi) {
    trechoCfi = p.cfi; // guarda para o botão “Ir ao trecho da TV”; o celular não se move sozinho
    $('st-detalhe').textContent = [p.capitulo, p.percentual != null ? pct(p.percentual) : ''].filter(Boolean).join(' · ');
  }
}
let rolarUlt = 0, rolarT = null, rolarCfi = null;
trecho.on('rolou', cfi => {
  rolarCfi = cfi;
  const mandar = () => {
    rolarUlt = Date.now();
    if (aoVivo.canal) aoVivo.canal.send({ type: 'broadcast', event: 'rolar', payload: { livro_id: trecho.livroAtual(), cfi: rolarCfi } });
    if (MODO_TESTE) window.__teste.rolagens = (window.__teste.rolagens || 0) + 1;
  };
  clearTimeout(rolarT);
  if (Date.now() - rolarUlt > 200) mandar(); else rolarT = setTimeout(mandar, 200);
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
  $('conta-email').textContent = 'Conectada como ' + (sessao.user.email || '') + ' · versão ' + __VERSAO__;
  mostrarPagina('p-app');
  try {
    await Promise.all([carregarTvs(), carregarLivros(), carregarPrefs()]);
  } catch (e) {
    msg('c-msg', 'Não foi possível carregar seus dados. ' + traduzirErro(e), true);
  }
  ouvir();
  atualizarSeloRevisao();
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
  $('versao').textContent = 'Versão ' + __VERSAO__;
  if (MODO_TESTE) {
    est.sessao = { user: { id: 'teste', email: 'teste@exemplo.com' } };
    mostrarPagina('p-app');
    $('conta-email').textContent = 'Modo de teste (sem servidor)';
    est.livros = []; renderLivros();
    window.__teste = {
      buffers: {}, destaques: [], est, trecho, carregarGeradorPdf,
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
