import { describe, expect, it } from 'vitest';
import caMessages from '@/messages/ca.json';
import enMessages from '@/messages/en.json';
import esMessages from '@/messages/es.json';
import { langOf, pushTestPayload } from '@/lib/push-test';

describe('aviso de prueba push', () => {
  it('usa el texto y el panel del idioma del perfil', () => {
    expect(pushTestPayload('es')).toEqual({ body: esMessages.notif.test, url: '/es/panel' });
    expect(pushTestPayload('ca')).toEqual({ body: caMessages.notif.test, url: '/ca/panel' });
    expect(pushTestPayload('en')).toEqual({ body: enMessages.notif.test, url: '/en/panel' });
  });

  it('cae en español ante un idioma desconocido', () => {
    expect(langOf('fr')).toBe('es');
    expect(langOf(null)).toBe('es');
    expect(langOf('ca')).toBe('ca');
    expect(langOf('en')).toBe('en');
  });
});
