import { NextResponse, type NextRequest } from 'next/server';
import { routing } from '@/i18n/routing';
import { createClient } from '@/lib/supabase/server';

// Destino de los enlaces del correo (recuperación y confirmación de cuenta): canjea el código por una sesión.
export async function GET(request: NextRequest, { params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = (routing.locales as readonly string[]).includes(raw) ? raw : routing.defaultLocale;
  const code = request.nextUrl.searchParams.get('code');
  const signup = request.nextUrl.searchParams.get('tipo') === 'registro';
  if (code && /^[\w-]{10,200}$/.test(code)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(signup ? `/${locale}/panel?info=email_confirmed` : `/${locale}/restablecer`, request.url));
  }
  // Enlace de confirmación abierto en otro navegador: no hay sesión, pero el correo suele estar ya confirmado.
  if (signup) return NextResponse.redirect(new URL(`/${locale}/login?info=confirm_try_login`, request.url));
  return NextResponse.redirect(new URL(`/${locale}/olvide?error=reset_link_invalid`, request.url));
}
