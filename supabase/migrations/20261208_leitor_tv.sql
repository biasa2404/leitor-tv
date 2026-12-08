-- Leitor na TV: tabelas, regras de acesso (RLS), armazenamento e tempo real.

create table if not exists public.livros (
  id uuid primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  titulo text not null default 'Sem título',
  autor text,
  arquivo_path text not null,
  capa_path text,
  tamanho bigint,
  toc jsonb not null default '[]'::jsonb,
  locais text,
  criado_em timestamptz not null default now()
);
create index if not exists livros_user_idx on public.livros(user_id, criado_em desc);

create table if not exists public.estado_leitura (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  livro_id uuid not null references public.livros(id) on delete cascade,
  cfi text not null,
  percentual double precision,
  capitulo text,
  atualizado_em timestamptz not null default now(),
  primary key (user_id, livro_id)
);
create index if not exists estado_livro_idx on public.estado_leitura(livro_id);

create table if not exists public.preferencias (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  dados jsonb not null default '{}'::jsonb,
  atualizado_em timestamptz not null default now()
);

create table if not exists public.dispositivos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  nome text not null default 'TV',
  sessao_id uuid,
  estado jsonb not null default '{}'::jsonb,
  visto_em timestamptz,
  criado_em timestamptz not null default now(),
  revogado_em timestamptz
);
create index if not exists dispositivos_user_idx on public.dispositivos(user_id);

create table if not exists public.comandos (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  dispositivo_id uuid not null references public.dispositivos(id) on delete cascade,
  tipo text not null check (tipo in ('proxima','anterior','abrir','ir','biblioteca')),
  dados jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now()
);
create index if not exists comandos_disp_idx on public.comandos(dispositivo_id, criado_em);
create index if not exists comandos_user_idx on public.comandos(user_id);

-- Pareamento: acessado só pela função do servidor (service_role).
create table if not exists public.pareamentos (
  id uuid primary key default gen_random_uuid(),
  codigo text not null,
  segredo_hash text not null unique,
  nome text not null default 'TV',
  criado_em timestamptz not null default now(),
  expira_em timestamptz not null,
  user_id uuid references auth.users(id) on delete cascade,
  dispositivo_id uuid references public.dispositivos(id) on delete cascade,
  consumido_em timestamptz
);
create index if not exists pareamentos_codigo_idx on public.pareamentos(codigo, expira_em);
create index if not exists pareamentos_user_idx on public.pareamentos(user_id);
create index if not exists pareamentos_disp_idx on public.pareamentos(dispositivo_id);

create table if not exists public.tentativas_pareamento (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  em timestamptz not null default now()
);
create index if not exists tentativas_user_idx on public.tentativas_pareamento(user_id, em);

alter table public.livros enable row level security;
alter table public.estado_leitura enable row level security;
alter table public.preferencias enable row level security;
alter table public.dispositivos enable row level security;
alter table public.comandos enable row level security;
alter table public.pareamentos enable row level security;
alter table public.tentativas_pareamento enable row level security;

-- Cada pessoa vê e altera somente os próprios registros.
create policy livros_dono on public.livros for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy estado_dono on public.estado_leitura for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy prefs_dono on public.preferencias for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy disp_ver on public.dispositivos for select to authenticated
  using ((select auth.uid()) = user_id);
create policy disp_atualizar on public.dispositivos for update to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy comandos_dono on public.comandos for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id
    and exists (select 1 from public.dispositivos d where d.id = dispositivo_id and d.user_id = (select auth.uid()) and d.revogado_em is null));

-- A TV registra o id da própria sessão, para que possa ser encerrada ao desconectar.
create or replace function public.registrar_sessao_tv(p_dispositivo uuid)
returns void language sql security invoker set search_path = '' as $$
  update public.dispositivos
     set sessao_id = nullif(auth.jwt() ->> 'session_id', '')::uuid, visto_em = now()
   where id = p_dispositivo and user_id = auth.uid() and revogado_em is null and sessao_id is null;
$$;
revoke all on function public.registrar_sessao_tv(uuid) from public, anon;
grant execute on function public.registrar_sessao_tv(uuid) to authenticated;

-- Encerra a sessão da TV (usada só pela função do servidor).
create or replace function public.revogar_dispositivo(p_dispositivo uuid, p_user uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare v_sessao uuid;
begin
  update public.dispositivos set revogado_em = now()
   where id = p_dispositivo and user_id = p_user and revogado_em is null
   returning sessao_id into v_sessao;
  if not found then return false; end if;
  if v_sessao is not null then
    delete from auth.sessions where id = v_sessao;
  end if;
  delete from public.comandos where dispositivo_id = p_dispositivo;
  return true;
end $$;
revoke all on function public.revogar_dispositivo(uuid, uuid) from public, anon, authenticated;
grant execute on function public.revogar_dispositivo(uuid, uuid) to service_role;

-- Limpeza de comandos e pareamentos antigos.
create or replace function public.limpar_antigos()
returns void language sql security definer set search_path = '' as $$
  delete from public.comandos where criado_em < now() - interval '1 hour';
  delete from public.pareamentos where expira_em < now() - interval '1 day';
  delete from public.tentativas_pareamento where em < now() - interval '1 day';
$$;
revoke all on function public.limpar_antigos() from public, anon, authenticated;
grant execute on function public.limpar_antigos() to service_role;

-- Armazenamento privado dos arquivos: livros/<user_id>/<livro_id>/...
insert into storage.buckets (id, name, public, file_size_limit)
values ('livros', 'livros', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;

create policy livros_arquivos_ver on storage.objects for select to authenticated
  using (bucket_id = 'livros' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy livros_arquivos_enviar on storage.objects for insert to authenticated
  with check (bucket_id = 'livros' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy livros_arquivos_atualizar on storage.objects for update to authenticated
  using (bucket_id = 'livros' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy livros_arquivos_apagar on storage.objects for delete to authenticated
  using (bucket_id = 'livros' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- Tempo real para sincronizar celular e TV.
alter publication supabase_realtime add table public.preferencias, public.dispositivos, public.comandos, public.livros;
