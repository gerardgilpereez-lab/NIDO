import { redirect as toStatic } from 'next/navigation';
import { setRequestLocale } from 'next-intl/server';
import { redirect } from '@/i18n/navigation';
import { createClient } from '@/lib/supabase/server';

// La portada es la web informativa (public/info.html). Con sesión iniciada se va al panel.
export default async function Home({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  try {
    const supabase = await createClient();
    const { data } = await supabase.auth.getUser();
    if (data.user) return redirect({ href: '/panel', locale });
  } catch (e) {
    // redirect() lanza una excepción interna que debe propagarse.
    if (e instanceof Error && 'digest' in e) throw e;
  }

  toStatic(`/info.html?lang=${locale}`);
}
