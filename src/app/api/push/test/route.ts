import { randomUUID } from 'node:crypto';
import { sendNotification, setVapidDetails } from 'web-push';
import { createClient } from '@/lib/supabase/server';
import { langOf, pushTestPayload } from '@/lib/push-test';

export const runtime = 'nodejs';

/** Envía un aviso de prueba a los móviles del usuario que lo pide. Sirve para comprobar que el canal funciona. */
export async function POST() {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!pub || !priv) return Response.json({ sent: 0, failed: 0, error: 'config' }, { status: 500 });
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  const sub = claims?.claims.sub;
  if (!sub) return new Response('forbidden', { status: 403 });
  const [{ data }, { data: profile }] = await Promise.all([
    supabase.rpc('my_push_subs'),
    supabase.from('profiles').select('locale').eq('id', sub).maybeSingle(),
  ]);
  const subs = ((data ?? []) as Array<{ endpoint: string; p256dh: string; auth: string }>).slice(0, 10);
  if (subs.length === 0) return Response.json({ sent: 0, failed: 0 });

  setVapidDetails('mailto:soporte@nidohub.app', pub, priv);
  const { body, url } = pushTestPayload(langOf((profile as { locale?: string | null } | null)?.locale));
  const payload = JSON.stringify({ title: 'Nido', body, url, tag: `test:${randomUUID()}` });
  let sent = 0, failed = 0;
  await Promise.all(subs.map(async (s) => {
    try {
      await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 600, urgency: 'high' });
      sent++;
    } catch (e) {
      failed++;
      console.error('push: prueba fallida', (e as { statusCode?: number }).statusCode ?? 'sin-codigo');
    }
  }));
  return Response.json({ sent, failed });
}
