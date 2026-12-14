import { describe, expect, it } from 'vitest';
import { csvCell, toExpensesCsv, toJsonExport, type HouseholdExport } from '@/lib/export';

const base: HouseholdExport = {
  household: { id: 'h1', name: 'Casa & Sol', timezone: 'Europe/Madrid', locale: 'es' },
  exported_by: { user_id: 'u1', display_name: 'Ana', role: 'owner' },
  members: [
    { user_id: 'u1', display_name: 'Ana', role: 'owner' },
    { user_id: 'u2', display_name: 'Luis; "L"', role: 'adult' },
  ],
  expenses: [
    {
      id: 'e1', description: '=SUM(A1:A2)', amount_cents: 1234, category: 'food', spent_on: '2026-02-01',
      paid_by: 'u2', paid_by_name: null, status: 'active', created_at: '2026-02-01T10:00:00Z',
    },
  ],
};

describe('exportación del hogar', () => {
  it('serializa JSON completo con metadatos y sin datos sensibles', () => {
    const text = toJsonExport(base, new Date('2026-02-02T03:04:05Z'));
    const data = JSON.parse(text);
    expect(data.format).toBe('nido-household-export');
    expect(data.version).toBe(1);
    expect(data.generated_at).toBe('2026-02-02T03:04:05.000Z');
    expect(data.household.name).toBe('Casa & Sol');
    expect(data.expenses[0].amount_cents).toBe(1234);
    expect(text).not.toContain('health');
    expect(text).not.toContain('storage_path');
  });

  it('neutraliza fórmulas y entrecomilla separadores en CSV', () => {
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell('+34')).toBe("'+34");
    expect(csvCell('-2')).toBe("'-2");
    expect(csvCell('@hola')).toBe("'@hola");
    expect(csvCell('a;b')).toBe('"a;b"');
    expect(csvCell('di "hola"')).toBe('"di ""hola"""');
    expect(csvCell(1234)).toBe('1234');
  });

  it('genera el CSV de gastos con coma decimal, nombres y protección de fórmulas', () => {
    const csv = toExpensesCsv(base);
    expect(csv.startsWith('Fecha;Descripción;Categoría;Importe (EUR);Pagado por;Estado\r\n')).toBe(true);
    expect(csv).toContain('2026-02-01;');
    expect(csv).toContain("'=SUM(A1:A2)");
    expect(csv).toContain('12,34');
    expect(csv).toContain('"Luis; ""L"""');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});
