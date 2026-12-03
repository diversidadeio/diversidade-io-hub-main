begin;

select evento_id from public.mm_votacoes
where evento_id = 'acc4d60d-c12a-4710-881d-96b5c0afa9a4' for update;

create index mm_votos_limite_email_idx
  on public.mm_votos (evento_id, (lower(trim(email))));

create function public.mm_limitar_votos_por_empresa() returns trigger
language plpgsql set search_path = '' as $$
declare
  empresa uuid;
begin
  perform pg_advisory_xact_lock(hashtextextended(new.evento_id::text || ':' || lower(trim(new.email)), 0));
  select coalesce(n.empresa_origem_id, n.id) into empresa
  from public.mm_voto_concorrentes n where n.id = new.concorrente_id;

  if (
    select count(*) from public.mm_votos v
    join public.mm_voto_concorrentes n on n.id = v.concorrente_id
    where v.evento_id = new.evento_id and lower(trim(v.email)) = lower(trim(new.email))
      and coalesce(n.empresa_origem_id, n.id) = empresa
  ) >= 10 then
    raise exception using errcode = 'MM010', message = 'Limite de votos por empresa atingido.';
  end if;
  return new;
end;
$$;

revoke execute on function public.mm_limitar_votos_por_empresa() from public, anon, authenticated;

create trigger mm_limitar_votos_por_empresa before insert on public.mm_votos
  for each row execute function public.mm_limitar_votos_por_empresa();

create table public.mm_votos_excedentes (like public.mm_votos including defaults);
alter table public.mm_votos_excedentes enable row level security;
revoke all on public.mm_votos_excedentes from public, anon, authenticated, service_role;

with classificados as (
  select v.id, row_number() over (
    partition by lower(trim(v.email)), coalesce(n.empresa_origem_id, n.id)
    order by v.criado_em, v.id
  ) as ordem
  from public.mm_votos v
  join public.mm_voto_concorrentes n on n.id = v.concorrente_id
  where v.evento_id = 'acc4d60d-c12a-4710-881d-96b5c0afa9a4'
), removidos as (
  delete from public.mm_votos v using classificados c
  where v.id = c.id and c.ordem > 10
  returning v.*
)
insert into public.mm_votos_excedentes
select * from removidos;

commit;
