import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';

export const dynamic = 'force-dynamic';

type Group = 'events' | 'tasks' | 'shopping' | 'chat';
type Result = { id: string; household: string; title: string; sub?: string; href: string; group: Group };

export default async function SearchPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { locale } = await params;
  setRequestLocale(locale);
  const { q: raw } = await searchParams;
  const q = (raw ?? '').trim().slice(0, 80);
  const t = await getTranslations();

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  if (!auth?.claims.sub) return redirect({ href: '/login', locale });

  const results: Result[] = [];
  let households = new Map<string, string>();

  if (q.length >= 2) {
    const like = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    const [{ data: hs }, { data: lists }] = await Promise.all([
      supabase.from('households').select('id, name'),
      supabase.from('shopping_lists').select('id, household_id, name, status').eq('status', 'active'),
    ]);
    households = new Map(((hs ?? []) as Array<{ id: string; name: string }>).map((h) => [h.id, h.name]));

    const listIds = ((lists ?? []) as Array<{ id: string }>).map((l) => l.id);
    const listHome = new Map(((lists ?? []) as Array<{ id: string; household_id: string }>).map((l) => [l.id, l.household_id]));

    const [events, tasks, shopping, chat] = await Promise.all([
      supabase.from('events').select('id, household_id, title, start_at').eq('status', 'active').ilike('title', like).limit(20),
      supabase.from('tasks').select('id, household_id, title, due_at')
        .in('status', ['pending', 'accepted', 'in_progress', 'done', 'rejected']).ilike('title', like).limit(20),
      listIds.length
        ? supabase.from('shopping_items').select('id, list_id, name, quantity, checked').ilike('name', like).in('list_id', listIds).limit(20)
        : Promise.resolve({ data: [] }),
      supabase.from('chat_messages').select('id, household_id, body, created_at').is('deleted_at', null).ilike('body', like).limit(20),
    ]);

    const nameOf = (id: string) => households.get(id) ?? '—';

    for (const e of (events.data ?? []) as Array<{ id: string; household_id: string; title: string; start_at: string | null }>) {
      results.push({ id: e.id, household: nameOf(e.household_id), title: e.title, sub: e.start_at ? new Date(e.start_at).toLocaleString(locale) : undefined, href: `/hogar/${e.household_id}/calendario`, group: 'events' });
    }
    for (const k of (tasks.data ?? []) as Array<{ id: string; household_id: string; title: string; due_at: string | null }>) {
      results.push({ id: k.id, household: nameOf(k.household_id), title: k.title, sub: k.due_at ? new Date(k.due_at).toLocaleString(locale) : undefined, href: `/hogar/${k.household_id}/tareas`, group: 'tasks' });
    }
    // Las listas también se encuentran por su nombre («compra» → «Compra Mercadona»).
    const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (const l of (lists ?? []) as Array<{ id: string; household_id: string; name: string; status: string }>) {
      if (l.status === 'active' && norm(l.name).includes(norm(q))) {
        results.push({ id: l.id, household: nameOf(l.household_id), title: l.name, href: `/hogar/${l.household_id}/compra`, group: 'shopping' });
      }
    }
    for (const s of (shopping.data ?? []) as Array<{ id: string; list_id: string; name: string; quantity: string | null }>) {
      const hid = listHome.get(s.list_id);
      if (!hid) continue;
      results.push({ id: s.id, household: nameOf(hid), title: s.name, sub: s.quantity ?? undefined, href: `/hogar/${hid}/compra`, group: 'shopping' });
    }
    for (const m of (chat.data ?? []) as Array<{ id: string; household_id: string; body: string }>) {
      results.push({ id: m.id, household: nameOf(m.household_id), title: m.body.slice(0, 120), href: `/hogar/${m.household_id}/chat`, group: 'chat' });
    }
  }

  const groups: Array<[Group, Result[]]> = [
    ['events', results.filter((r) => r.group === 'events')],
    ['tasks', results.filter((r) => r.group === 'tasks')],
    ['shopping', results.filter((r) => r.group === 'shopping')],
    ['chat', results.filter((r) => r.group === 'chat')],
  ];

  return (
    <section className="card">
      <h1>{t('search.title')}</h1>
      <p className="sub">{t('search.help')}</p>
      <form action="/buscar" method="get" className="inline search-form">
        <label className="flex-fill">{t('search.placeholder')}<input name="q" defaultValue={q} minLength={2} maxLength={80} placeholder={t('search.placeholder')} /></label>
        <button type="submit" className="button">{t('search.submit')}</button>
      </form>

      {q.length > 0 && q.length < 2 && <p role="status" className="info">{t('search.min')}</p>}
      {q.length >= 2 && results.length === 0 && <p className="empty-line">{t('search.empty')}</p>}
      {q.length >= 2 && results.length > 0 && (
        <div className="search-results">
          {groups.map(([group, items]) => items.length === 0 ? null : (
            <section key={group}>
              <h2>{t(`search.${group}`)} <span className="badge">{items.length}</span></h2>
              <ul className="list">
                {items.map((r) => (
                  <li key={`${r.group}-${r.id}`}>
                    <Link href={r.href}><strong>{r.title}</strong></Link>
                    <small>{r.household}{r.sub ? ` · ${r.sub}` : ''}</small>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </section>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('search.title') };
}
