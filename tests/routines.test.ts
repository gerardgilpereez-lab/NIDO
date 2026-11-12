import { describe, expect, it } from 'vitest';
import { earlyWindowDays } from '@/lib/routines';

describe('ventana para marcar una rutina antes de tiempo', () => {
  it('días de la semana: desde el día siguiente al anterior día listado', () => {
    expect(earlyWindowDays(null, [7], '2026-11-15')).toBe(6);
    expect(earlyWindowDays(null, [1, 4], '2026-11-12')).toBe(2);
    expect(earlyWindowDays(null, [1, 4], '2026-11-16')).toBe(3);
    expect(earlyWindowDays(null, [1, 2, 3, 4, 5, 6, 7], '2026-11-12')).toBe(0);
  });
  it('por frecuencia', () => {
    expect(earlyWindowDays({ freq: 'weekly' }, [], '2026-11-12')).toBe(6);
    expect(earlyWindowDays({ freq: 'daily' }, [], '2026-11-12')).toBe(0);
    expect(earlyWindowDays({ freq: 'monthly' }, [], '2026-11-12')).toBe(15);
  });
});
