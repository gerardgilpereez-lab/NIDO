import { describe, expect, it } from 'vitest';
import {
  contractSchema, expenseSchema, householdSchema, incomeSchema, incomeStatusSchema, loginSchema, passwordsMatch, signUpSchema,
} from '../src/lib/validation';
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

describe('economía: gastos e ingresos', () => {
  const household = '11111111-1111-4111-8111-111111111111';
  const user = '22222222-2222-4222-8222-222222222222';
  it('un gasto sin ámbito/tipo usa los valores por defecto (compartido, puntual)', () => {
    const r = expenseSchema.parse({
      household, description: 'Compra', amount: '12,50', category: 'food', date: '2026-11-01', paidBy: user,
    });
    expect(r.scope).toBe('shared');
    expect(r.kind).toBe('one_off');
  });
  it('un gasto sin modo de reparto usa «equal» por defecto, y admite «custom»', () => {
    const r = expenseSchema.parse({
      household, description: 'Compra', amount: '12,50', category: 'food', date: '2026-11-01', paidBy: user,
    });
    expect(r.splitMode).toBe('equal');
    expect(expenseSchema.parse({
      household, description: 'Compra', amount: '12,50', category: 'food', date: '2026-11-01', paidBy: user, splitMode: 'custom',
    }).splitMode).toBe('custom');
    expect(expenseSchema.safeParse({
      household, description: 'x', amount: '1,00', category: 'food', date: '2026-11-01', paidBy: user, splitMode: 'mitad',
    }).success).toBe(false);
  });
  it('un ingreso sin ámbito es personal por defecto', () => {
    const r = incomeSchema.parse({
      household, owner: user, name: 'Nómina', amount: '1.500,00', frequency: 'monthly', date: '2026-11-01',
    });
    expect(r.scope).toBe('personal');
  });
  it('rechaza un ámbito o frecuencia que no existen', () => {
    expect(expenseSchema.safeParse({
      household, description: 'x', amount: '1,00', category: 'food', date: '2026-11-01', paidBy: user, scope: 'secreto',
    }).success).toBe(false);
    expect(incomeSchema.safeParse({
      household, owner: user, name: 'x', amount: '1,00', frequency: 'nunca', date: '2026-11-01',
    }).success).toBe(false);
  });
  it('un cambio de estado de ingreso solo admite previsto/recibido/cancelado', () => {
    expect(incomeStatusSchema.safeParse({ household, id: user, status: 'recibido' }).success).toBe(true);
    expect(incomeStatusSchema.safeParse({ household, id: user, status: 'pagado' }).success).toBe(false);
  });
  it('un contrato sin frecuencia es mensual por defecto y acepta proveedor vacío', () => {
    const r = contractSchema.parse({
      household, name: 'Seguro hogar', category: 'insurance', provider: '', amount: '35,00', renewsOn: '2026-12-01',
    });
    expect(r.frequency).toBe('monthly');
  });
  it('rechaza una categoría de contrato que no existe', () => {
    expect(contractSchema.safeParse({
      household, name: 'x', category: 'yate', amount: '1,00', renewsOn: '2026-12-01',
    }).success).toBe(false);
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
