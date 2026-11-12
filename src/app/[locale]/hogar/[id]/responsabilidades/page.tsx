import { redirect } from '@/i18n/navigation';

// Las responsabilidades ahora viven dentro de Tareas (sección «Rutinas»).
export default async function ResponsibilitiesRedirect({ params }: { params: Promise<{ locale: string; id: string }> }) {
  const { locale, id } = await params;
  return redirect({ href: `/hogar/${id}/tareas#rutinas`, locale });
}
