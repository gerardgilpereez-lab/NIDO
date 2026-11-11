import { NextResponse, type NextRequest } from 'next/server';
import { routing } from '@/i18n/routing';
import { createClient } from '@/lib/supabase/server';

// Destino del enlace del correo de recuperación: canjea el código por una sesión temporal.
export async function GET(request: NextRequest, { params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = (routing.locales as readonly string[]).includes(raw) ? raw : routing.defaultLocale;
  const code = request.nextUrl.searchParams.get('code');
  if (code && /^[\w-]{10,200}$/.test(code)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(`/${locale}/restablecer`, request.url));
  }
  return NextResponse.redirect(new URL(`/${locale}/olvide?error=reset_link_invalid`, request.url));
}
