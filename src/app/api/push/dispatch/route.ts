import { randomUUID, timingSafeEqual } from 'node:crypto';
import { sendNotification, setVapidDetails } from 'web-push';
import { createTranslator } from 'next-intl';
import esMessages from '@/messages/es.json';
import caMessages from '@/messages/ca.json';
import enMessages from '@/messages/en.json';

export const runtime = 'nodejs';

type Lang = 'es' | 'ca' | 'en';
const MESSAGES: Record<Lang, typeof esMessages> = { es: esMessages, ca: caMessages, en: enMessages };

function langOf(v: unknown): Lang {
  return v === 'ca' || v === 'en' ? v : 'es';
}

// Avisos cuyo tipo no está en PREFIX_KEYS más abajo (p. ej. event.updated,
// task.assigned, routine.done...) nunca llevan un título real en el payload
// (quien los dispara no lo guarda), así que usan este texto genérico por
// categoría en vez de «notif.<tipo>» con el hueco del título vacío.
const GENERIC: Array<[RegExp, string]> = [
  [/^event\./, 'generic_event'],
  [/^task\./, 'generic_task'],
  [/^routine\./, 'generic_routine'],
  [/^responsibility\./, 'generic_responsibility'],
  [/^expense\.|^settlement\./, 'generic_expense'],
  [/^health\./, 'generic_health'],
  [/^chat\./, 'generic_chat'],
];

function same(a: string, b: string) {
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

// Tipos cuyo payload siempre trae el título real (puesto por quien dispara el
// aviso): se usa el texto específico «notif.<key>» con ese título.
const PREFIX_KEYS: Record<string, string> = {
  'event.created': 'event_created', 'event.soon': 'event_soon', 'task.due_soon': 'task_due_soon',
  'task.overdue': 'task_overdue', 'document.expiring': 'document_expiring', 'responsibility.today': 'responsibility_today',
  'event.invited': 'event_invited', 'event.rsvp': 'event_rsvp',
};

/** Cada aviso abre directamente el módulo al que pertenece, no siempre la pantalla Hoy. */
function urlFor(type: string, household: string | null, lang: Lang): string {
  if (!household) return `/${lang}/panel`;
  const base = `/${lang}/hogar/${household}`;
  if (type.startsWith('event.')) return `${base}/calendario`;
  if (/^(task|routine|responsibility)\./.test(type)) return `${base}/tareas`;
  if (type.startsWith('health.')) return `${base}/salud`;
  if (type.startsWith('chat.')) return `${base}/chat`;
  if (/^(expense|settlement|income|budget)\./.test(type)) return `${base}/gastos`;
  if (type.startsWith('document.')) return `${base}/documentos`;
  return base;
}

type Translate = (key: string, values?: Record<string, string | number | Date>) => string;

function buildText(
  t: Translate,
  type: string,
  title: string,
  detail: string,
  extra: Record<string, unknown>,
): string {
  if (type === 'chat.message') {
    return detail || (title ? t('chat_wrote', { title }) : t('generic_chat'));
  }
  if (type === 'health.stock_low') {
    return title ? t('health_stock_low', { title }) : t('generic_health');
  }
  if (type === 'digest.morning') {
    return t('digest_morning', { events: Number(extra.events) || 0, tasks: Number(extra.tasks) || 0, doses: Number(extra.doses) || 0 });
  }
  if (type === 'health.dose_due') {
    if (detail) return title ? t('health_dose_due_give', { title, detail }) : t('health_dose_due_take', { detail });
    return title ? t('health_dose_due_for', { title }) : t('health_dose_due');
  }
  if (type === 'settlement.created') return t('settlement_created');
  const key = PREFIX_KEYS[type];
  if (key && title) return t(key, { title });
  const generic = GENERIC.find(([re]) => re.test(type))?.[1];
  return generic ? t(generic) : t('generic_default');
}

export async function POST(req: Request) {
  const secret = process.env.PUSH_SECRET ?? '';
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  if (!secret || !pub || !priv || !same(req.headers.get('x-push-secret') ?? '', secret)) {
    return new Response('forbidden', { status: 403 });
  }
  const body = (await req.json().catch(() => null)) as
    | {
        type?: string; household?: string; title?: string | null; detail?: string | null; lang?: string | null;
        payload?: Record<string, unknown> | null; subs?: Array<{ endpoint: string; p256dh: string; auth: string }>;
      }
    | null;
  if (!body?.subs?.length) return Response.json({ sent: 0 });

  setVapidDetails('mailto:soporte@nidohub.app', pub, priv);
  const type = String(body.type ?? '');
  const title = typeof body.title === 'string' ? body.title.slice(0, 80) : '';
  const detail = typeof body.detail === 'string' ? body.detail.slice(0, 140) : '';
  const lang = langOf(body.lang);
  const t = createTranslator({ locale: lang, messages: MESSAGES[lang], namespace: 'notif' });
  const text = buildText(t as Translate, type, title, detail, body.payload ?? {});
  const hh = /^[0-9a-f-]{36}$/.test(String(body.household)) ? body.household : null;
  const payload = JSON.stringify({ title: type === 'chat.message' && title ? title : 'Nido', body: text, url: urlFor(type, hh ?? null, lang), tag: `${type}:${randomUUID()}` });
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
