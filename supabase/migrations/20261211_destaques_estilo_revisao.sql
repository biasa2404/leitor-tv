-- Estilo das marcações (como num livro físico) e revisão espaçada.
alter table public.destaques
  add column if not exists estilo text not null default 'marca' check (estilo in ('marca','sublinhado','circulo')),
  add column if not exists nota_estilo text not null default 'caneta' check (nota_estilo in ('caneta','postit')),
  add column if not exists capitulo text,
  add column if not exists revisar boolean not null default true,
  add column if not exists proxima_revisao timestamptz not null default (now() + interval '1 day'),
  add column if not exists intervalo_dias integer not null default 1 check (intervalo_dias between 1 and 3650),
  add column if not exists revisoes integer not null default 0;
create index if not exists destaques_revisao_idx on public.destaques(user_id, proxima_revisao) where revisar;
