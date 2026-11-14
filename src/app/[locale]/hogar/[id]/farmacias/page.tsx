import { getTranslations, setRequestLocale } from 'next-intl/server';
import HouseholdTabs from '@/components/HouseholdTabs';
import PharmacyList from '@/components/PharmacyList';
import { Link } from '@/i18n/navigation';
import { loadHouseholdContext } from '@/lib/context';
import type { Duty, Pharmacy } from '@/lib/pharmacies';

export const dynamic = 'force-dynamic';

/** Datos públicos de referencia (no dependen del hogar): se leen tal cual y la ubicación nunca pasa por aquí. */
export default async function PharmaciesPage({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  setRequestLocale(locale);
  const t = await getTranslations();
  const { supabase, myRole, overrides, household } = await loadHouseholdContext(locale, id);

  // Mientras la migración no esté aplicada la consulta falla: se muestra «sin datos» en lugar de romper la página.
  const [ph, du] = await Promise.all([
    supabase.from('pharmacies').select('id, name, address, postal_code, phone, latitude, longitude, is_24h, hours, summer_hours, notes, source_url, last_verified_at').order('name'),
    supabase.from('pharmacies_on_duty').select('id, pharmacy_id, shift, date_from, date_to, note, source_url, last_verified_at'),
  ]);
  const pharmacies = (ph.error ? [] : ph.data ?? []).map((p) => ({
    ...p,
    latitude: p.latitude == null ? null : Number(p.latitude),
    longitude: p.longitude == null ? null : Number(p.longitude),
  })) as Pharmacy[];
  const duties = (du.error ? [] : du.data ?? []) as Duty[];

  return (
    <>
      <p className="backlink"><Link href="/panel">← {t('hogar.back')}</Link></p>
      <HouseholdTabs id={id} current="farmacias" role={myRole} overrides={overrides} />
      <section className="card">
        <h1>{t('pharm.title')}</h1>
        <p className="sub">{household.name}</p>
        <PharmacyList pharmacies={pharmacies} duties={duties} nowISO={new Date().toISOString()} />
      </section>
    </>
  );
}

export async function generateMetadata({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  const t = await getTranslations({ locale });
  return { title: t('pharm.title') };
}
