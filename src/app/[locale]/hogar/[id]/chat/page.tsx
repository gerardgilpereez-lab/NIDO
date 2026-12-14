import Toast from '@/components/Toast';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import ChatLive from '@/components/ChatLive';
import { InstantCreate } from '@/components/Instant';
import HouseholdTabs from '@/components/HouseholdTabs';
import EmptyState from '@/components/EmptyState';
import ChatScroll from '@/components/ChatScroll';
import { Link } from '@/i18n/navigation';
import { dayKeyOf } from '@/lib/dates';
import { loadHouseholdContext } from '@/lib/context';
import { ERROR_CODES, pick } from '@/lib/messages';
import { cursorList, isIsoCursor, uniqueBy } from '@/lib/pagination';
import { can } from '@/lib/permissions';
import { deleteMessage, sendMessage } from '../../planner-actions';

export const dynamic = 'force-dynamic';
type Msg = { id: string; sender_id: string | null; body: string; created_at: string; deleted_at: string | null };

export default async function ChatPage({
  params, searchParams,
}: { params: Promise<{ locale: string; id: string }>; searchParams: Promise<{ error?: string; antes?: string | string[] }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const sp = await searchParams;
  const t = await getTranslations();
  const { supabase, me, members, myRole, overrides, tz } = await loadHouseholdContext(locale, id);
  const canView = can(myRole, 'chat', 'view', overrides);
  const canSend = can(myRole, 'chat', 'create', overrides);
  const canModerate = can(myRole, 'chat', 'edit', overrides);
  // Cursor: cada `?antes=<created_at>` añade la página anterior (100 mensajes) a la ya visible.
  const cursors = cursorList(sp.antes).filter(isIsoCursor);
  const pageQuery = (before?: string) => {
    const q = supabase.from('chat_messages').select('id, sender_id, body, created_at, deleted_at')
      .eq('household_id', id).order('created_at', { ascending: false }).limit(100);
    return before ? q.lt('created_at', before) : q;
  };
  const pages = canView ? await Promise.all([pageQuery(), ...cursors.map((c) => pageQuery(c))]) : [];
  const msgs = uniqueBy(pages.flatMap((p) => (p.data ?? []) as Msg[]), (m) => m.id).reverse();
  const hasMore = pages.some((p) => (p.data?.length ?? 0) === 100);
  const moreParams = new URLSearchParams();
  for (const c of [...cursors, msgs[0]?.created_at].filter(Boolean) as string[]) moreParams.append('antes', c);
  const moreHref = `/hogar/${id}/chat?${moreParams.toString()}`;
  if (canView) await supabase.rpc('mark_chat_read', { p_household: id });
  const name = (u: string | null) => members.find((m) => m.user_id === u)?.display_name ?? '—';
  const time = new Intl.DateTimeFormat(locale, { timeStyle: 'short', timeZone: tz });
  const dayFmt = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz });
  const rel = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
  const todayKey = dayKeyOf(new Date(), tz);
  const dayLabel = (iso: string) => {
    const k = dayKeyOf(iso, tz);
    const diff = Math.round((Date.parse(k) - Date.parse(todayKey)) / 86400000);
    return diff >= -1 ? rel.format(diff, 'day') : dayFmt.format(new Date(iso));
  };
  const err = pick(ERROR_CODES, sp.error);

  return (
    <>
      <HouseholdTabs id={id} current="chat" role={myRole} overrides={overrides} />
      {canView && <ChatLive household={id} sig={(() => { const last = msgs[msgs.length - 1]; return last ? `${last.id}:${last.deleted_at ?? ''}` : ''; })()} />}
      <section className="card chat-card">
        <h1>{t('chat.title')}</h1>
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {msgs.length === 0 ? <EmptyState text={t('chat.none')} kind="chat" /> : (
          <ul className="chat" aria-live="polite">
            {msgs.map((m, i) => {
              const prev = msgs[i - 1];
              const newDay = !prev || dayKeyOf(prev.created_at, tz) !== dayKeyOf(m.created_at, tz);
              const mine = m.sender_id === me;
              const showName = !mine && (newDay || prev?.sender_id !== m.sender_id);
              return [
                newDay && <li key={`d-${m.id}`} className="chat-day"><span>{dayLabel(m.created_at)}</span></li>,
                <li key={m.id} className={`bubble${mine ? ' mine' : ''}`}>
                  {showName && <small className="chat-name">{name(m.sender_id)}</small>}
                  {m.deleted_at ? <em>{t('chat.deleted')}</em> : <p>{m.body}</p>}
                  <span className="chat-foot">
                    <time dateTime={m.created_at}>{time.format(new Date(m.created_at))}</time>
                    {!m.deleted_at && (mine || canModerate) && (
                      <form action={deleteMessage}>
                        <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="chat" /><input type="hidden" name="id" value={m.id} />
                        <button className="chat-del" type="submit" data-confirm={t('confirm.sure')} aria-label={t('chat.delete')} title={t('chat.delete')}>
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 7h14M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" /></svg>
                        </button>
                      </form>
                    )}
                  </span>
                </li>,
              ];
            })}
          </ul>
        )}
        {hasMore && (
          <p className="inline quick"><Link className="button small ghost" href={moreHref}>{t('app.loadMore')}</Link></p>
        )}
        <ul className="chat chat-pending" id="pending-chat" />
        {canSend ? (
          <InstantCreate action={sendMessage} className="inline chat-compose" pendingInto="pending-chat" titleField="body" variant="bubble" scrollTo="chat-end" savingLabel={t('chat.sending')}>
            <input type="hidden" name="household" value={id} /><input type="hidden" name="section" value="chat" />
            <input name="body" placeholder={t('chat.placeholder')} aria-label={t('chat.placeholder')} required maxLength={2000} autoComplete="off" className="flex-fill" />
            <button className="button chat-send" type="submit" aria-label={t('chat.send')}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
            </button>
          </InstantCreate>
        ) : <p><small>{t('chat.readOnly')}</small></p>}
        <ChatScroll count={msgs.length} />
      </section>
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('chat.title') };
}
