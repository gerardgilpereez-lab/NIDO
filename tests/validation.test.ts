import { describe, expect, it } from 'vitest';
import { householdSchema, loginSchema, passwordsMatch, signUpSchema } from '../src/lib/validation';
import { getSupabaseEnv } from '../src/lib/env';
import es from '../src/messages/es.json';
import en from '../src/messages/en.json';

const keys = (o: Record<string, unknown>, p = ''): string[] =>
  Object.entries(o).flatMap(([k, v]) =>
    typeof v === 'object' && v !== null ? keys(v as Record<string, unknown>, `${p}${k}.`) : [`${p}${k}`],
  );

describe('validación', () => {
  it('rechaza contraseñas cortas y emails inválidos', () => {
    expect(signUpSchema.safeParse({ name: 'Ana', email: 'ana@x.es', password: 'corta' }).success).toBe(false);
    expect(signUpSchema.safeParse({ name: 'Ana', email: 'no-es-email', password: 'una-clave-larga-1' }).success).toBe(false);
  });
  it('normaliza el email y acepta datos válidos', () => {
    const r = signUpSchema.parse({ name: ' Ana ', email: ' ANA@Example.es ', password: 'una-clave-larga-1' });
    expect(r.email).toBe('ana@example.es');
    expect(r.name).toBe('Ana');
  });
  it('login exige email y contraseña', () => {
    expect(loginSchema.safeParse({ email: 'a@b.es', password: '' }).success).toBe(false);
  });
  it('hogar: nombre obligatorio y máximo 80', () => {
    expect(householdSchema.safeParse({ name: '   ' }).success).toBe(false);
    expect(householdSchema.safeParse({ name: 'x'.repeat(81) }).success).toBe(false);
    expect(householdSchema.safeParse({ name: 'Casa' }).success).toBe(true);
  });
});

describe('configuración', () => {
  it('falla con mensaje claro si falta Supabase', () => {
    expect(() => getSupabaseEnv({})).toThrow(/Supabase/);
  });
  it('acepta una configuración válida', () => {
    expect(getSupabaseEnv({ NEXT_PUBLIC_SUPABASE_URL: 'https://a.supabase.co', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'x'.repeat(30) }).url).toContain('supabase');
  });
});

describe('traducciones', () => {
  it('español e inglés tienen exactamente las mismas claves', () => {
    expect(keys(en).sort()).toEqual(keys(es).sort());
  });
});

import { it as it2, expect as expect2 } from 'vitest';
it2('passwordsMatch exige igualdad exacta', () => {
  expect2(passwordsMatch('abc', 'abc')).toBe(true);
  expect2(passwordsMatch('abc', 'abd')).toBe(false);
  expect2(passwordsMatch('abc', null)).toBe(false);
});

describe('recuperar contraseña', () => {
  it('acepta un correo válido y lo normaliza', async () => {
    const { resetRequestSchema } = await import('../src/lib/validation');
    expect(resetRequestSchema.parse({ email: '  Ana@Casa.ES ' }).email).toBe('ana@casa.es');
    expect(resetRequestSchema.safeParse({ email: 'no-es-correo' }).success).toBe(false);
  });
  it('exige contraseña nueva de 10 a 72 caracteres', async () => {
    const { newPasswordSchema } = await import('../src/lib/validation');
    expect(newPasswordSchema.safeParse({ password: 'corta' }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: 'a'.repeat(73) }).success).toBe(false);
    expect(newPasswordSchema.safeParse({ password: 'una-clave-larga-1' }).success).toBe(true);
  });
});
