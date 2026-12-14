import { createTranslator } from 'next-intl';
import esMessages from '@/messages/es.json';
import caMessages from '@/messages/ca.json';
import enMessages from '@/messages/en.json';

export type Lang = 'es' | 'ca' | 'en';
const MESSAGES: Record<Lang, typeof esMessages> = { es: esMessages, ca: caMessages, en: enMessages };

export function langOf(v: unknown): Lang {
  return v === 'ca' || v === 'en' ? v : 'es';
}

/** Texto y enlace del aviso de prueba, según el idioma guardado del perfil. */
export function pushTestPayload(lang: Lang): { body: string; url: string } {
  const t = createTranslator({ locale: lang, messages: MESSAGES[lang], namespace: 'notif' });
  return { body: t('test'), url: `/${lang}/panel` };
}
