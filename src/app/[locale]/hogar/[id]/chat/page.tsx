import Toast from '@/components/Toast';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import AutoRefresh from '@/components/AutoRefresh';
import HouseholdTabs from '@/components/HouseholdTabs';
import { Link } from '@/i18n/navigation';
import { loadHouseholdContext } from '@/lib/context';
import { ERROR_CODES, pick } from '@/lib/messages';
import { can } from '@/lib/permissions';
import { deleteMessage, sendMessage } from '../../planner-actions';

export const dynamic = 'force-dynamic';
type Msg = { id: string; sender_id: string | null; body: string; created_at: string; deleted_at: string | null };

export default async function ChatPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const { supabase, me, members, myRole, overrides, household, tz } = await loadHouseholdContext(locale, id);
  const canView = can(myRole, 'chat', 'view', overrides);
  const canSend = can(myRole, 'chat', 'create', overrides);
  const canModerate = can(myRole, 'chat', 'edit', overrides);
  const { data } = canView
    ? await supabase.from('chat_messages').select('id, sender_id, body, created_at, deleted_at').eq('household_id', id).order('created_at', { ascending: false }).limit(100)
    : { data: [] };
  const msgs = ((data ?? []) as Msg[]).reverse();
  if (canView) await supabase.rpc('mark_chat_read', { p_household: id });
  const name = (u: string | null) => members.find((m) => m.user_id === u)?.display_name ?? '—';
  const fmt = new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short', timeZone: tz });
  const err = pick(ERROR_CODES, sp.error);

  return (
    <>
      <p className="backlink"><Link href="/panel">← {t('hogar.back')}</Link></p>
      <HouseholdTabs id={id} current="chat" role={myRole} overrides={overrides} />
      {canView && <AutoRefresh seconds={8} />}
      <section className="card">
        <h1>{t('chat.title')}</h1>
        <p className="sub">{household.name}</p>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {msgs.length === 0 ? <p>{t('chat.none')}</p> : (
          <ul className="chat" aria-live="polite">
            {msgs.map((m) => (
              <li key={m.id} className={m.sender_id === me ? 'mine' : undefined}>
                <small>{m.sender_id === me ? t('chat.you') : name(m.sender_id)} · {fmt.format(new Date(m.created_at))}</small>
                {m.deleted_at ? <em>{t('chat.deleted')}</em> : <p>{m.body}</p>}
                {!m.deleted_at && (m.sender_id === me || canModerate) && (
                  <form action={deleteMessage} className="inline">
                    <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="chat" /><input type="hidden" name="id" value={m.id} />
                    <button className="link" type="submit">{t('chat.delete')}</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        {canSend ? (
          <form action={sendMessage} className="inline">
            <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="chat" />
            <input name="body" placeholder={t('chat.placeholder')} aria-label={t('chat.placeholder')} required maxLength={2000} autoComplete="off" style={{ flex: 1, minWidth: 0 }} />
            <button className="button" type="submit">{t('chat.send')}</button>
          </form>
        ) : <p><small>{t('chat.readOnly')}</small></p>}
      </section>
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('chat.title') };
}
