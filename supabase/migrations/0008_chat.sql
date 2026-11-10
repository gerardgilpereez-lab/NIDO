-- Fase 7: chat del hogar (un canal por hogar). Escritura solo por funciones; lectura por RLS con el permiso `chat`.
create table public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  household_id uuid not null references public.households (id) on delete cascade,
  sender_id uuid references public.profiles (id) on delete set null,
  body text not null check (char_length(body) <= 2000),
  created_at timestamptz not null default now(),
  deleted_at timestamptz
);
create index chat_messages_idx on public.chat_messages (household_id, created_at desc);

create table public.chat_reads (
  household_id uuid not null references public.households (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (household_id, user_id)
);

create function public.send_message(p_household uuid, p_body text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_body text := trim(p_body);
begin
  if auth.uid() is null or not public.has_permission(p_household, 'chat', 'create') then raise exception 'forbidden'; end if;
  if v_body is null or char_length(v_body) not between 1 and 2000 then raise exception 'invalid text'; end if;
  if (select count(*) from public.chat_messages
       where household_id = p_household and sender_id = auth.uid() and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'rate limit';
  end if;
  insert into public.chat_messages (household_id, sender_id, body) values (p_household, auth.uid(), v_body) returning id into v_id;
  return v_id;
end;
$$;

create function public.delete_message(p_message uuid)
returns void language plpgsql security definer set search_path = public as $$
declare m public.chat_messages;
begin
  select * into m from public.chat_messages where id = p_message for update;
  if not found or m.deleted_at is not null or not public.has_permission(m.household_id, 'chat', 'view')
     or not (m.sender_id = auth.uid() or public.has_permission(m.household_id, 'chat', 'edit')) then
    raise exception 'forbidden';
  end if;
  update public.chat_messages set body = '', deleted_at = now() where id = p_message;
  perform public.log_audit(m.household_id, 'chat.message_deleted', 'chat_message', p_message);
end;
$$;

create function public.mark_chat_read(p_household uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or not public.has_permission(p_household, 'chat', 'view') then raise exception 'forbidden'; end if;
  insert into public.chat_reads (household_id, user_id, last_read_at) values (p_household, auth.uid(), now())
  on conflict (household_id, user_id) do update set last_read_at = now();
end;
$$;

create function public.unread_chat_count(p_household uuid)
returns int language sql stable security definer set search_path = public as $$
  select case when public.has_permission(p_household, 'chat', 'view') then (
    select count(*)::int from public.chat_messages m
     where m.household_id = p_household and m.deleted_at is null and m.sender_id is distinct from auth.uid()
       and m.created_at > coalesce((select r.last_read_at from public.chat_reads r where r.household_id = p_household and r.user_id = auth.uid()), '-infinity'))
  else 0 end;
$$;

revoke all on function public.send_message(uuid, text), public.delete_message(uuid), public.mark_chat_read(uuid), public.unread_chat_count(uuid) from public, anon;
grant execute on function public.send_message(uuid, text), public.delete_message(uuid), public.mark_chat_read(uuid), public.unread_chat_count(uuid) to authenticated;

alter table public.chat_messages enable row level security;
alter table public.chat_reads enable row level security;
create policy chat_messages_select on public.chat_messages for select using (public.has_permission(household_id, 'chat', 'view'));
create policy chat_reads_select on public.chat_reads for select using (user_id = auth.uid());
