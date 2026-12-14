import Toast from '@/components/Toast';
import { cookies } from 'next/headers';
import { siteOrigin } from '@/lib/site-url';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { Link, redirect } from '@/i18n/navigation';
import { ERROR_CODES, INFO_CODES, pick } from '@/lib/messages';
import { ACTIONS, MODULES, can, type Role } from '@/lib/permissions';
import { createClient } from '@/lib/supabase/server';
import { householdIdSchema } from '@/lib/validation';
import { calendarDateFormat, dateFormat, dateTimeFormat } from '@/lib/format';
import ShareInvite from '@/components/ShareInvite';
import HashDetails from '@/components/HashDetails';
import HouseholdTabs from '@/components/HouseholdTabs';
import QuickDate from '@/components/QuickDate';
import { quickLabels } from '@/lib/quick-labels';
import {
  addManagedProfile, archiveManagedProfile, changeExpiry, changeRole, createInvitation, createLinkCode, acceptLinkCode, setLinkStatus,
  leaveHousehold, revokeInvitation, revokeMember, setOverride, transferOwnership,
} from '../../actions';

type Member = {
  user_id: string; role: Role; status: string; expires_at: string | null;
  profiles: { display_name: string } | null;
};
type Invite = { id: string; role: Role; expires_at: string; member_expires_at: string | null };
type Managed = { id: string; name: string; kind: 'child' | 'dependent'; birth_date: string | null };
type Override = { user_id: string; module: string; action: string; allowed: boolean };
type Audit = { id: string; action: string; created_at: string; actor_id: string | null };

const ASSIGNABLE: Role[] = ['administrator', 'adult', 'teen', 'viewer', 'caregiver_guest'];

export default async function HouseholdPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<{ error?: string; info?: string }>;
}) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  if (!householdIdSchema.safeParse(id).success) notFound();
  const { error, info } = await searchParams;
  const t = await getTranslations();
  const ql = quickLabels(t);

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return redirect({ href: '/login', locale });
  const me = auth.user.id;

  // Hogar y miembros en paralelo; el resto depende del rol, así que se agrupa después.
  const [{ data: household }, { data: memberRows }] = await Promise.all([
    supabase.from('households').select('id, name, timezone').eq('id', id).maybeSingle(),
    supabase.from('household_members').select('user_id, role, status, expires_at, profiles(display_name)')
      .eq('household_id', id).eq('status', 'active').order('joined_at'),
  ]);
  if (!household) notFound(); // sin acceso o inexistente: no se distingue
  const tz = (household.timezone as string | null) ?? 'Europe/Madrid';
  const fmt = dateTimeFormat(locale, tz);
  const fmtDay = dateFormat(locale, tz);
  const fmtBirth = calendarDateFormat(locale);

  const members = (memberRows ?? []) as unknown as Member[];
  const mine = members.find((m) => m.user_id === me);
  const myRole = (mine?.role ?? null) as Role | null;
  const isAdmin = can(myRole, 'members', 'admin');
  const canViewMembers = can(myRole, 'members', 'view');

  const [inviteRes, managedRes, ovRes, auditRes, linkRes] = await Promise.all([
    isAdmin
      ? supabase.from('invitations').select('id, role, expires_at, member_expires_at')
          .eq('household_id', id).is('accepted_at', null).is('revoked_at', null)
          .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false })
      : Promise.resolve({ data: [] }),
    canViewMembers
      ? supabase.from('managed_profiles').select('id, name, kind, birth_date')
          .eq('household_id', id).is('archived_at', null).order('created_at')
      : Promise.resolve({ data: [] }),
    isAdmin
      ? supabase.from('member_permission_overrides').select('user_id, module, action, allowed').eq('household_id', id)
      : Promise.resolve({ data: [] }),
    isAdmin
      ? supabase.from('audit_events').select('id, action, created_at, actor_id')
          .eq('household_id', id).order('created_at', { ascending: false }).limit(10)
      : Promise.resolve({ data: [] }),
    isAdmin ? supabase.rpc('my_links', { p_household: id }) : Promise.resolve({ data: [] }),
  ]);
  const invites = (inviteRes.data ?? []) as unknown as Invite[];
  const managed = (managedRes.data ?? []) as unknown as Managed[];
  const overrides = (ovRes.data ?? []) as unknown as Override[];
  const audit = (auditRes.data ?? []) as unknown as Audit[];
  const links = (linkRes.data ?? []) as unknown as Array<{ link_id: string; status: string; other_name: string }>;
  const nameOf = (uid: string | null) => members.find((m) => m.user_id === uid)?.profiles?.display_name ?? '—';

  const [cookieJar, originResolved] = await Promise.all([cookies(), siteOrigin()]);
  const linkCode = info === 'link_code_created' ? cookieJar.get('nido_link')?.value : undefined;

  // Código recién creado (cookie de vida corta; se muestra una vez).
  const code = info === 'invitation_created' ? cookieJar.get('nido_invite')?.value : undefined;
  const origin = originResolved ?? 'http://localhost:3000';

  const err = pick(ERROR_CODES, error);
  const inf = pick(INFO_CODES, info);
  const canManage = (target: Member) =>
    isAdmin && target.user_id !== me && target.role !== 'owner' && !(myRole === 'administrator' && target.role === 'administrator');
  const assignable = ASSIGNABLE.filter((r) => r !== 'administrator' || myRole === 'owner');
  // Una acción de auditoría nueva sin traducir nunca debe enseñarse en bruto (p. ej. «income.status»).
  const eventLabel = (a: string) => (t.has(`hogar.events.${a.replace('.', '_')}`) ? t(`hogar.events.${a.replace('.', '_')}`) : t('hogar.events.other'));

  return (
    <>
      <HouseholdTabs id={id} current="miembros" role={myRole} />
      <section className="card">
        <h1>{t('tabs.miembros')}</h1>
        {myRole && <p><span className="badge">{t(`panel.role.${myRole}`)}</span></p>}
        {err && <Toast kind="error" text={t(`errors.${err}`)} close={t('app.close')} />}
        {inf && <Toast kind="info" text={t(`messages.${inf}`)} close={t('app.close')} />}
        {code && isAdmin && (
          <div className="codebox" role="status">
            <strong>{t('hogar.invite.codeTitle')}</strong>
            <code>{code}</code>
            <small>{t('hogar.invite.codeHelp')}</small>
            <small>{origin}/{locale}/unirse?codigo={code}</small>
            <ShareInvite
              url={`${origin}/${locale}/unirse?codigo=${code}`}
              message={t('hogar.invite.shareMessage', { name: household.name })}
              labels={{ whatsapp: t('hogar.invite.whatsapp'), share: t('hogar.invite.share'), copy: t('hogar.invite.copyLink'), copied: t('hogar.invite.copied') }}
            />
          </div>
        )}
      </section>

      <section className="card">
        <h2>{t('hogar.membersList')}</h2>
        <ul className="list">
          {members.map((m) => {
            const ov = overrides.filter((o) => o.user_id === m.user_id);
            return (
              <li key={m.user_id}>
                <div>
                  <strong>{m.profiles?.display_name ?? '—'}</strong>{m.user_id === me && ` (${t('hogar.you')})`}{' '}
                  <span className="badge">{t(`panel.role.${m.role}`)}</span>
                  {m.expires_at && <small> · {t('hogar.expiresOn', { date: fmtDay.format(new Date(m.expires_at)) })}</small>}
                </div>
                {ov.length > 0 && (
                  <small>{t('hogar.permissions.extra')}: {ov.map((o) =>
                    `${o.allowed ? '+' : '−'} ${t(`hogar.modules.${o.module}`)}/${t(`hogar.actions.${o.action}`)}`).join(', ')}</small>
                )}
                {canManage(m) && (
                  <details>
                    <summary>{t('hogar.manage')}</summary>
                    <form action={changeRole} className="inline">
                      <input type="hidden" name="household" value={id} /><input type="hidden" name="user" value={m.user_id} />
                      <select name="role" defaultValue={m.role} aria-label={t('hogar.invite.role')}>
                        {assignable.map((r) => <option key={r} value={r}>{t(`panel.role.${r}`)}</option>)}
                      </select>
                      <button className="button small" type="submit">{t('hogar.member.changeRole')}</button>
                    </form>
                    <form action={changeExpiry} className="inline">
                      <input type="hidden" name="household" value={id} /><input type="hidden" name="user" value={m.user_id} />
                      <input type="date" name="expiresOn" aria-label={t('hogar.member.setExpiry')} />
                      <button className="button small" type="submit">{t('hogar.member.setExpiry')}</button>
                    </form>
                    <form action={setOverride} className="inline">
                      <input type="hidden" name="household" value={id} /><input type="hidden" name="user" value={m.user_id} />
                      <select name="module" aria-label={t('hogar.permissions.module')}>
                        {MODULES.filter((x) => x !== 'settings' && (m.role !== 'caregiver_guest' || !['expenses', 'income', 'contracts', 'members'].includes(x)))
                          .map((x) => <option key={x} value={x}>{t(`hogar.modules.${x}`)}</option>)}
                      </select>
                      <select name="action" aria-label={t('hogar.permissions.action')}>
                        {ACTIONS.filter((a) => a !== 'admin').map((a) => <option key={a} value={a}>{t(`hogar.actions.${a}`)}</option>)}
                      </select>
                      <select name="mode" aria-label={t('hogar.permissions.mode')}>
                        <option value="grant">{t('hogar.permissions.grant')}</option>
                        <option value="deny">{t('hogar.permissions.deny')}</option>
                        <option value="clear">{t('hogar.permissions.clear')}</option>
                      </select>
                      <button className="button small" type="submit">{t('hogar.permissions.apply')}</button>
                    </form>
                    {myRole === 'owner' && (m.role === 'adult' || m.role === 'administrator') && (
                      <form action={transferOwnership} className="inline">
                        <input type="hidden" name="household" value={id} /><input type="hidden" name="user" value={m.user_id} />
                        <small>{t('hogar.member.transferHelp')}</small>
                        <button className="button small danger" type="submit">{t('hogar.member.transfer')}</button>
                      </form>
                    )}
                    <form action={revokeMember} className="inline">
                      <input type="hidden" name="household" value={id} /><input type="hidden" name="user" value={m.user_id} />
                      <button data-confirm={t('confirm.sure')} className="button small danger" type="submit">{t('hogar.member.revoke')}</button>
                    </form>
                  </details>
                )}
              </li>
            );
          })}
        </ul>
        {myRole && myRole !== 'owner' && (
          <form action={leaveHousehold}>
            <input type="hidden" name="household" value={id} />
            <button data-confirm={t('confirm.sure')} className="link" type="submit">{t('hogar.member.leave')}</button>
          </form>
        )}
        <p>
          <a className="button small" href={`/api/hogar/${id}/export`} download>{t('hogar.export.download')}</a>
          <br /><small>{t('hogar.export.help')}</small>
        </p>
      </section>

      {isAdmin && (
        <section className="card">
          <HashDetails id="invitar" className="section"><summary>{t('hogar.invite.title')}</summary>
          <form action={createInvitation}>
            <input type="hidden" name="household" value={id} />
            <label>{t('hogar.invite.role')}
              <select name="role" defaultValue="adult">
                {assignable.map((r) => <option key={r} value={r}>{t(`panel.role.${r}`)}</option>)}
              </select>
            </label>
            <QuickDate name="expiresOn" direction="expiry" label={t('hogar.invite.memberExpires')} labels={ql} />
            <details>
              <summary>{t('hogar.invite.moreOptions')}</summary>
              <label>{t('hogar.invite.validHours')}
                <input name="hours" type="number" min={1} max={720} defaultValue={72} />
              </label>
            </details>
            <button className="button" type="submit">{t('hogar.invite.create')}</button>
          </form>
          <h3>{t('hogar.invite.pending')}</h3>
          {invites.length === 0 ? <p>{t('hogar.invite.none')}</p> : (
            <ul className="list">
              {invites.map((i) => (
                <li key={i.id}>
                  <span className="badge">{t(`panel.role.${i.role}`)}</span>{' '}
                  <small>{t('hogar.invite.expires', { date: fmt.format(new Date(i.expires_at)) })}</small>
                  <form action={revokeInvitation} className="inline">
                    <input type="hidden" name="household" value={id} /><input type="hidden" name="id" value={i.id} />
                    <button data-confirm={t('confirm.sure')} className="button small danger" type="submit">{t('hogar.invite.revoke')}</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </HashDetails>
        </section>
      )}

      {isAdmin && (
        <section className="card">
          <HashDetails id="vincular" className="section"><summary>{t('links.title')}</summary>
          <p><small>{t('links.help')}</small></p>
          {linkCode && (
            <div className="codebox" role="status">
              <strong>{t('links.codeTitle')}</strong>
              <code>{linkCode}</code>
              <small>{t('links.codeHelp')}</small>
            </div>
          )}
          {links.length > 0 && (
            <ul className="list">
              {links.map((l) => (
                <li key={l.link_id}>
                  <strong>{l.other_name}</strong> <span className="badge">{t(`links.status.${l.status}`)}</span>
                  <form action={setLinkStatus} className="inline">
                    <input type="hidden" name="household" value={id} /><input type="hidden" name="id" value={l.link_id} />
                    {l.status === 'active'
                      ? <button className="button small" name="status" value="paused" type="submit">{t('links.pause')}</button>
                      : <button className="button small" name="status" value="active" type="submit">{t('links.resume')}</button>}
                    <button data-confirm={t('confirm.sure')} className="button small danger" name="status" value="ended" type="submit">{t('links.end')}</button>
                  </form>
                </li>
              ))}
            </ul>
          )}
          <form action={createLinkCode} className="inline">
            <input type="hidden" name="household" value={id} />
            <button className="button small" type="submit">{t('links.create')}</button>
          </form>
          <form action={acceptLinkCode}>
            <input type="hidden" name="household" value={id} />
            <label>{t('links.enter')}<input name="code" required minLength={8} maxLength={20} autoComplete="off" /></label>
            <button className="button small" type="submit">{t('links.accept')}</button>
          </form>
        </HashDetails>
        </section>
      )}

      {can(myRole, 'members', 'view') && (
        <section className="card">
          <h2>{t('hogar.profiles.title')}</h2>
          {managed.length === 0 ? <p>{t('hogar.profiles.empty')}</p> : (
            <ul className="list">
              {managed.map((p) => (
                <li key={p.id}>
                  <strong>{p.name}</strong> <span className="badge">{t(`hogar.profiles.${p.kind}`)}</span>
                  {p.birth_date && <small> · {fmtBirth.format(new Date(`${p.birth_date}T12:00:00Z`))}</small>}
                  {can(myRole, 'members', 'edit') && (
                    <form action={archiveManagedProfile} className="inline">
                      <input type="hidden" name="household" value={id} /><input type="hidden" name="id" value={p.id} />
                      <button data-confirm={t('confirm.sure')} className="button small danger" type="submit">{t('hogar.profiles.archive')}</button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
          {can(myRole, 'members', 'create') && (
            <HashDetails id="nuevo-perfil" className="section"><summary>{t('hogar.profiles.add')}</summary>
            <form action={addManagedProfile}>
              <input type="hidden" name="household" value={id} />
              <label>{t('hogar.profiles.name')}<input name="name" required maxLength={80} /></label>
              <label>{t('hogar.profiles.kind')}
                <select name="kind"><option value="child">{t('hogar.profiles.child')}</option><option value="dependent">{t('hogar.profiles.dependent')}</option></select>
              </label>
              <label>{t('hogar.profiles.birth')}<input name="birthDate" type="date" max={new Date().toISOString().slice(0, 10)} /></label>
              <button className="button" type="submit">{t('hogar.profiles.add')}</button>
            </form>
            </HashDetails>
          )}
        </section>
      )}

      {isAdmin && (
        <section className="card">
          <h2>{t('hogar.activity.title')}</h2>
          <p><Link href={`/hogar/${id}/auditoria`}>{t('audit.open')}</Link></p>
          {audit.length === 0 ? <p>{t('hogar.activity.empty')}</p> : (
            <ul className="list">
              {audit.map((a) => (
                <li key={a.id}>{eventLabel(a.action)} <small>· {nameOf(a.actor_id)} · {fmt.format(new Date(a.created_at))}</small></li>
              ))}
            </ul>
          )}
        </section>
      )}
    </>
  );
}

export const dynamic = 'force-dynamic';

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('tabs.miembros') };
}
