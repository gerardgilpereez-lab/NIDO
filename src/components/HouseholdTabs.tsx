import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';
import { can, type Override, type Role } from '@/lib/permissions';
import { FEATURES } from '@/lib/features';
import MenuDetails from '@/components/MenuDetails';

const MORE_ICON = 'M5 12h.01M12 12h.01M19 12h.01';
const PRIMARY = 4; // en móvil: cuatro secciones fijas abajo y el resto dentro de «Más»

type Tab = 'hoy' | 'calendario' | 'tareas' | 'responsabilidades' | 'compra' | 'gastos' | 'salud' | 'entrenamiento' | 'documentos' | 'farmacias' | 'chat' | 'miembros';

const ICONS: Record<Tab, string> = {
  hoy: 'M4 11l8-7 8 7M6 10v9h12v-9',
  calendario: 'M5 6h14v13H5zM5 10h14M9 4v4M15 4v4',
  tareas: 'M5 12l4 4 10-10',
  responsabilidades: 'M12 4l7 3v5c0 4-3 7-7 8-4-1-7-4-7-8V7z',
  compra: 'M4 5h2l2 10h9l2-7H7M10 19v.01M16 19v.01',
  gastos: 'M4 8h16v10H4zM4 12h16M15 15h2',
  salud: 'M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.5A4 4 0 0 1 19 10c0 5.5-7 10-7 10z',
  entrenamiento: 'M3 10v4M6 7v10M6 12h12M18 7v10M21 10v4',
  documentos: 'M7 3h7l4 4v14H7zM14 3v5h4M10 13h5M10 17h5',
  farmacias: 'M9 4h6v5h5v6h-5v5H9v-5H4V9h5z',
  chat: 'M4 5h16v11H9l-5 4z',
  miembros: 'M9 11a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM3 20c0-3.5 2.7-6 6-6s6 2.5 6 6M17 11a2.5 2.5 0 1 0 0-5M17 14c2.5 0 4 2 4 5',
};

export default async function HouseholdTabs({
  id, current, role, overrides = [],
}: { id: string; current: Tab; role: Role | null; overrides?: Override[] }) {
  const t = await getTranslations('tabs');
  let unread = 0;
  if (can(role, 'chat', 'view', overrides) && current !== 'chat') {
    const supabase = await createClient();
    const { data } = await supabase.rpc('unread_chat_count', { p_household: id });
    unread = typeof data === 'number' ? data : 0;
  }
  const tabs: Array<[Tab, string, boolean]> = [
    ['hoy', `/hogar/${id}`, true],
    ['calendario', `/hogar/${id}/calendario`, can(role, 'calendar', 'view', overrides)],
    ['tareas', `/hogar/${id}/tareas`, can(role, 'tasks', 'view', overrides)],
    ['compra', `/hogar/${id}/compra`, can(role, 'shopping', 'view', overrides)],
    ['chat', `/hogar/${id}/chat`, can(role, 'chat', 'view', overrides)],
    ['gastos', `/hogar/${id}/gastos`, can(role, 'expenses', 'view', overrides)],
    ['salud', `/hogar/${id}/salud`, role !== null && role !== 'viewer'],
    ['entrenamiento', `/hogar/${id}/entrenamiento`, true],
    ['documentos', `/hogar/${id}/documentos`, FEATURES.documents && can(role, 'documents', 'view', overrides)],
    ['miembros', `/hogar/${id}/miembros`, true],
  ];
  const quick: Array<[string, string, boolean, string]> = [
    [t('fabEvent'), `/hogar/${id}/calendario?vista=mes#dia`, can(role, 'calendar', 'create', overrides), ICONS.calendario],
    [t('fabTask'), `/hogar/${id}/tareas#nueva`, can(role, 'tasks', 'create', overrides), ICONS.tareas],
    [t('fabShop'), `/hogar/${id}/compra`, can(role, 'shopping', 'create', overrides), ICONS.compra],
    [t('fabExpense'), `/hogar/${id}/gastos#nuevo`, can(role, 'expenses', 'create', overrides), ICONS.gastos],
  ];
  const showFab = !['hoy', 'chat', 'miembros', 'salud', 'entrenamiento', 'documentos', 'farmacias'].includes(current) && quick.some(([, , ok]) => ok);
  const visible = tabs.filter(([, , show]) => show);
  const secondary = visible.slice(PRIMARY);
  const icon = (d: string) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
  );
  const badge = unread > 0 ? <span className="badge" aria-label={`${unread}`}>{unread > 99 ? '99+' : unread}</span> : null;
  const item = ([key, href]: [Tab, string, boolean], cls?: string, full = false) => (
    // full: la sección entera (con sus datos) se precarga en segundo plano, así al tocarla aparece
    // al instante (se renueva cada 30 s, staleTimes.static). Solo las 4 de la barra inferior: en el
    // ordenador se ven todas y precargarlas todas cargaba de peticiones el navegador tras cada cambio.
    <Link key={key} href={href} prefetch={full ? true : undefined} className={cls} aria-current={key === current ? 'page' : undefined}>
      {icon(ICONS[key])}<span>{t(key)}</span>{key === 'chat' && badge}
    </Link>
  );
  const inMore = secondary.some(([key]) => key === current);
  return (
    <>
    <nav className="tabs" aria-label={t('label')}>
      <span className="nav-caption" aria-hidden="true">{t('label')}</span>
      {visible.map((tab, i) => item(tab, i >= PRIMARY ? 'sec' : undefined, i < PRIMARY))}
      {secondary.length > 0 && (
        <MenuDetails
          className={`more${inMore ? ' active' : ''}`}
          summary={<>{icon(MORE_ICON)}<span>{t('more')}</span>{secondary.some(([key]) => key === 'chat') && badge}</>}
        >
          <div className="more-sheet">{secondary.map((tab) => item(tab))}</div>
        </MenuDetails>
      )}
    </nav>
    {showFab && (
      <MenuDetails className="fab" summaryLabel={t('fabLabel')}>
        <ul>
          <li className="sheet-title" aria-hidden="true">{t('fabLabel')}</li>
          {quick.filter(([, , ok]) => ok).map(([label, href, , d]) => <li key={href}><Link href={href}>{icon(d)}<span>{label}</span></Link></li>)}
        </ul>
      </MenuDetails>
    )}
    </>
  );
}
