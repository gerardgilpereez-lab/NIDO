import type { QuickLabels } from '@/components/QuickDate';

const KEYS = ['today', 'tomorrow', 'yesterday', 'weekend', 'nextWeek', 'inMonth', 'inSixMonths', 'inYear', 'clear', 'time'] as const;

/** Textos de los atajos de fecha, traducidos en el servidor y pasados al componente de cliente. */
export function quickLabels(t: (key: string) => string): QuickLabels {
  return Object.fromEntries(KEYS.map((k) => [k, t(`quick.${k}`)])) as QuickLabels;
}
