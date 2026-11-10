import { describe, expect, it } from 'vitest';
import { endOfDayInTimezone } from '../src/lib/dates';
import { errorCode } from '../src/lib/errors';
import { invitationSchema, joinSchema, overrideSchema } from '../src/lib/validation';

describe('fechas', () => {
  it('fin de día en Madrid respeta el horario de invierno y de verano', () => {
    expect(endOfDayInTimezone('2026-11-10')).toBe('2026-11-10T22:59:59.000Z');
    expect(endOfDayInTimezone('2026-07-01')).toBe('2026-07-01T21:59:59.000Z');
  });
});

describe('errores', () => {
  it('traduce mensajes de la base de datos a códigos', () => {
    expect(errorCode('forbidden')).toBe('forbidden');
    expect(errorCode('invalid invitation')).toBe('invalid_invitation');
    expect(errorCode('caregiver requires expiry')).toBe('expiry_required');
    expect(errorCode('algo raro con detalles internos')).toBe('generic');
    expect(errorCode(undefined)).toBe('generic');
  });
});

describe('esquemas de Fase 1', () => {
  it('no permite invitar como propietario', () => {
    const base = { household: '3f0c1c2e-1b7c-4c53-9a43-0d3d3c8f6a11', hours: '72' };
    expect(invitationSchema.safeParse({ ...base, role: 'owner' }).success).toBe(false);
    expect(invitationSchema.safeParse({ ...base, role: 'caregiver_guest', expiresOn: '2026-12-01' }).success).toBe(true);
    expect(invitationSchema.safeParse({ ...base, role: 'adult', hours: '9999' }).success).toBe(false);
  });
  it('valida códigos y permisos', () => {
    expect(joinSchema.safeParse({ code: '  ' }).success).toBe(false);
    expect(overrideSchema.safeParse({
      household: '3f0c1c2e-1b7c-4c53-9a43-0d3d3c8f6a11', user: '3f0c1c2e-1b7c-4c53-9a43-0d3d3c8f6a12',
      module: 'inventado', action: 'view', mode: 'grant',
    }).success).toBe(false);
  });
});
