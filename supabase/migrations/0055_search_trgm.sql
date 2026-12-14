-- PERF-04: índices trigram para la búsqueda (`ilike '%texto%'`) sin recorrer las tablas enteras.
create extension if not exists pg_trgm;

create index if not exists events_title_trgm on public.events using gin (title gin_trgm_ops);
create index if not exists tasks_title_trgm on public.tasks using gin (title gin_trgm_ops);
create index if not exists shopping_items_name_trgm on public.shopping_items using gin (name gin_trgm_ops);
create index if not exists chat_messages_body_trgm on public.chat_messages using gin (body gin_trgm_ops);
