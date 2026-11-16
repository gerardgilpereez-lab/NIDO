import { redirect } from '@/i18n/navigation';

// Farmacias de guardia está desactivado por ahora: la dirección lleva a Hoy.
// El componente PharmacyList, src/lib/pharmacies.ts y la migración 0035 se conservan por si se retoma.
export default async function PharmaciesDisabled({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  return redirect({ href: `/hogar/${id}`, locale });
}
