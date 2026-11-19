import { NextResponse } from 'next/server';
import { createSession, getBankingEnv } from '@/lib/banking/enable-banking';
import { syncConnection } from '@/lib/banking/sync';
import { FEATURES } from '@/lib/features';
import { siteOrigin } from '@/lib/site-url';
import { createClient } from '@/lib/supabase/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Vuelta desde el banco. «state» es el id de la conexión pendiente (creada por la misma persona,
 * con sesión); «code» se cambia por la sesión con las cuentas. Si algo falla, se descarta la conexión.
 */
export async function GET(req: Request) {
  if (!FEATURES.banking) return new Response('not found', { status: 404 });
  const origin = (await siteOrigin()) ?? new URL(req.url).origin;
  const params = new URL(req.url).searchParams;
  const code = params.get('code');
  const state = params.get('state') ?? '';
  const supabase = await createClient();
  const fail = async (household?: string) => {
    if (UUID.test(state)) await supabase.rpc('bank_disconnect', { p_connection: state });
    return NextResponse.redirect(`${origin}/es/${household ? `hogar/${household}/gastos?error=bank_failed` : 'panel'}`);
  };

  if (!UUID.test(state)) return NextResponse.redirect(`${origin}/es/panel`);
  const { data: conn } = await supabase.from('bank_connections').select('household_id').eq('id', state).maybeSingle();
  const household = conn?.household_id as string | undefined;
  if (!household) return NextResponse.redirect(`${origin}/es/panel`);
  if (!code) return fail(household);

  try {
    const env = getBankingEnv();
    const session = await createSession(env, code);
    const { error } = await supabase.rpc('bank_link', {
      p_connection: state,
      p_session: session.session_id,
      p_accounts: session.accounts.map((a) => ({ uid: a.uid, name: a.name ?? null, iban: a.account_id?.iban ?? null, currency: a.currency ?? null })),
    });
    if (error) return fail(household);
    await syncConnection(supabase, env, state);
  } catch {
    return fail(household);
  }
  return NextResponse.redirect(`${origin}/es/hogar/${household}/gastos?info=bank_linked`);
}
