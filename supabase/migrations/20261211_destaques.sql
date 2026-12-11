-- Destaques e anotações.
create table if not exists public.destaques (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  livro_id uuid not null references public.livros(id) on delete cascade,
  cfi text not null,
  texto text,
  nota text,
  cor text not null default 'amarelo' check (cor in ('amarelo','verde','azul','rosa')),
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists destaques_livro_idx on public.destaques(user_id, livro_id, criado_em);
create index if not exists destaques_livro_fk_idx on public.destaques(livro_id);

alter table public.destaques enable row level security;
create policy destaques_dono on public.destaques for all to authenticated
  using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

alter publication supabase_realtime add table public.destaques;
