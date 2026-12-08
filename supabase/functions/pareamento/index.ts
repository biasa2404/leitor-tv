// Função de pareamento TV ⇄ iPhone.
// iniciar (TV, sem login) → código de 6 dígitos + segredo guardado só na TV
// confirmar (iPhone, com login) → liga o código à conta e cria o dispositivo
// verificar (TV, com segredo) → entrega um token de uso único para a TV entrar na conta
// desconectar (com login) → encerra a sessão da TV
import { createClient } from 'npm:@supabase/supabase-js@2';

const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function resposta(corpo: unknown, status = 200) {
  return new Response(JSON.stringify(corpo), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });
}

async function sha256(texto: string) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(d)).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function aleatorioHex(bytes: number) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes))).map((b) => b.toString(16).padStart(2, '0')).join('');
}

function codigo6() {
  const n = crypto.getRandomValues(new Uint32Array(1))[0] % 1000000;
  return String(n).padStart(6, '0');
}

async function usuario(req: Request) {
  const tk = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!tk) return null;
  const { data, error } = await admin.auth.getUser(tk);
  if (error || !data.user) return null;
  return data.user;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return resposta({ erro: 'Método não permitido.' }, 405);
  let corpo: Record<string, unknown> = {};
  try { corpo = await req.json(); } catch { return resposta({ erro: 'Pedido inválido.' }, 400); }
  const acao = String(corpo.acao || '');

  try {
    if (acao === 'iniciar') {
      if (Math.random() < 0.1) await admin.rpc('limpar_antigos');
      const desde = new Date(Date.now() - 10 * 60000).toISOString();
      const { count } = await admin.from('pareamentos').select('id', { count: 'exact', head: true }).gte('criado_em', desde);
      if ((count ?? 0) > 60) return resposta({ erro: 'Muitos códigos gerados agora. Aguarde alguns minutos.' }, 429);
      const agora = new Date().toISOString();
      let codigo = '';
      for (let i = 0; i < 8; i++) {
        const c = codigo6();
        const { count: em } = await admin.from('pareamentos').select('id', { count: 'exact', head: true })
          .eq('codigo', c).gt('expira_em', agora).is('consumido_em', null);
        if (!em) { codigo = c; break; }
      }
      if (!codigo) return resposta({ erro: 'Não foi possível gerar um código. Tente de novo.' }, 503);
      const segredo = aleatorioHex(32);
      const expira = new Date(Date.now() + 10 * 60000).toISOString();
      const nome = String(corpo.nome || 'TV').slice(0, 40);
      const { error } = await admin.from('pareamentos').insert({ codigo, segredo_hash: await sha256(segredo), nome, expira_em: expira });
      if (error) throw error;
      return resposta({ codigo, segredo, expira_em: expira });
    }

    if (acao === 'confirmar') {
      const u = await usuario(req);
      if (!u) return resposta({ erro: 'Entre na sua conta para conectar a TV.' }, 401);
      const codigo = String(corpo.codigo || '');
      if (!/^\d{6}$/.test(codigo)) return resposta({ erro: 'O código tem 6 números.' }, 400);
      const desde = new Date(Date.now() - 10 * 60000).toISOString();
      const { count } = await admin.from('tentativas_pareamento').select('id', { count: 'exact', head: true }).eq('user_id', u.id).gte('em', desde);
      if ((count ?? 0) >= 10) return resposta({ erro: 'Muitas tentativas. Aguarde 10 minutos e tente de novo.' }, 429);
      await admin.from('tentativas_pareamento').insert({ user_id: u.id });
      const { data: p } = await admin.from('pareamentos').select('id,nome').eq('codigo', codigo)
        .gt('expira_em', new Date().toISOString()).is('user_id', null).is('consumido_em', null).maybeSingle();
      if (!p) return resposta({ erro: 'Código inválido ou expirado. Confira o número que aparece na TV.' }, 404);
      const { data: d, error: e1 } = await admin.from('dispositivos').insert({ user_id: u.id, nome: p.nome }).select('id').single();
      if (e1) throw e1;
      const { data: ok } = await admin.from('pareamentos').update({ user_id: u.id, dispositivo_id: d.id })
        .eq('id', p.id).is('user_id', null).select('id');
      if (!ok || !ok.length) {
        await admin.from('dispositivos').delete().eq('id', d.id);
        return resposta({ erro: 'Este código acabou de ser usado. Gere outro na TV.' }, 409);
      }
      return resposta({ dispositivo_id: d.id });
    }

    if (acao === 'verificar') {
      const segredo = String(corpo.segredo || '');
      if (!/^[0-9a-f]{64}$/.test(segredo)) return resposta({ erro: 'Pedido inválido.' }, 400);
      const { data: p } = await admin.from('pareamentos').select('id,user_id,dispositivo_id,expira_em,consumido_em')
        .eq('segredo_hash', await sha256(segredo)).maybeSingle();
      if (!p || p.consumido_em) return resposta({ status: 'expirado' });
      if (!p.user_id) return resposta({ status: Date.parse(p.expira_em) < Date.now() ? 'expirado' : 'aguardando' });
      if (Date.parse(p.expira_em) < Date.now() - 5 * 60000) return resposta({ status: 'expirado' });
      const { data: marcado } = await admin.from('pareamentos').update({ consumido_em: new Date().toISOString() })
        .eq('id', p.id).is('consumido_em', null).select('id');
      if (!marcado || !marcado.length) return resposta({ status: 'expirado' });
      const { data: uu, error: e2 } = await admin.auth.admin.getUserById(p.user_id);
      if (e2 || !uu.user?.email) throw e2 || new Error('conta sem e-mail');
      const { data: link, error: e3 } = await admin.auth.admin.generateLink({ type: 'magiclink', email: uu.user.email });
      if (e3) throw e3;
      return resposta({ status: 'pronto', token_hash: link.properties.hashed_token, dispositivo_id: p.dispositivo_id });
    }

    if (acao === 'desconectar') {
      const u = await usuario(req);
      if (!u) return resposta({ erro: 'Sessão expirada. Entre de novo.' }, 401);
      const id = String(corpo.dispositivo_id || '');
      const { data, error } = await admin.rpc('revogar_dispositivo', { p_dispositivo: id, p_user: u.id });
      if (error) throw error;
      if (!data) return resposta({ erro: 'Esta TV já estava desconectada.' }, 404);
      return resposta({ ok: true });
    }

    return resposta({ erro: 'Ação desconhecida.' }, 400);
  } catch (e) {
    console.error(e);
    return resposta({ erro: 'Erro no servidor. Tente novamente.' }, 500);
  }
});
