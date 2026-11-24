import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { notFound } from 'next/navigation';
import HouseholdTabs from '@/components/HouseholdTabs';
import EmptyState from '@/components/EmptyState';
import { loadHouseholdContext } from '@/lib/context';
import { can } from '@/lib/permissions';
import { householdIdSchema } from '@/lib/validation';

export const dynamic = 'force-dynamic';

type Audit = { id: string; action: string; created_at: string; actor_id: string | null };

export default async function AuditPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ q?: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!householdIdSchema.safeParse(id).success) notFound();
  const { q: raw } = await searchParams;
  const q = (raw ?? '').trim().slice(0, 60);
  const t = await getTranslations();
  const { supabase, members, myRole, overrides } = await loadHouseholdContext(locale, id);
  if (!can(myRole, 'members', 'admin', overrides)) notFound();

  let query = supabase.from('audit_events').select('id, action, created_at, actor_id')
    .eq('household_id', id).order('created_at', { ascending: false }).limit(100);
  if (q.length >= 2) query = query.ilike('action', `%${q}%`);
  const { data } = await query;
  const rows = (data ?? []) as Audit[];
  const nameOf = (uid: string | null) => members.find((m) => m.user_id === uid)?.display_name ?? '—';
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' });
  const label = (a: string) => t.has(`hogar.events.${a.replace('.', '_')}`)
    ? t(`hogar.events.${a.replace('.', '_')}`) : t('hogar.events.other');

  return (
    <>
      <HouseholdTabs id={id} current="miembros" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('audit.title')}</h1>
        <form action={`/${locale}/hogar/${id}/auditoria`} method="get" className="inline search-form">
          <label className="flex-fill">{t('audit.search')}<input name="q" defaultValue={q} maxLength={60} /></label>
          <button type="submit" className="button small">{t('audit.filter')}</button>
        </form>
        {rows.length === 0 ? <EmptyState text={t('audit.empty')} /> : (
          <ul className="list">
            {rows.map((r) => (
              <li key={r.id}>
                <strong>{label(r.action)}</strong>
                <small>{nameOf(r.actor_id)} · {fmt.format(new Date(r.created_at))}</small>
              </li>
            ))}
          </ul>
        )}
        <p><Link href={`/hogar/${id}/miembros`}>{t('audit.back')}</Link></p>
      </section>
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('audit.title') };
}
