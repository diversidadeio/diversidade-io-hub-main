-- Lista de votantes por concorrente no painel administrativo.
-- A consulta filtra evento e concorrente e ordena do voto mais recente para o mais antigo.
-- Sem este índice, o banco percorre todos os votos do evento e excede o tempo limite.
create index if not exists mm_votos_concorrente_idx
  on public.mm_votos (evento_id, concorrente_id, criado_em desc, id desc);
