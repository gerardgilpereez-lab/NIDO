export type ScheduleItem = {
  key: string;
  start: Date;
  end: Date;
  /** Personas implicadas: `user:<id>` o `managed:<id>`. */
  people: string[];
};

/** Elementos que se solapan en el tiempo y comparten al menos una persona. Devuelve clave → claves en conflicto. */
export function findConflicts(items: ScheduleItem[]): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const sorted = [...items].filter((i) => i.people.length > 0).sort((a, b) => a.start.getTime() - b.start.getTime());
  const eff = (i: ScheduleItem) => Math.max(i.end.getTime(), i.start.getTime() + 60_000);
  for (let a = 0; a < sorted.length; a++) {
    for (let b = a + 1; b < sorted.length; b++) {
      if (sorted[b].start.getTime() >= eff(sorted[a])) break;
      if (!sorted[a].people.some((p) => sorted[b].people.includes(p))) continue;
      out.set(sorted[a].key, [...(out.get(sorted[a].key) ?? []), sorted[b].key]);
      out.set(sorted[b].key, [...(out.get(sorted[b].key) ?? []), sorted[a].key]);
    }
  }
  return out;
}
