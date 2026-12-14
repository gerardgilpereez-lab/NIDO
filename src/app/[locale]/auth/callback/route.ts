import { NextResponse, type NextRequest } from 'next/server';
import { routing } from '@/i18n/routing';
import { createClient } from '@/lib/supabase/server';
import { siteOrigin } from '@/lib/site-url';

// Destino de los enlaces del correo (recuperación y confirmación de cuenta): canjea el código por una sesión.
export async function GET(request: NextRequest, { params }: { params: Promise<{ locale: string }> }) {
  const { locale: raw } = await params;
  const locale = (routing.locales as readonly string[]).includes(raw) ? raw : routing.defaultLocale;
  const code = request.nextUrl.searchParams.get('code');
  const signup = request.nextUrl.searchParams.get('tipo') === 'registro';
  // El código de invitación viaja en el enlace del correo y se conserva tras verificar la cuenta.
  const rawInvite = request.nextUrl.searchParams.get('codigo');
  const invite = rawInvite && /^[A-Za-z0-9-]{1,30}$/.test(rawInvite) ? rawInvite : null;
  const inviteQuery = invite ? `?codigo=${encodeURIComponent(invite)}` : '';
  const destinationFor = (isSignup: boolean) =>
    isSignup
      ? (invite ? `/${locale}/unirse${inviteQuery}` : `/${locale}/panel?info=email_confirmed`)
      : `/${locale}/restablecer`;
  // Destino fijado por configuración (NEXT_PUBLIC_SITE_URL) o por el host de confianza, nunca por el
  // host de la petición (evita envenenamiento de Host y enlaces de fijación).
  const base = (await siteOrigin()) ?? request.nextUrl.origin;
  const to = (path: string) => NextResponse.redirect(new URL(path, base));

  // Enlace con token_hash (plantilla de correo de Supabase): se verifica en el servidor y NO depende del
  // navegador donde se pidió el correo, así funciona aunque se abra desde la app de correo u otro dispositivo.
  const tokenHash = request.nextUrl.searchParams.get('token_hash');
  const otpType = request.nextUrl.searchParams.get('type');
  if (tokenHash && /^[\w-]{10,200}$/.test(tokenHash) && (otpType === 'recovery' || otpType === 'signup' || otpType === 'email')) {
    const supabase = await createClient();
    const { error } = await supabase.auth.verifyOtp({ type: otpType, token_hash: tokenHash });
    if (!error) return to(destinationFor(otpType !== 'recovery'));
  }

  // Enlace con código PKCE: solo sirve en el mismo navegador donde se pidió el correo.
  if (code && /^[\w-]{10,200}$/.test(code)) {
    const supabase = await createClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return to(destinationFor(signup));
  }
  // Enlace de confirmación abierto en otro navegador: no hay sesión, pero el correo suele estar ya confirmado.
  if (signup || otpType === 'signup' || otpType === 'email') {
    const extra = invite ? `&codigo=${encodeURIComponent(invite)}` : '';
    return to(`/${locale}/login?info=confirm_try_login${extra}`);
  }
  return to(`/${locale}/olvide?error=reset_link_invalid`);
}
