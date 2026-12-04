CREATE OR REPLACE FUNCTION public.mm_revisar_negocio(p_id uuid, p_status text, p_motivo text, p_status_anterior text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_motivo TEXT := btrim(coalesce(p_motivo, ''));
  v        public.mm_negocios%ROWTYPE;
BEGIN
  IF NOT public.is_system_admin() THEN
    RAISE EXCEPTION 'Acesso restrito à administração.' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('pendente', 'validado', 'indeferido') THEN
    RAISE EXCEPTION 'Situação inválida.';
  END IF;
  IF p_status = 'indeferido' AND v_motivo = '' THEN
    RAISE EXCEPTION 'Informe o motivo do indeferimento.';
  END IF;
  IF length(v_motivo) > 350 THEN
    RAISE EXCEPTION 'Use até 350 caracteres no motivo.';
  END IF;

  SELECT * INTO v FROM public.mm_negocios WHERE id = p_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Negócio não encontrado.';
  END IF;
  IF v.status IS DISTINCT FROM p_status_anterior THEN
    RAISE EXCEPTION 'Este negócio foi atualizado em outra tela. Atualize a página e tente novamente.';
  END IF;

  IF p_status = 'validado' THEN
    IF EXISTS (
      SELECT 1 FROM public.mm_negocios o
      WHERE o.id <> v.id
        AND o.evento_id = v.evento_id
        AND o.status = 'validado'
        AND o.cnpj_vendedor = v.cnpj_vendedor
        AND o.numero_nota = v.numero_nota
        AND o.serie_nota = v.serie_nota
        AND (o.cnpj_comprador <> v.cnpj_comprador OR o.data_emissao <> v.data_emissao OR o.valor_centavos <> v.valor_centavos)
    ) THEN
      RAISE EXCEPTION 'Já existe uma nota validada com o mesmo número e série, mas com dados diferentes.';
    END IF;
  END IF;

  UPDATE public.mm_negocios
     SET status       = p_status,
         motivo       = CASE WHEN p_status = 'indeferido' THEN v_motivo ELSE '' END,
         revisado_por = coalesce(auth.jwt() ->> 'email', ''),
         revisado_em  = now()
   WHERE id = p_id;

  RETURN jsonb_build_object('ok', TRUE);
END;
$function$;
