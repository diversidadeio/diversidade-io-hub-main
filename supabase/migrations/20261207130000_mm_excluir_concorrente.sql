begin;

set local lock_timeout = '10s';

-- Mesma ordem de bloqueio do registro de votos: primeiro a votação, depois os concorrentes.
select evento_id from public.mm_votacoes
where evento_id = 'acc4d60d-c12a-4710-881d-96b5c0afa9a4' for update;

-- Concorrente excluído da votação pela administração.
-- A sincronização do catálogo não volta a publicá-lo.
alter table public.mm_voto_concorrentes add column excluido boolean not null default false;

create or replace function public.mm_atualizar_catalogo_votacao(p_evento uuid) returns void
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.mm_votacoes
    where evento_id = p_evento and estado <> 'publicada' for update;
  if not found then
    raise exception 'Catálogo indisponível para atualização nesta edição.';
  end if;

  with categorias as (
    insert into public.mm_voto_categorias(evento_id, nome, catalogo)
      values
        (p_evento, 'Empresas ou Iniciativas Inclusivas Mais Admiradas', true),
        (p_evento, 'Empreendimentos de Mulheres Negras Mais Admirados', true),
        (p_evento, 'Empreendimentos de Homens Negros Mais Admirados', true)
      on conflict (evento_id, nome) do update set catalogo = true
      returning id, nome
  ), quadro as (
    select empresa_id, case lower(trim(sexo))
      when 'feminino' then 'mulher' when 'masculino' then 'homem'
    end as genero
    from public.socios
    where lower(trim(raca)) in ('preto', 'preta', 'pardo', 'parda', 'negro', 'negra')
  ), recortes as (
    select empresa_id, bool_or(genero = 'mulher') as tem_mulher, bool_or(genero = 'homem') as tem_homem
    from quadro group by empresa_id
  ), elegiveis as materialized (
    select e.id, coalesce(nullif(trim(e.nome_fantasia), ''), nullif(trim(e.razao_social), '')) as nome,
      nullif(trim(e.razao_social), '') as razao_social,
      coalesce(nullif(trim(e.nome_responsavel), ''), 'Cadastro da plataforma') as responsavel,
      r.tem_mulher, r.tem_homem,
      'EMPRESA OU INICIATIVA INCENTIVADORA' = any (
        regexp_split_to_array(upper(trim(coalesce(e.acesso_tipo, ''))), '[[:space:]]*,[[:space:]]*')
      ) as incentivadora
    from public.empresas e
    left join recortes r on r.empresa_id = e.id
    where lower(coalesce(trim(e.tipo_usuario), 'empresa')) <> 'adm'
      and e.id <> '70f48c27-cdb1-4f53-be3d-93d8092946d6'::uuid -- Cadastro de teste usado pela equipe.
  ), sincronizados as (
    insert into public.mm_voto_concorrentes as atual (
      evento_id, categoria_id, empresa_origem_id, nome, razao_social, responsavel, descricao, cidade, uf, publicado
    )
    select p_evento, c.id, e.id, left(e.nome, 150), e.razao_social, e.responsavel, '', '', '', true
    from elegiveis e cross join categorias c
    where e.nome is not null and case c.nome
      when 'Empresas ou Iniciativas Inclusivas Mais Admiradas' then e.incentivadora
      when 'Empreendimentos de Mulheres Negras Mais Admirados' then not e.incentivadora and e.tem_mulher
      when 'Empreendimentos de Homens Negros Mais Admirados' then not e.incentivadora and e.tem_homem
      end
    on conflict (categoria_id, empresa_origem_id) do update
      set nome = excluded.nome, razao_social = excluded.razao_social, responsavel = excluded.responsavel,
        publicado = not atual.excluido
    returning categoria_id, empresa_origem_id
  )
  update public.mm_voto_concorrentes c set publicado = false
  where c.categoria_id in (select id from categorias) and c.publicado and c.nome_indicado_chave is null
    and not exists (select 1 from sincronizados s
      where s.categoria_id = c.categoria_id and s.empresa_origem_id = c.empresa_origem_id);
end;
$$;

-- KADEH NAVEGAÇÃO INDOOR (Empreendimentos de Homens Negros Mais Admirados), excluída a pedido da administração em 07/12/2026.
-- Os votos já registrados continuam em mm_votos. Para desfazer: excluido = false e publicado = true.
update public.mm_voto_concorrentes set excluido = true, publicado = false
where id = 'b32d2e49-cb00-497b-b34c-97cee15901c7';

commit;
