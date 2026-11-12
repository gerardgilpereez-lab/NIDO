/** Días antes de su fecha en que se puede marcar una rutina como hecha (igual que routine_early_days en SQL). */
export function earlyWindowDays(recurrence: { freq?: string; interval?: number } | null, weekdays: number[]): number {
  if (weekdays.length > 0) return 1;
  const n = recurrence?.interval ?? 1;
  switch (recurrence?.freq) {
    case 'weekly': return 6 * n;
    case 'monthly': return 15;
    case 'yearly': return 60;
    default: return 0;
  }
}
