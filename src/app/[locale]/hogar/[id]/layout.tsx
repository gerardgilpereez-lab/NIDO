import type { ReactNode } from 'react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { createClient } from '@/lib/supabase/server';
import HouseholdSwitcher from '@/components/HouseholdSwitcher';
import PrettyUrl from '@/components/PrettyUrl';
import FreshOnReturn from '@/components/FreshOnReturn';

/**
 * Antes no se veía en ningún sitio en qué hogar estabas, ni había forma rápida de cambiar de
 * uno a otro sin volver al Panel. Esta franja, común a todas las páginas de un hogar, muestra
 * su nombre y, si perteneces a más de uno, deja elegir. households_select_member (RLS) ya
 * limita la consulta a hogares de los que eres miembro, así que si no lo eres esto no muestra
 * nada (la propia página sigue haciendo su control de acceso igual que antes).
 */
export default async function HouseholdLayout({
  children, params,
}: { children: ReactNode; params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations('tabs');
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const me = claims?.claims.sub;
  if (!me) return children;

  const [{ data: current }, { data: rows }] = await Promise.all([
    supabase.from('households').select('id, name, slug').eq('id', id).maybeSingle(),
    supabase.from('household_members').select('households(id, name)').eq('user_id', me).eq('status', 'active'),
  ]);
  if (!current) return children;
  const households = ((rows ?? []) as unknown as Array<{ households: { id: string; name: string } | null }>)
    .map((r) => r.households).filter((h): h is { id: string; name: string } => h !== null);

  return (
    <>
      <div className="household-bar">
        <PrettyUrl id={current.id} slug={current.slug} />
        <FreshOnReturn />
        <HouseholdSwitcher current={{ id: current.id, name: current.name }} households={households} switchLabel={t('switchHousehold')} />
      </div>
      {children}
    </>
  );
}
