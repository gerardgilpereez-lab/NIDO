export type Level = 0 | 1 | 2 | 3;
export type MedItem = { id: string; times: string[] };
export type DoseLog = { item_id: string; dose_date: string; slot: string; status: 'given' | 'skipped' };
export type DoseSlot = { itemId: string; slot: string; state: 'pending' | 'given' | 'skipped' };

/** Franjas del día para un medicamento y su estado según los registros. Sin horario = a demanda (sin franjas). */
export function dosesForDay(item: MedItem, day: string, logs: DoseLog[]): DoseSlot[] {
  return item.times.map((slot) => {
    const l = logs.find((x) => x.item_id === item.id && x.dose_date === day && x.slot === slot);
    return { itemId: item.id, slot, state: l ? l.status : 'pending' };
  });
}

export const parseSubject = (v: string): { user: string | null; managed: string | null } | null => {
  const m = /^([um]):([0-9a-f-]{36})$/i.exec(v);
  return m ? { user: m[1] === 'u' ? m[2] : null, managed: m[1] === 'm' ? m[2] : null } : null;
};
