import { createClient } from '@supabase/supabase-js';
import { getSupabaseEnv } from '@/lib/env';
import { buildIcs, type FeedEvent } from '@/lib/ics';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Calendario del hogar en formato .ics. El token del enlace es la credencial (no hay sesión). */
export async function GET(_req: Request, ctx: { params: Promise<{ token: string }> }) {
  const raw = (await ctx.params).token.replace(/\.ics$/i, '');
  if (!/^[0-9a-f]{64}$/.test(raw)) return new Response('not found', { status: 404 });
  const { url, anonKey } = getSupabaseEnv();
  const supabase = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await supabase.rpc('calendar_feed_events', { p_token: raw });
  if (error) return new Response('error', { status: 500 });
  const events = (data ?? []) as FeedEvent[];
  const body = buildIcs(events, new Date(), events[0]?.household_name ?? 'Nido');
  return new Response(body, {
    headers: { 'content-type': 'text/calendar; charset=utf-8', 'cache-control': 'private, max-age=300', 'content-disposition': 'inline; filename="nido.ics"' },
  });
}
