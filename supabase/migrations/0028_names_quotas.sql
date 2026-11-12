-- Sin hogares duplicados (mismo nombre, mismo propietario) y cuota de documentos por hogar
-- (el alojamiento es gratuito: 40 documentos activos y 100 MB por hogar).
create or replace function public.create_household(p_name text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
  v_name text := trim(p_name);
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if v_name is null or char_length(v_name) not between 1 and 80 then
    raise exception 'invalid name';
  end if;
  if exists (select 1 from public.households h where h.owner_id = auth.uid() and lower(h.name) = lower(v_name)) then
    raise exception 'duplicate name';
  end if;

  insert into public.households (name, owner_id) values (v_name, auth.uid()) returning id into v_id;
  insert into public.household_members (household_id, user_id, role) values (v_id, auth.uid(), 'owner');
  insert into public.audit_events (household_id, actor_id, action, resource, resource_id)
  values (v_id, auth.uid(), 'household.created', 'household', v_id);
  return v_id;
end;
$$;

create or replace function public.create_document(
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
  if (select count(*) from public.documents where household_id = p_household and status = 'active') >= 40
     or (select coalesce(sum(size_bytes), 0) from public.documents where household_id = p_household and status = 'active') + p_size > 104857600 then
    raise exception 'quota exceeded';
  end if;
  insert into public.documents (id, household_id, title, category, storage_path, mime, size_bytes, visibility, expires_on, uploaded_by)
  values (p_id, p_household, v_title, p_category, p_household::text || '/' || p_id::text, p_mime, p_size, p_visibility, p_expires_on, auth.uid());
  perform public.log_audit(p_household, 'document.created', 'document', p_id);
  return p_id;
end;
$$;
