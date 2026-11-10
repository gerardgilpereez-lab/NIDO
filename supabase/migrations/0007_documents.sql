-- Fase 6: documentos. Archivos en Supabase Storage (bucket privado «documents», ruta <hogar>/<id>).
-- Metadatos en tabla; escritura solo por funciones; lectura de archivos solo con permiso y por URL firmada corta.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png', 'image/webp',
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do nothing;

create table public.documents (
  id uuid primary key,
  household_id uuid not null references public.households (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  category text not null default 'other' check (category in ('identity', 'medical', 'school', 'insurance', 'home', 'finance', 'other')),
  storage_path text not null unique,
  mime text not null,
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 10485760),
  visibility text not null default 'household' check (visibility in ('household', 'private')),
  expires_on date,
  status text not null default 'active' check (status in ('active', 'deleted')),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (storage_path = household_id::text || '/' || id::text)
);
create index documents_household_idx on public.documents (household_id, status, created_at desc);

create function public.create_document(
  p_household uuid, p_id uuid, p_title text, p_category text, p_mime text, p_size bigint, p_visibility text, p_expires_on date
) returns uuid language plpgsql security definer set search_path = public as $$
declare v_title text := trim(p_title);
begin
  if auth.uid() is null or not public.has_permission(p_household, 'documents', 'create') then raise exception 'forbidden'; end if;
  if v_title is null or char_length(v_title) not between 1 and 120 then raise exception 'invalid text'; end if;
  if p_category not in ('identity', 'medical', 'school', 'insurance', 'home', 'finance', 'other')
     or p_visibility not in ('household', 'private') or p_id is null then raise exception 'invalid input'; end if;
  if p_mime not in ('application/pdf', 'image/jpeg', 'image/png', 'image/webp',
                    'application/vnd.openxmlformats-officedocument.wordprocessingml.document') then
    raise exception 'invalid file';
  end if;
  if p_size is null or p_size <= 0 or p_size > 10485760 then raise exception 'invalid file'; end if;
  insert into public.documents (id, household_id, title, category, storage_path, mime, size_bytes, visibility, expires_on, uploaded_by)
  values (p_id, p_household, v_title, p_category, p_household::text || '/' || p_id::text, p_mime, p_size, p_visibility, p_expires_on, auth.uid());
  perform public.log_audit(p_household, 'document.created', 'document', p_id);
  return p_id;
end;
$$;

create function public.delete_document(p_doc uuid)
returns void language plpgsql security definer set search_path = public as $$
declare d public.documents;
begin
  select * into d from public.documents where id = p_doc for update;
  if not found or d.status <> 'active' or not public.has_permission(d.household_id, 'documents', 'view')
     or not (d.uploaded_by = auth.uid() or (d.visibility = 'household' and public.has_permission(d.household_id, 'documents', 'edit'))) then
    raise exception 'forbidden';
  end if;
  update public.documents set status = 'deleted' where id = p_doc;
  perform public.log_audit(d.household_id, 'document.deleted', 'document', p_doc);
end;
$$;

-- Puede el usuario actual leer los metadatos de este documento (sin comprobar la acción concreta)?
create function public.can_read_document(d public.documents)
returns boolean language sql stable security definer set search_path = public as $$
  select d.status = 'active'
     and public.has_permission(d.household_id, 'documents', 'view')
     and (d.visibility = 'household' or d.uploaded_by = auth.uid());
$$;

-- Hogar al que pertenece una ruta de archivo (null si no tiene el formato <uuid>/<uuid>).
create function public.doc_path_household(p_name text)
returns uuid language sql immutable set search_path = public as $$
  select case when p_name ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(p_name, '/', 1)::uuid end;
$$;

revoke all on function public.create_document(uuid, uuid, text, text, text, bigint, text, date), public.delete_document(uuid) from public, anon;
grant execute on function public.create_document(uuid, uuid, text, text, text, bigint, text, date), public.delete_document(uuid) to authenticated;
-- Estado del archivo respecto a su registro, evaluado sin RLS (las políticas de storage no deben depender de lo que el usuario puede ver).
-- 'none' = sin registro (subida huérfana); 'active'; 'deleted_ok' = retirado y el usuario puede borrar el archivo; 'other'.
create function public.doc_file_state(p_name text)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((
    select case when d.status = 'active' then 'active'
                when d.uploaded_by = auth.uid() or public.has_permission(d.household_id, 'documents', 'edit') then 'deleted_ok'
                else 'other' end
    from public.documents d where d.storage_path = p_name), 'none');
$$;

revoke all on function public.can_read_document(public.documents), public.doc_path_household(text), public.doc_file_state(text) from public, anon;
grant execute on function public.can_read_document(public.documents), public.doc_path_household(text), public.doc_file_state(text) to authenticated;

alter table public.documents enable row level security;
create policy documents_select on public.documents for select using (public.can_read_document(documents));

-- Storage: subir solo a la carpeta de tu hogar con permiso de crear; descargar con permiso de descargar;
-- borrar el archivo solo si el documento fue retirado (o si la subida quedó huérfana, por quien la subió).
-- Para poder borrar hay que poder ver, por eso la lectura incluye esos dos casos.
create policy documents_storage_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and public.doc_path_household(name) is not null
              and public.has_permission(public.doc_path_household(name), 'documents', 'create'));
create policy documents_storage_select on storage.objects for select to authenticated
  using (bucket_id = 'documents' and (
    exists (select 1 from public.documents d
            where d.storage_path = name and public.can_read_document(d) and public.has_permission(d.household_id, 'documents', 'download'))
    or (owner = auth.uid() and public.doc_file_state(name) = 'none')
    or public.doc_file_state(name) = 'deleted_ok'));
create policy documents_storage_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and (
    public.doc_file_state(name) = 'deleted_ok' or (owner = auth.uid() and public.doc_file_state(name) = 'none')));
