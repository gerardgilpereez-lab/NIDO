/** Tipos de evento y su color (la guía de colores del calendario sale de esta lista). */
export const EVENT_CATEGORIES = ['family', 'medical', 'school', 'party', 'sport', 'work', 'other'] as const;
export type EventCategory = (typeof EVENT_CATEGORIES)[number];
export const isCategory = (v: unknown): v is EventCategory => (EVENT_CATEGORIES as readonly string[]).includes(String(v));

/** Colores disponibles para los tipos propios de cada hogar. */
export const CUSTOM_COLORS = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6', 'c7', 'c8'] as const;
/** Valor guardado en events.category: un tipo por defecto, o «c:<uuid>» de un tipo propio. */
export const CATEGORY_VALUE = /^(family|medical|school|party|sport|work|other|c:[0-9a-f-]{36})$/i;
export type CustomCategory = { id: string; name: string; color: string };
/** Clase de color y nombre de un valor de categoría; si el tipo propio ya no existe se muestra como «other». */
export function resolveCategory(value: string, custom: CustomCategory[]): { cls: string; custom?: CustomCategory } {
  if (isCategory(value)) return { cls: value };
  const c = value.startsWith('c:') ? custom.find((x) => `c:${x.id}` === value) : undefined;
  return c ? { cls: c.color, custom: c } : { cls: 'other' };
}
