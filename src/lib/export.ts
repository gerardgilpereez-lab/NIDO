import type { Recurrence } from './recurrence';

export type ExportHousehold = { id: string; name: string; timezone: string; locale?: string | null };
export type ExportMember = { user_id: string; display_name: string; role: string };
export type ExportEvent = {
  id: string; title: string; description: string | null; location: string | null;
  start_at: string; end_at: string; all_day: boolean; recurrence: Recurrence | null;
  status: string; cancelled: number[];
};
export type ExportTask = {
  id: string; title: string; notes: string | null; priority: string; due_at: string | null;
  assignee_id: string | null; assignee_name: string | null; status: string;
  recurrence: Recurrence | null; completed_at: string | null; created_at: string;
};
export type ExportShoppingItem = {
  id: string; name: string; quantity: string | null; checked: boolean; created_at: string;
};
export type ExportShoppingList = {
  id: string; name: string; status: string; created_at: string; items: ExportShoppingItem[];
};
export type ExportExpense = {
  id: string; description: string; amount_cents: number; category: string; spent_on: string;
  paid_by: string; paid_by_name: string | null; status: string; created_at: string;
};
export type ExportIncome = {
  id: string; owner_id: string; owner_name: string | null; name: string; amount_cents: number;
  scope: string; frequency: string; expected_on: string; status: string;
};

export type HouseholdExport = {
  household: ExportHousehold;
  exported_by: ExportMember;
  members: ExportMember[];
  events?: ExportEvent[];
  tasks?: ExportTask[];
  shopping_lists?: ExportShoppingList[];
  expenses?: ExportExpense[];
  incomes?: ExportIncome[];
};

/** Serializa la copia completa en JSON legible (sin datos de salud, documentos ni chat privado). */
export function toJsonExport(data: HouseholdExport, generatedAt = new Date()): string {
  return `${JSON.stringify({
    format: 'nido-household-export',
    version: 1,
    generated_at: generatedAt.toISOString(),
    ...data,
  }, null, 2)}\n`;
}

/**
 * Celda CSV: entrecomilla si hay separador, comilla o salto de línea y neutraliza fórmulas
 * (una celda que empieza por =, +, - o @ podría ejecutarse al abrir el archivo).
 */
export function csvCell(value: unknown): string {
  let s = value == null ? '' : String(value);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[";\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

const eur = (cents: number) => (cents / 100).toFixed(2).replace('.', ',');

/** CSV de gastos con separador `;` y coma decimal, listo para hoja de cálculo en español. */
export function toExpensesCsv(data: Pick<HouseholdExport, 'expenses' | 'members'>): string {
  const names = new Map((data.members ?? []).map((m) => [m.user_id, m.display_name]));
  const lines = ['Fecha;Descripción;Categoría;Importe (EUR);Pagado por;Estado'];
  for (const e of data.expenses ?? []) {
    lines.push([
      e.spent_on, e.description, e.category, eur(e.amount_cents),
      e.paid_by_name ?? names.get(e.paid_by) ?? e.paid_by, e.status,
    ].map(csvCell).join(';'));
  }
  return `${lines.join('\r\n')}\r\n`;
}
