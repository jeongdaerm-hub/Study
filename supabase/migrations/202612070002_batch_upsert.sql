-- 기록 여러 개를 한 번에 보내기 (처음 가족에 합칠 때 빠르게). 각 항목은 upsert_item 과 같은 규칙(버전 검사)
create or replace function public.upsert_items(p_items jsonb)
returns table (collection text, id text, status text, rev bigint, seq bigint, data jsonb, deleted boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare it jsonb; r record;
begin
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) > 200 then raise exception 'bad_batch'; end if;
  for it in select value from jsonb_array_elements(p_items) loop
    select * into r from public.upsert_item(
      it->>'collection',
      it->>'id',
      case when it->'data' is null or it->'data' = 'null'::jsonb then null else it->'data' end,
      coalesce((it->>'deleted')::boolean, false),
      coalesce((it->>'base_rev')::bigint, 0));
    collection := it->>'collection'; id := it->>'id';
    status := r.status; rev := r.rev; seq := r.seq; data := r.data; deleted := r.deleted;
    return next;
  end loop;
end $$;

revoke all on function public.upsert_items(jsonb) from public, anon;
grant execute on function public.upsert_items(jsonb) to authenticated;
