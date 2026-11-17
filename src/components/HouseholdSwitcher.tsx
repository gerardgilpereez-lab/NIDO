'use client';

import { useRouter } from '@/i18n/navigation';

type Item = { id: string; name: string };

/** Hogar activo en la barra superior de todas sus páginas; si hay más de uno, deja cambiar. */
export default function HouseholdSwitcher({ current, households, switchLabel }: { current: Item; households: Item[]; switchLabel: string }) {
  const router = useRouter();
  if (households.length <= 1) return <strong className="household-name">{current.name}</strong>;
  return (
    <select
      className="household-switch"
      aria-label={switchLabel}
      value={current.id}
      onChange={(e) => router.push(`/hogar/${e.target.value}`)}
    >
      {households.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
    </select>
  );
}
