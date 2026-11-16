import { randomUUID, timingSafeEqual } from 'node:crypto';
import { sendNotification, setVapidDetails } from 'web-push';

export const runtime = 'nodejs';

const TEXTS: Array<[RegExp, string]> = [
  [/^event\./, 'Hay novedades en un evento del calendario'],
  [/^task\./, 'Hay novedades en una tarea'],
  [/^routine\./, 'Han marcado como hecha una de tus rutinas'],
  [/^responsibility\./, 'Hay novedades en una responsabilidad'],
  [/^expense\.|^settlement\./, 'Hay un movimiento nuevo en los gastos'],
  [/^health\./, 'Hay novedades de salud'],
  [/^chat\./, 'Tienes un mensaje nuevo'],
];

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export async function POST(req: Request) {
  const secret = process.env.PUSH_SECRET ?? '';
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!secret || !pub || !priv || !same(req.headers.get('x-push-secret') ?? '', secret)) {
    return new Response('forbidden', { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as
    | { type?: string; household?: string; title?: string | null; detail?: string | null; subs?: Array<{ endpoint: string; p256dh: string; auth: string }> }
    | null;
  if (!body?.subs?.length) return Response.json({ sent: 0 });

  setVapidDetails('mailto:nido@example.com', pub, priv);
  const type = String(body.type ?? '');
  const title = typeof body.title === 'string' ? body.title.slice(0, 80) : '';
  const detail = typeof body.detail === 'string' ? body.detail.slice(0, 140) : '';
  const PREFIX: Record<string, string> = {
    'event.created': 'Nuevo evento', 'event.soon': 'Empieza pronto', 'task.due_soon': 'Vence pronto',
    'task.overdue': 'Tarea vencida', 'document.expiring': 'Caduca pronto', 'responsibility.today': 'Hoy te toca', 'routine.done': 'Rutina hecha', 'event.invited': 'Te invitan a un evento', 'event.rsvp': 'Respuesta a tu evento',
  };
  const text = type === 'chat.message' ? (detail || (title ? `${title} ha escrito en el chat` : 'Tienes un mensaje nuevo'))
    : type === 'health.stock_low' ? (title ? `Quedan pocas pastillas: ${title}` : 'Quedan pocas pastillas de un medicamento')
    : type === 'digest.morning' ? (title ? `Tu día: ${title}` : 'Resumen de tu día')
    : type === 'health.dose_due' ? (detail ? (title ? `Toca dar a ${title}: ${detail}` : `Toca tomar ${detail}`) : title ? `Toca una toma de medicación de ${title}` : 'Toca una toma de medicación')
    : PREFIX[type] && title ? `${PREFIX[type]}: ${title}`
    : TEXTS.find(([re]) => re.test(type))?.[1] ?? 'Tienes un aviso nuevo';
  const hh = /^[0-9a-f-]{36}$/.test(String(body.household)) ? body.household : null;
  const payload = JSON.stringify({ title: type === 'chat.message' && title ? title : 'Nido', body: text, url: hh ? `/es/hogar/${hh}` : '/es/panel', tag: `${type}:${randomUUID()}` });
  // Cada aviso lleva su propia etiqueta: con una etiqueta fija (p. ej. «health.dose_due») el móvil sustituye en silencio
  // la notificación anterior que siga en pantalla y la nueva no suena ni sale como banner.
  const urgency = type === 'health.dose_due' ? 'high' : 'normal';

  let sent = 0, failed = 0;
  await Promise.all(body.subs.slice(0, 10).map(async (s) => {
    try {
      await sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency });
      sent++;
    } catch (e) {
      failed++;
      // Solo el código de estado (404/410: suscripción caducada; 403: claves VAPID). Nunca el endpoint ni las claves.
      console.error('push: envío fallido', (e as { statusCode?: number }).statusCode ?? 'sin-codigo', type);
    }
  }));
  return Response.json({ sent, failed });
}
